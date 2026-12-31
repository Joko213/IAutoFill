# RFC — IAutoFill (`IAF`) v1.1.0

| Atribut | Detail |
| :--- | :--- |
| **Versi Target** | `v1.1.0` (di atas rilis stabil `v1.0.0`) |
| **Status** | Implementasi selesai; jalur utama `M3` & `M4` terverifikasi (5 cek *edge case* dijadwalkan menyusul) |
| **Referensi Dasar** | `docs/PRD.md`, `docs/SDD.md` |
| **Cakupan Utama** | Branding & Ikon MV3, Opsi B (`chrome.debugger` / CDP Auto-Fill), Sinkronisasi UX, Pesan Koordinasi, Persistensi Lokal, Rapian Repo |
| **Author** | Muhammad Ahza (`@Joko213`) |
| **Lisensi** | Apache License 2.0 (+ `NOTICE`) |

---

## 1. Tujuan & Prinsip Desain

`v1.1.0` menambahkan mode pengisian otomatis sel-per-sel (**Opsi B: `CdpAutoFillAdapter`**) di atas objek **`WritePlan`** dari `v1.0.0`, sekaligus melengkapi identitas visual ekstensi dan kenyamanan operasional harian.

* **Opsi A (`Copy TSV`) tetap default & *fallback* aman** — tidak diubah atau dihapus.
* **Core engine tetap *pure JS*** (tanpa ketergantungan `chrome.*`), sehingga `node --test` berjalan penuh tanpa browser maupun paket eksternal.
* **Zero build step & zero external dependencies** tetap dipertahankan.

---

## 2. Daftar 9 Item Perubahan Terkunci

1. **Branding, Ikon & Bump Versi `1.1.0`:**
   * Bump `version` menjadi `"1.1.0"` pada `manifest.json` dan `package.json`, serta aktifkan `background.type: "module"`.
   * Tambahkan `icons` dan `action.default_icon` (`16`, `32`, `48`, `128`) mengarah ke `icons/icon{size}.png`.
   * Ganti ikon placeholder di header dalam `src/sidepanel/sidepanel.html` dengan `<img src="../../icons/icon48.png" alt="IAutoFill" width="28" height="28">` (sudut membulat) dan selaraskan aksen oranye badge `IAF`.
2. **Opsi B — `CdpAutoFillAdapter` (`chrome.debugger` protokol `"1.3"`):**
   * `permissions` pada `manifest.json` tepat `["sidePanel", "storage", "debugger"]` — tanpa `host_permissions` luas dan tanpa *content script* injeksi DOM.
   * Sesi `chrome.debugger` dikelola di service worker `src/background.js` bersama helper murni `src/adapters/cdpAutoFillAdapter.js`, berkomunikasi dua arah dengan Side Panel melalui `chrome.runtime` messaging.
   * Debugger hanya **`attach`** saat **`Mulai Auto-Fill`** atau **`Ambil dari Sel Aktif`** ditekan, lalu dilepas bersih lewat `detachDebuggerSafe`.
3. **Pemetaan Koordinat Asli (`Anchor Cell` + Offset Kolom):**
   * Modul murni **`src/core/cellCoords.js`**: `colLetterToIndex`, `colIndexToLetter`, `parseA1`, `normalizeFormulaBarText`, dan `buildAutoFillQueue`.
   * Pengguna menentukan `anchorCell` (mis. `J10`) dan `anchorKey` (mis. `LP3`), lewat input manual atau tombol **`Ambil dari Sel Aktif`** (baca `#t-name-box` via sesi CDP singkat).
   * Offset target: `targetCol = colIndexToLetter(anchorColIdx + (grades[key] - grades[anchorKey]))` dan `targetRow = anchorRow + rowIndex`.
