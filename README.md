# FreshFlow AI — Audit Gudang, Kalkulasi Resep (BOM) & Retur Supplier

Implementasi **FreshFlow AI** menggunakan **Next.js (App Router + TypeScript + Tailwind CSS)**, **PostgreSQL (Supabase)**, dan siap di-deploy ke **Vercel**.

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
   - Manajemen Master Supplier (nama, PIC, telepon/WA, email, alamat).
   - Pengajuan retur multi-item untuk kategori **Bahan Baku**, **Barang / Kemasan**, dan **Alat / Peralatan** dengan alasan & resolusi klaim (tukar barang, potong tagihan, atau refund).
   - **Asisten Retur Otomatis**: mendeteksi batch bahan kedaluwarsa / hampir basi dari Audit Gudang dan opsi pengurangan stok batch otomatis saat retur diajukan.
   - Pelacakan status retur (`Draft` → `Diajukan` → `Disetujui` → `Dikirim` → `Selesai` / `Ditolak`), generator draf pesan WhatsApp/Email siap salin, dan cetak Berita Acara / Nota Retur.

## Setup Database Supabase (PostgreSQL)
1. Buat project baru di [Supabase](https://supabase.com).
2. Buka **SQL Editor** di dashboard Supabase, lalu jalankan isi file migrasi secara berurutan:
   - `supabase/migrations/001_audit_gudang_dan_resep.sql`
   - `supabase/migrations/002_retur_bahan_baku.sql`
3. Salin `.env.example` menjadi `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
4. Isi `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` (dari **Project Settings → API**).

## Menjalankan Secara Lokal
```bash
npm install
npm test
npm run dev
```
Buka `http://localhost:3000`.

## Deploy ke Vercel
1. Push folder `freshflow-ai` ke repository GitHub (atau import langsung lewat Vercel CLI).
2. Di **Vercel Project Settings → Environment Variables**, tambahkan:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - (Opsional) `SUPABASE_SERVICE_ROLE_KEY`
3. Deploy!
