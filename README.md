<div align="center">

<img src="docs/assets/banner.jpg" alt="IAutoFill (IAF) Logo Banner" width="760" />

<h1>IAutoFill (IAF)</h1>

<p>
  <a href="https://github.com/Joko213"><img src="https://img.shields.io/badge/BUILT_BY-MUHAMMAD_AHZA-1D4ED8?style=for-the-badge&logo=github&logoColor=white&labelColor=24292F" alt="Built by Muhammad Ahza" /></a>
  <a href="https://github.com/Joko213/IAutoFill/releases/tag/v1.1.0"><img src="https://img.shields.io/badge/RELEASE-V1.1.0-16A34A?style=for-the-badge&labelColor=24292F" alt="Release v1.1.0" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/LICENSE-APACHE--2.0-EA580C?style=for-the-badge&labelColor=24292F" alt="License Apache 2.0" /></a>
  <a href="#arsitektur-sistem"><img src="https://img.shields.io/badge/PRIVACY-100%25_LOCAL-6D28D9?style=for-the-badge&labelColor=24292F" alt="100% Local" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/Chrome-MV3-4285F4?style=flat&logo=googlechrome&logoColor=white&labelColor=2B2B2B" alt="Chrome MV3" />
  <img src="https://img.shields.io/badge/JavaScript-ES_Modules-F7DF1E?style=flat&logo=javascript&logoColor=black&labelColor=2B2B2B" alt="JavaScript ES Modules" />
  <img src="https://img.shields.io/badge/UI-Side_Panel_(HTML·CSS)-EA580C?style=flat&labelColor=2B2B2B" alt="Side Panel UI" />
  <img src="https://img.shields.io/badge/Output-Copy_TSV_+_CDP-0EA5E9?style=flat&labelColor=2B2B2B" alt="Copy TSV and CDP" />
  <img src="https://img.shields.io/badge/Build-Zero_Build_Step-16A34A?style=flat&labelColor=2B2B2B" alt="Zero Build Step" />
  <img src="https://img.shields.io/badge/Tests-node_--test-339933?style=flat&logo=nodedotjs&logoColor=white&labelColor=2B2B2B" alt="node --test" />
</p>

<p>
  <strong>IAutoFill (<code>IAF</code>)</strong> adalah ekstensi browser <strong>Chrome / Chromium (Manifest V3)</strong> berbasis <em>Side Panel</em> untuk memvalidasi dan mengisi nilai praktikum (<code>Pretest</code>, <code>Activity</code>, <code>Postest</code>) dari file CSV ekspor iLab ke web spreadsheet (mode <code>.XLSX</code> Office Editing maupun native Google Sheets) secara lokal melalui <strong>Copy TSV aman</strong> maupun <strong>Auto-Fill CDP (<code>chrome.debugger</code>)</strong>.
</p>

<p>
  <em><strong>Disclaimer:</strong> Proyek ini merupakan alat bantu independen pribadi dan <strong>bukan</strong> perangkat lunak resmi milik institusi atau kampus mana pun. Seluruh pemrosesan data nilai berjalan secara lokal di browser pengguna tanpa backend, analitik, maupun pengiriman data ke server eksternal.</em>
</p>

<p>
  <a href="#deskripsi">Deskripsi</a> ·
  <a href="#mengapa-dibuat">Mengapa Dibuat</a> ·
  <a href="#fitur-utama">Fitur Utama</a> ·
  <a href="#arsitektur-sistem">Arsitektur Sistem</a> ·
  <a href="#panduan-instalasi">Panduan Instalasi</a> ·
  <a href="#catatan-penting-opsi-b-cdp">Catatan Opsi B</a> ·
  <a href="#struktur-direktori">Struktur Direktori</a> ·
  <a href="#dokumentasi-dan-pengujian">Dokumentasi &amp; Pengujian</a> ·
  <a href="#lisensi-dan-kredit">Lisensi dan Kredit</a> ·
  <a href="#penulis">Penulis</a>
</p>

</div>

---

## Deskripsi

**IAutoFill (`IAF`)** menjembatani file ekspor nilai berbentuk **CSV (`Plain text file`, pemisah koma UTF-8)** dari sistem praktikum berbasis iLab ke tabel rekap nilai web spreadsheet yang harus diedit langsung pada tautan aslinya—termasuk file yang tetap berstatus **`.XLSX` (Office Editing mode)** tanpa izin ekspor atau konversi ke native Google Sheets.

