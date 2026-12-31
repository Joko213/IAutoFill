# PRD — IAutoFill (`IAF`) v1.0.0

| Atribut | Detail |
| :--- | :--- |
| **Nama Produk** | IAutoFill (`IAF`) |
| **Jenis** | Chrome / Chromium Extension (Manifest V3, Side Panel, Zero Build Step) |
| **Versi Target** | `v1.0.0` (MVP: Core Engine + Output Opsi A `Copy TSV`) |
| **Author** | Muhammad Ahza |
| **Lisensi** | Apache License 2.0 |

---

## 1. Latar Belakang & Masalah

Ketua asisten praktikum di lingkungan Laboratorium Sistem Informasi (seperti alur praktikum berbasis iLab) harus memindahkan nilai praktikan (`Pretest`, `Activity`, `Postest`) dari file ekspor ke web spreadsheet bersama yang wajib diedit langsung di tautan aslinya (sering kali masih berstatus `.XLSX` / Office Editing mode tanpa boleh diekspor atau dikonversi).

Proses input manual bolak-balik tab memakan waktu sekitar 20–30 menit per sesi dan rawan salah baris, salah kolom, salah ketik, atau terlewatnya pengecekan kasus khusus (seperti praktikan absen tetapi tetap mengerjakan kuis, atau praktikan tidak aktif yang tiba-tiba memiliki nilai).

**Tujuan Produk:** Membangun ekstensi browser lokal untuk memvalidasi dan menyiapkan nilai praktikum secara otomatis berdasarkan `NPM`, menghasilkan laporan peringatan yang terstruktur, serta mempercepat pengisian ke web spreadsheet tanpa merusak format warna atau data yang sudah ada.

> *Catatan:* IAutoFill adalah proyek independen pribadi dan bukan perangkat lunak resmi milik institusi/kampus mana pun.

---

## 2. Pengguna Target & Alur Kerja (`v1.0.0`)

**Pengguna utama:** Ketua asisten / asisten praktikum yang mengelola rekap nilai mingguan di web spreadsheet.

**Alur pengguna:**
1. Buka tab web spreadsheet kelas target (`.XLSX` Office Editing maupun native Google Sheets) dan buka **Side Panel IAutoFill**.
2. Unggah file **`Plain text file` (CSV)** hasil ekspor nilai dari iLab (misalnya pertemuan `M3`, `M4`, dst.).
3. Blok area tabel pada web spreadsheet (disarankan menyertakan baris header `NPM`–`keterangan`, mis. `A9:AA{akhir}`), tekan **`Ctrl+C`**, lalu tempel (**`Ctrl+V`**) ke area input snapshot di Side Panel.
4. Ekstensi mencocokkan data berdasarkan **`NPM`**, mengecek warna & teks status baris, menjalankan seluruh aturan validasi, lalu menampilkan **Ringkasan, Tabel Pratinjau, dan Tab Alert**.
5. Klik **`Salin M{n}`** pada pertemuan yang diinginkan → klik sel target pertama minggu tersebut di spreadsheet (mis. sel `LP3` baris mahasiswa pertama) → tekan **`Ctrl+Shift+V`** (*Paste values only*).
6. Bila diperlukan, klik **`Salin Laporan Alert`** untuk menyimpan atau meneruskan daftar anomali.

---

## 3. Cakupan Fitur (`v1.0.0`)

* **F1 — Parser CSV iLab:** Membaca file CSV UTF-8 (delimiter koma, mendukung kutip ganda RFC 4180 dan normalisasi angka desimal seperti `75.00` → `75`), memetakan kolom otomatis ke `LP{n}`, `AP{n}`, `LA{n}`, serta mendeteksi header ganda bila ada.
* **F2 — Parser Snapshot Clipboard Web Spreadsheet:** Membaca `text/html` (dan fallback `text/plain`) hasil `Ctrl+C` untuk mengekstrak `NPM`, nama, isi sel nilai, teks kolom `keterangan`, serta warna latar baris (`background-color`).
* **F3 — Mesin Aturan Penilaian & Deteksi Anomali:** Menerapkan seluruh matriks keputusan pada Bagian 4 secara lokal.
* **F4 — Output TSV Aman (Opsi A):** Menghasilkan blok nilai TSV per minggu yang mempertahankan nilai terlindungi (`0`, `> 0`, baris `Tidak Aktif`, baris tertahan) agar tidak terhapus saat `Ctrl+Shift+V`.
* **F5 — Panel Laporan & Filter Alert:** Mengelompokkan temuan berdasarkan kategori alert dan menyediakan tombol salin laporan ringkas.

