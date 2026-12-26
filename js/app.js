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

  // Dashboard hanya terbuka di tab yang baru saja login. Begitu tab itu membuka
  // katalog (atau tab/browser ditutup), harus login lagi -> pengunjung katalog
  // tidak bisa tahu / masuk ke dashboard walau di perangkat yang sama.
  const UNLOCK = 'alawa_unlock_v1';
  const unlocked = () => { try { return sessionStorage.getItem(UNLOCK) === '1'; } catch (e) { return false; } };
  const lock = (on) => { try { on ? sessionStorage.setItem(UNLOCK, '1') : sessionStorage.removeItem(UNLOCK); if (on) { sessionStorage.removeItem('alawa_txt_open'); localStorage.removeItem('alawa_txt_open'); } } catch (e) {} };

  function wanted() {
    const h = location.hash.slice(1);
    if (h === 'login' || h === 'setup' || h.startsWith('admin')) return DB.session() && unlocked() ? 'admin' : 'login';
    return 'shop';
  }

  const html = document.documentElement;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // tunggu stylesheet benar-benar siap dipakai (maks. 2 detik)
  const cssReady = (link) => new Promise((r) => {
    try { if (link.sheet && link.sheet.cssRules) return r(); } catch (e) { return r(); }
    link.addEventListener('load', r, { once: true }); link.addEventListener('error', r, { once: true }); setTimeout(r, 2000);
  });

  async function apply() {
    const m = wanted();
    if (m === 'shop') lock(false);
    if (m !== mode) {
      const switching = mode !== null; // pindah halaman (bukan buka pertama)
      if (switching) html.classList.toggle('booting', true); // sembunyikan sesaat, tidak ada tampilan setengah jadi
      if (m !== 'shop') await DB.init();
      const css = m === 'shop' ? $('#cssShop') : $('#cssAdmin');
      $('#cssShop').media = m === 'shop' ? 'all' : 'not all';
      $('#cssAdmin').media = m === 'shop' ? 'not all' : 'all';
      $('#shopApp').hidden = m !== 'shop';
      $('#loginApp').hidden = m !== 'login';
      $('#adminApp').hidden = m !== 'admin';
      document.body.className = 'mode-' + m; // jangan pakai nama class layout (mis. "admin")
      const reloading = m === 'shop' && mode ? ShopApp.reload() : null;
      if (m === 'login') bindLogin();
      mode = m;
      window.scrollTo(0, 0);
      if (switching) reveal = Promise.all([cssReady(css), reloading]).catch(() => {});
    }
    try { await route(m); } finally {
      // tampilkan lagi setelah css siap + isi halaman selesai dirender
      if (reveal) { const r = reveal; reveal = null; await r; await frame(); html.classList.toggle('booting', false); }
    }
  }
  let reveal = null;

  async function route(m) {
    if (m === 'admin') {
      if (!location.hash.startsWith('#admin/')) { location.replace('#admin/dashboard'); return; }
      await AdminApp.start();
      AdminApp.route();
    } else if (m === 'login') {
      // Tombol "Masuk" selalu membuka form login. Form buat akun pemilik hanya lewat alamat
      // rahasia #setup dan hanya bila perangkat ini belum punya akun sama sekali.
      const setup = location.hash === '#setup' && DB.needsSetup();
      if (!setup && location.hash !== '#login') history.replaceState(null, '', '#login');
      $('#loginForm').hidden = setup;
      $('#setupForm').hidden = !setup;
      $('#toLogin').hidden = !DB.hasTrial();
      $('#toSetup').hidden = true;
      // form login selalu kosong (tidak menampilkan akun yang terakhir dipakai)
      const clearLogin = () => { const f = $('#loginForm'); if (document.activeElement && f.contains(document.activeElement) && f.username.value) return;
        f.reset(); $('#password').type = 'password'; $('#passToggle').textContent = 'Lihat'; $('#loginError').hidden = true; };
      clearLogin(); setTimeout(clearLogin, 400);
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
    // preview di localhost / file: database online sengaja tidak dipakai
    const cfg = window.ALAWA_CLOUD || {}, isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:';
    if (cfg.enabled && isLocal && localStorage.getItem('alawa_cloud_test') !== '1') $('#localNote').hidden = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#loginBtn');
      btn.disabled = true; err.hidden = true;
      let s = null, msg = 'Username atau password salah.';
      const pw = form.password.value;
      try { s = await DB.login(form.username.value, pw); if (!s && pw.trim() !== pw) s = await DB.login(form.username.value, pw.trim()); }
      catch (ex) { msg = ex.message; }
      if (s) { form.reset(); btn.disabled = false; lock(true); location.hash = 'admin/dashboard'; return; }
      attempts++;
      err.textContent = msg;
      err.hidden = false;
      setTimeout(() => (btn.disabled = false), attempts > 3 ? 3000 : 400);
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
        lock(true);
        location.hash = 'admin/dashboard';
      } catch (err) {
        setupErr.textContent = err.message; setupErr.hidden = false;
      }
    });
  }

  window.addEventListener('hashchange', apply);

  // Ikon mata (lihat / sembunyikan) untuk semua kolom password di dashboard
  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  function addEye(inp) {
    if (inp.dataset.eye || inp.id === 'password') return; // #password (login) sudah punya tombol sendiri
    inp.dataset.eye = '1';
    const wrap = document.createElement('span'); wrap.className = 'pw-wrap';
    inp.parentNode.insertBefore(wrap, inp); wrap.appendChild(inp);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'pw-eye'; btn.innerHTML = EYE; btn.setAttribute('aria-label', 'Lihat password'); btn.title = 'Lihat password';
    btn.addEventListener('click', () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.innerHTML = show ? EYE_OFF : EYE;
      btn.title = show ? 'Sembunyikan password' : 'Lihat password'; btn.setAttribute('aria-label', btn.title);
      inp.focus();
    });
    wrap.appendChild(btn);
  }
  const scanEyes = () => document.querySelectorAll('input[type=password]:not([data-eye])').forEach(addEye);
  new MutationObserver(scanEyes).observe(document.body, { childList: true, subtree: true });
  scanEyes();

  // Tampilkan halaman setelah isi pertama selesai dirender + font termuat (maks. ±1,5 detik menunggu font)
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  apply()
    .then(() => (mode === 'shop' ? ShopApp.ready : null))
    .then(() => Promise.race([document.fonts ? document.fonts.ready : null, wait(1500)]))
    .catch(() => {})
    .then(() => document.documentElement.classList.toggle('booting', false));
})();
