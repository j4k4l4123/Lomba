# FreshFlow AI

Implementasi terpadu **FreshFlow AI** menggunakan **Next.js (App Router + TypeScript + Tailwind CSS)**, **PostgreSQL (Supabase)**, dan siap di-deploy ke **Vercel**.

> Aplikasi ini dibuat **tanpa data dummy / seed data** terlebih dahulu sehingga seluruh tabel mulai dalam keadaan kosong dan terisi murni dari input pengguna.

## Fitur yang Tersedia
1. **Audit Gudang (`query_inventory_db`)**
   - Manajemen Master Bahan Baku Segar (`ingredients`) dengan satuan, masa simpan, dan batas aman (*safety stock*).
   - Pencatatan Batch Stok Gudang/Kulkas (`inventory_batches`) dengan tanggal kedaluwarsa (`expires_at`).
   - Klasifikasi otomatis batch: **Segar**, **Hampir Basi (<= 1 hari)**, dan **Kedaluwarsa** (otomatis dikecualikan dari stok layak pakai).
2. **Menu & Resep / Bill of Materials (`menus` & `recipe_items`)**
   - Pengaturan daftar menu beserta takaran gramasi/satuan bahan baku per 1 porsi.
3. **Kalkulasi Kebutuhan Belanja Bersih (`calculate_bom_needs`)**
   - Menghitung total kebutuhan bahan baku dari rencana/prediksi porsi per menu, lalu menguranginya dengan **stok layak pakai** di gudang (mengabaikan batch kedaluwarsa).
4. **Retur Barang, Bahan & Alat ke Supplier (`suppliers`, `supplier_returns`, `supplier_return_items`)**
   - Manajemen Master Supplier (nama, PIC, telepon/WA, email, alamat) yang terpadu dengan Fitur Pengaman.
   - Pengajuan retur multi-item untuk kategori **Bahan Baku**, **Barang / Kemasan**, dan **Alat / Peralatan** dengan alasan & resolusi klaim (tukar barang, potong tagihan, atau refund).
   - **Asisten Retur Otomatis**: mendeteksi batch bahan kedaluwarsa / hampir basi dari Audit Gudang dan opsi pengurangan stok batch otomatis saat retur diajukan.
   - Pelacakan status retur (`Draft` → `Diajukan` → `Disetujui` → `Dikirim` → `Selesai` / `Ditolak`), generator draf pesan WhatsApp/Email siap salin, dan cetak Berita Acara / Nota Retur.
5. **Fitur Pengaman (`suppliers`, `supplier_catalog`, `ingredient_price_history`, `sales_transactions`, `draft_purchase_orders`, `po_reminders`)**
   - **Price Spike Alert (>15%)**: deteksi otomatis lonjakan harga bahan baku dibanding rata-rata riwayat mingguan.
   - **Fallback Supplier Switching**: peralihan otomatis ke pemasok cadangan berdasarkan prioritas, status API, dan kecukupan stok.
   - **Filter Anomali Pesanan Besar**: menyaring lonjakan transaksi katering/event/bulk agar tidak mendistorsi prediksi kebutuhan harian.
   - **Pengingat Persetujuan Bertingkat** mencatat pengingat draf pesanan pukul 21.00 dan 22.00 WIB saat evaluasi dijalankan. Pesan WhatsApp berupa draf.
6. **Live Chat Client Realtime (`chat_sessions`, `chat_messages`)**
   - Halaman pelanggan `/chat` dan tombol **Hubungi tim** terhubung ke **Pesan masuk**. Admin dapat menyalin tautan, membalas, mencari, menutup, dan membuka kembali percakapan.

## Pengelolaan stok

1. Buka **Stok gudang**, tambahkan bahan, lalu pilih **Catat stok masuk**. Pisahkan batch menurut lokasi dan tanggal kedaluwarsa.
2. Pilih **Stok keluar** pada bahan. Pilihan otomatis mengambil batch dengan tanggal kedaluwarsa terdekat terlebih dahulu (FEFO). Untuk mengambil dari lokasi tertentu, pilih batch secara manual. Periksa perubahan saldo sebelum menyimpan.
3. Untuk stok opname, buka **Rincian batch** → **Koreksi**. Masukkan jumlah fisik akhir dan alasan koreksi. Batch dengan saldo akhir nol keluar dari daftar aktif dan tetap tercatat di riwayat.
4. Buka **Riwayat stok** untuk mencari di antara 100 perubahan batch terbaru, termasuk saldo awal saat migrasi, penerimaan, pemakaian, pembuangan, retur, koreksi, perubahan eksternal dan penghapusan.

