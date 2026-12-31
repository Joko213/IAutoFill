# SDD — IAutoFill (`IAF`) v1.0.0

| Atribut | Detail |
| :--- | :--- |
| **Referensi Kebutuhan** | `docs/PRD.md` (`v1.0.0`) |
| **Tech Stack** | Chrome Extension Manifest V3, Vanilla JavaScript (ES Modules), HTML, CSS |
| **Build System** | Zero Build Step (tanpa bundler/framework) |
| **Pengujian Core** | Built-in Node.js Test Runner (`node --test`) |

---

## 1. Gambaran Umum & Prinsip Desain

`IAutoFill v1.0.0` dirancang dengan pemisahan ketat antara **Core Engine** (pemrosesan CSV, parsing clipboard HTML, mesin aturan penilaian, formatter laporan) dan **Output Adapter** (cara menyalurkan hasil ke web spreadsheet). Pendekatan *Adapter Pattern* ini memastikan penambahan mode otomatis **`chrome.debugger` / CDP (`v1.1.0`)** kelak cukup menambah adapter baru tanpa merombak logika inti.

**Batasan `manifest.json` (`v1.0.0`):**
* Izin minimal: hanya `sidePanel` dan `storage` (tidak meminta `debugger`, tidak meminta `host_permissions` luas, dan tanpa *content script* injeksi DOM ke Google Sheets `<canvas>`).
* Penyalinan TSV menggunakan `navigator.clipboard.writeText()` (dengan fallback `textarea` + `execCommand('copy')`).

---

## 2. Arsitektur Sistem

```mermaid
flowchart LR
    subgraph Input["Input Lokal Pengguna"]
        CSV["File CSV iLab<br/>(UTF-8, Koma)"]
        CLIP["Clipboard Web Spreadsheet<br/>(text/html + text/plain)"]
    end

    subgraph Core["src/core/ (Pure JS — Tanpa API chrome.*)"]
        CP["csvParser.js"]
        SP["sheetClipboardParser.js"]
        GE["gradingEngine.js"]
        RF["reportFormatter.js"]
    end

    subgraph Adapter["src/adapters/"]
        TSV["tsvClipboardAdapter.js<br/>(Aktif v1.0.0)"]
    end

    UI["src/sidepanel/<br/>(Side Panel UI)"]
    SHEET["Web Spreadsheet<br/>(.XLSX / Google Sheets)<br/>via Ctrl+Shift+V"]

    CSV --> UI --> CP
    CLIP --> UI --> SP
    CP -->|"ParsedCsvData"| GE
    SP -->|"SheetSnapshot"| GE
    GE -->|"WritePlan + Alerts"| RF --> UI
    GE -->|"WritePlan"| TSV -->|"Blok TSV per Minggu"| UI
    UI -->|"Salin M{n} + Paste Values"| SHEET
```

### Struktur Folder Proyek

```text
IAutoFill/
├── LICENSE                         # Teks resmi Apache License 2.0
├── NOTICE                          # Atribusi author: Muhammad Ahza (IAutoFill / IAF)
├── README.md                       # Panduan penggunaan & disclaimer proyek independen
├── .gitignore                      # Blokir file .xlsx/.xls/.ods/.csv asli
├── manifest.json                   # Konfigurasi MV3 v1.0.0 (tanpa "debugger")
├── icons/                          # Aset ikon ekstensi (menyusul)
├── src/
│   ├── core/
│   │   ├── csvParser.js            # Parser CSV RFC 4180 + pemetaan header regex
│   │   ├── sheetClipboardParser.js # Parser text/html & text/plain Google Sheets
│   │   ├── colorClassifier.js      # Klasifikasi RGB/HSL Merah vs. Merah Muda 3
│   │   ├── gradingEngine.js        # Mesin aturan penilaian & pengelompokan alert
│   │   └── reportFormatter.js      # Pembentuk ringkasan teks alert untuk disalin
│   ├── adapters/
│   │   └── tsvClipboardAdapter.js  # Generator blok TSV aman (Opsi A — v1.0.0)
│   └── sidepanel/
│       ├── sidepanel.html          # Struktur UI Side Panel
│       ├── sidepanel.css           # Tema gelap-oranye ringkas (~360–420px)
│       └── sidepanel.js            # State UI, event upload/paste, tab alert, salin TSV
├── tests/
│   ├── fixtures/                   # Data dummy sintetis (CSV & HTML clipboard tiruan)
│   └── gradingEngine.test.js       # Unit test berbasis node --test
└── docs/
    ├── PRD.md
    └── SDD.md
```

