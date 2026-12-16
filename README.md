# 🎓 Portal Tracer Study & Direktori Alumni SMA PGRI 2 Jombang ("Grida Joe")

Portal web resmi pelacakan jejak alumni, jejaring karir, warta alumni, donasi almamater, forum diskusi, dan manajemen tracer study **SMA PGRI 2 Jombang** (*"Sekolahnya Para Juara"*).

---

## ✨ Fitur Unggulan

- 🏛️ Portal memakai lambang SMA PGRI 2 Jombang, biru sekolah (`#144894`) pada navigasi dan banner, serta kuning (`#ffda29`) untuk tombol utama dan menu aktif.
- 📱 **Ultra Mobile Responsive & Native App Bar**: Dilengkapi bilah navigasi bawah khas aplikasi native, off-canvas sliding drawer, dan layout adaptif untuk semua jenis layar (mobile hingga monitor ultrawide).
- 🔒 **Direktori Cari Alumni Privat & Terproteksi**: Hanya dapat diakses oleh anggota/alumni yang telah masuk (*login required*) demi menjaga keamanan dan privasi data lulusan.
- 📝 **Kuesioner Tracer Study Interaktif**: Pelacakan lulusan untuk jalur Kuliah, Bekerja, Wirausaha, maupun Mencari Kerja.
- 🤖 **Telegram Bot API Storage**: Penyimpanan berkas foto dan dokumen terintegrasi langsung ke Telegram Bot API dengan validasi batas ukuran (Foto $\le$ 10 MB, Dokumen $\le$ 20 MB).
- 🗄️ **MySQL/MariaDB** menyimpan akun, tracer, berita, program donasi, karier, forum, galeri dan banner. Foto dan dokumen menggunakan Telegram.
- 👥 **Kelola akun** di panel admin mencakup pembuatan, pengubahan, penggantian sandi dan penghapusan akun. Pendaftar mandiri menunggu persetujuan. Akun sekolah langsung aktif. Nomor telepon hanya tersedia melalui layanan admin.
- 📰 **Berita dan lowongan.** Admin dapat menghapus berita dan lowongan. Pengguna dapat menghapus lowongan yang mereka terbitkan sendiri. Portal memeriksa ID akun pemosting. Untuk lowongan lama tanpa ID, hanya admin yang dapat menghapusnya.
- 🤝 **Riwayat Donasi.** Admin memeriksa bukti transfer, menyetujui atau menolak konfirmasi, dan mengunduh seluruh riwayat dalam format Excel. Progres program mengikuti donasi yang disetujui.
- 💼 **Bursa Karir & Loker**: Lowongan pekerjaan dan magang terverifikasi.
- 💬 **Forum Diskusi**: Ruang diskusi antar-alumni dan adik kelas.
- 🛠️ **Panel Administrator Lengkap**: Manajemen verifikasi alumni, analisis kuesioner, dan **Ekspor Data Tracer ke Excel/CSV**.

---

## 🚀 Panduan Instalasi & Menjalankan

### 1. Clone Repository
```bash
git clone https://github.com/RyuGameDev/wadah-alumni.git
cd wadah-alumni
```

### 2. Install Dependensi
```bash
npm install
```

### 3. Konfigurasi Environment (`.env`)
Salin file `.env.example` menjadi `.env`:
```bash
cp .env.example .env
```
Untuk mencoba portal di komputer sendiri, jalankan `npm run demo` dan buka http://127.0.0.1:5000. Perintah ini menyimpan data contoh dan lampiran di `data/demo` tanpa menghubungi SQL atau Telegram. Admin awal memakai `admin@smapgri2jombang.sch.id` dan sandi `admin123`. Gunakan data uji saat mencoba unggahan.

Untuk pengembangan tanpa SQL, jalankan dengan `NODE_ENV=development` dan kosongkan kredensial SQL. Aplikasi memakai `data/local_db.json` dengan data demo. Gunakan `npm test` untuk menjalankan pengujian dengan penyimpanan sementara.

#### Hosting dengan MySQL/MariaDB