Saldo menggunakan maksimal tiga desimal. Stok keluar mengikuti tanggal hari ini di WIB, meskipun tanggal audit diubah. Jika saldo salah satu batch berubah sejak pratinjau, semua perubahan transaksi ditolak. Muat ulang stok dan periksa ulang jumlahnya.

Tanpa variabel Supabase, `npm run dev` memakai PostgreSQL sementara (PGlite) untuk gudang. Data uji hilang saat server dimulai ulang. Mode ini tidak tersedia di produksi. Untuk menyimpan stok di Supabase, jalankan `006_mutasi_stok.sql` setelah migrasi lama. Migrasi mencatat saldo awal tanpa mengubah jumlah stok yang ada. Hak akses mengikuti kebijakan prototipe gudang dari migrasi 001.

## Laporan gudang

1. Di **Stok gudang → Catat stok masuk**, masukkan harga beli per satuan bahan. Misalnya, untuk 10 kg seharga Rp125.000, masukkan jumlah 10 dan harga 12500. Gunakan satu batch untuk tiap harga dan lokasi. Harga yang belum diketahui bisa dikosongkan. Harga 0 berarti gratis.
2. Untuk batch lama, buka **Rincian batch → Isi harga beli** atau **Ubah harga**. Perubahan harga berlaku pada saldo tersisa dan mutasi berikutnya. Riwayat tetap memakai harga saat transaksi dicatat.
3. Pilih **Stok keluar → Digunakan** untuk mencatat pemakaian aktual. Opsi otomatis mengambil batch layak pakai yang paling dekat kedaluwarsa terlebih dahulu. Untuk bahan yang benar-benar dibuang, pilih **Stok keluar → Terbuang** atau **Buang** pada rincian batch. Pilih satu batch, isi jumlah dan alasan. Batch kedaluwarsa tetap ada di gudang hingga dikeluarkan.
4. Buka **Dapur → Laporan gudang**. Filter lokasi berlaku pada saldo dan mutasi. Nilai stok saat ini adalah jumlah sisa tiap batch dikalikan harga beli masing-masing, dengan rincian per lokasi, bahan, dan kelayakan. Tanggal audit dan periode laporan tidak mengubah saldo saat ini.
5. Bagian **Pemakaian dan bahan terbuang** memuat seluruh mutasi dalam rentang tanggal WIB, awalnya dari tanggal 1 bulan berjalan sampai hari ini. Persentase terbuang per bahan = jumlah terbuang ÷ (jumlah digunakan + terbuang) × 100%. Jumlah dipisahkan per satuan. Retur, koreksi, penghapusan, dan rencana belanja tidak masuk hitungan.

Batch atau mutasi tanpa harga tetap dihitung dalam jumlah bahan. Laporan menandai nilai rupiah yang belum lengkap. Jika saldo atau harga berubah setelah pratinjau, muat ulang stok sebelum menyimpan. Laporan ini tidak membuat jurnal pembukuan.

Untuk Supabase, jalankan `012_laporan_gudang.sql` setelah 011. Stok keluar lama masuk kategori digunakan, kecuali retur yang dapat dicocokkan dengan dokumen retur. Harga lama tidak diisi otomatis. Mode lokal memakai migrasi yang sama dan datanya hilang saat server dimulai ulang.

## Retur dan saldo gudang