### Di Luar Cakupan (`Out of Scope` `v1.0.0`)
* Pengisian otomatis sel per sel via `chrome.debugger` / CDP (**Opsi B**) — ditunda ke **`v1.1.0`** (`docs/RFC-v1.1.0.md`).
* Pengisian kolom **`UJIAN`** — tetap diisi manual oleh ketua praktikum.
* Dukungan upload `.xlsx` / `.ods` langsung di Side Panel (CSV sudah setara nilainya dan bebas pustaka eksternal).
* Penyimpanan atau pengiriman data mahasiswa ke server eksternal / cloud.
* Penggabungan dengan halaman atau logika situs web iLab untuk mengecek integritas duplikat item di web (pengecekan centang di iLab tetap menjadi tanggung jawab pengguna).

---

## 4. Matriks Aturan Penilaian & Alert (Final)

Pencocokan baris **wajib menggunakan `NPM`** (`Username` pada CSV ↔ `NPM` pada spreadsheet). Nama tidak pernah dipakai sebagai kunci pencocokan karena berpotensi duplikat, kosong, atau terpotong.

* **Pengenalan status baris:**
  * **`Tidak Aktif` (Valid):** Warna latar merah **DAN** kolom `keterangan` mengandung `"Tidak Aktif"` (*case-insensitive*).
  * **`Tidak Aktif` (Tidak Sinkron):** Hanya salah satu yang terpenuhi (warna merah tanpa teks `"Tidak Aktif"`, atau teks `"Tidak Aktif"` tanpa warna merah).
  * **`Pindah jadwal`:** Warna latar merah muda 3 (`#f4cccc`) dan/atau kolom `keterangan` mengandung `"Pindah jadwal"` (*case-insensitive*). **Aturan nilai sama persis dengan praktikan biasa**; penanda `[Pindah jadwal]` hanya ditampilkan sebagai info di pratinjau/laporan.
* **Kolom `UJIAN`:** Selalu diabaikan oleh sistem (input manual).