Alih-alih sekadar menyalin angka secara buta, ekstensi ini mencocokkan baris ketat berdasarkan **`NPM`**, mendeteksi status baris dari **warna latar (`background-color`)** sekaligus **kolom `keterangan`**, melindungi nilai `0` dan `> 0` yang sudah tersimpan, lalu merangkum seluruh anomali ke dalam panel laporan alert terstruktur.

---

## Mengapa Dibuat

1. **Input manual lambat & melelahkan:** Memindahkan puluhan hingga ratusan sel nilai sambil bolak-balik tab biasanya memakan waktu sekitar **20–30 menit** per sesi dan rentan salah baris, salah kolom, atau salah ketik.
2. **Kendala `.XLSX` di Google Sheets:** Ketika file rekap bersama wajib tetap berformat `.XLSX`, **Google Apps Script** dan **Google Sheets API v4** umumnya tidak tersedia. Pendekatan berbasis *Side Panel* Chrome menyelesaikan masalah ini langsung di sisi pengguna tanpa melanggar aturan file bersama.
3. **Banyak *edge case* absensi yang sering terlewat:** Di lapangan kerap muncul kondisi khusus—praktikan tercatat tidak masuk (`0`) tetapi tetap mengerjakan kuis, praktikan hadir namun melewatkan 1–2 atau seluruh 3 komponen, praktikan tidak aktif (`Tidak Aktif`) yang tiba-tiba memiliki nilai, hingga nilai lama yang berpotensi tertimpa jika minggu sebelumnya ikut tercentang.

---

## Fitur Utama

### Core Engine & Validasi Penilaian (`v1.0.0`+)
- **Parser CSV iLab (`RFC 4180`):** Mengurai file UTF-8 berpemisah koma, membersihkan BOM, menormalisasi angka desimal (`75.00` → `75`), dan memetakan header secara *case-insensitive* ke `LP{n}` (`Pretest`), `AP{n}` (`Activity`), serta `LA{n}` (`Postest`), termasuk variasi `Postest`, `PostTest`, `Post-Test`, `Post_Test`, dan `Pos Test`.
- **Pengaman Header CSV:** Mendeteksi kolom kuis **ganda (`duplicateHeaders`)** dan komponen minggu yang **hilang (`MISSING_HEADER`)**, lalu menahan kolom tersebut agar tidak mengisi `0` massal secara diam-diam.
- **Parser Snapshot Clipboard Cerdas:** Membaca `text/html` (dan fallback `text/plain`) hasil `Ctrl+C` dari web spreadsheet lengkap dengan ekspansi `colspan`, pemetaan header dinamis (serta *default mapping* bila header tidak ikut terblok + peringatan kolom `AA` belum terbaca), dan klasifikasi warna RGB/HSL yang toleran untuk baris **merah (`Tidak Aktif`)** maupun **merah muda 3 (`Pindah jadwal`)**.
- **Filter Alert Terstruktur:** Memisahkan laporan ke tab `Semua`, `3/3 Kosong`, `1–2 Kosong`, `Absen (0)`, `>0 Konflik/Dup`, `Tidak Aktif`, `Status/NPM`, dan `Header`.
- **Pengecualian Kolom `UJIAN`:** Nilai `UJIAN` dikecualikan agar tetap menjadi kontrol manual ketua praktikum.

### Dual Output Adapter & Peningkatan Operasional (`v1.1.0`)
- **Opsi A — Safe `Copy TSV` *(Default & Fallback)*:** Menghasilkan blok teks `LP{w}\tAP{w}\tLA{w}` siap tempel dengan **`Ctrl+Shift+V`**, menjaga nilai `0`, `> 0`, baris `Tidak Aktif`, serta warna latar/border tetap utuh, lengkap dengan sinkronisasi otomatis tab pratinjau dan hint sel target.
- **Opsi B — Auto-Fill CDP (`chrome.debugger`):** *(Jalur utama terverifikasi di `.XLSX`; uji lanjutan tercatat di [`docs/TESTING-CHECKLIST-v1.1.0.md`](docs/TESTING-CHECKLIST-v1.1.0.md).)* Pengisian otomatis sel-per-sel langsung dari service worker dengan **checklist minggu**, **tombol `Ambil dari Sel Aktif`**, ***Smart Skip*** (hanya mengunjungi sel yang berubah), **verifikasi baca-balik `#t-name-box`**, **cek *Formula Bar* kosong ketat** (`#t-formula-bar-input .cell-input`), **verifikasi *post-write read-back*** (`WRITE_VERIFY_FAILED`), jeda adaptif (`150–1000 ms`, default `300 ms`), kontrol **`Jeda`/`Lanjutkan`/`Stop`**, proteksi *tab hidden* & *onDetach*, *checkpoint Resume*, serta log per sel.
- **Tombol `Salin Pesan Peringatan`:** Membuat draf pesan koordinasi singkat berbahasa sopan (siap tempel ke WhatsApp) berisi daftar NPM yang perlu diingatkan, terpisah dari laporan teknis.
- **Persistensi Sesi Lokal:** Menyimpan sementara state kerja di `chrome.storage.local` agar tidak hilang saat Side Panel tertutup, dan membersihkannya saat menekan **`Reset`**.

