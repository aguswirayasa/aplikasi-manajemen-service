# Permasalahan dan Rekomendasi Judul Skripsi

**Konteks:** sistem untuk UMKM servis HP di Bali.  
**Tanggal penyusunan:** 16 Oktober 2026.  
**Dasar analisis:** eksplorasi kode oleh worker GPT-6 Luna dan pemeriksaan silang alur utama oleh agen utama.

## 1. Arah skripsi yang direkomendasikan

Fokus paling sesuai adalah **integrasi pencatatan servis HP, persediaan suku cadang, dan penerimaan kas dalam satu sistem berbasis web**.

Alasannya, proyek ini menghubungkan satu pekerjaan servis dengan identitas pelanggan, perangkat, keluhan kerusakan, teknisi, rincian jasa, penggunaan suku cadang, status pekerjaan, dan kas ketika servis diselesaikan. Hubungan tersebut lebih kuat sebagai dasar penelitian daripada sekadar menyebut aplikasi sebagai alat pencatatan transaksi.

**Permasalahan inti yang diusulkan untuk divalidasi:**

> Pencatatan pekerjaan servis, pemakaian suku cadang, dan penerimaan kas yang belum saling terhubung menyulitkan pemilik UMKM menelusuri hubungan antara pekerjaan yang ditangani, perubahan stok, dan pemasukan usaha.

Pernyataan ini merupakan **hipotesis permasalahan lapangan**, bukan hasil wawancara. Nama usaha, cara pencatatan sebelumnya, dan kejadian nyata belum diberikan. Kode membuktikan kemampuan sistem, tetapi tidak membuktikan bahwa toko pernah kehilangan nota, mengalami selisih stok, atau terlambat menyusun laporan.

## 2. Ringkasan hasil eksplorasi proyek

| Area | Kemampuan yang ditemukan | Relevansi untuk skripsi |
|---|---|---|
| Administrasi servis | Nomor nota, pelanggan, nomor HP, perangkat, keluhan, teknisi, rincian jasa dan suku cadang | Menyediakan catatan terstruktur untuk setiap pekerjaan servis |
| Pemantauan pekerjaan | Pencarian berdasarkan nota, pelanggan atau perangkat; filter status dan tanggal | Membantu petugas menemukan pekerjaan yang perlu diperiksa |
| Persediaan | Pemakaian suku cadang pada servis mengurangi stok; jumlah yang melebihi stok ditolak | Menghubungkan pencatatan pekerjaan dengan perubahan persediaan |
| Penyelesaian servis | Perubahan status dari `proses` menjadi `selesai` dihubungkan dengan pencatatan kas masuk | Menghubungkan pekerjaan selesai dengan pemasukan yang dicatat sistem |
| Laporan | Rekap harian atau bulanan, rincian transaksi, kas, dan nilai persediaan saat ini | Menyediakan bahan pemeriksaan operasional oleh pemilik |
| Akses pengguna | Peran admin, kasir dan teknisi serta pembatasan data berdasarkan cabang | Mendukung pembagian akses petugas |
| Modul pendukung | Penjualan, piutang, retur, top-up dan wallet | Menunjukkan cakupan aplikasi lebih luas; tidak semuanya harus menjadi fokus skripsi |

## 3. Kandidat permasalahan dan kecocokannya dengan sistem

Semua kondisi pada kolom pertama berikut perlu dikonfirmasi pada objek penelitian. Pilih masalah yang benar-benar terjadi; tidak perlu memakai seluruh daftar.

