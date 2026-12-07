# Kahoot! Lokal (`Kahoot_offline`)

Aplikasi web **kuis interaktif real-time ala Kahoot** yang berjalan **100% offline di jaringan lokal (LAN / Wi-Fi)** tanpa koneksi internet maupun database eksternal.

Projek ini dirancang untuk kebutuhan kelas, praktikum, pelatihan, dan acara tatap muka yang membutuhkan kuis cepat, ringan, aman dari kecurangan peserta, mudah dibaca di layar proyektor terang, serta ramah bagi penyandang buta warna.

---

## Fitur Utama

### 1. Kuis Interaktif Real-Time (LAN / Wi-Fi)
* **Alur 2 Fase per Soal:** Fase membaca soal (`readTime`) diikuti fase menjawab (`answerTime`). Ronde otomatis selesai lebih awal jika seluruh pemain sudah mengirim jawaban.
* **Skor Berbasis Kecepatan:** Jawaban benar bernilai maksimal **1.000 poin**; semakin cepat peserta menjawab, semakin besar poin yang diperoleh.
* **Sinkronisasi & Reconnect Otomatis:** Pemain dan Host dapat memulihkan sesi apabila halaman tidak sengaja di-refresh saat kuis sedang berlangsung.
* **Pintasan Keyboard Pemain:** Peserta di laptop dapat menekan tombol angka `1`, `2`, `3`, atau `4` untuk memilih jawaban A–D.
* **Podium Juara 1, 2, 3:** Halaman khusus panggung penghargaan dengan animasi podium, daftar peringkat peserta lainnya, dan selebrasi konfeti Canvas.

### 2. Manajemen Multi-Matakuliah & Bank Soal Permanen
* **CRUD Soal & Matakuliah:** Tambah, edit, cari, dan hapus soal; buat, ubah nama (*rename*), hapus, muat ulang, **Impor JSON**, dan **Ekspor JSON** per mata kuliah langsung dari Dashboard Host.
* **Penyimpanan JSON Atomik:** Setiap mata kuliah tersimpan dalam file `.json` terpisah di `data/matakuliah/` menggunakan penulisan atomik (`.tmp` lalu `rename`) dan ID unik UUID v4.
* **Dukungan Gambar:** Mendukung gambar pada pertanyaan utama (dengan fitur *klik untuk zoom*) maupun pada masing-masing opsi jawaban.
* **Bank Soal Bawaan:** Sudah tersedia 80 soal dalam 4 mata kuliah (`Algoritma Pemrograman`, `Basis Data`, `Keterampilan Komputer`, dan `Logic`).

### 3. Keamanan & Kontrol Akses
* **Autentikasi Host Berbasis PIN:** Seluruh aksi administratif (CRUD soal, manajemen matakuliah, kontrol kuis, *kick* pemain, serta ekspor JSON) dilindungi PIN Host dan dipisahkan dalam room Socket.IO `hosts`.
* **Anti-Bocoran Kunci Jawaban:** Kunci jawaban (`correctAnswer`) dan daftar soal lengkap hanya dikirim ke Host yang terautentikasi, tidak pernah dikirim ke layar pemain sebelum waktu habis.
* **Anti-Pembajakan Sesi Pemain:** Reconnect pemain divalidasi menggunakan pasangan `playerId` + `sessionToken` rahasia yang dibuat server.

### 4. Aksesibilitas Visual & Pengaturan Audio
* **Mode Kontras Proyektor (Latar Putih):** Toggle instan (`🌙 Standar` / `☀️ Proyektor`) di seluruh halaman untuk mengubah tampilan ke latar putih terang dengan tipografi gelap kontras tinggi agar jelas di layar proyektor kelas.
* **Ramah Buta Warna:** Setiap opsi jawaban dilengkapi **logo SVG geometris tegas + kode huruf** (`▲ A • Merah`, `◆ B • Biru`, `● C • Kuning`, `■ D • Hijau`) serta pola latar berbeda pada Mode Proyektor.
* **Kontrol Lagu (BGM) & Sound Effect (SFX) Terpisah:**
  * Efek suara sintetis bawaan (Web Audio API) untuk *countdown*, mulai soal, jawaban benar/salah, waktu habis, dan fanfare podium.
  * Pemutar musik latar yang membaca otomatis file audio dari folder `music/` lengkap dengan pengaturan **ON/OFF**, **volume**, **pemilihan lagu**, **playlist otomatis**, dan tombol **Scan Folder `/music`** tanpa perlu restart server.

