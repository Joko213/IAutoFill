# RFC — IAutoFill (`IAF`) v1.1.0

| Atribut | Detail |
| :--- | :--- |
| **Versi Target** | `v1.1.0` (di atas rilis stabil `v1.0.0`) |
| **Referensi Dasar** | `docs/PRD.md`, `docs/SDD.md` |
| **Cakupan Utama** | Branding & Ikon MV3, Opsi B (`chrome.debugger` / CDP Auto-Fill), Sinkronisasi UX, Pesan Koordinasi, Persistensi Lokal, Rapian Repo |
| **Author** | Muhammad Ahza (`@Joko213`) |
| **Lisensi** | Apache License 2.0 (+ `NOTICE`) |

---

## 1. Tujuan & Prinsip Desain

`v1.1.0` menambahkan mode pengisian otomatis sel-per-sel (**Opsi B: `CdpAutoFillAdapter`**) di atas objek **`WritePlan`** yang sudah teruji pada `v1.0.0`, sekaligus merapikan identitas visual ekstensi dan kenyamanan operasional harian.

* **Opsi A (`Copy TSV`) tetap default & *fallback* anti-gagal** — tidak boleh dihapus atau dirusak.
* **Core engine tetap *pure JS*** (tanpa dependensi ke `chrome.*`), sehingga pengujian `node --test` tetap berjalan tanpa browser maupun paket eksternal.
* **Zero build step & zero external dependencies** tetap dipertahankan.

---

## 2. Daftar 9 Item Perubahan Terkunci

1. **Branding, Ikon & Bump Versi `1.1.0`:**
   * Update `version` menjadi `"1.1.0"` di `manifest.json` dan `package.json`.
   * Tambahkan blok `icons` dan `action.default_icon` (`16`, `32`, `48`, `128`) mengarah ke `icons/icon16.png`–`icons/icon128.png`.
   * Ganti ikon `<svg>` placeholder di header dalam `src/sidepanel/sidepanel.html` dengan `<img src="../../icons/icon48.png" alt="IAutoFill" width="28" height="28">` (sudut membulat bersih) dan selaraskan warna aksen badge `IAF` dengan warna oranye ikon baru.
2. **Opsi B — `CdpAutoFillAdapter` (`chrome.debugger`):**
   * Tambahkan izin `"debugger"` ke `manifest.json` (`permissions: ["sidePanel", "storage", "debugger"]`). **Jangan** menambahkan `host_permissions` luas atau *content script* injeksi DOM.
   * Pengelolaan sesi `chrome.debugger` dijalankan di **service worker `src/background.js`** (lebih stabil pada MV3), berkomunikasi dua arah dengan Side Panel melalui `chrome.runtime` messaging/port.
   * Debugger hanya **`attach`** saat tombol **`Mulai Auto-Fill`** (atau **`Ambil dari Sel Aktif`**) ditekan dan langsung **`detach`** ketika selesai, berhenti, atau gagal.
3. **Pemetaan Koordinat Asli (`Anchor Cell` + Offset Kolom):**
   * Tambahkan helper murni **`src/core/cellCoords.js`** (`colLetterToIndex`, `colIndexToLetter`, `parseA1`, `buildAutoFillQueue`).
   * Pengguna menentukan **Sel Jangkar (`anchorCell`, mis. `J10`)** dan komponen jangkarnya (`anchorKey`, default `LP{mingguTerpilihPertama}` baris mahasiswa pertama).
   * Sediakan tombol **`Ambil dari Sel Aktif`** yang membaca nilai `input#t-name-box` dari tab aktif melalui sesi CDP singkat (attach → evaluate → detach), sekaligus input teks manual sebagai cadangan (validasi format `/^[A-Z]+[1-9]\d*$/i`).
   * Perhitungan alamat target tiap sel:
     * `colOffset = sheetSnapshot.columnMap.grades[key] - sheetSnapshot.columnMap.grades[anchorKey]`
     * `targetCol = colIndexToLetter(anchorColIdx + colOffset)`
     * `targetRow = anchorRow + rowIndex`