| Kondisi Baris & Sel di Spreadsheet | Kondisi Nilai di CSV iLab | Aksi Sistem (TSV) | Status / Kategori |
| :--- | :--- | :--- | :--- |
| **Normal / Pindah jadwal**, sel **kosong** | Angka valid | **Isi nilai asli** | `"Praktikkan masuk sesuai dengan absensi praktikum"` |
| **Normal / Pindah jadwal**, sel **kosong** | `'-'` atau kosong **(3/3 komponen pada minggu tersebut)** | **Isi `0`** | **`ALERT KHUSUS`** (`3/3 Komponen Kosong`): cek ulang apakah benar hadir atau terlewat absen |
| **Normal / Pindah jadwal**, sel **kosong** | `'-'` atau kosong **(1–2 komponen pada minggu tersebut)** | **Isi `0`** | **`PERINGATAN`** (`1–2 Komponen Kosong`): masuk tetapi komponen tidak lengkap |
| **Normal / Pindah jadwal**, sel **`0`** | `'-'` atau kosong | **Biarkan `0`** | `"Praktikkan tidak masuk sesuai dengan absensi praktikum"` |
| **Normal / Pindah jadwal**, sel **`0`** | Angka valid | **Biarkan `0`** | **`ALERT ABSEN`**: tidak masuk (`0`), tetapi mengerjakan di iLab (tampilkan NPM, nama, minggu, komponen, nilai) |
| **Normal / Pindah jadwal**, sel **`> 0`** | Angka valid **(berbeda)** atau `'-'`/kosong | **Biarkan nilai lama** | **`ALERT KONFLIK`**: nilai sudah terisi dan berbeda dari CSV (jangan ditimpa) |
| **Normal / Pindah jadwal**, sel **`> 0`** | Angka valid **(sama)** | **Biarkan nilai lama** | **`ALERT DUPLIKAT`**: nilai sudah terisi identik (kemungkinan minggu lama ikut tercentang) |
| **Merah + `"Tidak Aktif"`** | Angka valid | **Biarkan kosong / nilai snapshot** | **`ALERT KRITIS`**: mahasiswa tidak aktif memiliki nilai di iLab |
| **Merah + `"Tidak Aktif"`** | `'-'` atau kosong | **Biarkan kosong** | Dilewati (konsisten tidak aktif) |
| **Hanya Merah** *atau* **Hanya `"Tidak Aktif"`** | Apa pun | **Tahan / pertahankan snapshot** | **`ALERT STATUS`**: warna merah dan teks keterangan tidak sinkron |
| **NPM tidak cocok dua arah** *(hanya di CSV / hanya di Sheet)* | Ada / tidak ada | **Jangan diubah** | **`ALERT NPM`**: NPM tidak terdaftar pada pasangan data |
| **Header CSV duplikat** *(>1 kolom terpetakan ke target sama)* | Ada | **Tahan kolom terkait** | **`ALERT HEADER`**: terdeteksi kolom kuis ganda di CSV |

---

## 5. Kebutuhan Non-Fungsional (NFR)

1. **Privasi & Keamanan Lokal:** 100% pemrosesan berjalan di browser pengguna tanpa backend, telemetri, atau pengiriman data ke pihak ketiga. `manifest.json` `v1.0.0` menerapkan *principle of least privilege* (tanpa izin `"debugger"`).
2. **Keamanan Data Target:** Sel yang sudah berisi `0`, angka `> 0`, baris `Tidak Aktif`, maupun baris `ALERT STATUS` tidak pernah ditimpa atau dikosongkan secara tidak sengaja saat melakukan `Ctrl+Shift+V`.
3. **Ringan & Mudah Dipelihara:** *Zero build step* (Vanilla JS ESM/klasik), tanpa dependensi eksternal runtime, dan antarmuka Side Panel responsif pada lebar panel standar Chrome (~360–420px).
4. **Keterujian:** Logika inti di `src/core/` bersifat murni (*pure JS* tanpa ketergantungan API `chrome.*`) sehingga dapat diuji memakai `node --test` dengan data dummy.

---

## 6. Kriteria Lulus (`v1.0.0` Checklist)

- [ ] Seluruh skenario pada tabel Bagian 4 lulus uji unit (`node --test`) menggunakan dataset dummy sintetis (bukan data mahasiswa asli).
- [ ] Deteksi warna merah (`#ff0000` / variasi merah pekat) dan merah muda 3 (`#f4cccc` / variasi pastel pink) bekerja akurat dari `Ctrl+C` tab web `.XLSX` Google Sheets.
- [ ] Pengelompokan alert memisahkan dengan jelas `3/3 Kosong` vs. `1–2 Kosong`, `Absen Ada Nilai`, `Konflik/Duplikat > 0`, `Tidak Aktif Ada Nilai`, `Status Tidak Sinkron`, dan `NPM Tidak Cocok`.
- [ ] Pesan status persis sesuai spesifikasi: `"Praktikkan masuk sesuai dengan absensi praktikum"` dan `"Praktikkan tidak masuk sesuai dengan absensi praktikum"`.
- [ ] `Salin M{n}` + `Ctrl+Shift+V` pada data uji mempertahankan nilai `0`, nilai `> 0`, baris merah, dan warna latar sel secara utuh.
- [ ] Kolom `UJIAN` tidak pernah masuk output TSV atau memicu perubahan.
- [ ] Tidak ada error di `chrome://extensions/?errors` dan repositori publik bersih dari data mahasiswa asli.