1. Buka **Retur & pemasok → Pemasok** untuk menambah kontak. Daftar ini dipakai bersama dengan **Pengadaan**. Di mode lokal, beranda juga menampilkan ringkasan stok, pengadaan, retur, dan pesan masuk.
2. Pilih **Retur** dari rincian batch yang sudah atau hampir kedaluwarsa di **Stok gudang**, atau buka **Retur & pemasok → Ajukan retur**. Periksa pemasok, tanggal, jumlah dan satuan. Untuk barang atau alat, isi rincian tanpa menautkan batch.
3. Centang **Kurangi stok saat retur diajukan** untuk bahan yang dikeluarkan dari gudang. Pratinjau menjumlahkan semua baris yang dipotong dari batch yang sama. **Simpan sebagai draf** tidak mengubah atau mencadangkan stok.
4. Ajukan dari daftar draf atau langsung dari formulir. Aplikasi memeriksa kembali saldo dan menyimpan seluruh perubahan dalam satu transaksi. Bila saldo berubah, muat ulang data dan tinjau lagi. Cari nomor retur di **Stok gudang → Riwayat stok** untuk melihat saldo sebelum dan sesudah pengajuan.
5. Hubungi pemasok secara manual. Perubahan status setelah pengajuan tidak mengubah stok lagi, termasuk ketika retur ditolak atau dikembalikan ke draf. Jika barang kembali, periksa kondisinya lalu catat stok masuk sesuai jumlah fisik. Hanya draf yang belum mengurangi stok yang dapat dihapus. Retur tidak membuat jurnal pembukuan.

Untuk Supabase, jalankan `011_retur_stok.sql` setelah 010 dan isi `SUPABASE_SERVICE_ROLE_KEY` khusus server. Migrasi mempertahankan pemotongan yang sudah terjadi pada draf lama. Penulisan dokumen retur melalui API menggunakan fungsi database khusus server. Dasbor dan API retur masih mengikuti model akses prototipe, jadi batasi akses ke tim internal. Di mode lokal, data retur dan pemasok ikut hilang saat server dimulai ulang.

## Pemicu otomatis

Buka **Dapur → Pemicu otomatis**. Kedua pemicu dapat dijeda secara terpisah. Pilih **Simpan pengaturan** setelah mengubah jam atau sakelar.

- **Jadwal harian** berjalan sekali per tanggal WIB, awalnya pukul 20.00. Jika penjadwal terlambat, pemeriksaan dijalankan saat aktif kembali pada hari yang sama. Mengubah jam sesudah laporan terbit tidak menggandakan laporan hari itu.
- **Pemicu stok kritis** memeriksa saldo akhir setelah mutasi atau perubahan batas aman. Stok kedaluwarsa tidak dihitung. Setiap bahan memiliki paling banyak satu peringatan aktif sampai stok pulih atau bahan dihapus. Saat pemicu dijeda, peringatan lama tetap bisa berakhir.
- **Periksa sekarang** mencatat laporan manual terpisah. Buka rincian untuk melihat stok di bawah batas aman, batch yang kedaluwarsa hari ini atau besok, serta batch yang sudah kedaluwarsa. Periksa stok yang sudah kritis sebelum pemicu diaktifkan dengan cara ini.
- Riwayat menampilkan 30 aktivitas terakhir. Hasil hanya muncul di dasbor. Pemeriksaan tidak mengubah persediaan, membuat pesanan, atau mengirim pesan.

Di mode lokal, penjadwal mulai saat server pertama kali mengakses data gudang dan memeriksa jadwal setiap 30 detik selama server pengembangan berjalan. Pengaturan dan riwayat lokal ikut hilang saat server dimulai ulang.

Untuk Supabase, jalankan `007_otomasi_gudang.sql` setelah 006. Migrasi mendaftarkan tugas `freshflow-stock-check` setiap menit jika `pg_cron` tersedia. Pastikan tugas aktif di [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart). Dasbor memberi peringatan jika penjadwal belum aktif atau tidak terdeteksi selama lebih dari 150 detik. Jika ekstensi belum tersedia, aktifkan Cron lalu jalankan ulang 007.

Di server, isi `SUPABASE_SERVICE_ROLE_KEY` dan kunci acak panjang `AUTOMATION_ADMIN_KEY`. Masukkan hanya kunci admin otomasi saat menyimpan pengaturan atau memeriksa manual. Seperti data stok, riwayat dapat dibaca pengunjung dasbor. Batasi akses dasbor ke tim internal.

## Prediksi permintaan