---

## Tech Stack & Dependensi

* **Runtime:** Node.js (CommonJS, disarankan **Node.js v16+** untuk dukungan `crypto.randomUUID`)
* **Backend Framework & Real-Time:**
  * [`express`](https://expressjs.com/) (`^4.22.3`) — HTTP server, static file serving, dan REST API lokal
  * [`socket.io`](https://socket.io/) (`^4.7.2`) — komunikasi real-time dua arah berbasis WebSocket
* **Frontend:** Vanilla HTML5, CSS3 (modular, 100% offline tanpa CDN/Google Fonts), dan Vanilla JavaScript (Web Audio API, HTML5 Audio, Canvas API)
* **Penyimpanan Data:** File JSON lokal pada disk (`data/matakuliah/*.json`) — tanpa database eksternal

---

## Struktur Direktori

```text
Kahoot_offline/
├── server.js                        # Entry point server Express + Socket.IO, HTTP API, & graceful shutdown
├── package.json                     # Metadata projek, script start, dan dependensi
├── README.md                        # Dokumentasi projek
├── src/
│   ├── config.js                    # Konstanta aplikasi (PORT, HOST_PIN, MAX_POINTS, path folder, ekstensi audio)
│   ├── questionStore.js             # Repository file JSON matakuliah, deduplikasi UUID, validasi & atomic write
│   ├── gameEngine.js                # State machine kuis, timer, perhitungan skor, manajemen pemain & leaderboard
│   └── socketHandlers.js            # Handler event Socket.IO dan middleware otorisasi requireHost
├── data/
│   ├── questions.json               # Data soal legacy (digunakan untuk migrasi awal jika data/matakuliah kosong)
│   └── matakuliah/                  # Bank soal aktif per mata kuliah (masing-masing 20 soal)
│       ├── Algoritma Pemrograman.json
│       ├── basis-data.json
│       ├── Keterampilan-Komputer.json
│       └── logic.json
├── music/
│   └── README.txt                   # Folder tempat meletakkan file lagu latar (.mp3/.ogg/.wav/.m4a/.aac/.flac/.webm)
└── public/
    ├── index.html                   # Portal beranda (pilih peran Pemain, Host, atau Podium)
    ├── host.html                    # Dashboard Host (login PIN, CRUD soal, lobby proyektor, layar kuis, pengaturan audio)
    ├── player.html                  # Layar Pemain (gabung, tombol jawaban A-D berlogo SVG, skor & streak)
    ├── podium.html                  # Layar Podium Juara 1, 2, 3 dengan animasi dan konfeti
    ├── style.css                    # Alias kompatibilitas ke /css/base.css
    ├── css/
    │   ├── base.css                 # Gaya global, tema Mode Proyektor, logo opsi jawaban, dan modal pengaturan
    │   ├── index.css                # Gaya khusus halaman Beranda
    │   ├── host.css                 # Gaya khusus Dashboard Host, Lobby, dan Layar Game
    │   ├── player.css               # Gaya khusus Layar Pemain dan tombol opsi A-D
    │   └── podium.css               # Gaya khusus Podium Juara
    ├── js/
    │   ├── shared/
    │   │   ├── audio.js             # Engine Web Audio SFX + pemutar musik latar dari /api/music
    │   │   └── ui.js                # Utilitas Fullscreen, toast, medali, modal non-blocking, & tema kontras
    │   ├── index.js                 # Logika halaman Beranda
    │   ├── host.js                  # Logika autentikasi PIN, CRUD, kontrol kuis, audio & tampilan Host
    │   ├── player.js                # Logika sesi pemain, reconnect token, jawaban, dan hasil ronde
    │   └── podium.js                # Logika podium, konfeti Canvas, dan audio podium
    └── images/                      # Aset gambar PNG untuk soal kuis
```

---

## Instalasi & Menjalankan Projek

### 1. Prasyarat
Pastikan **Node.js** (v16 atau lebih baru) dan **npm** sudah terpasang di komputer Host.

### 2. Clone atau Unduh Projek
```bash
git clone https://github.com/YusuVChan/Kahoot_offline.git
cd Kahoot_offline
```

### 3. Instalasi Dependensi
```bash
npm install
```

### 4. (Opsional) Tambahkan Musik Latar
Salin satu atau beberapa file audio (`.mp3`, `.ogg`, `.wav`, `.m4a`, `.aac`, `.flac`, atau `.webm`) ke folder `music/`.

### 5. Jalankan Server
```bash
npm start
```

Saat server berhasil berjalan, terminal akan menampilkan alamat akses dan **PIN HOST**:
```text
===============================================
Kahoot! Lokal berjalan pada port 3000
URL Lokal : http://localhost:3000
URL LAN   : http://192.168.x.x:3000
PIN HOST  : 123456
===============================================
```

> **Catatan Jaringan LAN:** Pastikan komputer Host dan perangkat peserta (HP/laptop) terhubung ke jaringan Wi-Fi/LAN yang sama, dan izinkan akses port `3000` (atau port kustom Anda) pada Windows Firewall jika peserta tidak dapat membuka URL LAN.

---

## Konfigurasi Environment & Parameter Penting

Projek ini **tidak membutuhkan file `.env` maupun database eksternal** agar dapat langsung dijalankan secara offline. Seluruh konfigurasi berada di `src/config.js` dan mendukung dua variabel environment opsional:

| Variabel | Default | Deskripsi |
| :--- | :--- | :--- |
| `PORT` | `3000` | Port HTTP/WebSocket tempat server berjalan (mendengarkan di `0.0.0.0`). |
| `HOST_PIN` | Acak 6 digit saat startup | PIN rahasia untuk autentikasi masuk ke `/host.html` dan mengakses endpoint ekspor soal. |

### Contoh Menjalankan dengan Konfigurasi Kustom

**Windows PowerShell:**
```powershell
$env:PORT="8080"
$env:HOST_PIN="202601"
npm start
```

**Windows Command Prompt (CMD):**
```cmd
set PORT=8080
set HOST_PIN=202601
npm start
```

**Linux / macOS (Bash/Zsh):**
```bash
PORT=8080 HOST_PIN=202601 npm start
```

### Parameter Konstanta Lainnya (`src/config.js`)
* `MAX_POINTS`: `1000` (poin maksimum per soal)
* `MAX_IMPORT_QUESTIONS`: `500` (batas maksimum jumlah soal per sekali impor JSON)
* `MAX_NAME_LENGTH`: `24` (batas maksimum panjang nama panggilan pemain)
* `ALLOWED_MUSIC_EXTS`: `.mp3`, `.wav`, `.ogg`, `.m4a`, `.aac`, `.flac`, `.webm`

---

## Alur Penggunaan & Referensi Endpoint

### Alur Peran & Akses

#### A. Host (`/host.html`)
1. Buka `http://localhost:3000/host.html` lalu masukkan **PIN HOST** yang tercetak di terminal server.
2. Kelola daftar soal atau pilih mata kuliah yang ingin dimainkan (bisa satu mata kuliah tertentu atau **Semua Matakuliah**).
3. Klik **`☀️ Proyektor`** jika ditampilkan ke layar proyektor putih, lalu buka **`⚙️ Audio`** untuk mengatur **SFX**, **Musik Latar (`/music`)**, dan **Volume**.
4. Klik **Buka Lobby & Tampilkan ke Proyektor** dan bagikan alamat URL LAN kepada peserta.
5. Setelah peserta bergabung, klik **Mulai Game Sekarang!**. Room otomatis terkunci agar pemain baru tidak masuk di tengah kuis.
6. Di akhir soal terakhir, klasemen akhir tampil otomatis dan dapat dibuka lebih meriah di `/podium.html`.

#### B. Pemain (`/player.html`)
1. Buka URL LAN dari browser HP/laptop (misalnya `http://192.168.1.10:3000`).
2. Masukkan nama panggilan lalu klik **Masuk**.
3. Perhatikan soal pada layar proyektor Host. Saat fase menjawab dimulai, pilih jawaban melalui tombol **A (▲ Merah)**, **B (◆ Biru)**, **C (● Kuning)**, atau **D (■ Hijau)** — atau tekan tombol keyboard `1`–`4`.
4. Skor, status benar/salah, *streak*, dan peringkat sementara langsung ditampilkan setelah menjawab atau waktu habis.

#### C. Podium (`/podium.html`)
* Menampilkan panggung **Juara 1, 2, dan 3**, peringkat peserta lainnya, tombol **🎉 Rayakan Lagi**, toggle **Mode Proyektor**, serta toggle **Lagu & SFX**.

---

### Daftar HTTP Endpoint

| Method | Endpoint | Akses | Deskripsi |
| :--- | :--- | :---: | :--- |
| `GET` | `/` | Publik | Membuka halaman Beranda (`public/index.html`). |
| `GET` | `/api/server-info` | Publik | Mengembalikan `{ port, urls }` berisi daftar alamat IPv4 LAN server. |
| `GET` | `/api/music` | Publik | Memindai folder `music/` secara langsung dan mengembalikan daftar lagu `{ folder, tracks }`. |
| `GET` | `/music/:fileName` | Publik (khusus audio) | Menyajikan file audio dari folder `music/`. File non-audio diblokir (`403`). |
| `GET` | `/api/matakuliah/:name/export?pin=<HOST_PIN>` | **Host (PIN)** | Mengunduh file JSON soal untuk mata kuliah tertentu atau `ALL`. Mengembalikan `403` jika PIN salah/kosong. |

---

### Ringkasan Event Socket.IO Utama

* **Autentikasi Host:** `host-auth` (mengirim PIN; jika valid, socket bergabung ke room `hosts` dan menerima `update-question-list` serta `host-state`).
* **Event Khusus Host (memerlukan `host-auth`):** `save-question`, `delete-question`, `create-matakuliah`, `rename-matakuliah`, `delete-matakuliah`, `import-matakuliah`, `reload-matakuliah-files`, `set-matakuliah`, `next-question`, `force-stop`, `kick-player`, `request-players-update`, `get-host-state`.
* **Event Publik / Pemain:** `join-game`, `submit-answer`, `leave-game`, `get-podium`.
* **Event Server ke Client:** `public-stats`, `matakuliah-changed`, `join-success`, `join-rejected`, `phase-reading`, `phase-answering`, `answer-result`, `time-up`, `player-restore-result`, `quiz-finished`, `podium-data`, `game-reset`, `kicked`.

---

### Format File JSON Soal (Untuk Impor / Tambah Manual)

Anda dapat menaruh file `.json` baru langsung di `data/matakuliah/` (lalu klik **🔄 Muat Ulang File**) atau mengimpornya lewat tombol **📥 Import JSON** di Host Panel dengan format berikut:

```json
{
    "matakuliah": "Pemrograman Web",
    "questions": [
        {
            "text": "Tag HTML manakah yang digunakan untuk membuat tautan?",
            "image": "/images/contoh.png",
            "optMerah": "<link>",
            "imgMerah": "",
            "optBiru": "<a>",
            "imgBiru": "",
            "optKuning": "<href>",
            "imgKuning": "",
            "optHijau": "<url>",
            "imgHijau": "",
            "correctAnswer": "Biru",
            "readTime": 5,
            "answerTime": 20
        }
    ]
}
```

> Nilai `correctAnswer` yang valid adalah `"Merah"`, `"Biru"`, `"Kuning"`, atau `"Hijau"`. URL gambar opsional dapat mengarah ke aset lokal `/images/...` atau URL `http(s)://`.