4. ***Smart Skip* & Pengaman Berlapis Opsi B (Revisi Pasca-Uji `.XLSX`):**
   * **Smart Skip:** hanya menulis sel berstatus `FILLED_VALID`, `FILLED_ZERO_ALL_THREE`, dan `FILLED_ZERO_PARTIAL`. Sel `0`, `> 0`, baris `Tidak Aktif`, `statusMismatch`, `npmMismatch`, dan `HELD_MISSING_HEADER` dilewati.
   * **Selector DOM Final (Terverifikasi sebelum & sesudah edit `.XLSX`):**
     * Name Box: `input#t-name-box`
     * Formula Bar: **`#t-formula-bar-input .cell-input`** *(tanpa mengunci atribut `role` — lihat Bagian 4)*
   * **Normalisasi isi Formula Bar:** hapus karakter *zero-width* + `trim()`; gunakan pengecekan tipe eksplisit (`el !== null`, `typeof text === 'string'`) dan `val !== ''` agar baik sel kosong (`""`) maupun angka `"0"` diproses akurat.
   * **Penulisan *Trusted* CDP melalui Klik Formula Bar Dinamis:**
     * Panggil `Page.bringToFront` setelah `attach`.
     * Navigasi lewat `buildFocusClearNameBoxExpression` → `Input.insertText` → CDP `Enter` (`keyDown` + `keyUp`, `windowsVirtualKeyCode: 13`, `text: '\r'`) → tunggu ~100 ms → verifikasi baca-balik `#t-name-box` (retry 3×).
     * Cek Formula Bar harus kosong (`""`); bila tidak kosong, lewati sebagai `SKIPPED_NON_EMPTY_LIVE`.
     * Klik Formula Bar secara dinamis dari `getBoundingClientRect()` saat berjalan (`x = rect.left + Math.min(40, rect.width / 2)`, `y = rect.top + rect.height / 2` via `mouseMoved` / `mousePressed` / `mouseReleased`), tunggu ~50 ms, ketik tiap digit via `typeValueKeyEvents` (`keyDown` + `keyUp` dengan `Digit{ch}` & `windowsVirtualKeyCode`), lalu komit dengan CDP `Enter`.
   * **Wajib *Post-Write Read-Back* (Anti Log Palsu):** navigasi kembali ke `targetCell`, baca ulang Formula Bar dengan `normalizeFormulaBarText`, lalu bandingkan ketat (`actual === expected`). Jika tidak cocok, hentikan langsung dengan **`WRITE_VERIFY_FAILED (target: X, ditulis: Y, terbaca: Z)`** tanpa mencatat `WRITTEN`.
   * **Guard Fokus, Kontrol & Jeda:** jeda default `300 ms` (rentang `150–1000 ms`), kontrol `Jeda` / `Lanjutkan` / `Stop`, guard `document.visibilityState === 'hidden'` & `chrome.debugger.onDetach`, serta checkpoint `lastCompletedIndex` + log per sel (anti-XSS via `textContent`).
5. **Checklist Minggu untuk Opsi B:** pilihan minggu aktif disertai hitungan sel antrean dan estimasi durasi.
6. **Sinkronisasi Hint `Salin M{w}` (Opsi A):** menekan `Salin M{w}` otomatis mengaktifkan tab pratinjau `M{w}` dan menyelaraskan hint sel target `LP{w}`.
7. **Tombol `Salin Pesan Peringatan`:** fungsi `formatWarningMessage(writePlan)` di `src/core/reportFormatter.js` menghasilkan draf pesan koordinasi sopan (gaya WhatsApp) khusus kasus absen (`0`) ada nilai dan komponen tidak lengkap (`3/3` / `1–2`), termasuk label `[Pindah jadwal]`, terpisah dari alert teknis.
8. **Persistensi Sesi Lokal (`chrome.storage.local`):** menyimpan sementara state kerja (CSV, snapshot, koordinat, minggu terpilih, jeda, checkpoint), dipulihkan otomatis saat Side Panel dibuka kembali, dengan catatan privasi lokal di bawah header dan pembersihan total saat **`Reset`**.
9. **Finalisasi `NOTICE` & Rapian Minor:** file `NOTICE` (Apache 2.0), penyeragaman nama `docs/PRD.md` & `docs/SDD.md`, serta perluasan regex `src/core/csvParser.js` (sinkron dengan `docs/SDD.md`):
   * `LP`: `/\bpre[\s_-]*test[\s_-]*m(\d+)/i`
   * `AP`: `/\bactivity[\s_-]*m(\d+)/i`
   * `LA`: `/\bpos\s*t?[\s_-]*t?est[\s_-]*m(\d+)/i`

---

## 3. Kontrak Pesan (`Side Panel` ↔ `src/background.js`)

* `IAF_READ_ACTIVE_CELL` (`{ tabId }`) → attach singkat, baca `#t-name-box`, detach → `{ ok, cell, error? }`.
* `IAF_AUTOFILL_START` (`{ tabId, queue, delayMs, startIndex }`) → mulai sesi CDP di service worker.
* `IAF_AUTOFILL_PAUSE` / `IAF_AUTOFILL_RESUME` (`{ tabId, ... }`) / `IAF_AUTOFILL_STOP` (`{ tabId }`) → kontrol state aktif (dengan `await detachDebuggerSafe`).
* Broadcast ke Side Panel: `IAF_AUTOFILL_PROGRESS` (`{ state, index, total, currentCell, logEntry, error?, reason? }`).

---

## 4. Catatan Teknis & Penyesuaian Hasil Debugging Nyata

Selama pengujian langsung pada file `.XLSX` Google Sheets, dilakukan **3 perbaikan penting** dibanding rancangan awal RFC:

1. **Resolusi `tabId` Tanpa Izin `"tabs"` / `host_permissions`:**
   * Karena `manifest.json` sengaja tidak meminta izin `"tabs"` atau `host_permissions`, `chrome.tabs.query()` mengembalikan `tab.url === undefined`, sehingga logika `isRestrictedTabUrl` awal menolak semua tab.
   * **Solusi:** Side Panel mengirim `tabId` eksplisit lewat `getCurrentWindowActiveTabId()`, `isRestrictedTabUrl(url)` mengembalikan `false` jika `typeof url !== 'string'`, `resolveTargetTab(explicitTabId)` memvalidasi tab via `chrome.tabs.get(tabId)` (fallback `lastFocusedWindow: true`), `chrome.debugger.attach` + `classifyAttachError(err)` menjadi penentu utama akses, lalu `window.location.href` diverifikasi via `buildReadLocationHrefExpression()` & `isGoogleSheetsUrl(href)` setelah `attach`.
2. **Alur Fokus Mode Edit, *Post-Write Read-Back*, Diagnostik & `detach`:**
   * Pada kondisi idle, `#waffle-rich-text-editor` berada di luar layar (`y: -9998`, `width: 0`) dan `document.activeElement` berada di `BODY`. Penulisan langsung via `Input.insertText` tanpa klik Formula Bar membuat angka tidak masuk, sementara tanpa *read-back* log tetap mencatat `WRITTEN`.
   * **Solusi:** menggunakan klik koordinat dinamis pada Formula Bar + `keyDown`/`keyUp` per digit + wajib *post-write read-back* (`WRITE_VERIFY_FAILED`), menambahkan `formatSelectorDiagnostic({ context, nameBoxFound, formulaBarFound, exceptionText })`, memanggil `Page.bringToFront`, mekanisme retry `detach` → `attach` sekali untuk sesi ekstensi yang masih menempel, serta `await detachDebuggerSafe` pada `IAF_AUTOFILL_STOP` (dengan fallback `message.tabId`) dan blok `try/finally`.
3. **Pergantian Atribut `role` Formula Bar & Urutan `detach` pada `initCheck`:**
   * Setelah Formula Bar diedit sekali, Google Sheets umumnya menukar atribut `role` antara Formula Bar (`role="textbox"` → `role="combobox"` dengan `aria-autocomplete="list"`) dan `#waffle-rich-text-editor` (`role="combobox"` → `role="textbox"`), sehingga selector lama `div.cell-input[role="textbox"]:not(#waffle-rich-text-editor)` gagal pada *read-back* dan percobaan berikutnya.
   * **Solusi:** `FORMULA_BAR_SELECTOR` disederhanakan menjadi **`#t-formula-bar-input .cell-input`** (kebal terhadap perubahan `role`). Pada jalur gagal `initCheck`, `await detachDebuggerSafe(tab.id)` dipanggil **sebelum** `broadcastProgress({ state: 'aborted', ... })` agar status UI tidak mendahului pelepasan banner debugging.

---

## 5. Status Verifikasi & Checklist Lanjutan

### Sudah Terverifikasi
- [x] `icons/icon16.png`–`icon128.png` tampil di toolbar Chrome, `chrome://extensions`, judul tab Side Panel, dan header dalam Side Panel; versi `1.1.0` aktif.
- [x] `npm test` (`node --test`): **`15 pass, 0 fail (exit code 0)`** + `node --check` bersih untuk `background.js`, `cdpAutoFillAdapter.js`, `cellCoords.js`, dan `sidepanel.js`.
- [x] Uji langsung *Salinan* `2DB01` `.XLSX` via Opsi B: **`M3` (`39/39` sel)** dan **`M4` (`42/42` sel)** terisi penuh, **`27` sel dilewati** (*Smart Skip*), **`0` selisih** terhadap CSV iLab (`108` sel total). Warna merah/pink, baris `0`, dan sel `> 0` tetap utuh.

### Dijadwalkan untuk Verifikasi Manual Lanjutan *(pasca-push)*
- [ ] Uji pengaman **`SKIPPED_NON_EMPTY_LIVE`**: isi manual `55` di `J10` dan `0` di `K10` *setelah* snapshot masuk, lalu pastikan keduanya tidak tertimpa dan tercatat `SKIPPED_NON_EMPTY_LIVE`.
- [ ] Uji tombol **`Ambil dari Sel Aktif`**, kontrol **`Jeda` → `Lanjutkan`**, klik `Cancel` pada banner Chrome (`onDetach`), serta guard pindah tab (`visibilityState === 'hidden'`).
- [ ] Uji sinkronisasi klik **`Salin M3`** (dari tab pratinjau `M4`), isi **`Salin Pesan Peringatan`**, dan persistensi **`chrome.storage.local`** + **`Reset`**.
- [ ] Pastikan `chrome://extensions/?errors` bebas error, pantau penutupan otomatis banner kuning sesudah `M4` selesai, dan periksa perataan kosmetik sel `L10` (`60`).