| Kandidat kondisi lapangan | Dampak yang perlu dibuktikan | Fitur yang relevan | Bukti lapangan yang perlu dikumpulkan |
|---|---|---|---|
| Data pelanggan, perangkat, keluhan, dan pekerjaan tersebar pada catatan berbeda | Petugas perlu mencari atau mencocokkan beberapa catatan untuk memahami satu pekerjaan | Catatan servis beserta detail dan pencarian | Contoh catatan lama yang dianonimkan dan demonstrasi pencarian satu pekerjaan |
| Status pekerjaan belum tercatat pada tempat yang dapat diperiksa petugas | Petugas perlu bertanya langsung untuk mengetahui apakah pekerjaan masih diproses atau selesai | Daftar servis, teknisi, serta status `proses` dan `selesai` | Pengamatan alur serah terima dan cara petugas menjawab pertanyaan status |
| Pengambilan suku cadang untuk servis dicatat terpisah dari pekerjaannya | Hubungan antara suku cadang terpakai dan perubahan stok sulit ditelusuri | Detail pemakaian suku cadang dan pengurangan stok saat servis disimpan | Penelusuran satu pekerjaan ke catatan barang terpakai; cocokkan stok bila diizinkan |
| Biaya servis dan penerimaan uang dicatat ulang pada media berbeda | Petugas perlu mencocokkan nilai nota dengan penerimaan kas | Perhitungan jasa dan suku cadang serta kas masuk terkait penyelesaian servis | Contoh proses penetapan biaya dan pencocokan nota dengan catatan kas |
| Rekap operasional disusun dengan menggabungkan catatan transaksi secara terpisah | Pemilik memerlukan langkah tambahan untuk mengetahui transaksi dan kas pada periode tertentu | Laporan harian/bulanan dan rincian transaksi | Contoh rekap sebelumnya serta langkah dan waktu pembuatannya jika dapat diamati |

**Prioritas yang disarankan:** gunakan keterpisahan data servis, pemakaian suku cadang, dan penerimaan kas sebagai satu masalah utama. Pencarian pekerjaan serta penyusunan rekap menjadi akibat atau kebutuhan pendukung. Dengan demikian, penelitian mempunyai satu fokus yang jelas.

## 4. Draf latar belakang

Bagian ini dapat dikembangkan menjadi Bab I. **Paragraf kedua hanya digunakan jika hasil observasi atau wawancara mengonfirmasi kondisinya.** Lengkapi dengan nama objek dan bukti nyata sebelum diajukan sebagai uraian faktual.

Usaha servis HP menjalankan kegiatan yang saling berkaitan, mulai dari penerimaan perangkat, pencatatan keluhan, penanganan oleh teknisi, penggunaan suku cadang, hingga pencatatan biaya dan penerimaan pembayaran. Setiap pekerjaan memerlukan informasi yang dapat ditelusuri agar petugas mengetahui perangkat yang ditangani, pekerjaan yang dilakukan, serta komponen dan biaya yang terkait.

Apabila informasi tersebut dicatat pada media yang terpisah, petugas perlu mencocokkan kembali catatan pekerjaan, penggunaan suku cadang, dan penerimaan uang. Kondisi ini dapat menyulitkan penelusuran satu pekerjaan secara utuh dan penyusunan rekap operasional. Pada objek penelitian, uraian kondisi ini perlu disertai contoh proses yang diamati, keterangan pemilik atau petugas, serta dokumen pendukung yang diizinkan untuk digunakan.

Sistem yang dikaji menyediakan pencatatan servis yang terhubung dengan rincian jasa, pemakaian suku cadang, status pekerjaan, dan penerimaan kas saat servis diselesaikan. Sistem juga menyediakan pencarian pekerjaan dan rekap transaksi berdasarkan periode. Penelitian diarahkan untuk menjelaskan kesesuaian rancangan dan implementasi sistem dengan kebutuhan UMKM servis HP yang menjadi objek penelitian di Bali, serta menguji fungsi utama dan keterhubungan datanya.

Lokasi Bali merupakan konteks objek penelitian. Tidak perlu mengaitkan masalah dengan pariwisata, budaya, atau karakter seluruh UMKM Bali apabila tidak ada bukti yang mendukungnya.

## 5. Rumusan masalah dan tujuan penelitian

### Rumusan masalah