---

## 3. Desain Modul Inti (`src/core/`)

### 3.1 `csvParser.js`
* **Input:** `rawText: string` dari file CSV.
* **Normalisasi:** Hapus BOM `\uFEFF`, tangani baris `\r\n` dan `\n`, parse tanda kutip ganda `""` dan koma di dalam teks (RFC 4180).
* **Pemetaan Header (Case-Insensitive Regex):**
  * `/\bpre[\s_-]*test[\s_-]*m(\d+)/i` → `{ week: Number(m[1]), component: 'LP', key: 'LP' + m[1] }`
  * `/\bactivity[\s_-]*m(\d+)/i` → `{ week: Number(m[1]), component: 'AP', key: 'AP' + m[1] }`
  * `/\bpos\s*t?[\s_-]*t?est[\s_-]*m(\d+)/i` → `{ week: Number(m[1]), component: 'LA', key: 'LA' + m[1] }`
  * Kolom lain (`ID number`, `Institution`, `Department`, `Ujian`, `Course total`, `Last downloaded...`) diabaikan.
* **Deteksi Duplikat:** Jika dua kolom CSV memetakan ke `key` yang sama (mis. dua `LP4`), catat ke `duplicateHeaders` (`ALERT HEADER`) dan **jangan** memilih salah satu secara diam-diam (kecualikan `key` tersebut dari penulisan otomatis).
* **Normalisasi Nilai:**
  * Trim whitespace.
  * `""` atau `"-"` → `null` (menandakan belum mengerjakan / kosong).
  * Angka valid (mis. `"75.00"`, `"90"`) → `Number(val)` (dibulatkan otomatis ke integer bila `Number.isInteger(n)`, selain itu pertahankan presisi 2 desimal).
* **Normalisasi NPM:** Baca dari kolom `Username` sebagai **string ter-trim** (jangan dikonversi ke `Number` agar nol di depan—bila ada—tidak hilang).
* **Output (`ParsedCsvData`):**
```json
{
  "weeks": [3, 4],
  "columns": [{ "index": 6, "header": "Quiz: Activity M3 (Real)", "week": 3, "component": "AP", "key": "AP3" }],
  "duplicateHeaders": [],
  "recordsByNpm": {
    "10000001": { "npm": "10000001", "rawName": "Mahasiswa A", "scores": { "LP3": 90, "AP3": null, "LA3": 80 } }
  },
  "duplicateNpms": []
}
```

### 3.2 `colorClassifier.js`
Berdasarkan temuan **Technical Spike** dari clipboard `.XLSX` Google Sheets, warna tersimpan sebagai inline style per `<td>` (`background-color:#ff0000` → `rgb(255, 0, 0)` dan `background-color:#f4cccc` → `rgb(244, 204, 204)`).

* Konversi format warna (`#rgb`, `#rrggbb`, `rgb(r,g,b)`, `rgba(r,g,b,a)`) ke `{ r, g, b }` lalu ke `{ h, s, l }`.
* **Klasifikasi toleran (tidak mengunci 1 hex tunggal):**
  * `'red'` (`Tidak Aktif`): cocok eksak `#ff0000`, atau `hue` merah (`h <= 15 || h >= 345`), saturasi tinggi (`s >= 0.65`), dan kecerahan menengah (`0.30 <= l <= 0.65`).
  * `'pink'` (`Pindah jadwal`): cocok eksak `#f4cccc`, atau `hue` merah-muda (`h <= 20 || h >= 340`), saturasi lembut (`0.25 <= s <= 0.85`), dan kecerahan tinggi (`0.78 <= l <= 0.94`).
  * `'none'`: warna putih, transparan, atau warna netral lain.

### 3.3 `sheetClipboardParser.js`
Menangani struktur HTML clipboard hasil Google Sheets (`<google-sheets-html-origin>` / `<table data-sheets-root="1">`):

