# Checklist Pengujian Manual — IAutoFill (`IAF`) v1.1.0

| Atribut | Detail |
| :--- | :--- |
| **Versi** | `v1.1.0` |
| **Tanggal Pembuatan** | 1 Januari 2027 |
| **Status Umum** | Jalur utama Opsi A & Opsi B sudah teruji; pengujian *edge case* Opsi B dijadwalkan menyusul |
| **Referensi** | [`docs/RFC-v1.1.0.md`](RFC-v1.1.0.md) · [`docs/SDD.md`](SDD.md) |

> **Aturan Privasi Uji:** Gunakan **file salinan spreadsheet** (bukan file produksi) dan data sintetis/dummy. Jika nanti mencatat hasil atau melampirkan tangkapan layar ke GitHub Issues / Pull Request, jangan sertakan NPM, nama mahasiswa, file `.csv`/`.xlsx`/`.ods` asli, maupun URL spreadsheet produksi.

---

## A. Sudah Terverifikasi

- [x] **Branding & Versi `1.1.0`:** Ikon PNG MV3 (`icons/icon16.png`–`icon128.png`) tampil di toolbar Chrome, `chrome://extensions`, bar judul Side Panel, dan header dalam Side Panel (`28×28` rounded).
- [x] **Pengujian Otomatis (`npm test`):** `15 pass, 0 fail (exit code 0)` + `node --check` bersih untuk `background.js`, `cdpAutoFillAdapter.js`, `cellCoords.js`, dan `sidepanel.js`.
- [x] **Jalur Utama Opsi B (CDP) pada Salinan `.XLSX`:**
  - Pengisian minggu pertama (`M3`): `39 / 39` sel terisi berurutan dan lolos *post-write read-back*.
  - Pengisian minggu kedua (`M4`): `42 / 42` sel terisi berurutan dan berakhir di sel target terakhir.
  - `Smart Skip`: `27` sel dilewati (baris `Tidak Aktif` merah dan sel `0` absen tidak tertimpa); total `108` sel cocok tanpa selisih terhadap CSV uji.
  - Warna latar baris merah/pink dan border tabel tetap utuh.

---

## B. Pengujian Manual Lanjutan (Belum Dikerjakan)

### 1. Pengaman Opsi B (`CDP / chrome.debugger`)

- [ ] **TC-01 — `SKIPPED_NON_EMPTY_LIVE` (Prioritas Tinggi)**
  - **Tujuan:** Memastikan Opsi B tidak menimpa sel yang terlanjur terisi *setelah* snapshot ditempel, baik angka `> 0` maupun `0`.
  - **Langkah:**
    1. Kosongkan 2 sel pertama minggu uji (mis. `J10` dan `K10`) di file salinan spreadsheet.
    2. Lakukan `Ctrl+C` tabel dan `Ctrl+V` snapshot baru ke Side Panel.
    3. *Tanpa* menempel ulang snapshot, ketik manual **`55`** di sel pertama (`J10`) dan **`0`** di sel kedua (`K10`).
    4. Jalankan **Auto-Fill Opsi B** sebentar lalu tekan **`Stop`**.
  - **Hasil Diharapkan:** `J10` tetap `55`, `K10` tetap `0`, dan log mencatat **`SKIPPED_NON_EMPTY_LIVE`** pada kedua sel tersebut (tidak tertimpa menjadi nilai CSV).

- [ ] **TC-02 — Tombol `Ambil dari Sel Aktif` & Pelepasan Banner Debugging**
  - **Langkah:**
    1. Pastikan DevTools (`F12`) tertutup di tab spreadsheet.
    2. Klik satu sel target (mis. `J10`), lalu tekan **`Ambil dari Sel Aktif`** di Side Panel.
    3. Setelah pengisian penuh `M4` selesai, tunggu 2–3 detik tanpa menekan `Cancel`.
  - **Hasil Diharapkan:** Kotak `Anchor Cell` terisi tepat (`J10`), banner kuning *"started debugging this browser"* otomatis hilang setelah pembacaan maupun ~1–2 detik setelah proses `Selesai`. *(Jika banner masih terus menempel di status `Selesai`, catat untuk pengecekan `detachDebuggerSafe`.)*

- [ ] **TC-03 — Kontrol `Jeda` → `Lanjutkan` (`Resume`)**
  - **Langkah:** Jalankan Auto-Fill 1 minggu penuh → klik **`Jeda`** di tengah proses → tunggu 2 detik → klik **`Lanjutkan`**.
  - **Hasil Diharapkan:** Penulisan berhenti saat `Jeda`, lalu lanjut tepat dari sel berikutnya (`lastCompletedIndex + 1`) tanpa mengetik ganda atau melompati sel.

- [ ] **TC-04 — Guard `onDetach` (`Cancel` Banner Kuning)**
  - **Langkah:** Saat Auto-Fill berjalan, klik tombol **`Cancel`** pada banner kuning Chrome.
  - **Hasil Diharapkan:** Proses langsung berhenti/menjeda aman dengan progres tersimpan, tanpa error crash, serta menyediakan opsi **`Lanjutkan`** atau *fallback* **Opsi A (`Copy TSV`)**.

- [ ] **TC-05 — Guard `visibilityState` (Pindah Tab / Minimize)**
  - **Langkah:** Saat Auto-Fill berjalan, pindah ke tab browser lain selama beberapa detik lalu kembali ke tab spreadsheet.
  - **Hasil Diharapkan:** Ekstensi otomatis menjeda sebelum menulis sel berikutnya dan tidak mengetik ke tab yang baru dibuka.