### Ringkasan Matriks Keputusan

| Kondisi Baris & Sel di Spreadsheet | Kondisi CSV iLab | Aksi Output | Status / Alert |
| :--- | :--- | :--- | :--- |
| Normal / Pindah jadwal, **kosong** | Angka valid | Isi nilai asli | `"Praktikkan masuk sesuai dengan absensi praktikum"` |
| Normal / Pindah jadwal, **kosong** | `'-'` / kosong (`3/3` komponen) | Isi `0` | **`ALERT KHUSUS`**: `3/3 Kosong` (cek ulang kehadiran) |
| Normal / Pindah jadwal, **kosong** | `'-'` / kosong (`1–2` komponen) | Isi `0` | **`PERINGATAN`**: `1–2 Kosong` |
| Normal / Pindah jadwal, **`0`** | `'-'` / kosong | Biarkan `0` | `"Praktikkan tidak masuk sesuai dengan absensi praktikum"` |
| Normal / Pindah jadwal, **`0`** | Angka valid | Biarkan `0` | **`ALERT ABSEN`**: tidak masuk, tetapi mengerjakan |
| Normal / Pindah jadwal, **`> 0`** | Sama / berbeda / `'-'` | Biarkan nilai lama | **`ALERT DUPLIKAT`** / **`ALERT KONFLIK`** |
| Merah + `"Tidak Aktif"` | Angka valid / `'-'` | Biarkan kosong | **`ALERT KRITIS`** (jika ada nilai) / Dilewati |
| Hanya Merah *atau* hanya `"Tidak Aktif"` | Apa pun | Tahan seluruh baris | **`ALERT STATUS`**: warna & keterangan tidak sinkron |
| NPM hanya di CSV atau hanya di Sheet | Apa pun | Jangan diubah | **`ALERT NPM`**: tidak cocok dua arah |

---

## Arsitektur Sistem

`IAutoFill` memisahkan **Core Engine** (*pure JavaScript*, tanpa ketergantungan API `chrome.*`) dari **Output Adapter** (*Adapter Pattern*), sehingga jalur **`Copy TSV`** dan **`CDP Auto-Fill`** berbagi hasil validasi (`WritePlan`) yang sama:

```mermaid
flowchart LR
    subgraph Input["Input Lokal"]
        CSV["CSV iLab<br/>(UTF-8, Koma)"]
        CLIP["Clipboard Spreadsheet<br/>(text/html + text/plain)"]
    end

    subgraph Core["src/core/ (Pure JS — diuji node --test)"]
        CP["csvParser.js"]
        SP["sheetClipboardParser.js<br/>+ colorClassifier.js"]
        GE["gradingEngine.js"]
        CC["cellCoords.js"]
        RF["reportFormatter.js"]
    end

    subgraph Adapters["Output Adapters"]
        TSV["tsvClipboardAdapter.js<br/>(Opsi A — Default)"]
        CDP["cdpAutoFillAdapter.js<br/>+ background.js (Opsi B)"]
    end

    UI["src/sidepanel/<br/>(Side Panel UI + storage.local)"]
    SHEET["Web Spreadsheet<br/>(.XLSX / Google Sheets)"]

    CSV --> UI --> CP
    CLIP --> UI --> SP
    CP --> GE
    SP --> GE
    GE --> RF --> UI
    GE --> TSV -->|"Salin M{w} + Ctrl+Shift+V"| SHEET
    GE --> CC --> CDP -->|"chrome.debugger (Read-Back)"| SHEET
    CDP <--> UI
```