1. Buat menu di **Dapur → Menu & resep**. Buka **Prediksi permintaan** lalu catat penjualan per transaksi. Transaksi dari **Pengadaan** yang memiliki menu ikut terbaca, jadi cukup masukkan satu kali.
2. Pilih salah satu tanggal pada grafik tujuh hari mulai besok. Buka **Dasar prediksi** untuk melihat total penjualan per hari, jumlah transaksi yang disaring, dan perbandingan metode jika datanya cukup.
3. Pilih **Gunakan di rencana belanja** untuk membawa porsi menu yang punya resep. Koreksi jumlahnya bila perlu, tambahkan pesanan khusus, lalu pilih **Hitung belanja**. Stok dinilai pada tanggal pilihan. Saldo gudang dan tanggal audit utama tetap sama.

Agen menghitung ulang saat halaman prediksi dibuka, setelah mencatat penjualan, atau saat memilih **Muat ulang**. Agen memakai 28 hari penuh terakhir di WIB. Penyaring per menu mengeluarkan katering, acara, partai besar, penanda anomali manual, dan transaksi di atas tiga kali median bila tersedia minimal tiga transaksi reguler. Hari tanpa catatan dilewati. Akibatnya, perkiraan bisa terlalu tinggi untuk menu yang jarang laku.

Perkiraan awal memakai rata-rata hingga tujuh hari penjualan terbaru per menu. Agen membandingkan selisih absolut rata-rata metode ini dengan pola hari yang sama dalam seminggu. Setiap hari pembanding hanya memakai total harian sebelumnya. Metode mingguan dipilih bila selisihnya lebih kecil, ada minimal tiga hari pembanding, dan ada sedikitnya dua catatan untuk hari yang dituju. Menu tanpa penjualan reguler tidak diberi angka. Data kurang dari tujuh hari atau tanpa penjualan reguler dalam seminggu terakhir ditandai **Data terbatas**.

Perhitungan berjalan di server tanpa layanan AI eksternal. Supabase menggunakan tabel dari migrasi 001 dan 003. Mode lokal menggunakan database sementara yang sama dengan gudang. Menu, resep, dan transaksi uji hilang saat server dimulai ulang.

## Pemasok, draf pembelian, dan persetujuan

1. Buka **Pengadaan → Pemasok**. Tambahkan pemasok dan simpan harga satuan, stok, serta ketersediaan tiap bahan di katalog. Pilih **Ubah katalog** untuk memperbarui penawaran. Pemasok nonaktif atau dengan koneksi selain online tidak dipilih.
2. Dari hasil **Rencana belanja**, klik **Buat draf pembelian**. Hanya kebutuhan bersih yang positif akan terbawa. Untuk pengajuan manual, buka **Pengadaan → Draf & persetujuan → Buat draf PO**.
3. Isi nama pengaju dan tanggal kebutuhan. Pilihan otomatis mengikuti urutan pemasok utama, prioritas, lalu harga. Setiap baris harus dapat dipenuhi satu pemasok. Pilihan dapat diubah sebelum pengajuan. Satu kali pengajuan menghasilkan satu PO per pemasok, hingga 100 bahan berbeda. Bila ada harga atau ketersediaan yang tidak sesuai, seluruh pengajuan dibatalkan.
4. Buka nomor PO di **Draf & persetujuan**. Tinjau bahan, satuan, jumlah, harga, total dan tanggal. Isi nama peninjau, pilih **Setujui**, **Minta revisi** atau **Tolak**, lalu centang konfirmasi. Revisi dan penolakan wajib disertai alasan. Hanya keputusan pertama yang tersimpan.
5. Untuk revisi, pilih **Perbaiki draf**. Pengajuan pengganti untuk satu pemasok mendapatkan nomor baru yang terhubung dengan draf lama. Draf lama tanpa rincian atau dengan target lewat perlu direvisi sebelum bisa disetujui.

Setelah persetujuan, **Salin pesan pemasok** menyiapkan teks untuk dikirim secara manual. Aplikasi tidak mengirim pesanan, mengurangi stok, atau mencatat pembayaran. Harga dan ketersediaan diperiksa lagi saat persetujuan. Stok pemasok tidak direservasi.

Untuk Supabase, jalankan migrasi `008_pesanan_pembelian.sql` setelah migrasi sebelumnya. Atur `SUPABASE_SERVICE_ROLE_KEY` dan kunci acak panjang `PO_APPROVAL_KEY` di server. Hanya berikan kunci persetujuan kepada peninjau. Nama peninjau diisi manual dan kunci dipakai bersama, sehingga identitas akun per orang belum diverifikasi. Akses baca dasbor dan pengelolaan katalog masih mengikuti kebijakan prototipe. Batasi akses ke tim internal.