1. Bagaimana kebutuhan pencatatan servis, persediaan suku cadang, dan penerimaan kas pada UMKM servis HP yang menjadi objek penelitian di Bali?
2. Bagaimana rancangan dan implementasi sistem informasi berbasis web menghubungkan pekerjaan servis dengan pemakaian suku cadang dan penerimaan kas?
3. Bagaimana kesesuaian fungsi sistem dengan kebutuhan pengguna dan konsistensi data pada alur servis hingga penyelesaiannya?

### Tujuan penelitian

1. Mengidentifikasi kebutuhan pengguna berdasarkan proses operasional pada objek penelitian.
2. Mendokumentasikan rancangan dan implementasi pengelolaan servis, persediaan, dan kas yang saling terhubung.
3. Mengevaluasi kesesuaian fungsi dan konsistensi pencatatan melalui skenario pengujian serta penilaian pengguna yang relevan.

Karena aplikasi telah selesai, jelaskan riwayat pengerjaan secara jujur. Dokumentasikan kebutuhan, rancangan, implementasi, dan evaluasi yang benar-benar dilakukan. Jangan membuat tanggal wawancara, tahapan pengembangan, atau hasil pengujian seolah-olah sudah terjadi. Istilah metode penelitian atau pengembangan disesuaikan dengan proses nyata dan ketentuan program studi.

## 6. Batasan penelitian yang disarankan

1. Objek penelitian adalah satu UMKM servis HP di Bali; hasilnya tidak langsung digeneralisasikan untuk seluruh UMKM.
2. Fokus utama meliputi pencatatan servis, rincian jasa dan suku cadang, status pekerjaan, perubahan stok, serta penerimaan kas terkait servis.
3. Penjualan dan modul lain dibahas sebagai pendukung jika memang dipakai oleh objek penelitian. Keberadaan modul tidak mewajibkan semuanya menjadi variabel penelitian.
4. Status servis yang didukung alur saat ini adalah `proses` dan `selesai`. Sistem tidak diasumsikan memiliki tahapan diagnosis, menunggu komponen, atau perangkat sudah diambil.
5. Pada alur saat ini, stok dikurangi ketika rincian servis disimpan, sedangkan kas masuk dicatat ketika servis diselesaikan. Kesesuaian aturan ini dengan praktik toko perlu diperiksa, terutama jika pembayaran dapat ditunda atau perangkat belum diambil.
6. Laporan merupakan rekap operasional. Nilai laba yang ditampilkan bukan laba bersih setelah seluruh biaya operasional; nilai jasa pada perhitungan saat ini belum dikurangi biaya tenaga kerja secara tersendiri.
7. Rekap nilai servis pada periode mencakup catatan berstatus `proses`; nilainya tidak boleh langsung disamakan dengan uang yang telah diterima. Nilai persediaan yang ditampilkan adalah kondisi saat ini, bukan posisi historis pada akhir periode.
8. Penelitian tidak mengklaim diagnosis kerusakan otomatis, prediksi stok, pembelian otomatis, aplikasi pelanggan, atau notifikasi WhatsApp sebagai hasil proyek ini.

## 7. Rekomendasi judul, maksimal 14 kata

Jumlah kata dihitung berdasarkan pemisahan spasi; tanda baca tidak dihitung sebagai kata tersendiri. **Semua pilihan berikut memenuhi batas maksimal 14 kata.**