* **Ekspansi Grid dengan `colspan`:** Bangun matriks 2D `rows[r][c]` dengan memperhitungkan atribut `colspan` pada `<td>`/`<th>` agar indeks kolom tidak bergeser bila baris tanggal di atas header ikut terblok.
* **Deteksi Header Dinamis vs. Fallback:**
  * Cari baris header yang mengandung teks `NPM` (case-insensitive) dan minimal satu label `LP{n}`/`AP{n}`/`LA{n}`.
  * Petakan indeks kolom `npm`, `kelas`, `nama`, `keterangan`, dan tiap `LP{n}`/`AP{n}`/`LA{n}` secara dinamis. **Abaikan** kolom `UJIAN` dan **abaikan kolom pemisah kosong sempit** (seperti kolom `Z` berlebar `~2px` antara `UJIAN` dan `keterangan`, terbaca melalui `<colgroup><col width="..."></colgroup>` atau header kosong).
  * **Fallback (bila pengguna hanya memblok baris data tanpa baris header):** gunakan peta default standar (`0=NPM`, `1=KELAS`, `2=NAMA`, `3..23=LP1..LA7`, `24=UJIAN`, `25=divider`, `26=keterangan`) dan set flag `usedFallbackMapping: true` agar Side Panel menampilkan banner konfirmasi pemetaan kolom.
  * **Catatan kompatibilitas `node --test`:** fungsi ekstraksi matriks menerima objek parser/adapter atau mengurai struktur `<tr>/<td>` secara modular agar dapat diuji di luar browser maupun dengan `DOMParser` di Side Panel.
* **Filter Baris Data:** Hanya proses baris yang sel `NPM`-nya cocok `/^\d{5,15}$/` (baris judul, header, atau footer asisten otomatis dilewati).
* **Pembacaan Warna Baris:** Periksa warna `<td>` pada kolom `NPM`, `NAMA`, dan `keterangan` (serta mayoritas sel dalam baris) menggunakan `colorClassifier.js`:
  * Jika terdeteksi `'red'`, tandai `isRedBg = true`.
  * Jika terdeteksi `'pink'`, tandai `isPinkBg = true`.
  * Cek teks kolom `keterangan` (*case-insensitive*): `hasTidakAktifText = /tidak\s*aktif/i.test(ket)` dan `hasPindahJadwalText = /pindah\s*jadwal/i.test(ket)`.
* **Fallback `text/plain`:** Jika clipboard tidak membawa `text/html`, tetap parse tab-separated text (`\t`) dengan peringatan bahwa deteksi warna tidak tersedia (hanya mengandalkan teks kolom `keterangan`).
* **Output (`SheetSnapshot`):**
```json
{
  "usedFallbackMapping": false,
  "hasHtmlColors": true,
  "columnMap": { "npm": 0, "kelas": 1, "nama": 2, "grades": { "LP3": 9, "AP3": 10, "LA3": 11 }, "keterangan": 26 },
  "rows": [
    {
      "rowIndex": 0,
      "npm": "10000001",
      "kelas": "2XX01",
      "nama": "Mahasiswa A",
      "rawCells": { "LP3": "", "AP3": "", "LA3": "" },
      "keterangan": "",
      "isRedBg": false,
      "isPinkBg": false,
      "hasTidakAktifText": false,
      "hasPindahJadwalText": false
    }
  ]
}
```

### 3.4 `gradingEngine.js` (Pure Function)
Fungsi utama: `evaluateGrades(csvData, sheetSnapshot) → WritePlan`.

**Hanya evaluasi minggu yang hadir di kedua sumber** (irisan `csvData.weeks` dan kolom `LP{n}/AP{n}/LA{n}` pada `sheetSnapshot.columnMap.grades`, serta tidak masuk `csvData.duplicateHeaders`). Kolom `UJIAN` tidak pernah dimasukkan.

**Urutan evaluasi per baris spreadsheet:**
1. **Validasi `NPM` dua arah:**
   * NPM di `sheetSnapshot` tidak ada di `csvData.recordsByNpm` → masukkan ke `alerts.npmMismatch`, pertahankan semua `rawCell` baris tersebut.
   * NPM di `csvData.recordsByNpm` tidak ada di `sheetSnapshot` → masukkan ke `alerts.npmMismatch`.
2. **Validasi konsistensi status `Tidak Aktif`:**
   * `isInactiveConfirmed = row.isRedBg && row.hasTidakAktifText`
   * `isInactiveMismatch = row.isRedBg !== row.hasTidakAktifText`
   * Jika `isInactiveMismatch`: masukkan ke `alerts.statusMismatch`, **tahan** seluruh sel baris (output TSV = `rawCell` asli).