1. Buat database MySQL di hPanel Hostinger. Isi `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` dan `DB_PASSWORD` sesuai detail koneksi hPanel, termasuk awalan nama database dan pengguna. Aktifkan `DB_SSL=true` jika koneksi memakai TLS dengan sertifikat tepercaya.
2. Atur `NODE_ENV=production`, `JWT_SECRET` acak yang tetap, `ADMIN_INITIAL_EMAIL` dan `ADMIN_INITIAL_PASSWORD` pribadi minimal 8 karakter. Isi `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID` untuk unggahan. Batasi akses ke ruang penyimpanan Telegram karena berkas bukti donasi juga dikirim ke sana.
3. Jalankan `npm start` dengan titik masuk `server.js`. Portal membuat delapan tabel berawalan `portal_` dan satu admin awal pada instalasi kosong. Akun dan statistik demo hanya digunakan untuk pengembangan lokal. Setelah admin pertama berhasil masuk, hapus variabel sandi awal dari pengaturan hosting.
4. Masuk ke **Panel Admin Sekolah → Kelola akun**. Gunakan **Tambah akun** untuk membuat akun sekolah. Untuk pendaftar mandiri, pilih status **Menunggu**, periksa identitas, lalu pilih **Setujui** atau **Tolak**. Saat siswa lulus, pilih **Edit**, ubah jenis akun menjadi **Alumni** dan isi tahun lulus. Perubahan sandi atau jenis akun mengakhiri sesi lama.

Nomor WhatsApp alumni tersedia di daftar akun admin. Direktori anggota hanya menampilkan profil alumni yang sudah disetujui.

Pada basis data SQL lama, aplikasi menambahkan kolom `author_id` jika belum ada. Jika akun aplikasi tidak memiliki izin `ALTER`, administrator basis data perlu menjalankan `ALTER TABLE portal_careers ADD COLUMN author_id VARCHAR(64) NULL;` sekali sebelum pembaruan, hanya jika kolom tersebut belum ada.

#### Pemeriksaan donasi

1. Buka **Panel Admin → Riwayat Donasi**. Konfirmasi baru berstatus **Menunggu**. Nominal dan jumlah donasinya belum masuk ke progres.
2. Pilih **Lihat bukti** untuk melihat gambar atau PDF. Pilih **Unduh bukti** untuk menyimpan berkas. Transaksi tanpa berkas ditandai **Tidak dilampirkan**. Cocokkan transaksi dengan mutasi rekening sekolah.
3. Pilih **Setujui** untuk menghitung donasi, atau **Tolak** jika tidak valid. Admin juga dapat menolak donasi yang pernah disetujui. Nominalnya dikurangi satu kali. Status **Ditolak** bersifat final. Program, riwayat, dan bukti transfer tetap disimpan.
4. **Ekspor Excel** menghasilkan berkas `.xlsx` berisi semua halaman riwayat. Kolom **Nominal (Rp)** memuat nilai konfirmasi, sedangkan **Disetujui (Rp)** bernilai nol untuk donasi yang menunggu atau ditolak. Kolom **Bukti transfer** hanya menunjukkan ketersediaan lampiran. Jika program memiliki saldo awal di luar riwayat, total program tetap menyertakan saldo awal tersebut.

#### Pemindahan data lama bila diperlukan

Sebelum menjalankan aplikasi pertama kali, gunakan `npm run import:sql -- "lokasi-ekspor"` untuk mengimpor salinan data ke tabel portal kosong. Sumber dapat berupa satu berkas JSON berisi koleksi portal atau folder berisi ekspor `mongoexport --jsonArray` per koleksi (`users.json`, `tracerstudies.json`, `news.json`, `donations.json`, `careers.json`, `forums.json`, `galleries.json`, `banners.json`). Gunakan data operasional yang sudah diperiksa. Pastikan admin lama memiliki sandi pribadi sebelum memindahkan data.

Impor mempertahankan ID dan referensi Telegram. Gunakan bot yang sama untuk membaca berkas tersebut. Berkas lokal dan GridFS perlu dipindahkan tersendiri. Impor membatalkan seluruh penulisan jika ada ID ganda, referensi tracer yatim, atau bukti privat lama berawalan `private:`. Saat SQL dikonfigurasi, gangguan koneksi akan dilaporkan dan aplikasi menunggu SQL tersedia kembali.

### 4. Jalankan Aplikasi
```bash
# Mode Produksi
npm start

# Mode Development
npm run dev
```

Buka peramban di: **`http://localhost:5000`**

---

## 🔐 Akun demo untuk pengujian lokal

| Peran | Username / Email | Password |
|---|---|---|
| **Administrator Sekolah** | `admin@smapgri2jombang.sch.id` | `admin123` |
| **Alumni (Terverifikasi)** | `rizky.pratama@gmail.com` | `alumni123` |

---

## 🛡️ Hak Cipta
&copy; 2026 **SMA PGRI 2 Jombang**. Seluruh Hak Cipta Dilindungi.
Motto: *"Sekolahnya Para Juara"* | Visi: IMPRESSIA | NPSN: 20539726