| No. | Judul | Jumlah kata | Kapan dipilih |
|---|---|---:|---|
| 1 | Rancang Bangun Sistem Informasi Servis, Persediaan, dan Kas UMKM Servis HP di Bali | 13 | Rekomendasi utama: mencakup tiga proses yang saling terhubung |
| 2 | Rancang Bangun Sistem Informasi Manajemen Servis dan Persediaan Sparepart UMKM Servis HP di Bali | 14 | Jika fokus penelitian dipersempit pada pekerjaan servis dan persediaan |
| 3 | Sistem Informasi Manajemen Operasional UMKM Servis HP di Bali Berbasis Web | 11 | Jika program studi menghendaki judul umum dengan platform disebutkan |
| 4 | Implementasi Sistem Informasi Pengelolaan Servis HP dan Stok Suku Cadang pada UMKM di Bali | 14 | Jika penekanan berada pada penerapan sistem yang sudah tersedia |
| 5 | Pengembangan Sistem Informasi Transaksi Servis, Persediaan, dan Keuangan UMKM Servis HP di Bali | 13 | Jika istilah keuangan dibatasi pada transaksi dan rekap operasional |
| 6 | Evaluasi Sistem Informasi Pengelolaan Servis dan Persediaan pada UMKM Servis HP di Bali | 13 | Jika kontribusi penelitian berfokus pada evaluasi aplikasi yang sudah selesai |

### Pilihan utama

**Rancang Bangun Sistem Informasi Servis, Persediaan, dan Kas UMKM Servis HP di Bali**

Judul ini paling langsung mencerminkan hubungan pekerjaan servis, suku cadang terpakai, dan penerimaan kas dalam kode. Kata **kas** juga lebih spesifik terhadap kemampuan aplikasi dibandingkan klaim sistem akuntansi lengkap. Gunakan bentuk *rancang bangun* jika pekerjaan perancangan dan pembangunan memang merupakan kontribusi penelitian yang dapat didokumentasikan.

Jika kampus mengarahkan penelitian pada evaluasi sistem yang telah selesai sebelum penelitian dimulai, pilihan nomor 6 lebih sesuai. Jangan memakai kata *meningkatkan efisiensi* atau *mengurangi kesalahan* pada judul tanpa rancangan pengukuran dan hasil yang mendukungnya.

Nama usaha dapat menggantikan frasa lokasi atau objek setelah diketahui. Hitung ulang jumlah kata bila judul diubah agar tetap maksimal 14 kata.

## 8. Bukti minimum agar permasalahan dapat dipertanggungjawabkan

Wawancarai pemilik dan petugas yang benar-benar terlibat, lalu amati alur satu pekerjaan dari penerimaan hingga selesai. Pertanyaan yang dapat digunakan:

1. Di mana data pelanggan, perangkat, dan keluhan dicatat sebelum sistem digunakan?
2. Bagaimana petugas mengetahui pekerjaan masih diproses atau sudah selesai?
3. Bagaimana pemakaian satu suku cadang dikaitkan dengan pekerjaan dan pengurangan stok?
4. Bagaimana biaya jasa dan komponen dihitung serta dicocokkan dengan penerimaan uang?
5. Apakah servis selesai selalu berarti pembayaran diterima? Bagaimana pembayaran tertunda ditangani?
6. Bagaimana rekap harian atau bulanan dibuat, dan bagian mana yang membutuhkan pencocokan ulang?
7. Bukti apa yang tersedia untuk contoh kendala tersebut, dan apakah boleh digunakan dalam bentuk anonim?

Pertanyaan tidak mengasumsikan pencatatan manual atau kesalahan pasti terjadi. Jika toko sudah memakai spreadsheet atau aplikasi lain, teliti keterbatasan yang nyata pada alurnya. Jika dugaan masalah tidak terbukti, ubah fokus penelitian sesuai temuan.

### Rencana evaluasi yang sesuai

| Skenario | Hasil yang diperiksa |
|---|---|
| Mencatat satu pekerjaan servis dengan jasa dan suku cadang | Informasi tersimpan, rincian biaya sesuai data uji, dan pekerjaan dapat ditemukan kembali |
| Menggunakan suku cadang pada servis | Stok berkurang sesuai jumlah pemakaian; permintaan melebihi stok ditolak |
| Menyelesaikan servis, termasuk percobaan pengulangan | Status menjadi selesai dan kas terkait tercatat satu kali |
| Membuka rekap untuk periode tertentu | Data dan perhitungan sesuai transaksi uji serta aturan periode yang dijelaskan |
| Meminta petugas menjalankan tugas utama | Kesesuaian alur, kesulitan penggunaan, dan masukan pengguna dicatat |