3. **Penanda info `Pindah jadwal`:**
   * `isPindahJadwal = row.isPinkBg || row.hasPindahJadwalText`
   * Logika nilai tetap sama dengan baris normal; tambahkan label `[Pindah jadwal]` di metadata baris & item alert.
   * Jika `row.isPinkBg !== row.hasPindahJadwalText`, catat `info` ringan tanpa memblokir input nilai.
4. **Evaluasi per minggu (`LP`, `AP`, `LA`) dan per sel:**
   * Hitung terlebih dahulu berapa komponen pada minggu tersebut yang **selnya kosong di sheet** dan **bernilai `null` (`'-'`/kosong) di CSV** (`missingCount`).
   * Untuk tiap komponen (`LP{w}`, `AP{w}`, `LA{w}`):
     * Jika `isInactiveConfirmed`:
       * CSV angka valid → `outputValue = rawCell`, tambah ke `alerts.inactiveHasGrade` (**`ALERT KRITIS`**).
       * CSV `null` → `outputValue = rawCell` (dilewati).
     * Else jika sel sheet bernilai `0` (setelah trim, `Number(rawCell) === 0` dan `rawCell !== ''`):
       * CSV `null` → `outputValue = '0'`, status = `"Praktikkan tidak masuk sesuai dengan absensi praktikum"`.
       * CSV angka valid → `outputValue = '0'`, tambah ke `alerts.absentHasGrade` (**`ALERT ABSEN`**).
     * Else jika sel sheet sudah angka `> 0`:
       * `outputValue = rawCell` (terkunci, tidak diubah).
       * Jika CSV angka valid dan sama persis → tambah ke `alerts.duplicateExisting` (**`ALERT DUPLIKAT`**).
       * Else (CSV berbeda atau CSV `null`) → tambah ke `alerts.conflictExisting` (**`ALERT KONFLIK`**).
     * Else (sel sheet kosong):
       * Jika CSV angka valid → `outputValue = csvVal`, status = `"Praktikkan masuk sesuai dengan absensi praktikum"`.
       * Jika CSV `null` → `outputValue = 0`:
         * Jika `missingCount === 3` → kelompokkan di `alerts.missingAllThree` (**`ALERT KHUSUS 3/3`** — 1 entri per mahasiswa/minggu).
         * Jika `missingCount === 1 || missingCount === 2` → kelompokkan di `alerts.missingPartial` (**`PERINGATAN 1–2`** — 1 entri per mahasiswa/minggu).

**Kontrak Output (`WritePlan`):**
```json
{
  "weeks": [3, 4],
  "duplicateHeaders": [],
  "summary": {
    "filledValid": 0,
    "filledZeroAllThree": 0,
    "filledZeroPartial": 0,
    "keptZeroConsistent": 0,
    "keptExistingPositive": 0,
    "skippedInactive": 0,
    "heldRows": 0
  },
  "rowsByWeek": {
    "3": [
      {
        "npm": "10000001",
        "nama": "Mahasiswa A",
        "isPindahJadwal": false,
        "cells": {
          "LP3": { "raw": "", "output": 90, "status": "Praktikkan masuk sesuai dengan absensi praktikum", "code": "FILLED_VALID" },
          "AP3": { "raw": "", "output": 0, "status": "Komponen kosong (1-2/3)", "code": "FILLED_ZERO_PARTIAL" },
          "LA3": { "raw": "", "output": 80, "status": "Praktikkan masuk sesuai dengan absensi praktikum", "code": "FILLED_VALID" }
        }
      }
    ]
  },
  "alerts": {
    "headerDuplicates": [],
    "npmMismatch": [],
    "statusMismatch": [],
    "inactiveHasGrade": [],
    "absentHasGrade": [],
    "missingAllThree": [],
    "missingPartial": [],
    "conflictExisting": [],
    "duplicateExisting": [],
    "infoNotes": []
  }
}
```

### 3.5 `reportFormatter.js`
Mengubah `WritePlan.alerts` dan `WritePlan.summary` menjadi teks ringkas rapi (Markdown/plain text) yang mudah disalin ke catatan atau pesan koordinasi praktikum.

---

## 4. Desain Output Adapter (`src/adapters/`)

