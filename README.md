# ALAWA — Katalog Hijab & Seller Studio

Aplikasi satu halaman (HTML, CSS, JS murni, tanpa build). Semua ada di **`index.html`**:

| Alamat | Isi |
|---|---|
| `index.html` | Toko/katalog: filter kategori & warna, cari, status stok per warna, keranjang, pesan via WhatsApp, form reseller |
| `index.html#lacak` | Bagian **Cek Status Pesanan** di halaman katalog (kode pesanan + no. WA), plus pesanan terakhir dari HP-nya |
| `index.html#login` | Login admin |
| `index.html#admin/dashboard` | Dashboard: Dashboard, Pesanan, Produk, Inventori, Keuangan, Laporan, Reseller, Pengaturan |

## Akun
Tidak ada akun bawaan dan tidak ada pendaftaran: tombol **Masuk** hanya menampilkan form login.
Akun pemilik di perangkat baru dibuat oleh pemilik sendiri. Akun lain (admin / staff gudang) ditambahkan dari Pengaturan → Pengguna.

## Database (Supabase)
Semua toko, akun & peran, produk, pesanan, keuangan, stok, reseller dan riwayat aktivitas tersimpan di **satu database Supabase**
(alamat & kunci publishable di `js/config.js`; `enabled: true` untuk menyalakan).
- Skema & aturan akses: `supabase/schema.sql`, jalankan ulang seluruh isinya di SQL Editor setiap kali file ini berubah (aman diulang).
- Login tetap memakai username. Akun dibuat oleh owner (Pengaturan → Pengguna), tidak ada pendaftaran bebas.
- Hak akses dijaga di database (Row Level Security): staff hanya stok, produk & status pesanan; token GitHub hanya owner/admin; tiap toko hanya melihat datanya sendiri.
- Hemat egress: pembeli membaca katalog dari GitHub Pages (tidak memakai Supabase); dashboard menyimpan salinan di perangkat dan hanya mengambil/mengirim baris yang berubah; cek perubahan tiap 60 detik saat dashboard terbuka.
- Pindah dari data lama di browser: owner toko utama cukup **masuk seperti biasa** di perangkat yang berisi data → semua toko & akun ikut pindah otomatis (password tetap sama). Data lama tetap disimpan di browser dengan nama `alawa_legacy_*` sebagai cadangan.
- Jangan pernah menaruh `service_role` / `secret` key di repo.

## Alur pesanan
1. Pelanggan checkout di toko → pesan WhatsApp terkirim berisi kode `WEB-XXXXXX`.
2. Admin: Pesanan → Pesanan Baru → **Tempel pesan WhatsApp** → formulir terisi otomatis.
3. Admin ubah status (Diproses → Dikirim + resi → Selesai). Stok otomatis berkurang/kembali.
4. Data dipublish → pelanggan melihat statusnya di menu **Pesanan Saya**.

## Publish ke website
Data dashboard tersimpan di browser admin. Pembeli membaca 2 file:
- `data/catalog.json`: produk, harga, stok (tanpa HPP)
- `data/status.json`: status pesanan (tanpa nama/no. HP/alamat; tiap pesanan hanya bisa dibuka dengan kode + no. WA)

Website ter-update **otomatis**: login sebagai owner, tempel token GitHub di kartu **Hubungkan dashboard ke website** (muncul sekali di Dashboard). Setelah itu setiap perubahan produk, stok & status pesanan langsung dipublish.

Backup otomatis seminggu sekali (file `alawa-backup-*.json` masuk folder Download). Ganti laptop/browser: buat akun owner, lalu Pengaturan → Akun saya → **Pulihkan dari file backup**.

## Struktur
```
index.html
css/style.css (toko)   css/admin.css (login & dashboard)
js/db.js     data, login, status publik (mode browser)
js/cloud.js  database Supabase + sinkron (aktif bila js/config.js enabled)
js/config.js alamat & kunci publishable Supabase
js/colors.js kamus warna (ketik nama → kode warna)
js/shop.js   toko & Pesanan Saya
js/admin.js  dashboard
js/charts.js grafik
js/app.js    router satu halaman
data/catalog.json  data/status.json
supabase/schema.sql
```

## Auto simpan ke GitHub
Klik 2x **AUTO-SIMPAN-GITHUB.bat**. Selama jendelanya terbuka, setiap file yang kamu simpan otomatis dikirim ke GitHub (±5 detik). Tutup jendelanya untuk berhenti.

## Pesanan online (keranjang langsung masuk dashboard)
Lihat **tools/PANDUAN-PESANAN-ONLINE.md** (Google Sheets + Apps Script, gratis).
