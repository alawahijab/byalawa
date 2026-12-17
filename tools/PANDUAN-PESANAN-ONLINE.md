# Pasang Pesanan Online (sekali saja, ±10 menit)

Setelah dipasang:
- Pembeli checkout → pesanan tercatat di Google Sheet kamu + dapat nomor **WEB-0001, WEB-0002, …**
- Dashboard otomatis mengambil pesanan baru tiap 1 menit (status **Pending**).
- Pembeli bisa langsung cek pesanan pakai **nomor pesanan + no. WhatsApp**.
- Form **Kemitraan** (Reseller / Private Label) tercatat di tab **Kemitraan** dan otomatis masuk menu **Reseller** di dashboard (status *Baru*).
- WhatsApp tetap terkirim ke admin seperti biasa.

Tampilan Sheet seperti aplikasi:
- **Pesanan**: dropdown berwarna untuk **Status** (Pending / Diproses / Dikirim / Selesai / Batal), **Pembayaran** (Belum Bayar / DP / Lunas) dan **Kurir**, kolom **No. Resi**, format Rupiah & tanggal, filter di header.
  Kolom No. Resi jadi merah muda kalau status *Dikirim* tapi resi masih kosong.
- **Kemitraan**: dropdown Program & Status (Baru / Dihubungi / Aktif / Nonaktif) + catatan admin.
- **Ringkasan**: jumlah pesanan per status, omzet lunas, belum dibayar, pendaftar baru + grafik, terhitung otomatis.
- **Status sinkron 2 arah**: ubah di dashboard → Sheet ikut berubah; ubah dropdown di Sheet → dashboard ikut
  (stok otomatis dipotong / dikembalikan). Pembeli langsung melihat status & resi terbaru di **Cek Pesanan**.

## 1. Buat Google Sheet
1. Buka **sheets.google.com** (login akun Google toko) → **Kosong** / Blank.
2. Beri nama, misalnya **ALAWA Pesanan**.

## 2. Tempel skrip
1. Di Sheet itu: menu **Ekstensi → Apps Script**.
2. Hapus semua isi kode yang ada, lalu tempel seluruh isi file **tools/google-apps-script.gs**.
3. Di baris paling atas, ganti `GANTI-DENGAN-KATA-RAHASIA` dengan kata rahasia kamu sendiri,
   misalnya `alawa-toko-2026-rahasia` (minimal 12 karakter, jangan dibagikan).
4. Klik ikon **Simpan** (disket).

## 3. Terbitkan (Deploy)
1. Klik **Terapkan / Deploy → Deployment baru / New deployment**.
2. Ikon roda gigi → pilih **Aplikasi web / Web app**.
3. Isi:
   - **Jalankan sebagai / Execute as:** *Saya / Me*
   - **Yang memiliki akses / Who has access:** *Siapa saja / Anyone*
4. Klik **Terapkan / Deploy** → **Izinkan akses** → pilih akun Google kamu →
   jika muncul "Google belum memverifikasi aplikasi ini": klik **Lanjutan / Advanced → Buka (tidak aman) / Go to … (unsafe)** → **Izinkan / Allow**.
   (Aman: ini skrip milikmu sendiri.)
5. Salin **URL aplikasi web** (berakhiran `/exec`).
6. Kembali ke tab Sheet → muat ulang halaman (F5). Muncul menu **ALAWA** di atas → klik
   **ALAWA → Rapikan tampilan semua tab** (izinkan lagi bila diminta). Tab **Ringkasan**, **Pesanan**
   dan **Kemitraan** langsung dibuat dengan tampilan rapi.

## 4. Isi di Dashboard
1. Login sebagai **Owner** → **Pengaturan → Profil toko → Pesanan online**.
2. **Link Google Apps Script:** tempel URL `/exec` tadi.
3. **Kunci rahasia:** isi kata rahasia yang sama dengan langkah 2.3.
4. Klik **Simpan perubahan**. Website ter-update otomatis ±1 menit.
5. Coba: buka website → masukkan produk ke keranjang → **Pesan Sekarang**. Muncul popup terima kasih,
   pesanan masuk ke Sheet, dan dalam ±1 menit masuk ke menu **Pesanan** di dashboard
   (atau klik **Ambil pesanan sekarang**). Nomor pesanan tidak ditampilkan di layar:
   dikirim ke WhatsApp pembeli (langkah 5), atau kamu kirim sendiri dari dashboard
   (detail pesanan → **Kirim update WA**) bila WA otomatis belum dipasang.

## 5. WhatsApp otomatis dari nomor admin (opsional)
Supaya pembeli langsung menerima WA berisi **nomor pesanan** dan pendaftar kemitraan menerima ucapan terima kasih:
1. Daftar di **fonnte.com** → menu **Device** → tambah perangkat dengan nomor WA admin → **Connect** → scan QR
   dari WhatsApp di HP admin (seperti WhatsApp Web).
2. Salin **Token** perangkat itu.
3. Di editor Apps Script, isi bagian atas skrip:
   ```js
   const WA_TOKEN = 'token-dari-fonnte';
   const ADMIN_WA = '6281770921422';   // nomor admin untuk notifikasi pesanan baru (boleh dikosongkan '')
   ```
4. Simpan → pilih fungsi **tesWA** di toolbar → **Jalankan** → izinkan akses (sekali saja).
   WA tes akan masuk ke nomor admin.
5. **Terapkan → Kelola deployment → Edit (pensil) → Versi: Versi baru → Terapkan**.

Catatan: HP admin harus tetap tersambung internet. Fonnte adalah layanan pihak ketiga (bukan resmi WhatsApp);
pakai hanya untuk pesan ke pembeli/pendaftar, jangan untuk broadcast massal, agar nomor aman.

## Catatan
- Kalau skrip diubah, deploy ulang lewat **Terapkan → Kelola deployment → Edit (pensil) → Versi baru**
  supaya URL tetap sama.
- Tab **Pesanan** & **Kemitraan** di Sheet otomatis dibuat saat data pertama masuk, dan bisa dipakai sebagai arsip.
- Yang disimpan di Sheet hanya data yang dikirim pembeli dari website. Produk, stok, pesanan manual & keuangan tetap disimpan di dashboard.
- Kalau dashboard & Sheet sama-sama diubah sebelum sempat sinkron, **perubahan di dashboard yang dipakai**.
- Jangan mengubah urutan atau nama kolom di Sheet; kolom tersembunyi **Data** dipakai dashboard.
- Kalau link belum diisi, checkout tetap jalan seperti dulu (hanya lewat WhatsApp).