Di mode lokal tanpa Supabase, proses persetujuan dapat dicoba tanpa kunci jika `PO_APPROVAL_KEY` belum diatur. Data lokal hilang saat server dimulai ulang.

## Pembukuan otomatis

Buka **Pembukuan** dan pilih bulan jurnal. Pilih transaksi sumber, isi tanggal, nomor bukti serta nama pencatat. Periksa bukti sebelum mengonfirmasi. Jurnal bersifat permanen. Setiap transaksi sumber hanya bisa dicatat sekali per tahap.

| Konfirmasi | Nilai | Debit | Kredit |
| --- | --- | --- | --- |
| Barang diterima dan faktur cocok dengan PO yang disetujui | Total PO | Pembelian bahan | Utang usaha |
| Faktur sudah dilunasi di luar aplikasi | Nilai faktur | Utang usaha | Kas |
| Pembayaran penjualan diterima | Nominal aktual dari bukti | Kas | Penjualan |

Persetujuan PO sendiri tidak membuat jurnal. Penjualan tanpa bukti penerimaan tetap berada dalam daftar pilihan. Faktur dan pelunasan memakai total penuh, tanpa cicilan maupun selisih nilai faktur. Pencatatan tidak memindahkan uang atau mengubah stok fisik.

Kas masuk, kas keluar, arus kas bersih, jurnal dan ekspor CSV mengikuti tanggal transaksi dalam bulan pilihan. Utang saat ini serta daftar PO dan faktur terbuka mencakup seluruh bulan. Untuk mencatat penerimaan penjualan lama, pilih bulan penjualan lalu isi tanggal pembayaran sebenarnya. Setelah konfirmasi, dasbor membuka bulan pembayaran.

Migrasi `009_pembukuan.sql` menyimpan jurnal dan menambahkan harga faktur ke riwayat harga bahan. Supabase memerlukan `SUPABASE_SERVICE_ROLE_KEY` dan `BOOKKEEPING_KEY` khusus server. Kunci pembukuan diperlukan untuk membaca dan menulis jurnal. Mode lokal dapat dipakai tanpa kunci jika variabel tersebut kosong. Nama pencatat diisi manual.

## Pengaman pengadaan

- **Pengadaan → Harga bahan** membandingkan harga dengan rata-rata catatan per bahan dari seluruh pemasok dalam tujuh hari penuh sebelum tanggal audit. Kenaikan di atas 15% memicu peringatan. Jika belum ada acuan, dasbor menandainya.
- **Draf & persetujuan** memeriksa kenaikan harga terhadap tujuh hari penuh sebelum hari ini di WIB, serta bahan yang juga ada pada PO menunggu atau disetujui untuk pemasok dan tanggal yang sama. Untuk melanjutkan persetujuan, periksa semua peringatan, tulis alasan, lalu centang konfirmasi tambahan. Server memeriksa ulang saat keputusan disimpan. Jika peringatan berubah, muat ulang pengadaan dan tinjau kembali.
- **Pesanan besar** menampilkan transaksi khusus dan anomali. Transaksi khusus tetap bisa dibukukan meskipun tidak masuk prediksi reguler.
- **Pengingat PO** menyediakan evaluasi manual dan simulasi pukul 21.00 dan 22.00 WIB. Setiap tahap hanya dicatat satu kali per PO. Simulasi yang disimpan ikut masuk riwayat. Tidak ada pesan eksternal yang dikirim.

Jalankan `010_pengaman_pembelian.sql` setelah 009. Migrasi ini menutup jalur persetujuan lama dan menyimpan peringatan saat keputusan dibuat.