Gunakan data uji atau data yang telah dianonimkan. Klaim penghematan waktu memerlukan pengukuran proses pembanding dan sistem pada tugas yang sebanding. Tanpa pengukuran tersebut, laporkan keberhasilan fungsi dan tanggapan pengguna sesuai bukti yang diperoleh.

## 9. Rujukan kode hasil eksplorasi

Rujukan ini mendukung analisis kemampuan aplikasi; rujukan kode bukan pengganti bukti observasi usaha atau referensi ilmiah Bab II.

| Rujukan | Bukti yang relevan |
|---|---|
| [Model Service](D:/project/aplikasi-manajemen-service/prisma/schema.prisma:175) | Struktur pekerjaan servis serta hubungan dengan jasa, suku cadang, teknisi, dan kas |
| [Pencarian dan detail servis](D:/project/aplikasi-manajemen-service/lib/server/queries/operations.ts:143) | Pencarian nota/pelanggan/perangkat serta filter status, tanggal, dan cabang |
| [Perhitungan biaya servis](D:/project/aplikasi-manajemen-service/lib/server/repairs.ts:131) | Rincian jasa, harga suku cadang, jumlah, dan total biaya |
| [Pencatatan pemakaian suku cadang](D:/project/aplikasi-manajemen-service/lib/server/repairs.ts:216) | Pemakaian terkait pekerjaan, salinan harga transaksi, dan pengurangan stok |
| [Validasi stok](D:/project/aplikasi-manajemen-service/lib/server/stock.ts:6) | Pengurangan stok sesuai cabang dan penolakan jika tidak mencukupi |
| [Penyelesaian servis](D:/project/aplikasi-manajemen-service/lib/server/repairs.ts:266) | Perubahan status dan kas masuk terkait servis dengan pencegahan pencatatan ganda |
| [Cetak nota servis](D:/project/aplikasi-manajemen-service/app/(print)/service/cetak/[id]/page.tsx:9) | Penyajian data servis dalam komponen nota setelah pemeriksaan akses |
| [Perhitungan laporan](D:/project/aplikasi-manajemen-service/lib/server/reports.ts:79) | Rekap transaksi menurut periode dan cabang; pemisahan nilai transaksi dari kas |
| [Batasan nilai laba](D:/project/aplikasi-manajemen-service/app/(workspace)/dashboard/page.tsx:71) | Keterangan bahwa laba tersimpan bukan laba setelah biaya operasional |
| [Batasan nilai persediaan](D:/project/aplikasi-manajemen-service/app/(workspace)/laporan/page.tsx:112) | Keterangan bahwa valuasi stok bukan posisi historis |
| [Pembatasan akses](D:/project/aplikasi-manajemen-service/server/access.ts:72) | Ruang lingkup cabang serta pemeriksaan peran pengguna |

## 10. Status verifikasi penyusunan

- Analisis kemampuan: eksplorasi sumber oleh GPT-6 Luna dan pemeriksaan silang alur servis, stok, kas, laporan, serta akses oleh agen utama.
- Pemeriksaan tipe: lulus.
- Pengujian lokal terkait: 35 pengujian lulus pada lima berkas untuk akses, servis, penjualan, keuangan, dan laporan. Ini bukan bukti dampak penggunaan pada UMKM.
- Lint dijalankan: belum lulus, dengan 31 error dan 3 warning pada berkas aplikasi/skrip yang tidak diubah dalam pekerjaan dokumentasi ini.
- Perbandingan melalui Git pada akar proyek tidak tersedia karena direktori akar tidak memiliki metadata Git. Keluaran yang ditambahkan adalah dokumen ini; kode aplikasi tidak diedit.
- Belum diverifikasi: kondisi lapangan, identitas usaha, penerapan langsung di toko, manfaat terukur, pengujian browser, dan seluruh pengujian proyek. Tidak ada pembacaan data pelanggan atau basis data operasional untuk menyusun dokumen ini.
