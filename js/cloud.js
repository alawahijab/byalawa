/* =========================================================
   ALAWA — Database Supabase (satu database untuk semua toko)
   Aktif bila js/config.js terisi. Tanpa itu aplikasi memakai penyimpanan browser (db.js).

   Hemat egress:
   - data disimpan juga di perangkat (cache); saat dibuka hanya baris yang berubah yang diambil
   - saat menyimpan hanya baris yang berubah yang dikirim (upload tidak dihitung egress)
   - tanpa koneksi realtime; cek perubahan tiap 60 detik saat dashboard terbuka & aktif
   - pembeli tidak pernah memakai Supabase (katalog dibaca dari GitHub Pages)
   ========================================================= */
(function (global) {
  'use strict';
  const CFG = global.ALAWA_CLOUD || {};
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:';
  // di komputer sendiri (pengujian) hanya aktif bila diminta
  const ON = !!(CFG.enabled && CFG.url && CFG.key) && (!local || localStorage.getItem('alawa_cloud_test') === '1');
  if (!ON || !global.Alawa) return;

  const { DB, uid } = global.Alawa;
  const SESS = 'alawa_cloud_session_v1';   // token login (per tab)
  const ME = 'alawa_cloud_me_v1';          // akun & toko yang sedang login (per tab)
  const CACHE = 'alawa_cache_';            // salinan data toko di perangkat
  const KINDS = ['products', 'orders', 'expenses', 'incomes', 'stockMoves', 'resellers', 'activity'];
  // pengaturan yang tidak boleh dibaca staff / tidak tampil publik
  const SECRET_KEYS = ['github', 'orderKey', 'orderSyncRow', 'partnerSyncRow', 'orderSyncAt', 'importedOrders', 'importedPartners'];
  const LEGACY = ['alawa_db_v1', 'alawa_db_trial_v1'];
  const LEGACY_PREFIX = 'alawa_db_s_';
  const OVERLAP = 15000; // ms: ambil ulang sedikit ke belakang agar tidak ada perubahan yang terlewat

  const readJSON = (s, k) => { try { return JSON.parse(s.getItem(k)); } catch { return null; } };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const str = (x) => JSON.stringify(x === undefined ? null : x);

  /* ---------- Klien REST + Auth (tanpa library) ---------- */
  let sess = readJSON(sessionStorage, SESS), refreshing = null;
  const setSess = (s) => { sess = s; if (s) sessionStorage.setItem(SESS, JSON.stringify(s)); else sessionStorage.removeItem(SESS); };
  const errMsg = (j) => j && (j.message || j.error_description || j.msg || j.error) || '';
  async function http(method, path, body, headers = {}, auth = true) {
    if (auth) await fresh();
    const h = { apikey: CFG.key, 'Content-Type': 'application/json', ...headers };
    if (auth && sess) h.Authorization = 'Bearer ' + sess.access_token;
    const r = await fetch(CFG.url + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
    const t = await r.text(); let j = null;
    try { j = t ? JSON.parse(t) : null; } catch { j = t; }
    if (!r.ok) {
      const e = new Error(cleanErr(errMsg(j)) || `Server ${r.status}`); e.status = r.status; e.code = j && j.code;
      if (auth && (r.status === 401 || e.code === 'PGRST301' || e.code === 'PGRST303')) { setSess(null); sessionStorage.removeItem(ME); }
      throw e;
    }
    return j;
  }
  const cleanErr = (m) => String(m || '').replace(/^.*?exception:\s*/i, '');
  async function token(grant, body) {
    const j = await http('POST', `/auth/v1/token?grant_type=${grant}`, body, {}, false);
    setSess({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, user: j.user && j.user.id });
  }
  async function fresh() {
    if (!sess || Date.now() < sess.expires_at - 60000) return;
    if (!refreshing) refreshing = token('refresh_token', { refresh_token: sess.refresh_token })
      .catch((e) => { if (e.status === 400 || e.status === 401) { setSess(null); sessionStorage.removeItem(ME); } })
      .finally(() => { refreshing = null; });
    await refreshing;
  }
  const rpc = (fn, args, auth = true) => http('POST', '/rest/v1/rpc/' + fn, args || {}, {}, auth);
  const get = (path) => http('GET', '/rest/v1/' + path);
  const upsert = (table, rows, conflict) => http('POST', `/rest/v1/${table}${conflict ? '?on_conflict=' + conflict : ''}`, rows,
    { Prefer: 'resolution=merge-duplicates,return=minimal' });
  const patch = (path, body) => http('PATCH', '/rest/v1/' + path, body, { Prefer: 'return=minimal' });

  async function signIn(username, password) {
    const email = await rpc('login_email', { p_username: String(username).trim() }, false);
    if (!email) return false;
    try { await token('password', { email, password }); return true; }
    catch (e) { if (e.status !== 400) throw e; }
    // akun dari data lama: password lama dicocokkan sekali lalu dipindah ke Supabase
    if (await rpc('claim_legacy', { p_username: String(username).trim(), p_password: password }, false)) {
      await token('password', { email, password }); return true;
    }
    return false;
  }
  async function loadMe() {
    const m = (await get(`members?select=user_id,store_id,username,name,role&user_id=eq.${sess.user}`))[0];
    if (!m) throw new Error('Akun belum terdaftar di toko mana pun');
    const st = (await get(`stores?select=kind&id=eq.${m.store_id}`))[0] || {};
    const me = { userId: m.user_id, storeId: m.store_id, kind: st.kind || 'extra', name: m.name, role: m.role, username: m.username, exp: Date.now() + 12 * 3600e3 };
    sessionStorage.setItem(ME, JSON.stringify(me));
    return me;
  }
  const me = () => { const m = readJSON(sessionStorage, ME); return sess && m && m.exp > Date.now() ? m : null; };

  /* ---------- Data lama di browser (sebelum Supabase) ---------- */
  const legacyKeys = () => [...LEGACY, ...Object.keys(localStorage).filter((k) => k.startsWith(LEGACY_PREFIX)).sort()]
    .filter((k) => { const d = readJSON(localStorage, k); return d && Array.isArray(d.users) && d.users.length; });
  async function legacyMatch(username, password) {
    const n = String(username).trim().toLowerCase(), ph = await DB.hash(password);
    for (const k of legacyKeys()) {
      const d = readJSON(localStorage, k), u = d.users.find((x) => x.username.toLowerCase() === n && x.passHash === ph);
      if (u) return { key: k, data: d, user: u };
    }
    return null;
  }
  const splitSettings = (s) => {
    const pub = clone(s || {}), sec = {};
    SECRET_KEYS.forEach((k) => { if (k in pub) { sec[k] = pub[k]; delete pub[k]; } });
    return { pub, sec };
  };
  const metaOf = (d) => ({ categories: d.categories || [], expenseCategories: d.expenseCategories || [], orderSeq: d.orderSeq || 1 });
  const rowsOf = (d) => KINDS.flatMap((kind) => (d[kind] || []).map((x) => { if (!x.id) x.id = uid(kind.slice(0, 2)); return { kind, id: String(x.id), data: x }; }));
  const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

  /* Pindahkan semua toko lama di perangkat ini ke Supabase (dijalankan saat owner toko utama login pertama kali) */
  async function migrate(username, password, onStep = () => {}) {
    const main = readJSON(localStorage, 'alawa_db_v1');
    const owner = main.users.find((u) => u.username.toLowerCase() === String(username).trim().toLowerCase());
    const { pub, sec } = splitSettings(main.settings);
    onStep('Membuat toko utama…');
    const storeId = await rpc('setup_main', { p_name: owner.name, p_username: owner.username, p_password: password, p_settings: pub, p_meta: metaOf(main) }, false);
    if (!(await signIn(owner.username, password))) throw new Error('Gagal masuk setelah membuat toko');
    if (Object.keys(sec).length) await upsert('store_secrets', { store_id: storeId, data: sec }, 'store_id');
    const send = async (sid, d, label) => {
      const rows = rowsOf(d), parts = chunks(rows, 250);
      for (let i = 0; i < parts.length; i++) {
        onStep(`${label}: data ${Math.min((i + 1) * 250, rows.length)}/${rows.length}`);
        if (sid === storeId) await upsert('records', parts[i].map((r) => ({ store_id: sid, ...r })), 'store_id,kind,id');
        else await rpc('import_records', { p_store: sid, p_rows: parts[i] });
      }
    };
    await send(storeId, main, 'Toko utama');
    for (const u of main.users) if (u.id !== owner.id) await rpc('import_member', { p_store: storeId, p_name: u.name, p_username: u.username, p_role: u.role, p_sha: u.passHash });
    for (const k of legacyKeys().filter((x) => x !== 'alawa_db_v1')) {
      const d = readJSON(localStorage, k), label = k === 'alawa_db_trial_v1' ? 'Akun coba' : 'Toko ' + ((d.users.find((u) => u.role === 'owner') || {}).name || '');
      onStep(label + '…');
      const s = splitSettings(d.settings).pub;
      const sid = await rpc('import_store', { p_kind: k === 'alawa_db_trial_v1' ? 'trial' : 'extra', p_settings: s, p_meta: metaOf(d) });
      for (const u of d.users) await rpc('import_member', { p_store: sid, p_name: u.name, p_username: u.username, p_role: u.role, p_sha: u.passHash });
      await send(sid, d, label);
    }
    // data lama tidak dihapus: disimpan sebagai cadangan dengan nama lain
    for (const k of legacyKeys()) { localStorage.setItem('alawa_legacy_' + k, localStorage.getItem(k)); localStorage.removeItem(k); }
    localStorage.setItem('alawa_migrated_at', new Date().toISOString());
  }

  /* ---------- Sinkron data toko ---------- */
  let cache = null, pushT = null, pushing = false, pushAgain = false, onRemote = null, lastPull = 0;
  const cacheKey = (sid) => CACHE + sid;
  const blank = () => ({ settings: {}, categories: [], expenseCategories: [], orderSeq: 1, users: [], ...Object.fromEntries(KINDS.map((k) => [k, []])) });
  const saveCache = () => { try { localStorage.setItem(cacheKey(cache.storeId), JSON.stringify(cache)); } catch (e) { /* penuh: tetap jalan dari memori */ } };
  const sortDesc = (k) => { if (['orders', 'expenses', 'incomes', 'stockMoves'].includes(k)) DB.data[k].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))); else if (k === 'activity') DB.data[k].sort((a, b) => (b.at || 0) - (a.at || 0)); };

  function openCache(m) {
    cache = readJSON(localStorage, cacheKey(m.storeId));
    if (!cache || cache.v !== 1) cache = { v: 1, storeId: m.storeId, cursor: null, storeRev: null, secRev: null, data: blank(), snap: { recs: {}, pub: null, meta: null, sec: null } };
    DB.data = cache.data;
    KINDS.forEach((k) => { if (!Array.isArray(DB.data[k])) DB.data[k] = []; });
  }

  async function pull(full) {
    const m = me(); if (!m || !cache) return false;
    const sid = m.storeId, canSec = m.role !== 'staff';
    let changed = false;
    const d = DB.data, snap = cache.snap;
    // 1) baris data yang berubah sejak terakhir
    const since = cache.cursor && !full ? new Date(Date.parse(cache.cursor) - OVERLAP).toISOString() : null;
    let rows = [], off = 0;
    for (;;) {
      const q = `records?select=kind,id,data,deleted,rev&store_id=eq.${sid}${since ? '&rev=gt.' + encodeURIComponent(since) : '&deleted=is.false'}&order=rev.asc&limit=1000&offset=${off}`;
      const part = await get(q); rows = rows.concat(part);
      if (part.length < 1000) break; off += 1000;
    }
    const touched = new Set();
    for (const r of rows) {
      if (!cache.cursor || r.rev > cache.cursor) cache.cursor = r.rev;
      const key = r.kind + '/' + r.id, arr = d[r.kind]; if (!arr) continue;
      const i = arr.findIndex((x) => String(x.id) === r.id);
      // ada perubahan di perangkat ini yang belum terkirim -> pertahankan (akan dikirim)
      if (i >= 0 && snap.recs[key] !== undefined && str(arr[i]) !== snap.recs[key]) continue;
      if (r.deleted) { if (i >= 0) { arr.splice(i, 1); changed = true; } delete snap.recs[key]; continue; }
      const s = str(r.data);
      if (snap.recs[key] === s && i >= 0) continue;
      if (i >= 0) arr[i] = r.data; else arr.unshift(r.data);
      snap.recs[key] = s; changed = true; touched.add(r.kind);
    }
    touched.forEach(sortDesc);
    // 2) profil toko, kategori (hanya bila berubah)
    const st = await get(`stores?select=kind,settings,meta,rev&id=eq.${sid}${cache.storeRev && !full ? '&rev=gt.' + encodeURIComponent(cache.storeRev) : ''}`);
    if (st[0]) {
      cache.storeRev = st[0].rev;
      const localPub = str(splitSettings(d.settings).pub), localMeta = str(metaOf(d));
      if (snap.pub === null || localPub === snap.pub) {
        const sec = {}; SECRET_KEYS.forEach((k) => { if (k in d.settings) sec[k] = d.settings[k]; });
        d.settings = { ...st[0].settings, ...sec }; snap.pub = str(st[0].settings); changed = true;
      }
      if (snap.meta === null || localMeta === snap.meta) {
        const mt = st[0].meta || {};
        d.categories = mt.categories || []; d.expenseCategories = mt.expenseCategories || []; d.orderSeq = mt.orderSeq || 1;
        snap.meta = str(metaOf(d)); changed = true;
      }
    }
    // 3) rahasia (owner/admin)
    if (canSec) {
      const sc = await get(`store_secrets?select=data,rev&store_id=eq.${sid}${cache.secRev && !full ? '&rev=gt.' + encodeURIComponent(cache.secRev) : ''}`);
      if (sc[0]) {
        cache.secRev = sc[0].rev;
        const localSec = {}; SECRET_KEYS.forEach((k) => { if (k in d.settings) localSec[k] = d.settings[k]; });
        if (snap.sec === null || str(localSec) === snap.sec) { Object.assign(d.settings, sc[0].data || {}); snap.sec = str(sc[0].data || {}); changed = true; }
      }
      else if (!cache.secRev && snap.sec === null) snap.sec = '{}'; // server belum punya rahasia sama sekali
    }
    lastPull = Date.now();
    if (changed || full) saveCache();
    return changed;
  }

  async function loadMembers() {
    const m = me(); if (!m) return;
    const list = await get(`members?select=user_id,username,name,role&store_id=eq.${m.storeId}&order=created_at.asc`);
    DB.data.users = list.map((u) => ({ id: u.user_id, name: u.name, username: u.username, role: u.role }));
    if (m.role === 'owner' && m.kind !== 'main') { try { DB._mainGh = await rpc('main_github'); } catch (e) { DB._mainGh = null; } }
    saveCache();
  }

  async function push() {
    const m = me(); if (!m || !cache) return;
    if (pushing) { pushAgain = true; return; }
    pushing = true;
    try {
      const d = DB.data, snap = cache.snap, sid = m.storeId;
      const up = [], seen = new Set();
      for (const kind of KINDS) {
        for (const x of d[kind] || []) {
          if (!x.id) x.id = uid(kind.slice(0, 2));
          const key = kind + '/' + x.id, s = str(x); seen.add(key);
          if (snap.recs[key] !== s) up.push({ key, s, row: { store_id: sid, kind, id: String(x.id), data: x, deleted: false } });
        }
      }
      for (const key of Object.keys(snap.recs)) if (!seen.has(key)) {
        const [kind, ...rest] = key.split('/');
        up.push({ key, s: undefined, row: { store_id: sid, kind, id: rest.join('/'), data: null, deleted: true } });
      }
      for (const part of chunks(up, 200)) {
        await upsert('records', part.map((x) => x.row), 'store_id,kind,id');
        part.forEach((x) => { if (x.s === undefined) delete snap.recs[x.key]; else snap.recs[x.key] = x.s; });
        saveCache();
      }
      if (m.role !== 'staff') {
        const { pub, sec } = splitSettings(d.settings), meta = metaOf(d);
        // JANGAN pernah menimpa profil toko / kategori di server sebelum perangkat ini pernah membacanya
        // (perangkat/browser baru masih kosong -> dulu bisa menghapus pengaturan & kategori yang sudah diisi)
        const known = snap.pub !== null && snap.meta !== null;
        const emptyLocal = !(d.settings && d.settings.storeName) && !(d.categories || []).length;
        if (known && !emptyLocal && (str(pub) !== snap.pub || str(meta) !== snap.meta)) {
          await patch(`stores?id=eq.${sid}`, { settings: pub, meta });
          snap.pub = str(pub); snap.meta = str(meta); saveCache();
        }
        // rahasia (token GitHub, kunci pesanan) hanya ditulis setelah perangkat ini pernah membacanya dari server
        if (snap.sec !== null && str(sec) !== snap.sec && (Object.keys(sec).length || snap.sec)) {
          await upsert('store_secrets', { store_id: sid, data: sec }, 'store_id');
          snap.sec = str(sec); saveCache();
        }
      }
      DB.syncError = null;
    } catch (e) {
      DB.syncError = e;
      if (DB.onSyncError) DB.onSyncError(e);
    } finally {
      pushing = false;
      if (pushAgain) { pushAgain = false; schedulePush(300); }
    }
  }
  const schedulePush = (ms = 800) => { clearTimeout(pushT); pushT = setTimeout(push, ms); };
  global.addEventListener('online', () => schedulePush(500));
  global.addEventListener('pagehide', () => { if (pushT) { clearTimeout(pushT); push(); } });

  /* ---------- DB versi Supabase ---------- */
  Object.assign(DB, {
    cloud: true,
    _mainGh: null,
    async init() {
      const m = me();
      if (!m) { this.key = 'cloud:none'; this.data = blank(); cache = null; return this.data; }
      this.key = cacheKey(m.storeId);
      if (!cache || cache.storeId !== m.storeId) openCache(m);
      if (Date.now() - lastPull > 5000) {
        try { await pull(); if (!this.data.users.length || Date.now() - (this._membersAt || 0) > 600e3) { await loadMembers(); this._membersAt = Date.now(); } }
        catch (e) { this.syncError = e; if (!me()) { this.data = blank(); } }
      }
      return this.data;
    },
    reloadCache() { const m = me(); if (m) { cache = null; openCache(m); } return this.data; },
    save() { if (!cache) return; saveCache(); schedulePush(); },
    async flush() { clearTimeout(pushT); await push(); },
    /* kirim sekarang & pastikan sampai di server (lempar error bila gagal) */
    async pushNow() {
      clearTimeout(pushT);
      for (let i = 0; pushing && i < 300; i++) await new Promise((r) => setTimeout(r, 100));
      this.syncError = null; await push();
      if (this.syncError) throw this.syncError;
    },
    async syncNow() { const c = await pull(); return c; },
    /* cek perubahan dari perangkat lain secara berkala (hanya saat halaman terlihat) */
    startSync(cb) {
      onRemote = cb;
      const tick = async () => {
        if (document.hidden || !me() || pushing) return;
        try { if (await pull()) onRemote && onRemote(); } catch (e) { this.syncError = e; }
      };
      setInterval(tick, 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastPull > 20000) tick(); });
    },
    session() { const m = me(); return m && { userId: m.userId, name: m.name, role: m.role, username: m.username, store: m.kind === 'main' ? 'main' : m.storeId, exp: m.exp }; },
    isTrial() { const m = me(); return !!m && m.kind !== 'main'; },
    isTrialOnly() { const m = me(); return !!m && m.kind === 'trial'; },
    hasTrial() { return false; },
    needsSetup() { return !me(); },
    mainGithub() { return this._mainGh; },
    async accessToken() { await fresh(); return sess && sess.access_token; },
    /* ambil koneksi GitHub toko utama saat itu juga (dipakai sebelum upload foto/video & publish) */
    async ensureMainGh() {
      const m = me();
      if (!m || m.kind === 'main' || (this._mainGh && this._mainGh.token)) return this._mainGh;
      try { this._mainGh = await rpc('main_github'); } catch (e) { /* tetap null */ }
      return this._mainGh;
    },
    storeBySlug(slug) {
      if (!slug) return null;
      return Object.keys(localStorage).find((k) => k.startsWith(CACHE) && (((readJSON(localStorage, k) || {}).data || {}).settings || {}).shareSlug === slug) || null;
    },
    openStore(key) { const c = readJSON(localStorage, key); if (c && c.data) { this.key = key; this.data = c.data; return true; } return false; },
    shareSlug() {
      if (!this.isTrial()) return '';
      const s = this.data.settings;
      if (!s.shareSlug) {
        s.shareSlug = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); // kode acak: link tidak memuat nama siapa pun
        this.save();
      }
      return s.shareSlug;
    },
    async login(username, password) {
      let ok = false;
      try { ok = await signIn(username, password); }
      catch (e) { throw new Error('Tidak bisa terhubung ke server. Periksa internet lalu coba lagi.'); }
      if (!ok) {
        // belum pindah ke Supabase: owner toko utama di perangkat yang berisi data -> pindahkan otomatis
        const lg = await legacyMatch(username, password);
        if (!lg) return null;
        if (lg.key !== 'alawa_db_v1' || lg.user.role !== 'owner') throw new Error('Data toko belum dipindahkan ke server. Minta owner toko utama masuk dulu di perangkat yang berisi data.');
        await migrate(username, password, (t) => this.onMigrateStep && this.onMigrateStep(t));
      }
      const m = await loadMe();
      cache = null; lastPull = 0; this._membersAt = 0;
      return this.session(m);
    },
    logout() { const t = sess && sess.access_token; if (t) fetch(CFG.url + '/auth/v1/logout', { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + t } }).catch(() => {}); setSess(null); sessionStorage.removeItem(ME); cache = null; this.data = blank(); },
    async createOwner(name, username, password) {
      if (legacyKeys().includes('alawa_db_v1')) throw new Error('Perangkat ini berisi data lama. Masuk dengan akun owner lama untuk memindahkannya.');
      await rpc('setup_main', { p_name: name, p_username: username, p_password: password, p_settings: splitSettings(this.data.settings || {}).pub, p_meta: { categories: [], expenseCategories: [], orderSeq: 1 } }, false);
      return this.login(username, password);
    },
    clearData() { KINDS.forEach((k) => { this.data[k] = []; }); this.data.orderSeq = 1; this.save(); },
    /* ---- akun ---- */
    usernameTaken(username, exceptId) { const n = String(username).trim().toLowerCase(); return (this.data.users || []).some((u) => u.id !== exceptId && u.username.toLowerCase() === n); },
    async addUser({ name, username, password, role }) { await rpc('create_member', { p_name: name, p_username: username, p_password: password, p_role: role, p_new_store: role === 'owner' }); await loadMembers(); },
    async updateUser(id, { name, username, role, password }) {
      const u = (this.data.users || []).find((x) => x.id === id) || {};
      await rpc('update_member', { p_user: id, p_name: name ?? null, p_username: username && username !== u.username ? username : null, p_role: role && role !== u.role ? role : null, p_password: password || null });
      await loadMembers();
      const m = me(); if (m && id === m.userId && name) { m.name = name; sessionStorage.setItem(ME, JSON.stringify(m)); }
    },
    async removeUser(id) { await rpc('delete_member', { p_user: id }); await loadMembers(); },
    async changeMyPassword(oldPw, newPw) {
      const m = me(); if (!m) throw new Error('Sesi berakhir');
      if (!(await signIn(m.username, oldPw))) throw new Error('Password lama salah');
      await rpc('update_member', { p_user: m.userId, p_password: newPw });
    },
    async otherStoresAsync() {
      const list = await rpc('list_other_stores');
      return (list || []).map((s) => ({ key: s.id, owners: s.users.filter((u) => u.role === 'owner').map((u) => `${u.name} (${u.username})`), userList: s.users, partner: !!s.partner, users: s.users.length, products: s.products, orders: s.orders }));
    },
    otherStores() { return this._others || []; },
    async updateStoreUser(key, id, patchData) { await rpc('update_member', { p_user: id, p_name: patchData.name ?? null, p_username: patchData.username ?? null, p_password: patchData.password || null }); this._others = await this.otherStoresAsync(); },
    async moveUser(id, storeKey) { await rpc('move_member', { p_user: id, p_store: storeKey || me().storeId }); await loadMembers(); this._others = await this.otherStoresAsync(); },
    async removeStoreUser(key, id) { await rpc('delete_member', { p_user: id }); this._others = await this.otherStoresAsync(); },
    async createStoreOwner(name, username, password) { await this.addUser({ name, username, password, role: 'owner' }); this._others = await this.otherStoresAsync(); }
  });
  global.Alawa.Cloud = { rpc, get, signIn, me, legacyKeys };
})(window);
