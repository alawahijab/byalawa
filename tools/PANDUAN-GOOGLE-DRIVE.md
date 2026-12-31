# Hubungkan Google Drive (bukti bayar tanpa Google Sheet)

Setelah dipasang **sekali** oleh pemilik platform, setiap brand cukup klik
**Pengaturan → Profil toko → Pesanan online → Hubungkan Google Drive**.
Pesanan dari katalog brand itu masuk langsung ke dashboard-nya, dan foto bukti bayar
tersimpan di folder **"Bukti Bayar <nama brand>"** di Google Drive brand itu sendiri.

> Client Secret Google **jangan** dikirim lewat chat dan **jangan** ditulis di file mana pun di GitHub.
> Isi hanya di Supabase → Edge Functions → Secrets.

---

## A. Google Cloud (sekali saja, pakai akun Google bisnis kamu)

1. Buka https://console.cloud.google.com → pilih project di atas → **New project** → nama `ALAWA Seller Studio` → Create.
2. Menu **APIs & Services → Library** → cari **Google Drive API** → **Enable**.
3. Menu **Google Auth Platform** (dulu "OAuth consent screen") → **Get started**:
   - App name: `ALAWA Seller Studio`, User support email: email kamu
   - Audience: **External**
   - Contact email: email kamu → Create
4. **Branding**:
   - Application home page: `https://alawahijab.github.io/byalawa/`
   - Privacy policy: `https://alawahijab.github.io/byalawa/privacy.html`
   - Authorized domains: tambahkan `alawahijab.github.io` dan `cdmwvtnlalzyykxlpleu.supabase.co`
   - Save
5. **Data Access** → **Add or remove scopes** → centang `openid`, `.../auth/userinfo.email`,
   dan ketik manual `https://www.googleapis.com/auth/drive.file` → Update → Save.
   (Izin ini hanya untuk file yang dibuat aplikasi; tidak bisa membaca file lain di Drive brand.)
6. **Clients** → **Create client** → Application type **Web application** → nama bebas →
   **Authorized redirect URIs**: `https://cdmwvtnlalzyykxlpleu.supabase.co/functions/v1/drive/callback`
   → Create. Simpan **Client ID** dan **Client secret** (dipakai di langkah B3).
7. **Audience** → **Publish app** → Confirm (status jadi **In production**).
   Kalau masih "Testing", koneksi brand putus sendiri tiap 7 hari.

## B. Supabase (sekali saja)

1. **SQL Editor** → tempel seluruh isi `supabase/schema.sql` → Run (aman dijalankan ulang).
2. **Edge Functions** → **Deploy a new function** → **Via Editor** → nama fungsi persis `drive` →
   hapus contoh kode, tempel seluruh isi `supabase/functions/drive/index.ts` → **Deploy**.
   Lalu buka fungsi `drive` → **Details / Settings** → **matikan "Verify JWT"** → Save
   (pembeli tidak login; login dashboard dicek sendiri oleh fungsinya).
3. **Edge Functions → Secrets** → Add:
   - `GOOGLE_CLIENT_ID` = Client ID dari A6
   - `GOOGLE_CLIENT_SECRET` = Client secret dari A6

## C. Coba

1. Login ke dashboard brand (owner) → **Pengaturan → Profil toko → Pesanan online**.
2. Kotak "Google Drive untuk bukti bayar" → **Hubungkan Google Drive** → pilih akun → centang izin Drive → Izinkan.
3. Kembali ke dashboard: tertulis "Terhubung ke …". Buat pesanan percobaan dari katalog brand itu,
   kirim bukti bayar → foto muncul di folder "Bukti Bayar <nama brand>" di Drive, pesanan jadi **Lunas**.

Kalau kotak itu menulis "Fitur ini belum disiapkan di server", berarti langkah B2/B3 belum selesai.