## Coba chat di dua tab
1. Jalankan `npm run dev` dan buka [dasbor](http://localhost:3000/). Pilih **Pesan masuk** di menu Komunikasi.
2. Klik **Buka chat pelanggan**. Masukkan nama dan pesan pertama, lalu pilih **Mulai percakapan**.
3. Kembali ke inbox, pilih pelanggan dan kirim balasan. Balasan muncul otomatis di tab pelanggan. Muat ulang untuk memeriksa riwayat.
4. Klik **Tandai Selesai** untuk menghentikan balasan. **Buka Kembali** mengaktifkan sesi itu lagi.

Tanpa konfigurasi Supabase, server pengembangan menyediakan mode uji chat di memori. Di localhost inbox terbuka untuk uji coba jika `CHAT_ADMIN_KEY` kosong. Isi kunci tersebut untuk menguji login admin. Gunakan data uji saja. Pesan hilang saat server dimulai ulang. Mode ini tidak tersedia pada build produksi.

### Chat dengan Supabase
- Jalankan migrasi sampai `005_chat_pelanggan.sql`. Pada proyek yang sudah menjalankan 001–004, cukup jalankan 005. Migrasi ini mencabut akses langsung browser ke tabel chat dan mempertahankan pesan lama. Sesi pelanggan lama yang hanya menyimpan ID di localStorage perlu memulai percakapan baru.
- Selain kedua variabel publik di bawah, siapkan `SUPABASE_SERVICE_ROLE_KEY` dan kunci acak panjang `CHAT_ADMIN_KEY` di server. Jangan gunakan awalan `NEXT_PUBLIC_` untuk kedua rahasia tersebut. Setelah mulai ulang, masukkan **kunci admin chat** di **Pesan masuk**. Jangan gunakan kunci service role untuk login.
- Cookie HttpOnly pelanggan berlaku 30 hari di browser yang sama. Cookie inbox terpisah dan berlaku 8 jam. Gunakan HTTPS untuk produksi. **Salin tautan chat** hanya membagikan alamat `/chat`, tanpa ID atau riwayat pelanggan.
- [Supabase Realtime Broadcast](https://supabase.com/docs/guides/realtime/broadcast) mengirim sinyal perubahan tanpa konten pesan. Browser mengambil data dari API. Jika Realtime terputus, percakapan diperbarui setiap 2,5 detik.
- Pembatasan akses ini hanya berlaku pada chat. Dasbor dan API gudang lain masih menggunakan akses prototipe. Lindungi rute internal dan kebijakan tabel lainnya sebelum membuka aplikasi ke internet.

## Setup Database Supabase (PostgreSQL)
1. Buat project baru di [Supabase](https://supabase.com).
2. Buka **SQL Editor** di dashboard Supabase, lalu jalankan isi file migrasi secara berurutan:
   - `supabase/migrations/001_audit_gudang_dan_resep.sql`
   - `supabase/migrations/002_live_chat_client.sql`
   - `supabase/migrations/003_fitur_pengaman.sql`
   - `supabase/migrations/004_retur_bahan_baku.sql`
   - `supabase/migrations/005_chat_pelanggan.sql`
   - `supabase/migrations/006_mutasi_stok.sql`
   - `supabase/migrations/007_otomasi_gudang.sql`
   - `supabase/migrations/008_pesanan_pembelian.sql`
   - `supabase/migrations/009_pembukuan.sql`
   - `supabase/migrations/010_pengaman_pembelian.sql`
   - `supabase/migrations/011_retur_stok.sql`
   - `supabase/migrations/012_laporan_gudang.sql`
3. Salin `.env.example` menjadi `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
4. Isi `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` (dari **Project Settings → API**).

## Menjalankan Secara Lokal
```bash
npm ci --legacy-peer-deps
npm test
npm run dev
```
Buka `http://localhost:3000`.

## Deploy ke Vercel
1. Push repository ke GitHub (atau import langsung lewat Vercel CLI).
2. Di **Vercel Project Settings → Environment Variables**, tambahkan:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - Untuk chat, `SUPABASE_SERVICE_ROLE_KEY` dan `CHAT_ADMIN_KEY` (khusus server)
   - Untuk pemicu otomatis, `SUPABASE_SERVICE_ROLE_KEY` dan `AUTOMATION_ADMIN_KEY` (khusus server)
   - Untuk PO, `SUPABASE_SERVICE_ROLE_KEY` dan `PO_APPROVAL_KEY` (khusus server)
   - Untuk menyimpan retur, `SUPABASE_SERVICE_ROLE_KEY` (khusus server)
   - Untuk pembukuan, `SUPABASE_SERVICE_ROLE_KEY` dan `BOOKKEEPING_KEY` (khusus server)
3. Deploy!
