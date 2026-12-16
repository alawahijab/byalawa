/* =========================================================
   ALAWA — Router satu halaman
   index.html          -> Toko / katalog
   index.html#lacak    -> Toko, langsung ke bagian "Cek Status Pesanan"
   index.html#login    -> Login admin
   index.html#admin/…  -> Dashboard admin (wajib login)
   ========================================================= */
(function () {
  'use strict';
  const { DB } = Alawa;
  const $ = (s) => document.querySelector(s);
  let mode = null;
  let loginBound = false;

  function wanted() {
    const h = location.hash.slice(1);
    if (h === 'login' || h.startsWith('admin')) return DB.session() ? 'admin' : 'login';
    return 'shop';
  }

  async function apply() {
    const m = wanted();
    if (m !== mode) {
      if (m !== 'shop') await DB.init();
      $('#cssShop').disabled = m !== 'shop';
      $('#cssAdmin').disabled = m === 'shop';
      $('#shopApp').hidden = m !== 'shop';
      $('#loginApp').hidden = m !== 'login';
      $('#adminApp').hidden = m !== 'admin';
      document.body.className = 'mode-' + m; // jangan pakai nama class layout (mis. "admin")
      if (m === 'shop' && mode) ShopApp.reload();
      if (m === 'login') bindLogin();
      mode = m;
      window.scrollTo(0, 0);
    }
    if (m === 'admin') {
      if (!location.hash.startsWith('#admin/')) { location.replace('#admin/dashboard'); return; }
      await AdminApp.start();
      AdminApp.route();
    } else if (m === 'login') {
      if (location.hash !== '#login') history.replaceState(null, '', '#login');
      const setup = DB.needsSetup();
      $('#loginForm').hidden = setup;
      $('#setupForm').hidden = !setup;
      $('#toLogin').hidden = !DB.hasTrial();
      $('#toSetup').hidden = !setup;
      document.title = (setup ? 'Buat Akun' : 'Masuk') + ' — ALAWA Seller Studio';
      setTimeout(() => (setup ? $('#setupForm').name : $('#username')).focus(), 50);
    } else if (location.hash === '#lacak') {
      ShopApp.openAccount();
    }
  }

  function bindLogin() {
    if (loginBound) return;
    loginBound = true;
    const form = $('#loginForm'), err = $('#loginError');
    let attempts = 0;
    $('#passToggle').addEventListener('click', (e) => {
      const p = $('#password');
      p.type = p.type === 'password' ? 'text' : 'password';
      e.target.textContent = p.type === 'password' ? 'Lihat' : 'Tutup';
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#loginBtn');
      btn.disabled = true; err.hidden = true;
      const s = await DB.login(form.username.value, form.password.value);
      if (s) { form.reset(); btn.disabled = false; location.hash = 'admin/dashboard'; return; }
      attempts++;
      err.textContent = 'Username atau password salah.';
      err.hidden = false;
      setTimeout(() => (btn.disabled = false), attempts > 3 ? 3000 : 400);
    });

    // Pulihkan dari file backup (mis. ganti laptop / riwayat browser terhapus)
    const rf = $('#restoreFile');
    document.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', () => rf.click()));
    rf.addEventListener('change', async () => {
      const file = rf.files[0]; rf.value = '';
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data.products || !data.orders || !data.users) throw new Error('format tidak dikenali');
        if (!confirm('Semua data di browser ini akan diganti dengan isi file backup. Lanjutkan?')) return;
        DB.data = data; DB.save();
        alert('Data berhasil dipulihkan. Silakan masuk dengan akun yang ada di backup.');
        location.reload();
      } catch (e) { alert('File backup tidak valid: ' + e.message); }
    });

    // pindah antara form buat akun <-> masuk (akun coba)
    document.querySelector('[data-show-login]').addEventListener('click', () => { $('#setupForm').hidden = true; $('#loginForm').hidden = false; $('#username').focus(); });
    document.querySelector('[data-show-setup]').addEventListener('click', () => { $('#loginForm').hidden = true; $('#setupForm').hidden = false; });

    // Pertama kali: buat akun pemilik
    const setupForm = $('#setupForm'), setupErr = $('#setupError');
    setupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setupErr.hidden = true;
      const f = setupForm;
      if (f.password.value !== f.password2.value) {
        setupErr.textContent = 'Password tidak sama.'; setupErr.hidden = false; return;
      }
      try {
        await DB.createOwner(f.name.value, f.username.value, f.password.value);
        f.reset();
        location.hash = 'admin/dashboard';
      } catch (err) {
        setupErr.textContent = err.message; setupErr.hidden = false;
      }
    });
  }

  window.addEventListener('hashchange', apply);

  // Tampilkan halaman setelah isi pertama selesai dirender + font termuat (maks. ±1,5 detik menunggu font)
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  apply()
    .then(() => (mode === 'shop' ? ShopApp.ready : null))
    .then(() => Promise.race([document.fonts ? document.fonts.ready : null, wait(1500)]))
    .catch(() => {})
    .then(() => document.documentElement.classList.toggle('booting', false));
})();