- [ ] **TC-06 — Guard DevTools (`F12`) Terbuka**
  - **Langkah:** Buka `F12` di tab spreadsheet, lalu tekan **`Ambil dari Sel Aktif`** atau **`Mulai Auto-Fill`**.
  - **Hasil Diharapkan:** Muncul pesan error ramah yang mengarahkan pengguna untuk menutup DevTools (`F12`) terlebih dahulu.

### 2. Fitur UX, Regresi & Kebersihan Runtime

- [ ] **TC-07 — Sinkronisasi Klik `Salin M{w}` (Opsi A)**
  - **Langkah:** Pindahkan tab pratinjau ke minggu kedua (`M4`), lalu klik tombol **`Salin M3 (LP3–LA3)`**.
  - **Hasil Diharapkan:** Tab pratinjau otomatis berpindah ke `M3` dan teks hint target berubah menunjuk sel `LP3` baris mahasiswa pertama.

- [ ] **TC-08 — Tombol `Salin Pesan Peringatan` (Format WA)**
  - **Langkah:** Klik **`Salin Pesan Peringatan`**, lalu tempel hasilnya ke Notepad.
  - **Hasil Diharapkan:** Bahasa sopan & rapi, memuat daftar absen (`0`) ada nilai dan komponen tidak lengkap (`3/3` / `1–2`), menyertakan penanda `[Pindah jadwal]` bila ada, serta tidak mencampurkan alert teknis (`statusMismatch`, `duplicateHeaders`).

- [ ] **TC-09 — Persistensi Sesi `chrome.storage.local` & Tombol `Reset`**
  - **Langkah:** Saat CSV dan snapshot terisi, tutup Side Panel (`×`) lalu buka lagi. Setelah itu klik **`Reset`**, tutup, dan buka kembali Side Panel.
  - **Hasil Diharapkan:** Sesi pulih otomatis pada pembukaan pertama, dan bersih kembali seperti awal sesudah menekan `Reset`.

- [ ] **TC-10 — Cek `chrome://extensions/?errors` & Perataan Kosmetik Sel**
  - **Langkah:** Buka `chrome://extensions/?errors` untuk kartu **IAutoFill (IAF) 1.1.0**; periksa juga satu sel di `LA3` (mis. `L10`) yang sebelumnya tampak rata kanan pada file salinan `.XLSX`.
  - **Hasil Diharapkan:** Tidak ada error runtime di log ekstensi; isi sel `L10` berupa angka bersih tanpa spasi tambahan (murni perbedaan *alignment* bawaan sel).

- [ ] **TC-11 — Uji Cepat Regresi Opsi A (`Copy TSV`)**
  - **Langkah:** Kosongkan 1 minggu di file salinan, klik `Salin M{w}`, klik sel `LP{w}` baris mahasiswa pertama, lalu tekan `Ctrl+Shift+V`.
  - **Hasil Diharapkan:** Nilai tetap sejajar per NPM dan format warna/border tetap utuh.

### 3. Skenario Negatif Tambahan *(Opsional tetapi Disarankan)*

- [ ] **TC-12 — Konflik & Duplikat `> 0`:** Isi manual 1 sel dengan angka berbeda dan 1 sel dengan angka sama → keduanya tidak berubah dan masuk tab `>0 Konflik/Dup`.
- [ ] **TC-13 — `MISSING_HEADER` & Blok `< 27` Kolom:** Uji CSV uji yang menghilangkan 1 komponen minggu (kolom tertahan, bukan `0` massal) dan tempel blok `A10:O27` (banner peringatan kolom `AA` muncul).

---

## C. Log Hasil Pengujian *(Isi Nanti Saat Sudah Diuji)*

| Kode Uji | Tanggal | Versi Chrome | Status (`Pass`/`Fail`) | Catatan Singkat |
| :--- | :--- | :--- | :---: | :--- |
| TC-01 | — | — | ⏳ | |
| TC-02 | — | — | ⏳ | |
| TC-03 | — | — | ⏳ | |
| TC-04 | — | — | ⏳ | |
| TC-05 | — | — | ⏳ | |
| TC-06 | — | — | ⏳ | |
| TC-07 | — | — | ⏳ | |
| TC-08 | — | — | ⏳ | |
| TC-09 | — | — | ⏳ | |
| TC-10 | — | — | ⏳ | |
| TC-11 | — | — | ⏳ | |
| TC-12 | — | — | ⏳ | *(Opsional)* |
| TC-13 | — | — | ⏳ | *(Opsional)* |

---

## D. Catatan Troubleshooting Opsi B

* **Selector aktif (terkonfirmasi di `.XLSX` Google Sheets):** `input#t-name-box` untuk Name Box dan **`#t-formula-bar-input .cell-input`** untuk Formula Bar (tidak mengunci atribut `role`, karena Google Sheets dapat menukar `role="textbox"` ↔ `role="combobox"` setelah sel diedit).
* **Jika muncul `WRITE_VERIFY_FAILED` atau error selector hilang:** Hentikan Opsi B, pastikan `F12` tertutup serta tab spreadsheet sudah termuat penuh; bila masih gagal akibat perubahan UI internal Google Sheets, gunakan **Opsi A (`Copy TSV`)** sebagai jalur aman.