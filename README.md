# Aplikasi Manajemen Service

Aplikasi web untuk mengelola toko sparepart dan service HP: penjualan, service, top up, retur, piutang, kas, laporan, dan master data per cabang.

Dibuat dengan Next.js 16, TypeScript, Prisma 7, SQLite, NextAuth, Tailwind CSS, dan shadcn/ui.

## Instalasi di komputer baru

Perintah di bawah ditulis untuk Windows PowerShell. Jalankan berurutan.

### 1. Siapkan kebutuhan

- [Git](https://git-scm.com/downloads)
- [Node.js](https://nodejs.org/) versi 24.11.x (npm sudah termasuk)

Database tidak perlu diinstal terpisah karena SQLite menyimpan data dalam satu file.

Pastikan keduanya sudah terpasang:

```powershell
git --version
node --version
```

### 2. Unduh kode

```powershell
git clone https://github.com/aguswirayasa/aplikasi-manajemen-service.git
cd aplikasi-manajemen-service
```

Repo ini privat. Jika diminta login, gunakan akun GitHub yang punya akses.

### 3. Instal dependensi

```powershell
npm ci
```

### 4. Buat file `.env`

Buat kunci rahasia, lalu salin hasilnya:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Buat file `.env` di folder utama proyek:

```powershell
notepad .env
```

Isi dengan teks berikut, ganti nilai `AUTH_SECRET` dan `ADMIN_PASSWORD`, lalu simpan:

```env
DATABASE_URL="file:./dev.db"
AUTH_SECRET="tempel-kunci-rahasia-di-sini"
NEXTAUTH_URL="http://localhost:3000"
ADMIN_USERNAME="admin"
ADMIN_PASSWORD="ganti-dengan-password-anda"
ADMIN_NAME="Administrator"
```

| Variabel | Keterangan |
| --- | --- |
| `DATABASE_URL` | Lokasi file database SQLite |
| `AUTH_SECRET` | Kunci sesi login, minimal 32 karakter |
| `NEXTAUTH_URL` | Alamat aplikasi, tanpa path di belakangnya |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Akun admin pertama, dibuat pada langkah 5 |

Pengaturan opsional, seperti batas percobaan login, ada di [auth.env.example](auth.env.example). Zona waktu bawaan adalah `Asia/Makassar` dan bisa diubah dengan `APP_TIMEZONE`.

Jangan unggah `.env` ke GitHub. File ini sudah masuk `.gitignore`.

### 5. Siapkan database

```powershell
npx prisma generate
npx prisma migrate deploy
npm run db:seed
```

Perintah tersebut membuat Prisma Client, membuat tabel di `dev.db`, dan membuat akun admin. Jika berhasil, muncul pesan `Admin account ready: admin`.

### 6. Jalankan aplikasi

```powershell
npm run dev
```

Buka <http://localhost:3000>, lalu login dengan `ADMIN_USERNAME` dan `ADMIN_PASSWORD` dari `.env`. Tekan `Ctrl+C` di terminal untuk menghentikan aplikasi.

Database baru masih kosong. Mulailah dengan menambahkan cabang di menu **Cabang**, lalu akun teknisi di menu **Manajemen user**.

### Mencoba dengan data contoh (opsional)

Pakai database terpisah supaya data contoh tidak tercampur dengan data toko. Jalankan di satu jendela PowerShell yang sama:

```powershell
$env:DATABASE_URL="file:./demo.db"
npx prisma migrate deploy
npm run db:seed:demo
npm run dev
```

Perintah ini membuat akun admin, dua cabang, akun teknisi, pelanggan, sparepart, jasa, wallet, dan transaksi selama 45 hari terakhir. Password akun teknisi contoh sama dengan `ADMIN_PASSWORD`.

Data contoh hanya bisa dibuat di database yang masih kosong. Untuk mengulang dari awal, hentikan aplikasi, hapus `demo.db`, lalu jalankan lagi perintah di atas. Untuk kembali ke `dev.db`, buka jendela PowerShell baru.

## Memindahkan data dari komputer lama

File database tidak ikut diunggah ke GitHub. Untuk membawa data lama:

1. Hentikan aplikasi di kedua komputer.
2. Salin `dev.db` dari komputer lama ke folder utama proyek di komputer baru. Jika di komputer baru sudah ada `dev.db`, simpan dulu salinannya karena file itu akan tertimpa.
3. Jalankan `npx prisma migrate deploy` agar struktur tabel sesuai dengan versi kode.

Login memakai akun yang tersimpan di database lama.

## Memperbarui aplikasi

Hentikan aplikasi dan buat salinan `dev.db`, lalu jalankan:

```powershell
git pull
npm ci
npx prisma generate
npx prisma migrate deploy
```

## Hak akses

| Peran | Akses |
| --- | --- |
| Admin | Semua menu |
| Teknisi | Service di cabangnya (tanpa mencatat pembayaran), menambah dan mencari pelanggan, serta melihat sparepart dan jasa |

## Perintah lain

| Perintah | Fungsi |
| --- | --- |
| `npm run db:seed:demo` | Mengisi database kosong dengan data contoh |
| `npm run typecheck` | Memeriksa tipe TypeScript |
| `npm run lint` | Memeriksa kode dengan ESLint |
| `npm test` | Menjalankan unit test |
| `npm run test:e2e` | Menjalankan tes browser, perlu Google Chrome |
| `npm run build` | Membuat versi produksi |
| `npm start` | Menjalankan versi produksi setelah build |

## Menjalankan versi produksi

Pada mode produksi (`npm start`), `NEXTAUTH_URL` wajib memakai HTTPS. Login akan gagal jika nilainya masih `http://localhost:3000`. Untuk pemakaian lokal, gunakan `npm run dev`.

Panduan backup, pemulihan, dan migrasi data lama ada di [runbook operasional](docs/operations/runbook.md).

## Jika ada masalah

| Masalah | Solusi |
| --- | --- |
| PowerShell menolak menjalankan `npm` atau `npx` (`running scripts is disabled`) | Gunakan `npm.cmd` dan `npx.cmd` |
| `Cannot find module` yang menyebut `generated/prisma` | Jalankan `npx prisma generate` |
| `DATABASE_URL is required` | Pastikan `.env` ada di folder utama dan namanya bukan `.env.txt` |
| `ADMIN_PASSWORD is required to seed an admin account` | Isi `ADMIN_PASSWORD` di `.env`, lalu ulangi `npm run db:seed` |
| `AUTH_SECRET is required` | Isi `AUTH_SECRET` dengan minimal 32 karakter |
| Password admin tidak berubah setelah `.env` diedit | `db:seed` tidak mengganti password akun yang sudah ada. Ubah lewat menu **Manajemen user** |
| Port 3000 sudah dipakai | Jalankan `npm run dev -- -p 3001` dan ubah `NEXTAUTH_URL` menjadi `http://localhost:3001` |