4. ***Smart Skip* & 5 Pengaman Wajib Opsi B:**
   * **Smart Skip:** antrean *only-write* hanya memuat sel berstatus **`FILLED_VALID`**, **`FILLED_ZERO_ALL_THREE`**, dan **`FILLED_ZERO_PARTIAL`**. Sel `0` (absen), `> 0` (konflik/duplikat), baris `Tidak Aktif`, `statusMismatch`, `npmMismatch`, dan `HELD_MISSING_HEADER` selalu dilewati.
   * **Selector DOM Terkonfirmasi (Technical Spike #2 — main/top frame `.XLSX` Google Sheets):**
     * Name Box: `input#t-name-box` (class `jfk-textinput waffle-name-box`).
     * Formula Bar: `div.cell-input[role="textbox"]:not(#waffle-rich-text-editor)` dengan syarat `offsetParent !== null`.
     * **Dilarang** memakai selector `.cell-input` polos karena akan bertabrakan dengan overlay editor `div#waffle-rich-text-editor`.
   * **Normalisasi isi Formula Bar:** `.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()`. Gunakan pengecekan ketat `val !== ''` agar angka `"0"` terdeteksi sebagai **tidak kosong**.
   * **Pengaman #1 — Verifikasi Baca-Balik `#t-name-box`:** isi nilai `#t-name-box` → kirim `Enter` → tunggu ~80 ms → baca ulang `#t-name-box`. Retry hingga 3 kali bila belum cocok; jika tetap gagal, **Stop otomatis**.
   * **Pengaman #2 — Cek Formula Bar Sebelum Mengetik:** sebelum memanggil `Input.insertText`, baca Formula Bar. Jika tidak kosong (`val !== ''`), **jangan ketik**; lewati sel dan catat log runtime `SKIPPED_NON_EMPTY_LIVE`.
   * **Pengaman #3 — Jeda Adaptif & Urutan Ketik Aman:** default `300 ms` (dapat diatur pengguna pada rentang `150–1000 ms`). Kirim angka lewat `Input.insertText`, komit dengan `Enter`, lalu tunggu `delayMs` sebelum melompat ke sel berikutnya.
   * **Pengaman #4 — Guard Fokus & Kontrol:** sediakan tombol **`Jeda`**, **`Lanjutkan`**, dan **`Stop`**. Dengarkan `chrome.debugger.onDetach` (mis. banner kuning ditutup `Cancel`) serta perubahan visibilitas tab (`document.visibilityState === 'hidden'` via `Runtime.evaluate` / pengecekan di loop) untuk menjeda otomatis dengan pesan jelas.
   * **Pengaman #5 — Checkpoint `Resume` & Log per Sel:** simpan `lastCompletedIndex` + ringkasan log (`J10 <- 100`, `M10 <- 80`, `K14 <- 0`, `M12 dilewati (live non-empty)`) agar jika terjeda, pengguna dapat menekan **`Lanjutkan`** tanpa mengulang dari awal.
   * **Ketahanan Perubahan UI:** jika salah satu selector (`#t-name-box` atau Formula Bar) tidak ditemukan, hentikan proses tanpa mengetik dan tampilkan saran untuk memakai **Opsi A (`Copy TSV`)**.
5. **Checklist Minggu untuk Opsi B:**
   * Tampilkan checkbox untuk setiap minggu aktif (mis. `M3`, `M4`) beserta jumlah sel yang akan ditulis dan estimasi durasi (`jumlahSel * delayMs`).
   * Tombol **`Mulai Auto-Fill`** nonaktif jika tidak ada minggu dicentang, `anchorCell` kosong/tidak valid, atau kolom `anchorKey` tidak ada pada `sheetSnapshot.columnMap.grades`.
6. **Sinkronisasi Hint `Salin M{w}` (Opsi A):**
   * Ketika pengguna menekan **`Salin M{w}`**, otomatis aktifkan tab pratinjau **`M{w}`** dan perbarui teks hint target menjadi `"Klik sel LP{w} baris mahasiswa pertama (bukan header), lalu tekan Ctrl+Shift+V."`.
7. **Tombol `Salin Pesan Peringatan` (Versi Koordinasi / WA):**
   * Tambahkan fungsi `formatWarningMessage(writePlan)` pada `src/core/reportFormatter.js` dan tombol **`Salin Pesan Peringatan`** di samping **`Salin Laporan Alert`**.
   * Format ringkas, sopan, dan siap kirim (berisi daftar NPM, nama, minggu, komponen, dan penanda `[Pindah jadwal]` bila ada) untuk dua kelompok utama:
     * Praktikan tercatat tidak masuk (`0`), tetapi tetap mengerjakan pretest/activity/postest.
     * Praktikan hadir dengan komponen tidak lengkap (`3/3 kosong` dan `1–2 kosong`).
   * Jangan campur teks internal teknis (`statusMismatch`, `duplicateHeaders`) ke dalam pesan koordinasi mahasiswa.
8. **Persistensi Sesi Lokal (`chrome.storage.local`):**
   * Simpan otomatis (dengan *debounce* ringan) state kerja: `csvFileName`, `csvRawText`, `sheetHtml`, `sheetPlain`, `anchorCell`, `anchorKey`, `selectedWeeks`, `delayMs`, dan `autoFillCheckpoint`.
   * Pulihkan otomatis saat Side Panel dibuka kembali, tangani error kuota secara aman, dan hapus bersih seluruh key sesi saat pengguna menekan tombol **`Reset`**.
   * Tambahkan catatan satu baris di dekat tombol `Reset`: *"Data tersimpan sementara secara lokal — klik Reset jika memakai perangkat bersama."*
9. **Finalisasi `NOTICE` & Rapian Minor:**
   * File `NOTICE` ditambahkan di root repositori (serta penyeragaman nama file `docs/PRD.md` dan `docs/SDD.md`).
   * Perluas regex pemetaan `src/core/csvParser.js` (dan selaraskan di `docs/SDD.md`) agar mendukung pemisah spasi, `_`, atau `-` sebelum nomor minggu:
     * `LP`: `/\bpre[\s_-]*test[\s_-]*m(\d+)/i`
     * `AP`: `/\bactivity[\s_-]*m(\d+)/i`
     * `LA`: `/\bpos\s*t?[\s_-]*t?est[\s_-]*m(\d+)/i`

---

## 3. State Machine & Pesan Antar Komponen (`CdpAutoFillAdapter`)

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Attached: Mulai Auto-Fill
    Attached --> VerifyingCell: Validasi selector & tab visible
    VerifyingCell --> CheckingFormulaBar: Name Box == targetCell
    VerifyingCell --> Paused: Retry 3x gagal / Tab hidden
    CheckingFormulaBar --> Writing: Formula Bar kosong ('')
    CheckingFormulaBar --> NextCell: Non-empty (SKIPPED_NON_EMPTY_LIVE)
    Writing --> NextCell: InsertText + Enter + Delay
    NextCell --> VerifyingCell: Masih ada antrean
    NextCell --> Done: Antrean habis
    VerifyingCell --> Paused: Tombol Jeda
    CheckingFormulaBar --> Paused: Tombol Jeda
    Writing --> Paused: Tombol Jeda
    Paused --> Attached: Tombol Lanjutkan (Resume)
    Paused --> Aborted: Tombol Stop / Reset
    Attached --> Aborted: Debugger Attach Gagal / onDetach
    VerifyingCell --> Aborted: Selector hilang / onDetach
    Done --> [*]: Detach debugger
    Aborted --> [*]: Detach debugger
```

### Kontrak Pesan (`Side Panel` ↔ `src/background.js`)
* `IAF_READ_ACTIVE_CELL` → attach singkat, baca `#t-name-box`, detach → `{ ok, cell, error? }`.
* `IAF_AUTOFILL_START` (`{ queue, delayMs, startIndex }`) → mulai sesi CDP di service worker.
* `IAF_AUTOFILL_PAUSE` / `IAF_AUTOFILL_RESUME` / `IAF_AUTOFILL_STOP` → kontrol state aktif.
* Event progress ke Side Panel: `IAF_AUTOFILL_PROGRESS` (`{ state, index, total, currentCell, logEntry, error?, reason? }`).

---

## 4. Penanganan Error & Edge Cases

* **DevTools (`F12`) masih terbuka pada tab spreadsheet:** `chrome.debugger.attach` akan ditolak Chrome → tampilkan pesan `"Tutup DevTools (F12) pada tab spreadsheet terlebih dahulu sebelum menjalankan Auto-Fill."`
* **Tab aktif bukan halaman web valid (mis. `chrome://` / `edge://`):** tangkap penolakan `attach` dan arahkan pengguna untuk fokus ke tab web spreadsheet.
* **Banner kuning *"started debugging this browser"* ditutup (`Cancel`):** tangani `chrome.debugger.onDetach`, simpan `lastCompletedIndex`, ubah state ke `Paused` / `Aborted` dengan opsi `Lanjutkan` atau `Fallback Copy TSV`.
* **Pengguna berpindah tab / meminimalkan jendela:** hentikan sebelum mengetik sel berikutnya (`Paused`), jangan mengetik ke tab yang sedang tidak terlihat.
* **Uji Pra-Rilis Wajib (Manual di file *Salinan* `2DB01`):** pastikan sebelum mengaktifkan penulisan penuh, uji Formula Bar pada **1 sel kosong** dan **1 sel berisi `0`** benar-benar membedakan `""` vs `"0"` (`SKIPPED_NON_EMPTY_LIVE`), karena pada Technical Spike #2 baru sel berisi `"100"` yang diuji.

---

## 5. Kriteria Lulus (`v1.1.0`)

- [ ] `icons/icon16.png`–`icon128.png` tampil di toolbar Chrome, `chrome://extensions`, judul tab Side Panel, dan header dalam Side Panel; versi tertulis `1.1.0`.
- [ ] Seluruh unit test lama dan baru (`cellCoords`, `formatWarningMessage`, regex `Post_Test`/`Postest - M3`, `buildAutoFillQueue` *smart skip*, dan `parseFormulaBarValue`) lulus (`npm test` 0 fail).
- [ ] Tombol **`Ambil dari Sel Aktif`** membaca `J10` secara akurat lalu *detach* tanpa meninggalkan banner debugging.
- [ ] Opsi B mengisi **`M3`** (`39` sel di *Salinan* `2DB01`) dan **`M4`** (`42` sel) dengan tepat, melewati baris merah, sel `0`, dan sel `>0`, serta memicu `SKIPPED_NON_EMPTY_LIVE` saat 1 sel sengaja diisi manual setelah snapshot.
- [ ] Kontrol `Jeda` → `Lanjutkan` (`Resume`) dan penutupan banner kuning *debugger* tidak menggandakan atau melewati sel.
- [ ] Klik **`Salin M3`** otomatis memindahkan tab pratinjau ke `M3` dan memperbarui hint `LP3`; **`Salin Pesan Peringatan`** menghasilkan pesan rapi.
- [ ] Menutup lalu membuka kembali Side Panel memulihkan sesi; menekan **`Reset`** menghapus bersih `chrome.storage.local`.
- [ ] `chrome://extensions/?errors` bebas error dan tidak ada data mahasiswa asli masuk ke repositori Git.