**Izin `manifest.json` (`v1.1.0`):** `sidePanel`, `storage`, dan `debugger` (tanpa `host_permissions` luas dan tanpa *content script* injeksi DOM). Sesi `chrome.debugger` hanya menempel sementara saat fitur Opsi B aktif dan langsung dilepas ketika selesai/berhenti.

---

## Panduan Instalasi

### 1. Clone Repositori & Pemasangan Unpacked Extension
```bash
git clone [https://github.com/Joko213/IAutoFill.git](https://github.com/Joko213/IAutoFill.git)
```
1. Buka **Chrome / Chromium**, kunjungi `chrome://extensions`.
2. Aktifkan **Developer mode** di pojok kanan atas.
3. Klik **Load unpacked**, lalu pilih folder `IAutoFill`.
4. Klik ikon *puzzle* di toolbar Chrome → **Pin** ikon **IAutoFill (`IAF`)**.

### 2. Alur Penggunaan Singkat
1. Buka tab web spreadsheet kelas target lalu buka **Side Panel IAutoFill**.
2. Unggah file **`Plain text file` (CSV)** hasil ekspor iLab.
3. Blok penuh tabel dari **baris header sampai kolom `keterangan`** (mis. `A9:AA{akhir}`), tekan **`Ctrl+C`**, lalu tempel **`Ctrl+V`** ke kotak **Snapshot Web Spreadsheet**.
4. Periksa tab **Laporan Alert** (gunakan **`Salin Laporan Alert`** atau **`Salin Pesan Peringatan`** bila diperlukan).
5. Pilih metode pengisian:
   - **Opsi A (`Copy TSV` — disarankan sebagai default):** Klik **`Salin M{w}`**, klik sel `LP{w}` baris mahasiswa pertama, lalu tekan **`Ctrl+Shift+V`**.
   - **Opsi B (`Auto-Fill CDP` — opsional):** Tutup DevTools (`F12`) di tab spreadsheet, pilih minggu yang dicentang, klik sel target pertama lalu tekan **`Ambil dari Sel Aktif`** (atau isi manual, mis. `J10`), kemudian klik **`Mulai Auto-Fill`**. Jangan berpindah tab selama proses berjalan (sekitar ~15–45 detik tergantung jumlah sel dan jeda).
6. Klik **`Reset`** jika sudah selesai, khususnya bila menggunakan perangkat bersama.

---

## Catatan Penting Opsi B (CDP)

> **Status di `v1.1.0`:** Jalur utama Opsi B telah diuji pada file salinan `.XLSX` Google Sheets (`M3` `39/39` sel dan `M4` `42/42` sel terisi, `27` sel dilewati oleh *Smart Skip*, tanpa selisih terhadap CSV uji). Namun, beberapa skenario *edge case* lanjutan masih dijadwalkan pada [`docs/TESTING-CHECKLIST-v1.1.0.md`](docs/TESTING-CHECKLIST-v1.1.0.md).

- **Gunakan Opsi A sebagai *default* / cadangan:** Jika kamu mengutamakan cara yang paling tahan terhadap perubahan tampilan web spreadsheet, tetap gunakan **Opsi A (`Copy TSV`)** dengan `Ctrl+Shift+V`.
- **Izin `"debugger"` & banner kuning Chrome:** Karena memakai `chrome.debugger`, Chrome menampilkan keterangan izin *"Read and change all your data on all websites"* serta banner kuning *"started debugging this browser"* selama Opsi B aktif. Ekstensi tetap tidak memiliki `host_permissions` tambahan, tidak mengirim data keluar, dan langsung melepas sesi debugger saat proses selesai/berhenti.
- **Tutup `F12` & jaga fokus tab:** Pastikan DevTools (`F12`) tertutup di tab spreadsheet sebelum menekan `Ambil dari Sel Aktif` atau `Mulai Auto-Fill`, dan biarkan tab spreadsheet tetap terlihat sampai selesai.
- **Risiko perubahan UI Google Sheets:** Opsi B mengandalkan selector internal (`#t-name-box` dan `#t-formula-bar-input .cell-input`), bukan Google Sheets API resmi. Jika Google mengubah struktur antarmuka suatu saat, proses akan berhenti otomatis (`WRITE_VERIFY_FAILED` atau error diagnostik)—cukup beralih kembali ke **Opsi A (`Copy TSV`)**.
- **Uji di salinan terlebih dulu:** Sebelum menjalankan Opsi B pada file rekap bersama yang baru, disarankan mengujinya pada file salinan terlebih dulu dan memeriksa kesesuaian pasangan `Anchor Cell` ↔ `Anchor Key` (mis. `J10` ↔ `LP3`, `M10` ↔ `LP4`).