### `tsvClipboardAdapter.js` — Status: `Active (v1.0.0)`
* **Kontrak:** `formatWeekToTsv(writePlan, week) → { tsv, rowCount, headerLabel }`.
* **Aturan Pengamanan Paste (`Ctrl+Shift+V`):**
  * Kolom output selalu berurutan **`LP{w}\tAP{w}\tLA{w}`**.
  * Setiap baris spreadsheet pada `writePlan.rowsByWeek[week]` wajib hadir sesuai **urutan baris asli snapshot** (`rowCount === sheetSnapshot.rows.length`).
  * Sel terlindungi (`0`, `> 0`, baris `Tidak Aktif`, baris `ALERT STATUS`, atau NPM yang tidak ditemukan di CSV) **mengeluarkan nilai asli snapshot (`raw`)**, bukan string kosong paksa—sehingga `Ctrl+Shift+V` tidak menghapus nilai lama yang sudah tersimpan di spreadsheet.
  * Pemisah baris menggunakan `\n`, tanpa trailing newline berlebih.
* Tampilkan instruksi target yang jelas di UI: *"Klik sel **`LP{w}`** pada baris mahasiswa pertama (bukan header), lalu tekan **`Ctrl+Shift+V`**."*

---

## 5. Desain UI Side Panel (`src/sidepanel/`)

Mengikuti estetika gelap-oranye bersih yang kompak (~360–420px):
1. **Header:** Nama `IAutoFill v1.0.0` (membaca dinamis dari `chrome.runtime.getManifest().version`).
2. **Bagian 1 — Input CSV iLab:** Tombol pilih / drag-and-drop `.csv`, menampilkan minggu yang terdeteksi (`M3`, `M4`, dst.) dan peringatan segera bila ada header duplikat.
3. **Bagian 2 — Snapshot Web Spreadsheet:** `<div contenteditable>` / kotak paste khusus yang menangkap event `onpaste` (`text/html` + `text/plain`), menampilkan indikator status (`✓ HTML Warna Terdeteksi` vs `⚠ Fallback Teks Saja`), jumlah baris NPM terbaca, serta indikator `Header Otomatis` vs `Default Mapping`.
4. **Bagian 3 — Ringkasan & Salin TSV per Minggu:** Kartu statistik singkat (`Diisi Nilai`, `Diisi 0`, `Absen Sesuai`, `Alert Total`) dan tombol **`Salin M{w} (LP{w}–LA{w})`** untuk tiap minggu aktif.
5. **Bagian 4 — Panel Alert Terfilter:** Tab filter ringkas (`Semua`, `3/3 Kosong`, `1–2 Kosong`, `Absen (0)`, `>0 Konflik/Dup`, `Tidak Aktif`, `Status/NPM`), dilengkapi tombol **`Salin Laporan Alert`** dan badge `[Pindah jadwal]` bila relevan.
6. **Bagian 5 — Tabel Pratinjau Ringkas:** Menampilkan perbandingan nilai lama → baru per baris dengan penanda warna (hijau diisi nilai, kuning diisi `0`, merah alert, abu dilewati).

---

## 6. Penanganan Error & Edge Cases

* **Clipboard berisi teks biasa / alamat sel saja (mis. `"A10:AA27"`):** Tolak dengan pesan jelas *"Data yang ditempel belum berupa blok sel tabel. Blok area baris mahasiswa di spreadsheet lalu tekan Ctrl+C."*
* **File CSV salah delimiter (mis. `;`):** Deteksi baris header tanpa koma dan tampilkan pesan error ramah agar pengguna mengunduh opsi `Plain text file` (comma-separated) dari iLab.
* **Minggu pada CSV tidak cocok dengan kolom yang ditempel:** Tampilkan peringatan *"Kolom LP{w}–LA{w} tidak ditemukan pada snapshot."*
* **Perubahan manual sebelum Paste:** Cantumkan pengingat singkat di dekat tombol `Salin M{w}` agar tidak mengubah sel di spreadsheet antara proses `Ctrl+C` dan `Ctrl+Shift+V`.

---

## 7. Rencana Pengembangan Berikutnya (`Future Extension — v1.1.0`)

Di luar ruang lingkup `v1.0.0`, arsitektur `OutputAdapter` memungkinkan penambahan **`cdpAutoFillAdapter.js`** (**Opsi B**: pengisian otomatis sel-per-sel menggunakan `chrome.debugger` / CDP) pada milestone berikutnya melalui dokumen **`docs/RFC-v1.1.0.md`**. Adapter tersebut akan membaca objek `WritePlan` yang sama persis tanpa mengubah kode di `src/core/`, sehingga `manifest.json` `v1.0.0` tetap bersih dari izin `"debugger"`.