---

## Struktur Direktori

```text
IAutoFill/
├── LICENSE                         # Teks resmi Apache License 2.0
├── NOTICE                          # Atribusi hak cipta & disclaimer independen
├── README.md                       # Dokumentasi utama repositori
├── .gitignore                      # Blokir file .xlsx, .xls, .ods, .csv asli
├── manifest.json                   # Konfigurasi Chrome Extension MV3 (v1.1.0)
├── package.json                    # Skrip test ESM (tanpa external dependencies)
├── icons/                          # Ikon PNG MV3 (16, 32, 48, 128 px)
├── src/
│   ├── background.js               # Service worker (Side Panel + sesi CDP)
│   ├── core/                       # Pure JS (tanpa API chrome.*)
│   │   ├── cellCoords.js           # Konversi A1, normalisasi Formula Bar, antrean CDP
│   │   ├── colorClassifier.js      # Klasifikasi RGB/HSL Merah vs. Merah Muda 3
│   │   ├── csvParser.js            # Parser CSV RFC 4180 + pemetaan regex & validasi
│   │   ├── gradingEngine.js        # Mesin aturan penilaian & bucket alert
│   │   ├── reportFormatter.js      # Laporan alert teknis & pesan peringatan WA
│   │   └── sheetClipboardParser.js # Parser text/html & text/plain Google Sheets
│   ├── adapters/
│   │   ├── tsvClipboardAdapter.js  # Output Opsi A (Copy TSV aman)
│   │   └── cdpAutoFillAdapter.js   # Output Opsi B (helper & state CDP)
│   └── sidepanel/
│       ├── sidepanel.html
│       ├── sidepanel.css
│       └── sidepanel.js
├── tests/
│   ├── fixtures/                   # Data dummy sintetis (tanpa data asli)
│   └── gradingEngine.test.js       # Pengujian unit via node --test
└── docs/
    ├── PRD.md                      # Product Requirements Document
    ├── SDD.md                      # Software Design Document & Arsitektur
    ├── RFC-v1.1.0.md               # Rencana teknis rilis v1.1.0 (Opsi B & branding)
    ├── TESTING-CHECKLIST-v1.1.0.md # Checklist pengujian manual lanjutan Opsi B
    └── assets/
        └── banner.jpg              # Banner logo utama README
```

---

## Dokumentasi dan Pengujian

- **Dokumen Desain & Uji:** [`docs/PRD.md`](docs/PRD.md) · [`docs/SDD.md`](docs/SDD.md) · [`docs/RFC-v1.1.0.md`](docs/RFC-v1.1.0.md) · [`docs/TESTING-CHECKLIST-v1.1.0.md`](docs/TESTING-CHECKLIST-v1.1.0.md)
- **Menjalankan Unit Test (tanpa `npm install`):**
  ```bash
  npm test
  ```
  Pada `v1.1.0`, suite uji `node --test` lulus **`15 pass, 0 fail`**. Seluruh skenario uji di `tests/` menggunakan **data sintetis (*dummy*)**—repositori publik ini tidak menyimpan file `.xlsx`, `.ods`, `.csv` asli, NPM, nama mahasiswa, maupun tautan spreadsheet produksi.

---

## Lisensi dan Kredit

Proyek ini dirilis di bawah lisensi **[Apache License 2.0](LICENSE)** dengan file atribusi **[`NOTICE`](NOTICE)**.

- Pengguna diperbolehkan menggunakan, memodifikasi, dan mendistribusikan ulang kode selama menyertakan salinan lisensi, mempertahankan file `NOTICE` asli, serta menandai setiap perubahan yang dilakukan (*state changes*).
- Nama dan identitas visual **`IAutoFill` (`IAF`)** tidak otomatis ikut dilisensikan sebagai merek dagang bagi produk turunan pihak ketiga.

---

## Penulis

**Muhammad Ahza** ([@Joko213](https://github.com/Joko213))  
Mahasiswa Informatika | Asisten Laboratorium Sistem Informasi — Universitas Gunadarma.

---

<div align="center">
  <sub>Dibuat dengan prinsip <em>zero build step</em>, validasi lokal, dan keamanan data praktikum.</sub>
</div>
