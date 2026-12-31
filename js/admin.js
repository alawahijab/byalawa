/* =========================================================
   ALAWA Seller Studio — Dashboard Admin
   ========================================================= */
(function () {
  'use strict';
  let started = false, routeFn = null;
  // halaman login: tampilkan nama toko terakhir yang masuk di perangkat ini (mitra punya brand sendiri)
  try { const n = localStorage.getItem('alawa_brand_login'); const el = document.getElementById('loginBrand'); if (n && el) { el.textContent = n; el.classList.toggle('long', n.length > 6); } } catch (e) {}
  window.AdminApp = {
    async start() { if (started) return; started = true; await main(); },
    route() { if (routeFn) routeFn(); }
  };

  async function main() {
  const { DB, uid, rupiah, num, todayISO, localISO, fmtDate, esc } = Alawa;
  const { barChart } = Charts;

  await DB.init();
  const session = DB.session();
  if (!session) { started = false; location.hash = 'login'; return; }

  const D = () => DB.data;
  /* Semua kolom angka: nilai 0 otomatis tidak diketik di kolom, cukup jadi tulisan bayangan
     (tidak perlu menghapus 0 dulu). Kolom kosong tetap dihitung 0. */
  const zeroToHint = (root) => {
    (root.matches && root.matches('input[type=number]') ? [root] : root.querySelectorAll ? root.querySelectorAll('input[type=number]') : []).forEach((i) => {
      if (i.readOnly || i.disabled || i.dataset.zero || i.value !== '0') return;
      i.dataset.zero = '1'; i.value = ''; if (!i.placeholder) i.placeholder = '0';
    });
  };
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && zeroToHint(n)))).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('focusin', (e) => { const i = e.target; if (i.matches && i.matches('input[type=number]') && !i.readOnly && i.value === '0') { i.value = ''; if (!i.placeholder) i.placeholder = '0'; } });
  // cap setiap mutasi stok (manual, pesanan, produk baru) dengan nama, peran & waktu
  if (!DB._stampMoves) {
    const orig = DB.moveStock.bind(DB);
    DB.moveStock = (...a) => { const ok = orig(...a); const m = ok && DB.data.stockMoves[0]; if (m && !m.by) { m.by = session.name; m.role = session.role; m.at = new Date().toISOString(); } return ok; };
    DB._stampMoves = true;
  }
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const view = $('#view');
  const ROLE = session.role;
  const canFinance = ROLE !== 'staff';
  const isOwner = ROLE === 'owner';
  // Hak akses:
  //  Owner  : semua, termasuk hapus permanen, keuangan, supplier, tandai lunas & riwayat aktivitas
  //  Admin  : tambah & edit produk, pesanan, inventori & reseller; laporan hanya lihat; tanpa supplier, keuangan, tandai lunas, hapus
  //  Staff  : inventori (masuk/keluar/opname) + proses pesanan (status & resi); produk hanya bisa dilihat
  const canEditCatalog = ROLE !== 'staff';
  const canEditOrder = ROLE !== 'staff';
  const canDelete = isOwner;
  const canSupplier = isOwner;   // supplier & harga beli supplier
  const canPay = isOwner;        // tandai lunas / ubah status pembayaran
  const canReseller = ROLE !== 'staff'; // tambah & edit mitra reseller (hapus tetap owner)
  const ACT_TYPES = { order: 'Pesanan', product: 'Produk', stock: 'Stok', finance: 'Keuangan', reseller: 'Reseller', settings: 'Pengaturan' };
  function logAct(type, text) {
    const a = D().activity = D().activity || [];
    a.unshift({ id: uid('a'), at: Date.now(), by: session.name, user: session.userId, role: ROLE, type, text });
    if (a.length > 1500) a.length = 1500;
  }
  const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', staff: 'Staff Gudang' };
  const C1 = '#257de0', C2 = '#f47230'; // warna seri grafik
  const STATUSES = ['Pending', 'Diproses', 'Dikirim', 'Selesai', 'Batal'];
  const STATUS_BADGE = { Pending: 'low', Diproses: 'info', Dikirim: 'brand', Selesai: 'ok', Batal: 'out' };
  const CHANNELS = ['Website', 'WhatsApp', 'Instagram', 'Shopee', 'Tokopedia', 'TikTok Shop', 'Offline', 'Reseller'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const MONTHS_FULL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  // data lama mungkin belum punya field baru
  D().incomes = D().incomes || [];
  D().expenseCategories = D().expenseCategories || [{ name: 'Lainnya', stock: false }];

  /* =========================================================
     Helpers
     ========================================================= */
  const pct = (v) => (isFinite(v) ? (v * 100).toFixed(1).replace('.0', '') + '%' : '-');
  const subtotal = (o) => o.items.reduce((s, it) => s + it.qty * it.price, 0);
  const extrasSum = (o) => (o.extras || []).reduce((s, x) => s + (+x.amount || 0), 0); // biaya tambahan di invoice (jasa, packing, dll)
  const netSales = (o) => subtotal(o) - (o.discount || 0) + extrasSum(o);
  const hpp = (o) => o.items.reduce((s, it) => s + it.qty * (it.cost || 0), 0);
  const isSale = (o) => o.status !== 'Batal' && o.status !== 'Pending';
  const isPaid = (o) => o.payment === 'Lunas' && o.status !== 'Batal';
  const stockCats = () => new Set(D().expenseCategories.filter((c) => c.stock).map((c) => c.name));
  const lowMin = (p) => (p.stockOff ? -1e9 : p.minStock ?? D().settings.lowStockDefault ?? 5); // stok dimatikan: tidak masuk peringatan stok menipis
  const monthKey = (iso) => iso.slice(0, 7);
  const monthLabel = (key, full) => { const [y, m] = key.split('-'); return (full ? MONTHS_FULL : MONTHS)[+m - 1] + (full ? ' ' + y : ''); };

  function lastMonths(n) {
    const out = []; const d = new Date();
    for (let i = n - 1; i >= 0; i--) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`);
    }
    return out;
  }

  /* Periode */
  const PERIODS = { 'this-month': 'Bulan ini', 'last-month': 'Bulan lalu', '3m': '3 bulan terakhir', '6m': '6 bulan terakhir', 'this-year': 'Tahun ini', all: 'Semua', custom: 'Pilih tanggal' };
  function range(p) {
    const n = new Date(), y = n.getFullYear(), m = n.getMonth();
    const L = localISO;
    switch (p.key) {
      case 'this-month': return [L(new Date(y, m, 1)), L(new Date(y, m + 1, 0))];
      case 'last-month': return [L(new Date(y, m - 1, 1)), L(new Date(y, m, 0))];
      case '3m': return [L(new Date(y, m - 2, 1)), L(new Date(y, m + 1, 0))];
      case '6m': return [L(new Date(y, m - 5, 1)), L(new Date(y, m + 1, 0))];
      case 'this-year': return [`${y}-01-01`, `${y}-12-31`];
      case 'custom': return [p.from || '2000-01-01', p.to || '2999-12-31'];
      default: return ['2000-01-01', '2999-12-31'];
    }
  }
  const inRange = (iso, r) => iso >= r[0] && iso <= r[1];
  function rangeText(p) {
    const r = range(p);
    if (p.key === 'all') return 'Semua periode';
    return `${fmtDate(r[0])} – ${fmtDate(r[1])}`;
  }
  /* ---------- Media produk (foto & video) ---------- */
  const mediaLocal = {}; // pratinjau file yang baru diunggah (sebelum GitHub Pages selesai memperbarui)
  const ytId = (u) => (String(u || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/) || [])[1] || '';
  const mediaSrc = (src) => mediaLocal[src] || src;
  const mediaThumb = (m) => m.busy ? '<div class="media-ph"></div>'
    : m.t === 'img' ? `<img src="${esc(mediaSrc(m.src))}" alt="" />`
    : m.t === 'yt' ? `<img src="https://i.ytimg.com/vi/${ytId(m.src)}/hqdefault.jpg" alt="" />`
    : `<video src="${esc(mediaSrc(m.src))}#t=0.5" muted playsinline preload="metadata"></video>`;
  async function uploadMedia(g, path, b64) {
    const api = `https://api.github.com/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
    const res = await fetch(api, { method: 'PUT', cache: 'no-store',
      headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json' },
      body: JSON.stringify({ message: `Media produk ${path}`, content: b64, branch: g.branch }) });
    if (!res.ok) throw new Error(`Upload ke GitHub gagal (${res.status}): ${(await res.json().catch(() => ({}))).message || ''}`);
    return path;
  }
  /* Pilih banyak warna sekaligus dari palet supplier; yang sudah ada di produk tidak bisa dipilih lagi */

  /* ---------- Palet dari foto: baca tulisan nama warna (OCR) + ambil warna kain di sekitarnya ---------- */
  const curPalette = () => AlawaColors.PALETTE; // hanya untuk membetulkan salah baca nama
  const usePalette = (pal) => pal.forEach(([n, h]) => { AlawaColors.DICT[n.toLowerCase()] = h; });
  /* Foto 1 warna: baca tulisan nama warna di foto (kalau ada) + ambil warna kain di tengah foto */
  async function nameFromPhoto(file, getWorker) {
    const url = URL.createObjectURL(file), im = new Image();
    try { await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = url; }); } catch { URL.revokeObjectURL(url); return {}; }
    const sc = Math.min(2, 1400 / Math.max(im.naturalWidth, im.naturalHeight));
    const W = Math.round(im.naturalWidth * sc), H = Math.round(im.naturalHeight * sc);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, W, H); URL.revokeObjectURL(url);
    // warna kain: warna paling sering di tengah foto (kotak 50%)
    const px = g.getImageData(Math.round(W * .25), Math.round(H * .25), Math.round(W * .5), Math.round(H * .5)).data;
    const bk = new Map();
    for (let i = 0; i < px.length; i += 16) { const k = (px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | (px[i + 2] >> 4); const b = bk.get(k) || [0, 0, 0, 0]; b[0]++; b[1] += px[i]; b[2] += px[i + 1]; b[3] += px[i + 2]; bk.set(k, b); }
    let top = [0, 128, 128, 128]; bk.forEach((b) => { if (b[0] > top[0]) top = b; });
    const hx = (v) => Math.round(v / top[0]).toString(16).padStart(2, '0');
    const fabric = '#' + hx(top[1]) + hx(top[2]) + hx(top[3]);
    // tulisan: baca semua kata, cocokkan dengan nama warna yang dikenal
    let name = '';
    try {
      const worker = await getWorker();
      const known = [...new Set(AlawaColors.PALETTE.map(([n]) => n))];
      const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
        for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
      const JUNK = /^(alawa|hijab|modest|wear|premium|voal|voile|pashmina|segiempat|segitiga|bergo|instan|ceruty|katun|cotton|jersey|size|color|colour|warna|new|sale|ready|stock|stok|by|the|and)$/i;
      let words = [];
      for (const inv of [false, true]) {
        if (inv) { const d = g.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = 255 - d.data[i]; d.data[i + 1] = 255 - d.data[i + 1]; d.data[i + 2] = 255 - d.data[i + 2]; } g.putImageData(d, 0, 0); }
        const { data } = await worker.recognize(cv);
        const ws = (data.words || []).map((w) => ({ t: (w.text || '').replace(/[^A-Za-z]/g, ''), c: w.confidence, h: w.bbox.y1 - w.bbox.y0, line: w.line }))
          .filter((w) => w.t.length >= 3 && w.c >= 50 && !JUNK.test(w.t));
        words = words.concat(ws);
        // 1) kata / 2 kata berurutan yang mirip nama warna di kamus
        let best = null, bd = 9;
        const tryName = (t) => known.forEach((k) => { const d = lev(t.toLowerCase(), k.toLowerCase()); if (d <= Math.max(0, Math.floor(k.length / 5)) && d < bd) { bd = d; best = k; } });
        ws.forEach((w, i) => { if (ws[i + 1] && ws[i + 1].line === w.line) tryName(w.t + ' ' + ws[i + 1].t); });
        if (!best) ws.forEach((w) => tryName(w.t));
        if (best) { name = best; break; }
      }
      // 2) tidak ada di kamus: ambil tulisan paling besar yang terbaca yakin (nama buatan supplier)
      if (!name) { const w = words.filter((x) => x.c >= 75 && x.t.length >= 4).sort((a, b) => b.h - a.h)[0]; if (w) name = w.t[0].toUpperCase() + w.t.slice(1).toLowerCase(); }
    } catch (err) { console.warn('baca nama warna gagal', err); }
    return { name, hex: (name && AlawaColors.resolve(name)) || fabric };
  }

  async function paletteFromPhoto(file, onStep) {
    const T0 = Date.now();
    onStep('Memuat foto…');
    const url = URL.createObjectURL(file), im = new Image();
    await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error('Foto tidak bisa dibaca')); im.src = url; });
    const sc = Math.min(2, 1400 / Math.max(im.naturalWidth, im.naturalHeight));
    const W = Math.round(im.naturalWidth * sc), Hh = Math.round(im.naturalHeight * sc);
    const base = document.createElement('canvas'); base.width = W; base.height = Hh;
    base.getContext('2d').drawImage(im, 0, 0, W, Hh); URL.revokeObjectURL(url);
    onStep('Menyiapkan pembaca tulisan… (pertama kali agak lama)');
    await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    const worker = await Tesseract.createWorker('eng', 1);
    await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ' });
    const known = [...new Set(AlawaColors.PALETTE.map(([n]) => n))];
    const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
      for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
    const isKnown = (name) => known.some((k) => lev(name.toLowerCase(), k.toLowerCase()) <= Math.max(1, Math.floor(k.length / 5)));
    const JUNK = /^(kembali|keranjang|paket|usaha|baca|deskripsi|terlebih|dahulu|warna|stok|harga|ready|alawa|color|colors|colour)$/i;
    const found = [], weak = [];
    // tulisan bisa ke segala arah -> foto diputar beberapa sudut; tiap sudut: cari baris tulisan, potong, baca satu per satu
    const ANGLES = [0, 20, -20, 12, -12, 28, -28, 6, -6, 90, -90];
    let pass = 0;
    for (const ang of ANGLES) {
      pass++; onStep(`Membaca tulisan… ${Math.round(pass / ANGLES.length * 100)}%`);
      const r = ang * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);
      const RW = Math.ceil(Math.abs(W * cos) + Math.abs(Hh * sin)), RH = Math.ceil(Math.abs(W * sin) + Math.abs(Hh * cos));
      const rc = document.createElement('canvas'); rc.width = RW; rc.height = RH; const rx = rc.getContext('2d', { willReadFrequently: true });
      rx.fillStyle = '#808080'; rx.fillRect(0, 0, RW, RH); rx.translate(RW / 2, RH / 2); rx.rotate(r); rx.drawImage(base, -W / 2, -Hh / 2);
      const px = rx.getImageData(0, 0, RW, RH).data;
      const toOrig = (x, y) => { const dx = x - RW / 2, dy = y - RH / 2; return [dx * cos + dy * sin + W / 2, -dx * sin + dy * cos + Hh / 2]; };
      // terang tiap titik dibanding rata-rata sekitarnya (integral image)
      const N = RW * RH, L = new Float32Array(N), I = new Float64Array((RW + 1) * (RH + 1)), M = new Float32Array(N);
      for (let i = 0, k = 0; i < N; i++, k += 4) L[i] = px[k] * 0.299 + px[k + 1] * 0.587 + px[k + 2] * 0.114;
      for (let y = 0; y < RH; y++) { let row = 0; for (let x = 0; x < RW; x++) { row += L[y * RW + x]; I[(y + 1) * (RW + 1) + x + 1] = I[y * (RW + 1) + x + 1] + row; } }
      const R0 = Math.max(8, Math.round(Math.min(W, Hh) / 120));
      for (let y = 0; y < RH; y++) { const y0 = Math.max(0, y - R0), y1 = Math.min(RH, y + R0 + 1);
        for (let x = 0; x < RW; x++) { const x0 = Math.max(0, x - R0), x1 = Math.min(RW, x + R0 + 1);
          M[y * RW + x] = (I[y1 * (RW + 1) + x1] - I[y0 * (RW + 1) + x1] - I[y1 * (RW + 1) + x0] + I[y0 * (RW + 1) + x0]) / ((y1 - y0) * (x1 - x0)); } }
      const isTxt = (i) => Math.abs(L[i] - M[i]) > 14;
      const hMin = Math.max(8, Math.min(W, Hh) / 90), hMax = Math.min(W, Hh) / 12;
      for (const dark of [true, false]) {
        const on = new Uint8Array(N);
        for (let i = 0; i < N; i++) on[i] = dark ? L[i] < M[i] - 22 : L[i] > M[i] + 22;
        const pushFound = (l, name, conf, weakOne = false) => {
          const h = l.y1 - l.y0 + 1, w = l.x1 - l.x0 + 1;
          // warna kain: di kotak tulisan, huruf gelap -> ambil sisi terang (persentil 45-90), huruf terang -> sisi gelap (10-55)
          const box = [];
          for (let y = Math.max(0, l.y0); y <= Math.min(RH - 1, l.y1); y += 1) for (let x = Math.max(0, l.x0); x <= Math.min(RW - 1, l.x1); x += 2) box.push(y * RW + x);
          if (box.length < 40) return;
          box.sort((p, q) => L[p] - L[q]);
          const sel = dark ? box.slice(Math.floor(box.length * 0.45), Math.floor(box.length * 0.9)) : box.slice(Math.floor(box.length * 0.1), Math.floor(box.length * 0.55));
          const rs = [], gs = [], bs = []; sel.forEach((i) => { const k = i * 4; rs.push(px[k]); gs.push(px[k + 1]); bs.push(px[k + 2]); });
          const bucket = new Map();
          rs.forEach((R, i) => { const key = (R >> 4) * 256 + (gs[i] >> 4) * 16 + (bs[i] >> 4); const v = bucket.get(key) || [0, 0, 0, 0]; v[0]++; v[1] += R; v[2] += gs[i]; v[3] += bs[i]; bucket.set(key, v); });
          const top = [...bucket.values()].sort((a, b) => b[0] - a[0])[0];
          const hex = '#' + [top[1], top[2], top[3]].map((v) => Math.round(v / top[0]).toString(16).padStart(2, '0')).join('');
          const [ocx, ocy] = toOrig((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2);
          (weakOne ? weak : found).push({ name, conf: conf + (isKnown(name) ? 15 : 0), cx: ocx, cy: ocy, h, w, hex });
        };
        // 1) baca utuh satu foto (bagus untuk huruf tebal / miring)
        {
          const fc = document.createElement('canvas'); fc.width = RW; fc.height = RH; const fx = fc.getContext('2d'), fd = fx.createImageData(RW, RH);
          for (let i = 0, k = 0; i < N; i++, k += 4) { const v = on[i] ? 0 : 255; fd.data[k] = fd.data[k + 1] = fd.data[k + 2] = v; fd.data[k + 3] = 255; }
          fx.putImageData(fd, 0, 0);
          await worker.setParameters({ tessedit_pageseg_mode: '11' });
          const { data } = await worker.recognize(fc);
          await worker.setParameters({ tessedit_pageseg_mode: '7' });
          const ws = (data.words || []).map((w) => ({ t: (w.text || '').replace(/[^A-Za-z]/g, ''), c: w.confidence, ...w.bbox }))
            .filter((w) => w.t.length >= 2 && w.c >= 60 && /[aeiouy]/i.test(w.t) && w.y1 - w.y0 >= hMin * 0.6 && w.y1 - w.y0 <= hMax).sort((a, b) => a.x0 - b.x0);
          const gs = [];
          ws.forEach((w) => { const h = w.y1 - w.y0, g = gs.find((g) => Math.abs((g.y0 + g.y1) / 2 - (w.y0 + w.y1) / 2) < h * 0.5 && w.x0 - g.x1 < h * 0.9 && w.x0 > g.x0);
            if (g) { g.ws.push(w); g.x1 = Math.max(g.x1, w.x1); g.y0 = Math.min(g.y0, w.y0); g.y1 = Math.max(g.y1, w.y1); } else gs.push({ x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1, ws: [w] }); });
          gs.forEach((g) => { const tc = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
            const name = g.ws.map((w) => tc(w.t)).join(' ').replace(/^L(?=[^aeiouyl])/, 'I');
            if (name.length < 3 || name.length > 24 || name.split(' ').some((t) => JUNK.test(t))) return;
            const conf = g.ws.reduce((a, w) => a + w.c, 0) / g.ws.length;
            pushFound({ x0: g.x0, x1: g.x1, y0: g.y0, y1: g.y1 }, name, conf); });
        }
        // 2) potongan huruf = kelompok titik yang bersambung
        const lab = new Int32Array(N), comps = [], st = [];
        for (let s0 = 0; s0 < N; s0++) {
          if (!on[s0] || lab[s0]) continue;
          const id = comps.length + 1; let x0 = RW, y0 = RH, x1 = 0, y1 = 0, n = 0; st.push(s0); lab[s0] = id;
          while (st.length) { const i = st.pop(), x = i % RW, y = (i - x) / RW; n++;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
            if (x > 0 && on[i - 1] && !lab[i - 1]) { lab[i - 1] = id; st.push(i - 1); }
            if (x < RW - 1 && on[i + 1] && !lab[i + 1]) { lab[i + 1] = id; st.push(i + 1); }
            if (y > 0 && on[i - RW] && !lab[i - RW]) { lab[i - RW] = id; st.push(i - RW); }
            if (y < RH - 1 && on[i + RW] && !lab[i + RW]) { lab[i + RW] = id; st.push(i + RW); } }
          comps.push({ x0, y0, x1, y1, n, w: x1 - x0 + 1, h: y1 - y0 + 1 });
        }
        const letters = comps.filter((c) => c.h >= hMin * 0.45 && c.h <= hMax && c.w <= c.h * 2.2 && c.w >= 2 && c.n >= c.w * c.h * 0.08 && c.n <= c.w * c.h * 0.85)
          .sort((a, b) => a.x0 - b.x0);
        // susun huruf jadi baris: sejajar, tingginya mirip, jaraknya dekat
        const lines = [];
        letters.forEach((c) => { const cy = (c.y0 + c.y1) / 2;
          const ln = lines.find((l) => { const lh = l.y1 - l.y0, lcy = (l.y0 + l.y1) / 2;
            return Math.abs(cy - lcy) < Math.max(lh, c.h) * 0.45 && c.x0 - l.x1 < Math.max(lh, c.h) * 0.9 && c.x0 >= l.x1 - c.w && c.h < lh * 2.2 && lh < c.h * 3.2; });
          if (ln) { ln.x1 = Math.max(ln.x1, c.x1); ln.y0 = Math.min(ln.y0, c.y0); ln.y1 = Math.max(ln.y1, c.y1); ln.k++; ln.cs.push(c); }
          else lines.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, k: 1, cs: [c] }); });
        // buang potongan yang jauh lebih tinggi/pendek dari huruf lain (mis. lengkung tepi kain di samping tulisan)
        lines.forEach((l) => { if (l.k < 3) return; const hs = l.cs.map((c) => c.h).sort((a, b) => a - b), md = hs[hs.length >> 1];
          const cs = l.cs.filter((c) => c.h <= md * 1.7 && c.h >= md * 0.35); if (cs.length < 3) { l.k = 0; return; }
          Object.assign(l, { cs, k: cs.length, x0: Math.min(...cs.map((c) => c.x0)), x1: Math.max(...cs.map((c) => c.x1)), y0: Math.min(...cs.map((c) => c.y0)), y1: Math.max(...cs.map((c) => c.y1)) }); });
        for (const l of lines) {
          const h = l.y1 - l.y0 + 1, w = l.x1 - l.x0 + 1;
          if (l.k < 3 || h < hMin || h > hMax || w < h * 1.3 || w > h * 16) continue;
          // potong baris -> teks hitam di putih, diperbesar supaya tinggi huruf ~56px
          const pad = Math.round(h * 0.35), cx0 = Math.max(0, l.x0 - pad), cy0 = Math.max(0, l.y0 - pad), cx1 = Math.min(RW - 1, l.x1 + pad), cy1 = Math.min(RH - 1, l.y1 + pad);
          const cw = cx1 - cx0 + 1, ch = cy1 - cy0 + 1, z = Math.max(1, Math.min(4, 56 / h));
          const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const cxx = cv.getContext('2d'); const idt = cxx.createImageData(cw, ch);
          // ambang per baris (Otsu) -> pisah huruf & kain lebih bersih daripada ambang sekitar
          const hist = new Array(256).fill(0); let tot = 0;
          for (let y = l.y0; y <= l.y1; y++) for (let x = l.x0; x <= l.x1; x++) { hist[L[y * RW + x] | 0]++; tot++; }
          let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
          let wB = 0, sB = 0, best = 0, thr = 128; for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = tot - wB; if (!wF) break; sB += t * hist[t];
            const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; thr = t; } }
          const tc = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
          let name = '', conf = -1;
          for (const isT of [(i) => (dark ? L[i] < thr : L[i] > thr), (i) => on[i]]) {
            for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const v = isT((cy0 + y) * RW + cx0 + x) ? 0 : 255, k = (y * cw + x) * 4; idt.data[k] = idt.data[k + 1] = idt.data[k + 2] = v; idt.data[k + 3] = 255; }
            cxx.putImageData(idt, 0, 0);
            const big = document.createElement('canvas'); big.width = Math.round(cw * z) + 24; big.height = Math.round(ch * z) + 24; const bx = big.getContext('2d');
            bx.fillStyle = '#fff'; bx.fillRect(0, 0, big.width, big.height); bx.imageSmoothingEnabled = true; bx.drawImage(cv, 12, 12, cw * z, ch * z);
            const { data } = await worker.recognize(big);
            const nm = (data.text || '').replace(/[^A-Za-z ]/g, ' ').trim().split(/\s+/).filter((t) => t.length >= 2).map(tc).join(' ');
            const cf = (data.confidence || 0) + (isKnown(nm) ? 15 : 0);
            if (nm.length >= 3 && cf > conf) { name = nm; conf = cf; }
          }
          name = name.replace(/^L(?=[^aeiouyl])/, 'I');
          if (name.length < 3 || name.length > 24 || !/[aeiouy]/i.test(name) || name.split(' ').some((t) => JUNK.test(t))) continue;
          if (!isKnown(name) && (name.replace(/ /g, '').length < 4 || name.split(' ').some((t) => t.length <= 2))) continue;
          const weakOne = conf < 35; if (weakOne && name.replace(/ /g, '').length < 5) continue;
          pushFound(l, name, conf, weakOne);
        }
      }
    }
    await worker.terminate();
    // tulisan yang kurang yakin dipakai bila ukuran & letaknya sejajar dengan nama lain (kolom label) dan tempatnya belum terisi
    if (found.length >= 2) {
      const hs = found.map((f) => f.h).sort((a, b) => a - b), mh = hs[hs.length >> 1];
      const xs = found.map((f) => f.cx), mw = found.reduce((a, f) => a + f.w, 0) / found.length;
      weak.filter((f) => Math.abs(f.h - mh) < mh * 0.3 && f.cx > Math.min(...xs) - mw && f.cx < Math.max(...xs) + mw
        && !found.some((o) => Math.abs(o.cy - f.cy) < mh * 0.8 && Math.abs(o.cx - f.cx) < mw)).forEach((f) => found.push({ ...f, conf: f.conf - 50 }));
    }
    onStep('Merapikan hasil…');
    // tulisan yang sama dari beberapa sudut -> ambil yang paling yakin
    found.sort((a, b) => (b.conf + b.name.length * 2) - (a.conf + a.name.length * 2));
    const out = [];
    const same = (o, f) => { const d = Math.hypot(o.cx - f.cx, o.cy - f.cy), h = Math.min(o.h, f.h), a = o.name.toLowerCase(), b = f.name.toLowerCase();
      const wordSim = a.split(' ').some((x) => b.split(' ').some((y) => lev(x, y) <= 1));
      return a === b || d < h * 0.7 || (Math.abs(o.cy - f.cy) < h * 0.6 && Math.abs(o.cx - f.cx) < Math.max(o.w, f.w) * 0.6) || (wordSim && d < Math.max(o.w, f.w) * 0.6) || ((a.includes(b) || b.includes(a) || lev(a, b) <= 2) && d < Math.max(o.w, f.w) * 0.6); };
    found.forEach((f) => { const o = out.find((o) => same(o, f));
      if (!o) return out.push({ ...f, hexes: [f.hex] });
      o.hexes.push(f.hex);
      // potongan nama ("Wash") kalah dari nama lengkap di tempat yang sama ("Icewash")
      const a = o.name.toLowerCase().replace(/ /g, ''), b = f.name.toLowerCase().replace(/ /g, '');
      if (b.length > a.length && b.includes(a) && f.conf >= o.conf - 40) { o.name = f.name; o.w = Math.max(o.w, f.w); } });
    out.forEach((o) => { const ch = (j) => { const v = o.hexes.map((h) => parseInt(h.slice(1 + j * 2, 3 + j * 2), 16)).sort((a, b) => a - b); return v[v.length >> 1]; };
      o.hex = '#' + [0, 1, 2].map((j) => ch(j).toString(16).padStart(2, '0')).join(''); });
    out.forEach((o) => { let best = null, bd = 9; known.forEach((k) => { const d = lev(o.name.toLowerCase(), k.toLowerCase()); if (d < bd) { bd = d; best = k; } });
      if (best && bd <= Math.max(1, Math.floor(best.length / 5))) o.name = best; });
    const rowH = out.length ? out.reduce((s, o) => s + o.h, 0) / out.length * 1.5 : 1;
    out.sort((a, b) => Math.round(a.cy / rowH) - Math.round(b.cy / rowH) || a.cx - b.cx);
    const res = out.filter((o) => o.name.length >= 3 || isKnown(o.name)); res.secs = Math.round((Date.now() - T0) / 1000); return res;
  }
  function paletteReview(list) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div'); wrap.className = 'modal mini-modal';
      const row = (o) => `<div class="pr-row"><input type="color" value="${o.hex}" /><input class="input" value="${esc(o.name)}" placeholder="Nama warna" /><button type="button" class="btn btn-ghost btn-sm" data-del aria-label="Hapus">×</button></div>`;
      wrap.innerHTML = `<div class="modal-backdrop"></div><div class="modal-dialog" style="max-width:760px"><div class="modal-head"><h3>Cek hasil dari foto</h3></div>
        <div class="modal-body"><p class="field-hint" style="margin:0 0 10px">Terbaca <b>${list.length}</b> warna${list.secs ? ` <span class="muted">(pembaca v3 · ${list.secs} detik)</span>` : ''}. Periksa nama &amp; warnanya — ketik nama warna (mis. Navy, Sage) dan kotak warnanya ikut berubah; klik kotak warna untuk memilih manual, × untuk membuang yang salah baca.</p>
          <div class="pr-list">${list.map(row).join('')}</div>
          <button type="button" class="btn btn-ghost btn-sm" data-add style="margin-top:8px">+ Tambah baris</button></div>
        <div class="modal-foot"><button class="btn btn-ghost" data-x>Batal</button><button class="btn btn-primary" data-ok>Pakai warna ini</button></div></div>`;
      document.body.appendChild(wrap);
      const done = (v) => { wrap.remove(); resolve(v); };
      // ketik nama warna -> kotak warna ikut berubah (selama warnanya belum dipilih manual)
      wrap.addEventListener('input', (e) => {
        const r = e.target.closest('.pr-row'); if (!r) return;
        if (e.target.type === 'color') { r.dataset.manual = '1'; return; }
        if (r.dataset.manual) return;
        const hex = AlawaColors.resolve(e.target.value); if (hex) r.querySelector('[type=color]').value = hex;
      });
      wrap.onclick = (e) => {
        if (e.target.closest('[data-del]')) e.target.closest('.pr-row').remove();
        if (e.target.closest('[data-add]')) { wrap.querySelector('.pr-list').insertAdjacentHTML('beforeend', row({ name: '', hex: '#cccccc' })); wrap.querySelector('.pr-row:last-child .input').focus(); }
        if (e.target.closest('[data-x]') || e.target.classList.contains('modal-backdrop')) done(null);
        if (e.target.closest('[data-ok]')) done([...wrap.querySelectorAll('.pr-row')].map((r) => [r.querySelector('.input').value.trim(), r.querySelector('[type=color]').value]).filter(([n]) => n));
      };
    });
  }
  function palettePicker(have, P = []) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div'); wrap.className = 'modal mini-modal';
      wrap.innerHTML = `<div class="modal-backdrop"></div><div class="modal-dialog" style="max-width:760px"><div class="modal-head"><h3>Pilih dari palet warna</h3></div>
        <div class="modal-body"><div class="pal-photo"><label class="btn btn-ghost btn-sm">📷 Perbarui palet dari foto<input type="file" accept="image/*" data-photo hidden /></label><span class="muted" data-step>${P.length ? `${P.length} warna dari foto. Upload lagi untuk mengganti.` : 'Upload foto palet supplier (gulungan kain + tulisan nama warna).'}</span></div>
          ${!P.length ? '<p class="muted pal-empty">Belum ada warna. Upload foto palet dulu — warnanya diambil dari foto itu.</p>' : ''}
          <div class="pal-tools" ${P.length ? '' : 'hidden'}><label class="check"><input type="checkbox" data-all /> Pilih semua</label><span class="muted" data-count></span></div>
          <div class="pal-grid">${P.map(([n, h], i) => { const got = have.includes(n.toLowerCase());
            return `<label class="pal-chip ${got ? 'got' : ''}" title="${got ? 'Sudah ada di produk ini' : esc(n)}"><input type="checkbox" value="${i}" ${got ? 'disabled' : 'checked'} /><i style="background:${h}"></i><span>${esc(n)}</span></label>`; }).join('')}</div>
          <p class="field-hint" style="margin:10px 0 0">Warna yang dipilih masuk ke varian dengan stok kosong. Stoknya kamu isi sendiri.</p></div>
        <div class="modal-foot"><button class="btn btn-ghost" data-x>Batal</button><button class="btn btn-primary" data-ok>Tambahkan</button></div></div>`;
      document.body.appendChild(wrap);
      const boxes = [...wrap.querySelectorAll('.pal-grid input:not(:disabled)')];
      const all = wrap.querySelector('[data-all]'), cnt = wrap.querySelector('[data-count]');
      const upd = () => { const n = boxes.filter((b) => b.checked).length; cnt.textContent = `${n} dipilih`; all.checked = n && n === boxes.length; wrap.querySelector('[data-ok]').disabled = !n; };
      all.onchange = () => { boxes.forEach((b) => (b.checked = all.checked)); upd(); };
      boxes.forEach((b) => (b.onchange = upd)); upd();
      const done = (v) => { wrap.remove(); resolve(v); };
      wrap.querySelector('[data-ok]').onclick = () => done(boxes.filter((b) => b.checked).map((b) => P[+b.value]));
      wrap.querySelector('[data-x]').onclick = () => done(null);
      wrap.querySelector('.modal-backdrop').onclick = () => done(null);
      wrap.querySelector('[data-photo]').onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        const step = wrap.querySelector('[data-step]');
        try {
          const found = await paletteFromPhoto(f, (t) => (step.textContent = t));
          if (!found.length) { step.textContent = 'Tidak ada tulisan nama warna yang terbaca. Coba foto yang lebih jelas / lebih dekat.'; return; }
          step.textContent = `${found.length} warna terbaca.`;
          const pal = await paletteReview(found);
          if (!pal || !pal.length) return;
          usePalette(pal);
          wrap.remove(); resolve(await palettePicker(have, pal));
        } catch (err) { console.error(err); step.textContent = 'Gagal membaca foto: ' + (err.message || err) + '. Pastikan internet aktif.'; }
      };
    });
  }
  function promptDlg(title, placeholder) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div'); wrap.className = 'modal mini-modal';
      wrap.innerHTML = `<div class="modal-backdrop"></div><div class="modal-dialog" style="max-width:460px"><div class="modal-head"><h3>${esc(title)}</h3></div>
        <div class="modal-body"><input class="input" style="width:100%" placeholder="${esc(placeholder)}" /></div>
        <div class="modal-foot"><button class="btn btn-ghost" data-x>Batal</button><button class="btn btn-primary" data-ok>Tambah</button></div></div>`;
      document.body.appendChild(wrap);
      const inp = wrap.querySelector('input'); setTimeout(() => inp.focus(), 30);
      const done = (v) => { wrap.remove(); resolve(v); };
      wrap.querySelector('[data-ok]').onclick = () => done(inp.value);
      wrap.querySelector('[data-x]').onclick = () => done(null);
      wrap.querySelector('.modal-backdrop').onclick = () => done(null);
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(inp.value); } if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    });
  }
  const ICO_DL = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14"/></svg>';
  function periodControls(p, prefix) {
    return `
      <select class="select" data-filter="${prefix}.key">
        ${Object.entries(PERIODS).map(([k, v]) => `<option value="${k}" ${p.key === k ? 'selected' : ''}>${v}</option>`).join('')}
      </select>
      ${p.key === 'custom' ? `
        <input type="date" class="input" data-filter="${prefix}.from" value="${p.from || ''}" />
        <span class="muted">s/d</span>
        <input type="date" class="input" data-filter="${prefix}.to" value="${p.to || ''}" />` : ''}`;
  }

  /* Toast */
  let toastT;
  function toast(msg, type) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (type === 'error' ? ' error' : '');
    clearTimeout(toastT); toastT = setTimeout(() => (t.className = 'toast'), 2800);
  }

  /* Modal */
  function openModal({ title, body, foot = '', wide = false, onMount }) {
    const dlg = $('#modalDialog');
    dlg.className = 'modal-dialog' + (wide ? ' wide' : '');
    dlg.innerHTML = `
      <div class="modal-head"><h3>${title}</h3><button class="close-x" data-close aria-label="Tutup">×</button></div>
      <div class="modal-body">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}`;
    $('#modal').hidden = false;
    if (onMount) onMount(dlg);
    const first = dlg.querySelector('input:not([type=hidden]):not([readonly]), select, textarea');
    if (first) setTimeout(() => first.focus(), 50);
    return dlg;
  }
  function closeModal() { $('#modal').hidden = true; $('#modalDialog').innerHTML = ''; document.body.classList.remove('printing-modal'); }
  $('#modal').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

  function confirmDlg(message, okText = 'Hapus') {
    return new Promise((resolve) => {
      openModal({
        title: 'Konfirmasi',
        body: `<p>${message}</p>`,
        foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-danger" id="cfOk">${okText}</button>`,
        onMount: (dlg) => {
          $('#cfOk', dlg).onclick = () => { closeModal(); resolve(true); };
          $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => resolve(false)));
        }
      });
    });
  }

  /* Export Excel (.xlsx) — angka tetap angka, judul kolom tebal */
  function downloadExcel(filename, rows) {
    const sheet = filename.replace(/-\d{4}-\d{2}-\d{2}.*$/, '').replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
    const blob = Alawa.xlsx(rows, sheet);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function download(filename, content, type = 'application/json') {
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* Kompres gambar upload -> dataURL */
  function readImage(file, max = 720, q = 0.72) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => {
        const im = new Image();
        im.onload = () => {
          const s = Math.min(1, max / Math.max(im.width, im.height));
          const c = document.createElement('canvas');
          c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          const webp = c.toDataURL('image/webp', q);
          res(webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', q));
        };
        im.onerror = rej; im.src = fr.result;
      };
      fr.onerror = rej; fr.readAsDataURL(file);
    });
  }

  function save() {
    scanNotif();
    try { DB.save(); } catch (e) {
      toast('Penyimpanan browser penuh. Kurangi foto upload / gunakan URL gambar.', 'error');
      throw e;
    }
    updateBadges();
    scheduleAutoPublish();
    if (typeof schedulePush === 'function') schedulePush();
  }

  /* Publish otomatis ke GitHub beberapa detik setelah ada perubahan */
  let autoT, autoBusy = false;
  function ghConf() {
    if (DB.isTrial()) { // toko lain memakai koneksi GitHub toko utama, file-nya terpisah
      const m = DB.mainGithub() || {}, h = location.hostname.match(/^([^.]+)\.github\.io$/i);
      return { owner: m.owner || (h ? h[1] : 'alawahijab'), repo: m.repo || (h && location.pathname.split('/')[1]) || 'byalawa',
        branch: m.branch || 'main', token: m.token || (D().settings.github || {}).token, path: `data/toko/${DB.shareSlug()}/catalog.json` };
    }
    const s = D().settings; const g = s.github = s.github || {};
    const h = location.hostname.match(/^([^.]+)\.github\.io$/i);
    if (!g.owner) g.owner = h ? h[1] : 'alawahijab';
    if (!g.repo) g.repo = (h && location.pathname.split('/')[1]) || 'byalawa';
    g.branch = g.branch || 'main'; g.path = g.path || 'data/catalog.json';
    return g;
  }
  let noTokenWarned = false;
  function pubWarn(msg) {
    let bar = $('#pubWarn');
    if (!msg) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'pubWarn'; bar.className = 'pub-warn'; $('#view').before(bar); }
    bar.innerHTML = `⚠️ <b>Website belum ikut ter-update.</b> ${msg} <button type="button" class="link-btn" id="pubWarnGo">Hubungkan ulang</button>`;
    $('#pubWarnGo').onclick = () => { location.hash = '#admin/dashboard'; setTimeout(() => { const c = document.querySelector('[data-action="connectGithub"], #connectForm, .connect-card'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 400); };
  }
  function scheduleAutoPublish() {
    if (DB.isTrial() && !D().settings.shareOn) return; // toko lain hanya online setelah owner menekan "Bagikan Katalog"
    const g = ghConf();
    if (!g.token && DB.isTrial() && DB.ensureMainGh && !scheduleAutoPublish._try) { // koneksi toko utama belum terbaca: ambil dulu
      scheduleAutoPublish._try = true;
      return DB.ensureMainGh().then(() => scheduleAutoPublish()).finally(() => { scheduleAutoPublish._try = false; });
    }
    if (!g.token) { // jangan diam-diam: beri tahu perubahan belum sampai ke website
      if (isOwner) pubWarn('Perubahan (produk, mitra, pengaturan) hanya tersimpan di dashboard karena koneksi ke website terputus.');
      if (isOwner && !noTokenWarned) { noTokenWarned = true; toast('Perubahan tersimpan di dashboard, tapi BELUM tampil di website: koneksi ke website terputus. Buka menu Dashboard → "Hubungkan dashboard ke website".', 'error'); }
      return;
    }
    clearTimeout(autoT);
    autoT = setTimeout(async () => {
      if (!D().settings.storeName) return; // profil toko kosong -> jangan timpa website
      if (autoBusy) return scheduleAutoPublish();
      autoBusy = true;
      try { await publishGithub(g); g.lastPublish = new Date().toISOString(); DB.save(); pubWarn(''); toast('Website ikut diperbarui'); }
      catch (err) {
        if (/GitHub 40[134]/.test(err.message)) {
          // token salah/kedaluwarsa/tidak punya akses ke repo -> minta hubungkan ulang
          delete g.token; if (D().settings.github) delete D().settings.github.token; DB.save();
          toast(`Website belum ter-update: token GitHub tidak bisa mengakses repo ${g.owner}/${g.repo}. Hubungkan ulang di Dashboard.`, 'error');
          pubWarn('Token GitHub ditolak (salah / kedaluwarsa).');
        } else { toast('Website belum ter-update: ' + (navigator.onLine ? err.message : 'tidak ada internet') + '. Dicoba lagi saat ada perubahan.', 'error'); pubWarn('Gagal mengunggah: ' + esc(navigator.onLine ? err.message : 'tidak ada internet') + '. Akan dicoba lagi saat ada perubahan.'); }
      }
      autoBusy = false;
    }, 4000);
  }

  const statusBadge = (s) => `<span class="badge ${STATUS_BADGE[s] || ''}">${esc(s)}</span>`;
  const payBadge = (p) => `<span class="badge plain ${p === 'Lunas' ? 'ok' : p === 'Batal' ? 'out' : 'low'}">${esc(p)}</span>`;
  const stockBadge = (qty, min) => { const s = DB.stockStatus(qty, min); return `<span class="badge ${s.key}">${s.label}</span>`; };
  const sortCats = () => (D().categories || []).sort((a, b) => a.localeCompare(b, 'id', { sensitivity: 'base' })); // kategori selalu urut abjad
  const prodCell = (p, color, extra = '') => `
    <div class="prod-cell"><img src="${esc(mediaSrc(DB.imageFor(p, color)))}" alt="" loading="lazy" />
    <div><strong>${esc(p.name)}</strong><small>${esc(extra || p.sku || '')}</small></div></div>`;
  const kpi = (label, value, delta = '') => `
    <div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${delta ? `<div class="kpi-delta">${delta}</div>` : ''}</div>`;
  function deltaText(cur, prev, label = 'vs bulan lalu') {
    if (!prev) return `<span class="muted">${label}: -</span>`;
    const d = (cur - prev) / Math.abs(prev);
    const up = d >= 0;
    return `<span class="${up ? 'up' : 'down'}" style="color:var(--${up ? 'ok' : 'out'})">${up ? '▲' : '▼'} ${pct(Math.abs(d))}</span> <span class="muted">${label}</span>`;
  }

  /* =========================================================
     Logika stok pesanan
     ========================================================= */
  function stockProblems(items) {
    const need = {};
    items.forEach((it) => { const k = it.productId + '|' + it.color; need[k] = (need[k] || 0) + it.qty; });
    const probs = [];
    Object.entries(need).forEach(([k, q]) => {
      const [pid, color] = k.split('|');
      const p = DB.product(pid); const c = p && p.colors.find((x) => x.name === color);
      if (!c) probs.push(`${pid} ${color} tidak ditemukan`);
      else if (c.stock < q) probs.push(`${p.name} (${color}) stok ${c.stock}, butuh ${q}`);
    });
    return probs;
  }
  function applyStock(o) {
    if (o.stockApplied) return true;
    const probs = stockProblems(o.items);
    if (probs.length) { toast('Stok tidak cukup: ' + probs.join('; '), 'error'); return false; }
    o.items.forEach((it) => DB.moveStock(it.productId, it.color, -it.qty, 'sale', 'Pesanan ' + o.code));
    o.stockApplied = true;
    return true;
  }
  function returnStock(o, reason) {
    if (!o.stockApplied) return;
    o.items.forEach((it) => DB.moveStock(it.productId, it.color, it.qty, 'return', `${reason} ${o.code}`));
    o.stockApplied = false;
  }
  function setOrderStatus(o, status) {
    if (status === 'Batal' || status === 'Pending') returnStock(o, status === 'Batal' ? 'Batal' : 'Kembali ke pending');
    else if (!applyStock(o)) return false;
    const changed = o.status !== status;
    o.status = status;
    o.history = o.history || [];
    if (changed || !o.history.length) o.history.push({ status, at: todayISO(), by: session.name });
    if (status === 'Batal') o.payment = 'Batal';
    else if (o.payment === 'Batal') o.payment = 'Belum Bayar';
    return true;
  }

  /* =========================================================
     Router & layout
     ========================================================= */
  const PAGES = {
    dashboard: { title: 'Dashboard', sub: 'Ringkasan bisnis hari ini' },
    pesanan: { title: 'Pesanan', sub: 'Kelola pesanan dari semua channel' },
    produk: { title: 'Produk', sub: 'Katalog yang tampil di website' },
    inventori: { title: 'Inventori', sub: 'Stok per warna, mutasi & stock opname' },
    keuangan: { title: 'Keuangan', sub: 'Pemasukan, pengeluaran & piutang', roles: ['owner'] },
    laporan: { title: 'Laporan', sub: 'Laba rugi, arus kas, penjualan & inventori', roles: ['owner', 'admin'] },
    reseller: { title: 'Reseller', sub: 'Mitra reseller & private label', roles: ['owner', 'admin'] },
    pengaturan: { title: 'Pengaturan', sub: 'Profil toko, akun & pengguna', roles: ['owner', 'admin'] }
  };
  let page = 'dashboard';

  // UI state per halaman (filter dipertahankan saat render ulang)
  const ui = {
    dash: {},
    orders: { q: '', status: '', channel: '', period: { key: 'this-month' } },
    products: { tab: 'list', q: '', category: '', state: '', supplier: '' },
    inv: { tab: 'stok', q: '', state: '', category: '', mtype: '', period: { key: 'this-month' } },
    fin: { tab: 'expense', category: '', period: { key: 'this-month' } },
    rep: { tab: 'pl', period: { key: 'this-month' }, plMonths: '6' },
    res: { q: '', status: '' },
    set: { tab: 'toko' }
  };
  const UI0 = JSON.stringify(ui);
  // baris sosial media di Pengaturan: [ikon] [pilih sosmed] [nama akun / link] [×]
  const socPh = (p) => p.kind === 'user' ? 'nama akun (tanpa @)' : p.kind === 'email' ? 'email@contoh.com' : 'https://…';
  const socRow = (x) => { const p = AlawaSocials.BY[x.k] || AlawaSocials.LIST[0];
    return `<div class="soc-row"><span class="soc-ico">${p.icon}</span>
      <select class="select" data-soc-k>${AlawaSocials.LIST.map((o) => `<option value="${o.k}" ${o.k === p.k ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
      <input class="input" data-soc-v value="${esc(x.v || '')}" placeholder="${socPh(p)}" autocomplete="off" />
      <button type="button" class="btn btn-ghost btn-sm" data-soc-del title="Hapus">×</button></div>`; };
  document.addEventListener('click', (e) => {
    if (e.target.closest('#socAdd')) { const m = $('#socMenu'); m.hidden = !m.hidden; return; }
    const pick = e.target.closest('[data-soc-pick]');
    if (pick) { $('#socList').insertAdjacentHTML('beforeend', socRow({ k: pick.dataset.socPick, v: '' })); $('#socMenu').hidden = true; const rows = $$('#socList .soc-row'); $('[data-soc-v]', rows[rows.length - 1]).focus(); return; }
    const del = e.target.closest('[data-soc-del]'); if (del) { del.closest('.soc-row').remove(); return; }
    if (!e.target.closest('.soc-add') && $('#socMenu')) $('#socMenu').hidden = true;
  });
  document.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-soc-k]'); if (!sel) return;
    const p = AlawaSocials.BY[sel.value], row = sel.closest('.soc-row');
    $('.soc-ico', row).innerHTML = p.icon; $('[data-soc-v]', row).placeholder = socPh(p);
  }); // keadaan awal tiap menu (tab pertama, tanpa filter)
  let lastPage = null;

  function route() {
    const h = location.hash.replace(/^#admin\/?/, '') || 'dashboard';
    const meta = PAGES[h];
    page = meta && (!meta.roles || meta.roles.includes(ROLE)) ? h : 'dashboard';
    // pindah menu sidebar -> semua menu kembali ke awal (sub menu pertama, halaman tabel 1, filter bawaan)
    if (lastPage && lastPage !== page) { const fresh = JSON.parse(UI0); Object.keys(ui).forEach((k) => { ui[k] = fresh[k]; }); if (window.alawaPagerReset) window.alawaPagerReset(); }
    lastPage = page;
    // dropdown teks di Pengaturan hanya tetap terbuka selama masih di halaman Pengaturan (mis. setelah Simpan)
    if (page !== 'pengaturan') { try { sessionStorage.removeItem('alawa_txt_open'); } catch (e) {} }
    $$('#sideNav a').forEach((a) => a.classList.toggle('active', a.dataset.page === page));
    $('#pageTitle').textContent = PAGES[page].title;
    $('#pageSub').textContent = PAGES[page].sub;
    document.title = `${PAGES[page].title} — ALAWA Seller Studio`;
    closeSidebar();
    render(); animView();
    window.scrollTo(0, 0);
  }
  // efek transisi saat membuka menu / tab: judul, kartu, tabel & barisnya muncul berurutan (bukan saat sinkron otomatis)
  function animView() {
    const v = $('#view'); if (!v) return;
    v.classList.toggle('view-enter', false); void v.offsetWidth; v.classList.add('view-enter');
    $$('#pageTitle, #pageSub').forEach((el) => { el.classList.toggle('txt-enter', false); void el.offsetWidth; el.classList.add('txt-enter'); });
    $$('#view tbody tr').forEach((tr, i) => tr.style.setProperty('--i', Math.min(i, 12)));
    clearTimeout(animView.t); animView.t = setTimeout(() => v.classList.toggle('view-enter', false), 1200);
  }
  document.addEventListener('click', (e) => { if (e.target.closest('#view .tab, #view .pager button')) setTimeout(animView, 0); });
  function render() { $('#tooltip').hidden = true; RENDER[page](); }

  // nama terbaru dari daftar pengguna (bukan salinan saat login)
  const myName = () => ((D().users.find((u) => u.id === session.userId) || session).name || '').trim();
  function showMe() {
    { const n = (D().settings || {}).storeName || 'ALAWA'; const sb = $('#sideBrand'); if (sb) { sb.textContent = n; sb.classList.toggle('long', n.length > 6); sb.dataset.ini = n.trim().charAt(0).toUpperCase() || 'A'; sb.parentNode.dataset.name = n.trim(); } try { localStorage.setItem('alawa_brand_login', n); } catch (e) {} }
    $('#userName').textContent = myName();
    $('#userAvatar').textContent = myName().charAt(0).toUpperCase();
  }
  function setupLayout() {
    showMe();
    if (DB.isTrialOnly()) { // toko terpisah (owner baru) tanpa keterangan; hanya akun coba yang diberi tanda
      const bar = document.createElement('div');
      bar.className = 'trial-bar';
      bar.innerHTML = '<b>AKUN COBA</b> Data di sini hanya untuk latihan dan tidak pernah tampil di website.';
      $('#view').before(bar);
    }
    $('#userRole').textContent = ROLE_LABEL[ROLE] || ROLE;
    $$('#sideNav a[data-page]').forEach((a) => { const m = PAGES[a.dataset.page]; if (m && m.roles && !m.roles.includes(ROLE)) a.remove(); }); // menu mengikuti PAGES.roles
    $$('#sideNav .side-label').forEach((l) => { const n = l.nextElementSibling; if (!n || n.tagName !== 'A') l.remove(); });
    $('#logoutBtn').onclick = () => { DB.logout(); location.hash = 'login'; location.reload(); };
    $('.side-store').href = DB.isTrial() ? `./?toko=${DB.shareSlug()}` : './';
    if (!isOwner) $('#shareBtn').remove(); else $('#shareBtn').onclick = () => { closeSidebar(); ACTIONS.shareCatalog(); };
    const fold = (on) => { document.body.classList.toggle('side-mini', on); localStorage.setItem('alawa_side_mini', on ? '1' : ''); $('#sideFold').setAttribute('aria-label', on ? 'Buka menu' : 'Kecilkan menu'); $('#sideFold').title = on ? 'Buka menu' : 'Kecilkan menu'; };
    $$('#sideNav a').forEach((a) => { a.title = a.textContent.trim(); });
    $('#sideFold').onclick = () => fold(!document.body.classList.contains('side-mini'));
    fold(!!localStorage.getItem('alawa_side_mini'));
    $('#menuToggle').onclick = () => { $('#sidebar').classList.add('open'); $('#sideOverlay').classList.add('open'); };
    $('#sideOverlay').onclick = closeSidebar;
    // tutup sidebar (HP) setiap kali menu ditekan, termasuk menu halaman yang sedang dibuka
    $('#sidebar').addEventListener('click', (e) => { if (e.target.closest('a, button')) closeSidebar(); });
    // sinkron antar tab (mis. pesanan baru dari toko di browser yang sama)
    window.addEventListener('storage', async (e) => {
      if (e.key === DB.key) { DB.reloadCache(); updateBadges(); if ($('#modal').hidden) render(); }
    });
    bindNotif();
    // Ada versi baru website -> tab dashboard yang lama memuat ulang sendiri (kecuali sedang mengisi form)
    const myVer = ((document.querySelector('script[src*="js/admin.js"]') || {}).src || '').split('v=')[1];
    const checkVersion = async () => {
      try {
        const html = await (await fetch('./?ver=' + Date.now(), { cache: 'no-store' })).text();
        const v = (html.match(/js\/admin\.js\?v=(\w+)/) || [])[1];
        if (!v || !myVer || v === myVer) return;
        const busy = !$('#modal').hidden || (document.activeElement && document.activeElement.matches('#view input, #view textarea, #view select'));
        if (!busy) { await DB.flush(); location.reload(); }
      } catch (e) { /* offline */ }
    };
    setInterval(checkVersion, 120000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
    DB.startSync(() => { if (window.alawaRecover) window.alawaRecover(); if (canEditCatalog) { const n0 = (D().categories || []).length; allCats(); if (D().categories.length !== n0) save(); } scanNotif(); updateBadges(); if ($('#modal').hidden && !document.activeElement.closest('#view input, #view textarea, #view select')) render(); });
    let syncErrAt = 0;
    DB.onSyncError = (err) => {
      if (Date.now() - syncErrAt < 60000) return; syncErrAt = Date.now();
      toast('Belum tersimpan ke server: ' + (navigator.onLine ? err.message : 'tidak ada internet') + '. Dicoba lagi otomatis.', 'error');
    };
    if (scanNotif()) DB.save();
    updateBadges();
  }
  function closeSidebar() { $('#sidebar').classList.remove('open'); $('#sideOverlay').classList.remove('open'); }
  function updateBadges() {
    const pending = D().orders.filter((o) => o.status === 'Pending').length;
    const low = D().products.reduce((s, p) => s + p.colors.filter((c) => c.stock <= lowMin(p)).length, 0);
    const bp = $('#badgePending'), bl = $('#badgeLow');
    if (bp) { bp.textContent = pending; bp.hidden = !pending; }
    if (bl) { bl.textContent = low; bl.hidden = !low; }
    updateBell();
  }

  /* =========================================================
     NOTIFIKASI (lonceng di samping nama user)
     Dibuat otomatis dari perubahan data: pesanan baru dari website, pendaftar
     kemitraan dari website, stok menipis/habis. Tiap peran hanya melihat
     notifikasi dari menu yang bisa ia buka (staff: pesanan & inventori).
     ========================================================= */
  const NOTIF_MAX = 80;
  const canOpen = (pg) => { const m = PAGES[pg]; return !!m && (!m.roles || m.roles.includes(ROLE)); };
  const notifData = () => { const d = D(); if (!d.notif) d.notif = { list: [], known: null, read: {} }; if (!d.notif.read) d.notif.read = {}; if (!d.notif.gone) d.notif.gone = {}; return d.notif; };
  const isWebOrder = (o) => o.channel === 'Website';
  const isWebPartner = (r) => /website/i.test(r.note || '');
  function scanNotif() {
    const n = notifData(), d = D();
    const low = [];
    d.products.forEach((p) => p.colors.forEach((c) => { if (c.stock <= lowMin(p)) low.push(`${p.id}|${c.name}|${c.stock <= 0 ? 'out' : 'low'}`); }));
    const cur = { orders: d.orders.filter(isWebOrder).map((o) => o.id), partners: d.resellers.filter(isWebPartner).map((r) => r.id), low };
    const add = (x) => n.list.unshift({ id: uid('n'), at: Date.now(), ...x });
    const fresh = (key, list) => list.filter((id) => !n.known || !n.known[key].includes(id));
    // pertama kali dipakai: hanya yang masih perlu tindakan
    const first = !n.known;
    fresh('orders', cur.orders).forEach((id) => {
      const o = d.orders.find((x) => x.id === id);
      if (first && o.status !== 'Pending') return;
      const pcs = o.items.reduce((s, i) => s + i.qty, 0);
      add({ type: 'order', page: 'pesanan', ref: id, text: `Pesanan baru ${o.code}`, sub: `${o.customer} · ${pcs} pcs · ${rupiah(o.total)}` });
    });
    fresh('partners', cur.partners).forEach((id) => {
      const r = d.resellers.find((x) => x.id === id);
      if (first && r.status !== 'Baru') return;
      add({ type: 'partner', page: 'reseller', ref: id, text: `Pendaftar ${r.type} baru`, sub: `${r.name}${r.city ? ' · ' + r.city : ''}` });
    });
    fresh('low', cur.low).forEach((k) => {
      const [pid, color, state] = k.split('|'); const p = d.products.find((x) => x.id === pid); if (!p) return;
      const c = p.colors.find((x) => x.name === color);
      add({ type: state === 'out' ? 'out' : 'stock', page: 'inventori', ref: pid,
        text: state === 'out' ? 'Stok habis' : 'Stok menipis', sub: `${p.name} — ${color}${state === 'out' ? '' : ` (sisa ${c ? c.stock : 0} pcs)`}` });
    });
    const changed = first || JSON.stringify(n.known) !== JSON.stringify(cur); // ada yang baru/berubah -> perlu disimpan
    n.known = cur;
    if (n.list.length > NOTIF_MAX) n.list.length = NOTIF_MAX;
    const ids = new Set(n.list.map((x) => x.id));
    Object.keys(n.read).forEach((u) => { n.read[u] = n.read[u].filter((id) => ids.has(id)); });
    Object.keys(n.gone).forEach((u) => { n.gone[u] = n.gone[u].filter((id) => ids.has(id)); });
    return changed;
  }
  const myNotifs = () => { const n = notifData(), gone = new Set(n.gone[session.userId] || []); return n.list.filter((x) => canOpen(x.page) && !gone.has(x.id)); };
  const isRead = (x) => (notifData().read[session.userId] || []).includes(x.id);
  const ago = (t) => { const m = Math.floor((Date.now() - t) / 60000);
    return m < 1 ? 'baru saja' : m < 60 ? m + ' mnt lalu' : m < 1440 ? Math.floor(m / 60) + ' jam lalu' : Math.floor(m / 1440) + ' hari lalu'; };
  const NOTIF_ICON = { order: '🛍️', partner: '🤝', stock: '⚠️', out: '⛔' };
  let lastUnread = null;
  function updateBell() {
    const cnt = $('#notifCount'); if (!cnt) return;
    const list = myNotifs(), unread = list.filter((x) => !isRead(x)).length;
    cnt.textContent = unread > 99 ? '99+' : unread; cnt.hidden = !unread;
    $('#notifBtn').setAttribute('aria-label', `Notifikasi${unread ? ` (${unread} belum dibaca)` : ''}`);
    if (lastUnread !== null && unread > lastUnread) toast(`${unread - lastUnread} notifikasi baru`);
    lastUnread = unread;
    if (!$('#notifPanel').hidden) drawNotifs();
  }
  function drawNotifs() {
    const list = myNotifs();
    $('#notifAll').hidden = !list.some((x) => !isRead(x));
    $('#notifList').innerHTML = list.length ? list.slice(0, 40).map((x) => `
      <button class="notif-item ${isRead(x) ? '' : 'unread'}" data-notif="${x.id}">
        <span class="notif-ico ${x.type}">${NOTIF_ICON[x.type] || '•'}</span>
        <span class="notif-text"><b>${esc(x.text)}</b><small>${esc(x.sub || '')}</small></span>
        <span class="notif-time">${ago(x.at)}</span>
        <span class="notif-del" role="button" tabindex="0" data-ndel="${x.id}" title="Hapus notifikasi" aria-label="Hapus notifikasi">×</span>
      </button>`).join('') : '<div class="notif-empty">Belum ada notifikasi.<br>Pesanan & pendaftar baru dari website serta stok menipis akan muncul di sini.</div>';
  }
  function markRead(ids) {
    const n = notifData(); const mine = new Set(n.read[session.userId] || []);
    ids.forEach((id) => mine.add(id)); n.read[session.userId] = [...mine];
    DB.save(); updateBell();
  }
  function toggleNotif(open) {
    const panel = $('#notifPanel'); open = open ?? panel.hidden;
    panel.hidden = !open; $('#notifBtn').setAttribute('aria-expanded', open);
    if (open) drawNotifs();
  }
  function bindNotif() {
    $('#notifBtn').onclick = (e) => { e.stopPropagation(); toggleNotif(); };
    $('#notifAll').onclick = (e) => { e.stopPropagation(); markRead(myNotifs().map((x) => x.id)); drawNotifs(); };
    $('#notifList').onclick = (e) => {
      const del = e.target.closest('[data-ndel]');
      if (del) { // hapus 1 notifikasi (hanya untuk akun ini)
        e.stopPropagation();
        const n = notifData(), mine = new Set(n.gone[session.userId] || []); mine.add(del.dataset.ndel); n.gone[session.userId] = [...mine];
        const item = del.closest('.notif-item'); item.classList.add('notif-out');
        setTimeout(() => { DB.save(); updateBell(); drawNotifs(); }, 180);
        return;
      }
      const b = e.target.closest('[data-notif]'); if (!b) return;
      const x = notifData().list.find((y) => y.id === b.dataset.notif); if (!x) return;
      markRead([x.id]); toggleNotif(false);
      if (location.hash !== '#admin/' + x.page) location.hash = 'admin/' + x.page;
      if (x.type === 'order' && D().orders.some((o) => o.id === x.ref)) setTimeout(() => ACTIONS.viewOrder({ id: x.ref }), 60);
    };
    document.addEventListener('click', (e) => { if (!$('#notifPanel').hidden && !e.target.closest('#notif')) toggleNotif(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#notifPanel').hidden) toggleNotif(false); });
    setInterval(() => { if (!$('#notifPanel').hidden) drawNotifs(); }, 60000); // perbarui "x mnt lalu"
  }

  /* Delegasi event: filter (data-filter="obj.key") & aksi (data-action) */
  function setPath(path, value) {
    const parts = path.split('.'); let o = ui;
    parts.slice(0, -1).forEach((k) => (o = o[k]));
    o[parts.at(-1)] = value;
  }
  function onFilter(e) {
    const f = e.target.dataset.filter; if (!f) return;
    setPath(f, e.target.type === 'checkbox' ? e.target.checked : e.target.value);
    const refresh = REFRESH[page];
    if (refresh && e.target.dataset.soft !== undefined) refresh(); else render();
  }
  view.addEventListener('input', (e) => { if (e.target.dataset.soft !== undefined) onFilter(e); });
  view.addEventListener('change', (e) => { if (e.target.dataset.soft === undefined) onFilter(e); });
  view.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]'); if (!a) return;
    const fn = ACTIONS[a.dataset.action]; if (fn) { e.preventDefault(); fn(a.dataset, a); }
  });

  const ACTIONS = {};
  const REFRESH = {};
  const RENDER = {};

  /* =========================================================
     1. DASHBOARD
     ========================================================= */
  RENDER.dashboard = function () {
    const months = lastMonths(6);
    const cur = months.at(-1), prev = months.at(-2);
    const orders = D().orders;
    const sales = orders.filter(isSale);
    const byMonth = (key, fn) => sales.filter((o) => monthKey(o.date) === key).reduce((s, o) => s + fn(o), 0);
    const revCur = byMonth(cur, netSales), revPrev = byMonth(prev, netSales);
    const gpCur = byMonth(cur, (o) => netSales(o) - hpp(o)), gpPrev = byMonth(prev, (o) => netSales(o) - hpp(o));
    const ordCur = orders.filter((o) => monthKey(o.date) === cur && o.status !== 'Batal').length;
    const ordPrev = orders.filter((o) => monthKey(o.date) === prev && o.status !== 'Batal').length;
    const pending = orders.filter((o) => o.status === 'Pending' || o.status === 'Diproses');
    const pcs = D().products.reduce((s, p) => s + DB.totalStock(p), 0);
    const stockVal = D().products.reduce((s, p) => s + DB.totalStock(p) * p.cost, 0);
    const opex = D().expenses.filter((e) => monthKey(e.date) === cur && !stockCats().has(e.category)).reduce((s, e) => s + e.amount, 0);

    const lowList = [];
    D().products.forEach((p) => p.colors.forEach((c) => { if (c.stock <= lowMin(p)) lowList.push({ p, c }); }));
    lowList.sort((a, b) => a.c.stock - b.c.stock);

    // Produk terlaris bulan ini
    const top = {};
    sales.filter((o) => monthKey(o.date) === cur).forEach((o) => o.items.forEach((it) => {
      top[it.name] = top[it.name] || { qty: 0, rev: 0 }; top[it.name].qty += it.qty; top[it.name].rev += it.qty * it.price;
    }));
    const topList = Object.entries(top).sort((a, b) => b[1].qty - a[1].qty).slice(0, 5);
    const topMax = topList[0]?.[1].qty || 1;

    // Channel bulan ini
    const ch = {};
    sales.filter((o) => monthKey(o.date) === cur).forEach((o) => { ch[o.channel] = (ch[o.channel] || 0) + netSales(o); });
    const chList = Object.entries(ch).sort((a, b) => b[1] - a[1]);
    const chMax = chList[0]?.[1] || 1;

    const greet = (() => { const h = new Date().getHours(); return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam'; })();

    const needConnect = isOwner && !ghConf().token && (!DB.isTrial() || D().settings.shareOn);
    view.innerHTML = `
      ${needConnect ? `<form class="card connect-card" id="connectForm">
        <div><h3>Hubungkan dashboard ke website</h3>
        <p class="muted">Cukup sekali. Setelah terhubung, produk, harga, stok &amp; status pesanan otomatis tampil di website setiap kamu ubah. <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Buat token GitHub</a> (repo <b>${esc(ghConf().repo)}</b>, izin Contents: Read &amp; write).</p></div>
        <input class="input" type="password" name="token" required placeholder="Tempel token GitHub" autocomplete="off" />
        <button class="btn btn-primary">Hubungkan</button>
      </form>` : ''}
      <div class="toolbar">
        <div class="grow"><h2 style="font-family:var(--serif);font-size:1.6rem">${greet}, ${esc(myName().split(' ')[0])}</h2>
        <p class="muted" style="margin:0">Data bulan ${monthLabel(cur, true)}</p></div>
        ${canEditOrder ? '<a class="btn btn-primary" href="#admin/pesanan" data-action="newOrderNav">+ Pesanan Baru</a>' : ''}
      </div>

      <div class="kpis">
        ${canFinance ? kpi('Penjualan bersih', rupiah(revCur), deltaText(revCur, revPrev)) : ''}
        ${canFinance ? kpi('Laba kotor', rupiah(gpCur), `<span class="muted">Margin ${pct(revCur ? gpCur / revCur : NaN)}</span>`) : ''}
        ${canFinance ? kpi('Estimasi laba bersih', rupiah(gpCur - opex), `<span class="muted">Setelah biaya operasional ${rupiah(opex)}</span>`) : ''}
        ${kpi('Pesanan', num(ordCur), deltaText(ordCur, ordPrev))}
        ${kpi('Perlu diproses', num(pending.length), `<span class="muted">Pending &amp; diproses</span>`)}
        ${kpi('Stok tersedia', num(pcs) + ' pcs', canFinance ? `<span class="muted">Nilai HPP ${rupiah(stockVal)}</span>` : `<span class="muted">${lowList.length} varian menipis</span>`)}
      </div>

      ${canFinance ? `
      <div class="grid grid-2-1">
        <div class="card">
          <div class="card-head"><div><h3>Penjualan & laba kotor</h3><p>6 bulan terakhir</p></div>
          <a class="link" href="#admin/laporan">Lihat laporan →</a></div>
          <div id="chartSales"></div>
        </div>
        <div class="card">
          <div class="card-head"><div><h3>Penjualan per channel</h3><p>${monthLabel(cur, true)}</p></div></div>
          <ul class="list">${chList.length ? chList.map(([k, v]) => `
            <li style="display:block"><div style="display:flex;justify-content:space-between"><span>${esc(k)}</span><strong class="num">${rupiah(v)}</strong></div>
            <div class="bar-mini"><span style="width:${(v / chMax) * 100}%"></span></div></li>`).join('') : '<li class="muted">Belum ada penjualan</li>'}
          </ul>
        </div>
      </div>` : ''}

      <div class="grid grid-3">
        <div class="card">
          <div class="card-head"><h3>Perlu diproses</h3><a class="link" href="#admin/pesanan">Semua →</a></div>
          <ul class="list">${pending.slice(0, 6).map((o) => `
            <li><div><strong>${esc(o.code)}</strong> · ${esc(o.customer)}<span class="sub">${fmtDate(o.date)} · ${esc(o.channel)}</span></div>
            <div style="text-align:right">${statusBadge(o.status)}<span class="sub">${rupiah(o.total)}</span></div></li>`).join('') || '<li class="muted">Semua pesanan sudah diproses 🎉</li>'}
          </ul>
        </div>
        <div class="card">
          <div class="card-head"><h3>Stok menipis</h3><a class="link" href="#admin/inventori">Inventori →</a></div>
          <ul class="list">${lowList.slice(0, 6).map(({ p, c }) => `
            <li><div><span class="dot" style="background:${esc(c.hex)}"></span>${esc(p.name)}<span class="sub" style="margin-left:20px">${esc(c.name)}</span></div>
            ${stockBadge(c.stock, lowMin(p))}<strong class="num" style="min-width:40px">${c.stock}</strong></li>`).join('') || '<li class="muted">Semua stok aman</li>'}
          </ul>
        </div>
        <div class="card">
          <div class="card-head"><h3>Produk terlaris</h3><span class="muted" style="font-size:.82rem">${monthLabel(cur, true)}</span></div>
          <ul class="list">${topList.map(([name, v]) => `
            <li style="display:block"><div style="display:flex;justify-content:space-between"><span>${esc(name)}</span><strong>${v.qty} pcs</strong></div>
            <div class="bar-mini"><span style="width:${(v.qty / topMax) * 100}%"></span></div></li>`).join('') || '<li class="muted">Belum ada penjualan</li>'}
          </ul>
        </div>
      </div>`;

    if (canFinance) {
      barChart($('#chartSales'), {
        title: 'Penjualan dan laba kotor 6 bulan terakhir',
        labels: months.map((k) => monthLabel(k)),
        fullLabels: months.map((k) => monthLabel(k, true)),
        series: [
          { name: 'Penjualan bersih', color: C1, values: months.map((k) => byMonth(k, netSales)) },
          { name: 'Laba kotor', color: C2, values: months.map((k) => byMonth(k, (o) => netSales(o) - hpp(o))) }
        ],
        format: rupiah
      });
    }
    const cf = $('#connectForm');
    if (cf) cf.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('button', cf), tok = cf.token.value.trim();
      if (DB.isTrial()) D().settings.github = { ...(D().settings.github || {}), token: tok }; // toko terpisah: simpan koneksinya sendiri
      const g = ghConf(); g.token = tok; btn.disabled = true; btn.textContent = 'Menghubungkan…';
      try { await publishGithub(g); g.lastPublish = new Date().toISOString(); DB.save(); toast('Website terhubung & sudah ter-update'); render(); }
      catch (err) { delete g.token; if (D().settings.github) delete D().settings.github.token; DB.save(); toast('Gagal terhubung: ' + err.message, 'error'); btn.disabled = false; btn.textContent = 'Hubungkan'; }
    };
  };
  ACTIONS.newOrderNav = () => { if (!canEditOrder) return; location.hash = 'admin/pesanan'; setTimeout(() => orderForm(), 50); };

  /* =========================================================
     2. PESANAN
     ========================================================= */
  function filteredOrders() {
    const f = ui.orders, r = range(f.period), q = f.q.trim().toLowerCase();
    return D().orders.filter((o) => {
      if (!inRange(o.date, r)) return false;
      if (f.status && o.status !== f.status) return false;
      if (f.channel && o.channel !== f.channel) return false;
      if (q && ![o.code, o.ref, o.customer, o.phone, o.city, ...o.items.map((i) => i.name)].join(' ').toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => b.date.localeCompare(a.date) || b.code.localeCompare(a.code));
  }

  RENDER.pesanan = function () {
    const f = ui.orders;
    view.innerHTML = `
      <div id="orderCards"></div>
      <div class="card">
        <div class="toolbar" style="margin-bottom:14px">
          <input class="input search grow" placeholder="Cari kode, nama, no. HP, produk…" data-filter="orders.q" data-soft value="${esc(f.q)}" />
          <select class="select" data-filter="orders.status"><option value="">Semua status</option>${STATUSES.map((s) => `<option ${f.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <select class="select" data-filter="orders.channel"><option value="">Semua channel</option>${CHANNELS.map((s) => `<option ${f.channel === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
          ${periodControls(f.period, 'orders.period')}
          <button class="btn btn-ghost" data-action="exportOrders" title="Export Excel">${ICO_DL}Excel</button>
          ${canEditOrder ? '<button class="btn btn-primary" data-action="newOrder">+ Pesanan Baru</button>' : ''}
        </div>
        <div id="orderSummary"></div>
        <div class="table-wrap" id="orderTable"></div>
      </div>`;
    REFRESH.pesanan();
  };
  ACTIONS.orderStatusCard = ({ status }) => { ui.orders.status = ui.orders.status === status ? '' : status; render(); };
  REFRESH.pesanan = function () {
    const list = filteredOrders();
    const keep = ui.orders.status; ui.orders.status = ''; const base = filteredOrders(); ui.orders.status = keep; // hitungan tanpa filter status
    const omzet = list.filter(isSale).reduce((s, o) => s + o.total, 0);
    $('#orderCards').innerHTML = `<div class="status-cards">
        ${[['', 'Semua', base.length], ...STATUSES.map((s) => [s, s, base.filter((o) => o.status === s).length])].map(([v, l, n]) =>
          `<button type="button" class="status-card ${STATUS_BADGE[v] || 'all'} ${keep === v ? 'on' : ''}" data-action="orderStatusCard" data-status="${v}"><span>${l}</span><b>${n}</b></button>`).join('')}
      </div>`;
    $('#orderSummary').innerHTML = `${canFinance ? `<p class="muted status-sum">Nilai (tanpa batal/pending): <strong style="color:var(--ink)">${rupiah(omzet)}</strong></p>` : ''}`;
    $('#orderTable').innerHTML = `
      <table class="table">
        <thead><tr><th>Kode</th><th>Tanggal</th><th>Pelanggan</th><th>Channel</th><th>Item</th><th class="num">Total</th><th>Bayar</th><th>Status</th><th></th></tr></thead>
        <tbody>${list.slice(0, 300).map((o) => `
          <tr>
            <td class="nowrap"><button class="link" data-action="viewOrder" data-id="${o.id}">${esc(o.code)}</button>${o.ref && o.ref !== o.code ? `<br><small class="muted">${esc(o.ref)}</small>` : ''}</td>
            <td class="nowrap">${fmtDate(o.date)}</td>
            <td>${esc(o.customer)}<br><small class="muted">${esc(o.city || '')}</small></td>
            <td>${esc(o.channel)}</td>
            <td>${o.items.reduce((s, i) => s + i.qty, 0)} pcs<br><small class="muted">${esc(o.items.map((i) => i.name).slice(0, 2).join(', '))}${o.items.length > 2 ? '…' : ''}</small></td>
            <td class="num">${rupiah(o.total)}</td>
            <td>${payBadge(o.payment)}</td>
            <td><select class="select" style="padding:.3em .5em;font-size:.85rem" data-status-id="${o.id}" ${!canEditOrder && o.status === 'Batal' ? 'disabled' : ''}>${STATUSES.filter((s) => canEditOrder || s === o.status || (s !== 'Batal' && s !== 'Pending')).map((s) => `<option ${o.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
            <td class="actions">
              <button class="btn btn-ghost btn-sm" data-action="viewOrder" data-id="${o.id}">Detail</button>
            </td>
          </tr>`).join('') || '<tr><td colspan="9" class="empty-row">Tidak ada pesanan pada filter ini.</td></tr>'}
        </tbody>
      </table>
      ${list.length > 300 ? `<p class="muted" style="font-size:.85rem">Menampilkan 300 dari ${list.length}. Persempit filter untuk melihat lainnya.</p>` : ''}`;
    $$('[data-status-id]').forEach((sel) => sel.addEventListener('change', () => {
      const o = D().orders.find((x) => x.id === sel.dataset.statusId);
      const prev = o.status, next = sel.value;
      const apply = () => {
        if (setOrderStatus(o, next)) {
          logAct('order', `Mengubah status ${o.code} (${o.customer}): ${prev} → ${o.status}${o.status === 'Dikirim' && o.resi ? ` · ${o.courier || ''} resi ${o.resi}` : ''}`);
          save(); toast(`${o.code}: ${prev} → ${o.status}`); REFRESH.pesanan(); offerPartnerActivation(o);
        }
        else sel.value = prev;
      };
      if (next === 'Dikirim' && !o.resi) { sel.value = prev; askShipping(o, apply); } else apply();
    }));
  };


  /* ---------- Aktivasi mitra: order pertama >= minimal & dikonfirmasi -> status Aktif + akun jualan ---------- */
  // toko mitra (dibuat dari aktivasi mitra): hanya 1 owner, tidak bisa membuat owner / toko baru
  const PARTNER_STORE = () => !!(D().settings.partnerStore || D().settings.partnerNext);
  const PARTNER_ITEM = { 'Reseller': 'Reseller ALAWA', 'Private Label': 'Private label', 'Non Label': 'Non label' };
  function partnerFirstOrder(o) {
    if (!['Diproses', 'Dikirim', 'Selesai'].includes(o.status)) return null;
    const ph = Alawa.normPhone(o.phone); if (!ph) return null;
    const st = D().settings, minOf = (t) => ({ 'Reseller': +st.partnerMinReseller || 3, 'Non Label': +st.partnerMinNonLabel || 3, 'Private Label': +st.partnerMinPL || 3 })[t] || 3;
    return (D().resellers || []).find((r) => { const min = minOf(r.type); return /^baru/i.test(r.status || '') && Alawa.normPhone(r.phone) === ph &&
      o.items.filter((i) => Object.values(PARTNER_ITEM).some((l) => String(i.name || '').includes(`(${l})`))).reduce((a, i) => a + (+i.qty || 0), 0) >= min; }) || null;
  }
  function partnerUsername(r) {
    const base = String(r.store || r.name || 'mitra').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '').slice(0, 12) || 'mitra';
    const tail = Alawa.normPhone(r.phone).slice(-4);
    let u = base + tail, n = 2; while (DB.usernameTaken && DB.usernameTaken(u)) u = base + tail + n++;
    return u;
  }
  function offerPartnerActivation(o) {
    if (PARTNER_STORE()) return;
    const r = partnerFirstOrder(o); if (!r) return;
    if (r.type !== 'Private Label') { r.status = 'Aktif'; r.activatedAt = todayISO(); r.activatedBy = o.code; save(); toast(`${r.name} kini mitra ${r.type} aktif (akun jualan hanya untuk mitra Private Label)`); return; }
    if (session.role !== 'owner') {
      r.status = 'Aktif'; r.activatedAt = todayISO(); r.activatedBy = o.code; save();
      toast(`${r.name} kini mitra ${r.type} aktif. Minta owner membuat akun jualannya di menu Reseller.`); return;
    }
    setTimeout(() => partnerAccountDialog(r, o), 250);
  }
  function partnerAccountDialog(r, o) {
    const user = partnerUsername(r);
    const pw = Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
    openModal({
      title: 'Aktifkan mitra & buat akun jualan',
      body: `<p><b>${esc(r.name)}</b>${r.store ? ` (${esc(r.store)})` : ''} sudah order pertama ${o ? `<b>${esc(o.code)}</b>` : ''} sebagai <b>${esc(r.type)}</b>.</p>
        <p class="muted" style="font-size:.9rem">Status mitra jadi <b>Aktif</b> (bisa belanja harga ${esc(r.type)} tanpa syarat order pertama), dan dibuatkan akun dashboard + link katalog sendiri untuk jualan.</p>
        <label class="field">Username<input class="input" id="paUser" value="${esc(user)}" /></label>
        <label class="field">Password<input class="input" id="paPw" value="${esc(pw)}" /></label>
        <p class="muted" style="font-size:.82rem">Password hanya ditampilkan sekarang. Kirim ke mitra lewat WhatsApp dengan tombol di bawah.</p>`,
      foot: `<button class="btn btn-ghost" id="paOnly">Aktifkan saja (tanpa akun)</button><button class="btn btn-primary" id="paGo">Aktifkan & Buat Akun</button>`,
      onMount: (dlg) => {
        $('#paOnly', dlg).onclick = () => { r.status = 'Aktif'; r.activatedAt = todayISO(); if (o) r.activatedBy = o.code; save(); closeModal(); toast(`${r.name} kini mitra aktif`); if (page === 'reseller') render(); };
        $('#paGo', dlg).onclick = async (e) => {
          const u = $('#paUser', dlg).value.trim(), p = $('#paPw', dlg).value.trim();
          if (!/^[a-zA-Z0-9._-]{3,}$/.test(u)) return toast('Username minimal 3 huruf/angka, tanpa spasi', 'error');
          if (p.length < 6) return toast('Password minimal 6 karakter', 'error');
          e.target.disabled = true; e.target.textContent = 'Membuat akun…';
          const st = D().settings;
          try { st.partnerSourceSlug = DB.isTrial() ? DB.shareSlug() : ''; st.partnerNext = true; save(); if (DB.flush) await DB.flush(); // tanda ikut tersalin ke toko mitra
            await DB.addUser({ name: r.store || r.name, username: u, password: p, role: 'owner' }); }
          catch (err) { delete st.partnerNext; save(); e.target.disabled = false; e.target.textContent = 'Aktifkan & Buat Akun'; return toast('Gagal membuat akun: ' + err.message, 'error'); }
          delete st.partnerNext; r.status = 'Aktif'; r.activatedAt = todayISO(); if (o) r.activatedBy = o.code; r.account = u; save(); if (DB.flush) DB.flush();
          logAct('reseller', `Mengaktifkan mitra ${r.name} (${r.type}) & membuat akun ${u}`);
          const link = location.origin + location.pathname;
          const msg = `Assalamu'alaikum ${r.name} 🤍\n\nSelamat! Kamu sekarang resmi menjadi mitra *${r.type}* ${D().settings.storeName || 'ALAWA'}.\n\nAkun dashboard untuk jualan:\n${link}\nUsername: ${u}\nPassword: ${p}\n\nCara mulai:\n1. Masuk ke dashboard dengan akun di atas, lalu ganti password di Pengaturan.\n2. Buka menu Produk → klik "Ambil produk ALAWA", atur harga jualmu.\n3. Klik "Bagikan Katalog" untuk mendapatkan link katalogmu sendiri.\n\nUntuk belanja stok, buka katalog ${D().settings.storeName || 'ALAWA'} → "Sudah pernah daftar" → masukkan nomor WA ini.`;
          const wa = `https://wa.me/${Alawa.normPhone(r.phone).replace(/^0/, '62')}?text=${encodeURIComponent(msg)}`;
          $('.modal-body', dlg).innerHTML = `<p>✅ <b>${esc(r.name)}</b> sudah aktif dan akunnya dibuat.</p><p>Username: <b>${esc(u)}</b><br>Password: <b>${esc(p)}</b></p><p class="muted" style="font-size:.88rem">Kirim login ini ke mitra sekarang. Password tidak disimpan dalam bentuk yang bisa dibaca.</p>`;
          $('.modal-foot', dlg).innerHTML = `<button class="btn btn-ghost" data-close>Tutup</button><a class="btn btn-primary" href="${wa}" target="_blank" rel="noopener">Kirim via WhatsApp</a>`;
          if (page === 'reseller') render();
        };
      }
    });
  }

  /* Toko mitra: ambil produk dari katalog ALAWA (data publik) sebagai produk jualannya */
  ACTIONS.importAlawa = async () => {
    if (!canEditCatalog) return;
    let src;
    const slug = D().settings.partnerSourceSlug;
    try { const r = await fetch((slug ? `data/toko/${slug}/catalog.json` : 'data/catalog.json') + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); src = await r.json(); }
    catch (e) { return toast('Gagal mengambil katalog ALAWA. Periksa internet lalu coba lagi.', 'error'); }
    const have = new Set(D().products.map((p) => p.sourceId).filter(Boolean));
    const list = (src.products || []).filter((p) => p.active !== false && !have.has(p.id));
    if (!list.length) return toast('Semua produk ALAWA sudah ada di tokomu');
    if (!(await confirmDlg(`Ambil <b>${list.length} produk</b> dari katalog ALAWA? Harga jual awal = harga ecer ALAWA (bisa kamu ubah). Stok ditampilkan "Cek stok via WA".`, 'Ambil Produk'))) return;
    list.forEach((p) => {
      const cost = +p.resellerPrice || +p.nonLabelPrice || +p.price || 0;
      D().products.push({
        id: uid('p'), sourceId: p.id, sku: p.sku || '', name: p.name, category: p.category || '', description: p.description || '', active: true,
        image: p.image || '', media: JSON.parse(JSON.stringify(p.media || [])), price: +p.price || cost, buyPrice: cost,
        sellRetail: true, sellAlawa: false, privateLabel: false, nonLabel: false, resellerPrice: 0, minStock: 0, stockOff: true,
        colors: (p.colors || []).map((c) => ({ name: c.name, hex: c.hex || '', image: c.image || '', stock: 0 })), createdAt: todayISO()
      });
      if (p.category && !D().categories.includes(p.category)) D().categories.push(p.category);
    });
    save(); toast(`${list.length} produk ALAWA ditambahkan. Atur harga jualmu, lalu Bagikan Katalog.`); render();
  };

  ACTIONS.newOrder = () => canEditOrder && orderForm();

  const COURIERS = ['JNE', 'J&T', 'SiCepat', 'AnterAja', 'Pos Indonesia', 'Ninja Xpress', 'Lion Parcel', 'ID Express', 'GoSend', 'GrabExpress', 'Ambil di toko'];
  const courierList = `<datalist id="courierList">${COURIERS.map((c) => `<option value="${c}">`).join('')}</datalist>`;

  /* Saat status jadi "Dikirim": minta kurir & no. resi (boleh dilewati) */
  function askShipping(o, done) {
    const dlg = openModal({
      title: `Kirim ${esc(o.code)}`,
      body: `<form class="form" id="shipForm"><div class="form-grid">
        <label class="field">Kurir<input class="input" name="courier" list="courierList" value="${esc(o.courier || '')}" placeholder="JNE / J&T / …" />${courierList}</label>
        <label class="field">No. resi<input class="input" name="resi" value="${esc(o.resi || '')}" /></label>
      </div><p class="field-hint"><b>Wajib diisi.</b> Kurir &amp; nomor resi tampil di "Cek Pesanan" pelanggan, lengkap dengan tombol lacak.</p></form>`,
      foot: `<button class="btn btn-ghost" id="shipSkip">Batal</button><button class="btn btn-primary" id="shipOk">Simpan & tandai dikirim</button>`
    });
    $('#shipSkip', dlg).onclick = () => { closeModal(); };
    $('#shipOk', dlg).onclick = () => {
      const f = $('#shipForm', dlg);
      if (!f.courier.value.trim()) { f.courier.focus(); return toast('Isi nama kurir dulu', 'error'); }
      if (!f.resi.value.trim()) { f.resi.focus(); return toast('Nomor resi wajib diisi untuk status Dikirim', 'error'); }
      o.courier = f.courier.value.trim(); o.resi = f.resi.value.trim();
      closeModal(); done();
    };
  }

  /* Baca pesan WhatsApp dari checkout website */
  function parseWA(text) {
    const get = (label) => { const m = text.match(new RegExp('^\\s*' + label + '\\s*:\\s*(.+)$', 'mi')); return m ? m[1].trim() : ''; };
    const items = [];
    text.split(/\r?\n/).forEach((line) => {
      const m = line.match(/^\s*\d+\.\s*(.+?)\s+[—–-]\s+(.+?)\s+x\s*(\d+)/i);
      if (!m) return;
      const p = D().products.find((x) => x.name.toLowerCase() === m[1].trim().toLowerCase());
      if (!p) return;
      const c = p.colors.find((x) => x.name.toLowerCase() === m[2].trim().toLowerCase()) || p.colors[0];
      items.push({ productId: p.id, name: p.name, color: c.name, qty: +m[3], price: p.price, cost: p.cost });
    });
    return { ref: (get('No\\.?\\s*pesanan') || get('Ref')).toUpperCase(), customer: get('Nama'), phone: get('WA'), city: get('Alamat'), note: get('Catatan'), items };
  }
  ACTIONS.exportOrders = () => {
    const rows = [['Kode', 'Ref', 'Tanggal', 'Pelanggan', 'No HP', 'Kota', 'Channel', 'Produk', 'Warna', 'Qty', 'Harga', 'Subtotal Item', 'Diskon', 'Ongkir', 'Total', 'Pembayaran', 'Status']];
    filteredOrders().forEach((o) => o.items.forEach((it, i) => rows.push([
      o.code, o.ref || '', o.date, o.customer, o.phone, o.city, o.channel, it.name, it.color, it.qty, it.price, it.qty * it.price,
      i === 0 ? o.discount : '', i === 0 ? o.shipping : '', i === 0 ? o.total : '', o.payment, o.status])));
    downloadExcel(`pesanan-${todayISO()}.xlsx`, rows);
  };

  function orderForm(existing) {
    const snap = existing ? JSON.parse(JSON.stringify(existing)) : null; // salinan utuh untuk rollback
    const o = existing ? JSON.parse(JSON.stringify(existing)) : {
      date: todayISO(), customer: '', phone: '', city: '', channel: 'WhatsApp', items: [], discount: 0, shipping: 0,
      status: 'Diproses', payment: canPay ? 'Lunas' : 'Belum Bayar', note: ''
    };
    if (!o.items.length) o.items.push({ productId: '', color: '', qty: 1, price: 0 });
    const products = D().products;
    const prodOpts = (sel) => `<option value="">Pilih produk…</option>` + products.map((p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
    const colorOpts = (pid, sel) => {
      const p = DB.product(pid); if (!p) return '<option value="">-</option>';
      return p.colors.map((c) => `<option value="${esc(c.name)}" ${c.name === sel ? 'selected' : ''}>${esc(c.name)} (stok ${c.stock})</option>`).join('');
    };
    const itemRow = (it, i) => `
      <div class="row" data-row="${i}">
        <select class="select" data-k="productId">${prodOpts(it.productId)}</select>
        <select class="select" data-k="color">${colorOpts(it.productId, it.color)}</select>
        <input class="input" type="number" min="1" data-k="qty" value="${it.qty}" />
        <input class="input" type="number" min="0" data-k="price" value="${it.price}" />
        <button type="button" class="btn btn-ghost btn-sm" data-del="${i}" title="Hapus">×</button>
      </div>`;

    const dlg = openModal({
      title: existing ? `Edit Pesanan ${esc(o.code)}` : 'Pesanan Baru', wide: true,
      body: `
        <form class="form" id="orderForm">
          ${existing ? '' : `<details class="wa-paste">
            <summary>📋 Tempel pesan WhatsApp dari website (isi otomatis)</summary>
            <textarea class="input" id="waText" rows="5" placeholder="Tempel seluruh pesan pesanan dari pelanggan di sini…"></textarea>
            <button type="button" class="btn btn-ghost btn-sm" id="waParse">Isi formulir otomatis</button>
          </details>`}
          <div class="form-grid">
            <label class="field">Nama pelanggan<input class="input" name="customer" required value="${esc(o.customer)}" /></label>
            <label class="field">No. WhatsApp<input class="input" name="phone" value="${esc(o.phone)}" /></label>
            <label class="field">Kota / alamat<input class="input" name="city" value="${esc(o.city)}" /></label>
            <label class="field">Tanggal<input class="input" type="date" name="date" required value="${o.date}" /></label>
            <label class="field">Channel<select class="select" name="channel">${CHANNELS.map((c) => `<option ${o.channel === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
            <label class="field">Kode WEB (dari chat WA, opsional)<input class="input" name="ref" value="${esc(o.ref || '')}" placeholder="WEB-0001" /></label>
          </div>
          <div>
            <div class="field" style="margin-bottom:6px">Item pesanan <span class="field-hint">Produk · Warna · Qty · Harga satuan</span></div>
            <div class="order-items" id="orderItems"></div>
            <button type="button" class="btn btn-ghost btn-sm" id="addItem">+ Tambah item</button>
          </div>
          <div class="form-grid">
            <div class="form-grid">
              <label class="field">Diskon (Rp)<input class="input" type="number" min="0" name="discount" value="${o.discount || 0}" /></label>
              <label class="field">Ongkir (Rp)<input class="input" type="number" min="0" name="shipping" value="${o.shipping || 0}" /></label>
              <label class="field">Pembayaran${canPay ? `<select class="select" name="payment">${['Lunas', 'Belum Bayar', 'DP'].map((s) => `<option ${o.payment === s ? 'selected' : ''}>${s}</option>`).join('')}</select>`
                : `<select class="select" disabled><option>${esc(o.payment || 'Belum Bayar')}</option></select><input type="hidden" name="payment" value="${esc(o.payment || 'Belum Bayar')}" /><span class="field-hint">Status lunas diubah oleh Owner</span>`}</label>
              <label class="field">Status<select class="select" name="status">${STATUSES.filter((s) => s !== 'Batal').map((s) => `<option ${o.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
              <label class="field">Kurir<input class="input" name="courier" list="courierList" value="${esc(o.courier || '')}" />${courierList}</label>
              <label class="field">No. resi<input class="input" name="resi" value="${esc(o.resi || '')}" /></label>
              <label class="field full">Catatan<input class="input" name="note" value="${esc(o.note || '')}" /></label>
            </div>
            <div class="summary-box" id="orderSum"></div>
          </div>
          <p class="field-hint">Stok otomatis berkurang saat status Diproses / Dikirim / Selesai, dan kembali bila dibatalkan.</p>
        </form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="saveOrder">Simpan Pesanan</button>`
    });

    const box = $('#orderItems', dlg);
    const form = $('#orderForm', dlg);
    const drawItems = () => { box.innerHTML = o.items.map(itemRow).join(''); sum(); };
    const sum = () => {
      const sub = o.items.reduce((s, it) => s + (+it.qty || 0) * (+it.price || 0), 0);
      const disc = +form.discount.value || 0, ship = +form.shipping.value || 0;
      $('#orderSum', dlg).innerHTML = `
        <div><span>Subtotal (${o.items.reduce((s, i) => s + (+i.qty || 0), 0)} pcs)</span><span>${rupiah(sub)}</span></div>
        <div><span>Diskon</span><span>− ${rupiah(disc)}</span></div>
        <div><span>Ongkir</span><span>${rupiah(ship)}</span></div>
        <div class="big"><span>Total</span><span>${rupiah(sub - disc + ship)}</span></div>`;
    };
    box.addEventListener('change', (e) => {
      const row = e.target.closest('[data-row]'); if (!row) return;
      const it = o.items[+row.dataset.row]; const k = e.target.dataset.k;
      it[k] = k === 'qty' || k === 'price' ? +e.target.value : e.target.value;
      if (k === 'productId') {
        const p = DB.product(it.productId);
        it.color = p ? (p.colors.find((c) => c.stock > 0) || p.colors[0]).name : '';
        it.price = p ? (form.channel.value === 'Reseller' && p.resellerPrice ? p.resellerPrice : p.price) : 0; it.name = p ? p.name : ''; it.cost = p ? p.cost : 0;
        drawItems();
      } else sum();
    });
    box.addEventListener('input', (e) => {
      const row = e.target.closest('[data-row]'); if (!row) return;
      const k = e.target.dataset.k; if (k === 'qty' || k === 'price') { o.items[+row.dataset.row][k] = +e.target.value; sum(); }
    });
    box.addEventListener('click', (e) => {
      const d = e.target.closest('[data-del]'); if (!d) return;
      o.items.splice(+d.dataset.del, 1); if (!o.items.length) o.items.push({ productId: '', color: '', qty: 1, price: 0 }); drawItems();
    });
    $('#addItem', dlg).onclick = () => { o.items.push({ productId: '', color: '', qty: 1, price: 0 }); drawItems(); };
    form.addEventListener('input', (e) => { if (e.target.name === 'discount' || e.target.name === 'shipping') sum(); });
    drawItems();
    const waBtn = $('#waParse', dlg);
    if (waBtn) waBtn.onclick = () => {
      const r = parseWA($('#waText', dlg).value);
      if (!r.items.length && !r.customer) return toast('Format pesan tidak dikenali', 'error');
      const dup = r.ref && D().orders.find((x) => x.code === r.ref || x.ref === r.ref);
      if (dup) return toast(`Pesanan ${r.ref} sudah ada di daftar pesanan (${dup.customer})`, 'error');
      ['ref', 'customer', 'phone', 'city', 'note'].forEach((k) => { if (r[k]) form[k].value = r[k]; });
      if (r.ref) form.channel.value = 'Website';
      if (r.items.length) { o.items = r.items; drawItems(); }
      form.payment.value = 'Belum Bayar';
      toast(`Terisi: ${r.items.length} item${r.ref ? ' · ' + r.ref : ''}`);
      $('.wa-paste', dlg).open = false;
    };

    $('#saveOrder', dlg).onclick = () => {
      if (!form.reportValidity()) return;
      if (form.status && ['Dikirim', 'Selesai'].includes(form.status.value) && form.resi && !form.resi.value.trim() && !(o.status === form.status.value && !o.resi && form.status.value === 'Selesai')) {
        if (form.status.value === 'Dikirim') { form.resi.focus(); return toast('Nomor resi wajib diisi untuk status Dikirim', 'error'); }
      }
      const items = o.items.filter((it) => it.productId && it.color && it.qty > 0).map((it) => {
        const p = DB.product(it.productId);
        return { productId: p.id, name: p.name, color: it.color, qty: +it.qty, price: +it.price, cost: it.cost ?? p.cost };
      });
      if (!items.length) return toast('Tambahkan minimal 1 item', 'error');
      const fd = Object.fromEntries(new FormData(form));
      const data = {
        customer: fd.customer.trim(), phone: fd.phone.trim(), city: fd.city.trim(), date: fd.date, channel: fd.channel, ref: fd.ref.trim(),
        discount: +fd.discount || 0, shipping: +fd.shipping || 0, payment: fd.payment, note: fd.note, items,
        courier: fd.courier.trim(), resi: fd.resi.trim()
      };
      data.total = items.reduce((s, it) => s + it.qty * it.price, 0) - data.discount + data.shipping + (existing ? extrasSum(existing) : 0);

      if (existing) {
        const target = D().orders.find((x) => x.id === existing.id);
        const wasApplied = target.stockApplied;
        returnStock(target, 'Edit pesanan');
        Object.assign(target, data);
        if (wasApplied || fd.status !== 'Pending') {
          if (!setOrderStatus(target, fd.status)) {
            // gagal (stok kurang): kembalikan pesanan seperti semula
            Object.assign(target, snap, { stockApplied: false });
            if (wasApplied) applyStock(target);
            return;
          }
        } else target.status = fd.status;
        logAct('order', `Mengedit pesanan ${target.code} (${target.customer})${snap.total !== target.total ? `: total ${rupiah(snap.total)} → ${rupiah(target.total)}` : ''}${snap.status !== target.status ? ` · status ${snap.status} → ${target.status}` : ''}`);
        save(); toast('Pesanan diperbarui');
      } else {
        const ord = { id: uid('o'), code: '', ...data, status: 'Pending', stockApplied: false, history: [] };
        if (fd.status !== 'Pending') {
          const probs = stockProblems(items);
          if (probs.length) return toast('Stok tidak cukup: ' + probs.join('; '), 'error');
        }
        ord.code = DB.nextOrderCode();
        setOrderStatus(ord, fd.status);
        D().orders.unshift(ord);
        logAct('order', `Membuat pesanan ${ord.code} · ${ord.customer} · ${rupiah(ord.total)} (${ord.status})`);
        save(); toast(`Pesanan ${ord.code} tersimpan`);
      }
      closeModal(); render();
    };
  }

  function waUpdate(o) {
    const s = D().settings;
    const link = location.href.split('#')[0] + '#lacak';
    return [
      `Assalamu'alaikum ${o.customer}, terima kasih sudah berbelanja di ${s.storeName} 🤍`, '',
      `Pesanan *${o.code}* saat ini: *${o.status}*`,
      o.resi ? `Kurir: ${o.courier || '-'} · Resi: ${o.resi}` : null,
      `Total: ${rupiah(o.total)} (${o.payment})`, '',
      `Cek status kapan saja di ${link}`,
      `Masukkan kode ${o.code} dan nomor WhatsApp ini.`
    ].filter((x) => x !== null).join('\n');
  }

  /* ---------- Invoice: cek ongkir & biaya lain dulu, lalu cetak / PDF ukuran surat jalan rangkap ---------- */
  const INV_W = 241, INV_H = 140; // mm: kertas continuous form 9,5 x 5,5 inci (surat jalan / nota rangkap 3)
  function invoiceForm(o) {
    const edit = canEditOrder && o.status !== 'Batal';
    const pcs = o.items.reduce((a, i) => a + i.qty, 0);
    const extras = (o.extras || []).map((x) => ({ label: x.label, amount: x.per ? x.unit : x.amount, per: !!x.per }));
    const sub = subtotal(o);
    const row = (x, i) => `<div class="inv-extra" data-i="${i}">
        <input class="input" data-k="label" value="${esc(x.label || '')}" placeholder="Keterangan, mis. Jasa jahit label" ${edit ? '' : 'disabled'} />
        <input class="input" type="number" min="0" data-k="amount" value="${x.amount || ''}" placeholder="Harga" ${edit ? '' : 'disabled'} />
        <label class="check inv-per" title="Harga dikali jumlah barang (${pcs} pcs)"><input type="checkbox" data-k="per" ${x.per ? 'checked' : ''} ${edit ? '' : 'disabled'} /> per pcs</label>
        ${edit ? `<button type="button" class="btn btn-ghost btn-sm" data-del="${i}" title="Hapus baris">×</button>` : ''}</div>`;
    const dlg = openModal({
      title: `Siapkan invoice ${esc(o.code)}`,
      body: `<form class="form" id="invForm">
          <p class="muted" style="margin:0">${esc(o.customer)} · ${pcs} pcs · subtotal barang <b>${rupiah(sub)}</b></p>
          <div class="form-grid">
            <label class="field">Ongkir (Rp)<input class="input" type="number" min="0" name="shipping" value="${o.shipping || ''}" placeholder="0" ${edit ? '' : 'disabled'} /></label>
            <label class="field">Diskon (Rp)<input class="input" type="number" min="0" name="discount" value="${o.discount || ''}" placeholder="0" ${edit ? '' : 'disabled'} /></label>
          </div>
          <div class="field">Biaya lain (jasa, packing, label, dll.)
            <div id="invExtras"></div>
            ${edit ? '<button type="button" class="btn btn-ghost btn-sm" id="invAdd" style="justify-self:start">+ Tambah biaya</button>' : ''}
            <span class="field-hint">Keterangan ditulis persis seperti yang kamu ketik di invoice. Centang <b>per pcs</b> bila harganya per barang: otomatis dikali ${pcs} pcs.</span>
          </div>
          <label class="field">Metode pembayaran<select class="select" name="payMethod" ${edit ? '' : 'disabled'}>
              <option value="">— belum dipilih —</option>
              ${[...new Set([...Alawa.payMethods(D().settings).filter((m) => m.on).map((m) => m.name), 'Tunai / COD', ...(o.payMethod ? [o.payMethod] : [])])].map((n) => `<option ${o.payMethod === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}
            </select><span class="field-hint">Tercatat di pesanan, jadi riwayat cara bayar pelanggan bisa dilihat lagi.</span></label>
          <label class="field">Catatan di invoice (opsional)<textarea class="input" name="invNote" rows="2" placeholder="mis. Transfer ke BCA a.n. ..." ${edit ? '' : 'disabled'}>${esc(o.invNote || '')}</textarea></label>
          <div class="summary-box" id="invSum"></div>
          <p class="field-hint" style="margin:0">Ukuran cetak: ${INV_W / 10} × ${INV_H / 10} cm (kertas surat jalan / nota rangkap). Untuk PDF, pilih <b>Simpan sebagai PDF</b> di jendela cetak.</p>
        </form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><span style="flex:1"></span>
        ${edit ? '<button class="btn btn-ghost" id="invSave">Simpan</button>' : ''}
        <button class="btn btn-primary" id="invPrint">${edit ? 'Simpan & ' : ''}Lihat preview</button>`
    });
    const form = $('#invForm', dlg), box = $('#invExtras', dlg);
    const draw = () => { box.innerHTML = extras.map(row).join(''); sum(); };
    const vals = () => {
      const ship = +form.shipping.value || 0, disc = +form.discount.value || 0;
      const ex = extras.filter((x) => (x.label || '').trim() && +x.amount).map((x) => x.per
        ? { label: x.label.trim(), amount: +x.amount * pcs, unit: +x.amount, qty: pcs, per: true }
        : { label: x.label.trim(), amount: +x.amount });
      return { ship, disc, ex, total: sub - disc + ship + ex.reduce((a, x) => a + x.amount, 0), note: form.invNote.value.trim(), pay: form.payMethod.value };
    };
    const sum = () => { const v = vals();
      $('#invSum', dlg).innerHTML = `<div><span>Subtotal barang</span><span>${rupiah(sub)}</span></div>
        ${v.disc ? `<div><span>Diskon</span><span>− ${rupiah(v.disc)}</span></div>` : ''}
        ${v.ex.map((x) => `<div><span>${esc(x.label)}${x.per ? ` <small class="muted">(${x.qty} pcs × ${rupiah(x.unit)})</small>` : ''}</span><span>${rupiah(x.amount)}</span></div>`).join('')}
        <div><span>Ongkir</span><span>${rupiah(v.ship)}</span></div>
        <div class="big"><span>Total</span><span>${rupiah(v.total)}</span></div>`; };
    const onRow = (e) => { const r = e.target.closest('[data-i]'); if (!r) return; const k = e.target.dataset.k; extras[+r.dataset.i][k] = k === 'per' ? e.target.checked : e.target.value; sum(); };
    box.addEventListener('input', onRow); box.addEventListener('change', onRow);
    box.addEventListener('click', (e) => { const d = e.target.closest('[data-del]'); if (d) { extras.splice(+d.dataset.del, 1); draw(); } });
    form.addEventListener('input', (e) => { if (!e.target.closest('#invExtras')) sum(); });
    const add = $('#invAdd', dlg); if (add) add.onclick = () => { extras.push({ label: '', amount: '', per: true }); draw(); $('.inv-extra:last-child [data-k=label]', box).focus(); };
    const commit = () => {
      if (!edit) return true;
      const v = vals();
      const changed = v.ship !== (o.shipping || 0) || v.disc !== (o.discount || 0) || JSON.stringify(v.ex) !== JSON.stringify(o.extras || []) || v.note !== (o.invNote || '') || v.pay !== (o.payMethod || '');
      if (changed) {
        logAct('order', `Mengatur invoice ${o.code} (${o.customer}): ongkir ${rupiah(v.ship)}${v.disc ? ' · diskon ' + rupiah(v.disc) : ''}${v.ex.map((x) => ` · ${x.label} ${rupiah(x.amount)}${x.per ? ` (${x.qty} × ${rupiah(x.unit)})` : ''}`).join('')} · total ${rupiah(o.total)} → ${rupiah(v.total)}${v.pay ? ' · bayar via ' + v.pay : ''}`);
        Object.assign(o, { shipping: v.ship, discount: v.disc, extras: v.ex, invNote: v.note, payMethod: v.pay, total: v.total });
        save();
      }
      return true;
    };
    const s1 = $('#invSave', dlg); if (s1) s1.onclick = () => { commit(); toast('Invoice disimpan'); closeModal(); render(); };
    $('#invPrint', dlg).onclick = () => { commit(); closeModal(); render(); invoicePreview(o); };
    draw();
  }
  const INV_FONTS = 'https://fonts.googleapis.com/css2?family=Dancing+Script:wght@600;700&family=Quicksand:wght@400;500;600;700&display=swap';
  const INV_PXW = Math.round(INV_W / 25.4 * 96), INV_PXH = Math.round(INV_H / 25.4 * 96); // ukuran kertas dalam piksel layar
  function invoicePreview(o) {
    const dlg = openModal({
      title: `Preview invoice ${esc(o.code)}`, wide: true,
      body: `<div class="inv-preview" id="invPrev"><iframe title="Preview invoice" id="invFrame"></iframe></div>
        <p class="field-hint" style="margin:8px 0 0;text-align:center">Ukuran asli ${INV_W / 10} × ${INV_H / 10} cm (kertas surat jalan / nota rangkap).</p>`,
      foot: `<button class="btn btn-ghost" id="invBack">← Ubah</button><span style="flex:1"></span>
        <button class="btn btn-ghost" id="invPdf">${ICO_DL}Unduh PDF</button><button class="btn btn-primary" id="invGo">Cetak</button>`
    });
    const wrap = $('#invPrev', dlg), fr = $('#invFrame', dlg);
    fr.style.width = INV_PXW + 'px'; fr.style.height = INV_PXH + 'px';
    fr.srcdoc = invoiceHtml(o);
    const fit = () => { const k = Math.min(1, (wrap.clientWidth - 2) / INV_PXW); fr.style.transform = `scale(${k})`; wrap.style.height = Math.ceil(INV_PXH * k) + 'px'; };
    requestAnimationFrame(fit); window.addEventListener('resize', fit);
    $('#invBack', dlg).onclick = () => { window.removeEventListener('resize', fit); closeModal(); invoiceForm(o); };
    $('#invGo', dlg).onclick = () => printInvoice(o);
    $('#invPdf', dlg).onclick = async (e) => {
      const btn = e.currentTarget, label = btn.innerHTML; btn.disabled = true; btn.textContent = 'Membuat PDF…';
      try { await downloadInvoicePdf(o); toast('PDF invoice diunduh'); }
      catch (err) { toast('PDF gagal dibuat: ' + err.message, 'error'); }
      btn.disabled = false; btn.innerHTML = label;
    };
  }
  /* dokumen invoice di iframe tersembunyi, tunggu font selesai dimuat */
  function invoiceFrame(o) {
    return new Promise((resolve) => {
      const fr = document.createElement('iframe');
      fr.style.cssText = `position:fixed;left:-10000px;top:0;width:${INV_PXW}px;height:${INV_PXH}px;border:0`;
      document.body.appendChild(fr);
      fr.onload = async () => { try { await fr.contentDocument.fonts.ready; } catch (e) {} setTimeout(() => resolve(fr), 150); };
      fr.srcdoc = invoiceHtml(o);
    });
  }
  async function printInvoice(o) {
    const fr = await invoiceFrame(o);
    fr.contentWindow.focus(); fr.contentWindow.print();
    setTimeout(() => fr.remove(), 2000);
  }
  const loadScript = (src) => new Promise((ok, fail) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const sc = document.createElement('script'); sc.src = src; sc.onload = ok; sc.onerror = () => fail(new Error('periksa koneksi internet')); document.head.appendChild(sc);
  });
  async function downloadInvoicePdf(o) {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    // html2canvas menggambar teks di halaman ini -> font invoice harus ada di sini juga
    if (!document.getElementById('invFonts')) { const l = document.createElement('link'); l.id = 'invFonts'; l.rel = 'stylesheet'; l.href = INV_FONTS; document.head.appendChild(l); await new Promise((r) => { l.onload = r; l.onerror = r; }); }
    try { await Promise.all(['700 30pt "Dancing Script"', '600 30pt "Dancing Script"', '400 9pt Quicksand', '500 9pt Quicksand', '600 9pt Quicksand', '700 9pt Quicksand'].map((f) => document.fonts.load(f))); } catch (e) {}
    const fr = await invoiceFrame(o);
    try {
      const pages = [...fr.contentDocument.querySelectorAll('.page')];
      const pdf = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: [INV_W, INV_H] });
      for (let i = 0; i < pages.length; i++) {
        const cv = await window.html2canvas(pages[i], { scale: 2.5, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: INV_PXW, windowHeight: INV_PXH,
          onclone: async (doc) => { try { await doc.fonts.ready; await Promise.all(['700 30pt "Dancing Script"', '600 9pt Quicksand', '700 9pt Quicksand'].map((f) => doc.fonts.load(f))); } catch (e) {} await new Promise((r) => setTimeout(r, 300)); } });
        if (i) pdf.addPage([INV_W, INV_H], 'landscape');
        pdf.addImage(cv.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, INV_W, INV_H);
      }
      pdf.save(`Invoice-${o.code}-${(o.customer || '').replace(/[^\w]+/g, '-')}.pdf`);
    } finally { fr.remove(); }
  }
  function invoiceHtml(o) {
    const s = D().settings, sub = subtotal(o);
    const PER_PAGE = 5; // baris barang per lembar agar muat di kertas 24,1 x 14 cm
    const chunks = []; for (let i = 0; i < o.items.length; i += PER_PAGE) chunks.push(o.items.slice(i, i + PER_PAGE));
    if (!chunks.length) chunks.push([]);
    const tot = [['Subtotal', rupiah(sub)], ...(o.discount ? [['Diskon', '− ' + rupiah(o.discount)]] : []),
      ...(o.extras || []).map((x) => [esc(x.label) + (x.per ? ` <small>(${x.qty} pcs × ${rupiah(x.unit)})</small>` : ''), rupiah(x.amount)]), ['Ongkir', rupiah(o.shipping || 0)]];
    const paw = (c) => `<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="${c}"><ellipse cx="20" cy="27" rx="9" ry="7.5"/><ellipse cx="9" cy="17" rx="3.6" ry="4.6" transform="rotate(-20 9 17)"/><ellipse cx="16" cy="10.5" rx="3.6" ry="4.8"/><ellipse cx="24" cy="10.5" rx="3.6" ry="4.8"/><ellipse cx="31" cy="17" rx="3.6" ry="4.6" transform="rotate(20 31 17)"/></g></svg>`;
    const wa = (s.whatsapp || []).map((w) => esc(w.number)).join(' / ');
    const page = (items, i, last) => `<section class="page">
      <i class="blob b1"></i><i class="blob b2"></i><i class="blob b3"></i>
      <svg class="squiggle" viewBox="0 0 120 60" aria-hidden="true"><path d="M5 40 C 25 5, 45 55, 65 25 S 100 10, 115 30" fill="none" stroke="#f4b6c8" stroke-width="3" stroke-linecap="round"/></svg>
      <span class="paw p1">${paw('#f7c9d6')}</span><span class="paw p2">${paw('#fbdbe4')}</span>
      <header>
        <div class="brand"><b>${esc(s.storeName)}</b><em>${esc(s.subtitle || 'Modest Wear')}</em><small>${[esc(s.city || ''), wa].filter(Boolean).join(' · ')}</small></div>
        <div class="title"><h1>Invoice</h1><small>No. <b>${esc(o.code)}</b> · ${fmtDate(o.date)}${chunks.length > 1 ? ` · lembar ${i + 1}/${chunks.length}` : ''}</small></div>
      </header>
      <div class="to">
        <div><span class="lbl">Ditagih ke</span><b>${esc(o.customer)}</b>${o.phone ? `<span>${esc(o.phone)}</span>` : ''}${o.city ? `<span class="addr">${esc(o.city)}</span>` : ''}</div>
        ${o.courier || o.resi ? `<div class="r"><span class="lbl">Pengiriman</span><span>${esc(o.courier || '-')}</span>${o.resi ? `<span>Resi ${esc(o.resi)}</span>` : ''}</div>` : ''}
      </div>
      <div class="card"><table>
        <thead><tr><th>Keterangan</th><th>Warna</th><th class="n">Jumlah</th><th class="n">Harga</th><th class="n">Total</th></tr></thead>
        <tbody>${items.map((it) => `<tr><td>${esc(it.name)}</td><td>${esc(it.color)}</td><td class="n">${it.qty}</td><td class="n">${rupiah(it.price)}</td><td class="n">${rupiah(it.qty * it.price)}</td></tr>`).join('')}</tbody>
      </table></div>
      ${last ? `<footer>
        <div class="note"><span class="pill">Pembayaran</span>
          <p class="pm">Status: <b class="pst ${o.payment === 'Lunas' ? 'ok' : 'no'}">${o.payment === 'Lunas' ? 'SUDAH BAYAR (LUNAS)' : o.payment === 'DP' ? 'DP / BAYAR SEBAGIAN' : 'BELUM BAYAR'}</b></p>
          <p class="pm">Metode: <b>${esc(o.payMethod || '-')}</b></p>${o.invNote ? `<p>${esc(o.invNote)}</p>` : ''}</div>
        <div class="thanks"><span class="hand">Terima kasih!</span>
          <div class="stamp"><span>${esc(s.storeName)}</span>${paw('#e48aa6')}<span>with love</span></div></div>
        <table class="tot">${tot.map(([k, v]) => `<tr><td>${k}</td><td class="n">${v}</td></tr>`).join('')}<tr class="g"><td>Total</td><td class="n">${rupiah(o.total)}</td></tr></table>
      </footer>` : '<p class="cont">bersambung ke lembar berikutnya…</p>'}
    </section>`;
    return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Invoice ${esc(o.code)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="${INV_FONTS}" rel="stylesheet">
    <style>
      @page { size: ${INV_W}mm ${INV_H}mm; margin: 0; } /* margin 0: tanggal & link browser tidak ikut tercetak */
      * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      html, body { margin: 0; background: #fff; }
      body { font: 9.6pt/1.4 Quicksand, 'Segoe UI', sans-serif; color: #4a3a3f; }
      .page { position: relative; width: ${INV_W}mm; height: ${INV_H}mm; padding: 10mm 17mm 9mm; overflow: hidden; background: #fffafb; break-after: page; display: flex; flex-direction: column; }
      .page:last-child { break-after: auto; }
      .blob { position: absolute; border-radius: 50%; z-index: 0; }
      .b1 { width: 52mm; height: 40mm; left: -18mm; top: -16mm; background: #fde4ec; }
      .b2 { width: 46mm; height: 38mm; right: -16mm; bottom: -18mm; background: #fde4ec; }
      .b3 { width: 20mm; height: 20mm; right: 58mm; top: -12mm; background: #fff0f4; }
      .squiggle { position: absolute; right: 4mm; top: 3mm; width: 26mm; z-index: 0; opacity: .9; }
      .paw { position: absolute; z-index: 0; } .paw svg { width: 100%; height: 100%; }
      .p1 { width: 8mm; height: 8mm; left: 47%; top: 23mm; transform: rotate(-18deg); } .p2 { width: 5.5mm; height: 5.5mm; left: calc(47% + 10mm); top: 19mm; transform: rotate(14deg); }
      header, .to, .card, footer, .cont { position: relative; z-index: 1; }
      header { display: flex; justify-content: space-between; align-items: flex-start; }
      .brand b { display: block; font: 700 17pt/1 Quicksand, sans-serif; letter-spacing: 5pt; color: #3d2b31; }
      .brand em { display: block; font: 700 14pt/1.1 'Dancing Script', cursive; color: #d9728f; margin-top: 1mm; }
      .brand small { display: block; font-size: 8.4pt; color: #9a7f87; margin-top: .6mm; }
      .title { text-align: right; } .title h1 { margin: 0; font: 700 36pt/.9 'Dancing Script', cursive; color: #e07a98; }
      .title small { font-size: 8.8pt; color: #9a7f87; } .title b { color: #4a3a3f; }
      .to { display: flex; justify-content: space-between; margin: 2.6mm 0 2mm; padding-bottom: 2mm; border-bottom: 1.2pt dashed #f2b3c5; }
      .to div { display: flex; flex-direction: column; } .to .r { text-align: right; }
      .to .addr { max-width: 95mm; font-size: 8.4pt; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; } .to b { font-size: 11pt; color: #3d2b31; }
      .lbl { font-weight: 700; color: #d9728f; font-size: 8.2pt; text-transform: uppercase; letter-spacing: .8pt; }
      .card { background: #fdeef3; border-radius: 4mm; padding: 1.6mm 3mm 1mm; }
      table { width: 100%; border-collapse: separate; border-spacing: 0; }
      .card th { text-align: left; font-size: 8.2pt; text-transform: uppercase; letter-spacing: .6pt; color: #b85676; padding: 1mm 1.6mm; }
      .card th span, .card thead tr th { position: relative; }
      .card thead th { background: #f9c9d7; } .card thead th:first-child { border-radius: 3mm 0 0 3mm; } .card thead th:last-child { border-radius: 0 3mm 3mm 0; }
      .card th.n { text-align: right; } .card td { padding: 1.2mm 1.6mm; border-bottom: .8pt dashed #f4bfcf; } .card tr:last-child td { border-bottom: 0; }
      .n { text-align: right; white-space: nowrap; }
      footer { margin-top: auto; display: flex; align-items: flex-end; gap: 6mm; padding-top: 2mm; }
      .note { flex: 1.1; min-width: 56mm; min-height: 10mm; } .pill { white-space: nowrap; } .note p { margin: 1mm 0 0; font-size: 9pt; } .note .pm { font-size: 9.6pt; } .pst { padding: .3mm 2mm; border-radius: 3mm; } .pst.ok { background: #e3f4e8; color: #23824a; } .pst.no { background: #fde6ea; color: #c2335a; }
      .pill { display: inline-block; background: #f9c9d7; color: #a8456a; font-weight: 700; font-size: 8pt; padding: .7mm 3mm; border-radius: 3mm; text-transform: uppercase; letter-spacing: .6pt; }
      .thanks { flex: 1 1 auto; min-width: 0; justify-content: center; display: flex; align-items: center; gap: 4mm; }
      .hand { font: 700 22pt/1 'Dancing Script', cursive; color: #e07a98; transform: rotate(-4deg); white-space: nowrap; }
      .stamp { flex: none; width: 21mm; height: 21mm; border: 1.4pt solid #e48aa6; border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center; transform: rotate(-12deg); color: #e48aa6; outline: .6pt dashed #f1b5c7; outline-offset: -2.4mm; }
      .stamp svg { width: 7mm; height: 7mm; } .stamp span { font-size: 5.6pt; font-weight: 700; letter-spacing: 1.4pt; text-transform: uppercase; line-height: 1.1; }
      .tot { width: auto; min-width: 66mm; font-size: 10pt; } .tot td { padding: .5mm 1.4mm; } .tot td:first-child { padding-right: 7mm; color: #7a6168; white-space: nowrap; } .tot { flex: none; }
      .tot small { font-size: 7.6pt; color: #a88d95; }
      .tot tr.g td { border-top: 1.4pt dashed #f2b3c5; padding-top: 1.2mm; font-weight: 700; font-size: 12.5pt; color: #c2557a; }
      .cont { margin-top: auto; text-align: right; font: 700 11pt 'Dancing Script', cursive; color: #e07a98; }
    </style></head><body>${chunks.map((c, i) => page(c, i, i === chunks.length - 1)).join('')}</body></html>`;
  }

  ACTIONS.viewOrder = ({ id }) => {
    const o = D().orders.find((x) => x.id === id); if (!o) return;
    const s = D().settings;
    const sub = subtotal(o);
    const wa = (o.phone || '').replace(/\D/g, '').replace(/^0/, '62');
    // link peta dari catatan ditampilkan di bawah alamat, tidak ditulis ulang di catatan
    const mapUrl = ((o.note || '').match(/Peta:\s*(https?:\/\/\S+)/) || [])[1] || '';
    const noteTxt = (o.note || '').replace(/\s*·?\s*Peta:\s*https?:\/\/\S+/, '').replace(/^\s*·\s*/, '').trim();
    const dlg = openModal({
      title: `Pesanan ${esc(o.code)}`, wide: true,
      body: `
        <div class="invoice">
          <div class="invoice-head">
            <div><div class="brand">${esc(s.storeName)}</div><small class="muted">${esc(s.subtitle)} · ${esc(s.city)}<br>${(s.whatsapp || []).map((w) => esc(w.number)).join(' / ')}</small></div>
            <div style="text-align:right"><strong>INVOICE</strong><br>${esc(o.code)}<br><small class="muted">${fmtDate(o.date)}</small><br>${statusBadge(o.status)} ${o.status === 'Batal' ? '' : payBadge(o.payment)}</div>
          </div>
          <p><strong>Kepada:</strong> ${esc(o.customer)} · ${esc(o.phone || '-')}</p>
          ${o.city ? `<p class="inv-addr" style="text-align:left;max-width:360px;line-height:1.5">${esc(o.city)}${mapUrl ? `<br><a class="no-print" href="${esc(mapUrl)}" target="_blank" rel="noopener">📍 Lihat lokasi di peta</a>` : ''}</p>` : ''}
          ${o.proof ? `<p class="no-print"><a class="btn btn-ghost btn-sm" href="${esc(o.proof)}" target="_blank" rel="noopener">🧾 Lihat bukti bayar</a></p>` : ''}
          <p class="muted small">Channel: ${esc(o.channel)}${o.payMethod ? ' · Bayar via ' + esc(o.payMethod) : ''}${o.ref && o.ref !== o.code ? ' · Ref: ' + esc(o.ref) : ''}</p>
          <div class="table-wrap invoice-table"><table class="table">
            <thead><tr><th>Produk</th><th>Warna</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead>
            <tbody>${o.items.map((it) => `<tr><td>${esc(it.name)}</td><td>${esc(it.color)}</td><td class="num">${it.qty}</td><td class="num">${rupiah(it.price)}</td><td class="num">${rupiah(it.qty * it.price)}</td></tr>`).join('')}</tbody>
            <tfoot>
              <tr><td colspan="4">Subtotal</td><td class="num">${rupiah(sub)}</td></tr>
              ${o.discount ? `<tr><td colspan="4">Diskon</td><td class="num">− ${rupiah(o.discount)}</td></tr>` : ''}
              ${(o.extras || []).map((x) => `<tr><td colspan="4">${esc(x.label)}${x.per ? ` <small class="muted">(${x.qty} pcs × ${rupiah(x.unit)})</small>` : ''}</td><td class="num">${rupiah(x.amount)}</td></tr>`).join('')}
              <tr><td colspan="4">Ongkir</td><td class="num">${rupiah(o.shipping)}</td></tr>
              <tr><td colspan="4">Total</td><td class="num">${rupiah(o.total)}</td></tr>
            </tfoot>
          </table></div>
          ${noteTxt ? `<p><strong>Catatan:</strong><br>${noteTxt.split(/\s*·\s*(?=Bayar via |Kurir: |Kirim: )/).map(esc).join('<br>')}</p>` : ''}
          ${o.resi ? `<p><strong>Pengiriman:</strong> ${esc(o.courier || '')} · resi ${esc(o.resi)}</p>` : ''}
          ${(o.history || []).length ? `<p class="muted no-print" style="font-size:.85rem"><strong>Riwayat:</strong> ${o.history.map((h) => `${esc(h.status)} (${fmtDate(h.at)}${h.by ? ' · ' + esc(h.by) : ''})`).join(' → ')}</p>` : ''}
          ${canFinance ? `<p class="muted no-print" style="font-size:.85rem">HPP ${rupiah(hpp(o))} · Laba kotor ${rupiah(netSales(o) - hpp(o))} · Stok ${o.stockApplied ? 'sudah dipotong' : 'belum dipotong'}</p>` : ''}
          <p class="print-only" style="margin-top:30px;text-align:center">Terima kasih telah berbelanja di ${esc(s.storeName)} 🤍</p>
        </div>`,
      foot: `
        ${canDelete ? `<button class="btn btn-danger" id="delOrder">Hapus</button>` : ''}
        <span style="flex:1"></span>
        ${wa ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(waUpdate(o))}">Kirim update WA</a>` : ''}
        ${canPay && o.payment !== 'Lunas' && o.status !== 'Batal' ? `<button class="btn btn-ghost" id="markPaid">Tandai Lunas</button>` : ''}
        <button class="btn btn-ghost" id="printInv">Cetak invoice</button>
        ${canEditOrder && o.status !== 'Batal' ? `<button class="btn btn-primary" id="editOrder">Edit</button>` : ''}`
    });
    const on = (sel, fn) => { const el = $(sel, dlg); if (el) el.onclick = fn; };
    on('#printInv', () => { closeModal(); invoiceForm(o); });
    on('#markPaid', () => { o.payment = 'Lunas'; logAct('order', `Menandai lunas ${o.code} (${o.customer}) · ${rupiah(o.total)}`); save(); toast('Pembayaran ditandai lunas'); closeModal(); render(); });
    on('#editOrder', () => { closeModal(); orderForm(o); });
    on('#delOrder', async () => {
      if (!(await confirmDlg(`Hapus pesanan <b>${esc(o.code)}</b>? Stok yang sudah dipotong akan dikembalikan.`))) return;
      if (!canDelete) return;
      returnStock(o, 'Hapus pesanan');
      logAct('order', `Menghapus pesanan ${o.code} (${o.customer}) · ${rupiah(o.total)}`);
      D().orders = D().orders.filter((x) => x.id !== o.id); save(); toast('Pesanan dihapus'); render();
    });
  };

  /* =========================================================
     3. PRODUK
     ========================================================= */
  function filteredProducts() {
    const f = ui.products, q = f.q.trim().toLowerCase();
    return D().products.filter((p) => {
      if (f.category && p.category !== f.category) return false;
      if (f.state === 'active' && !p.active) return false;
      if (f.state === 'hidden' && p.active) return false;
      if (f.state === 'low' && !p.colors.some((c) => c.stock <= lowMin(p))) return false;
      if (f.supplier && (p.supplier || '') !== (f.supplier === '-' ? '' : f.supplier)) return false;
      if (q && ![p.name, p.sku, p.material, p.category, canSupplier ? p.supplier || '' : '', ...p.colors.map((c) => c.name)].join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
  }
  RENDER.produk = function () {
    const f = ui.products;
    const all = D().products;
    if (!canEditCatalog) f.tab = 'list';
    const prodTabs = canEditCatalog ? `<div class="tabs" style="margin-bottom:14px">
          <button class="tab ${f.tab !== 'cat' ? 'active' : ''}" data-action="prodTab" data-tab="list">Daftar produk</button>
          <button class="tab ${f.tab === 'cat' ? 'active' : ''}" data-action="prodTab" data-tab="cat">Kategori</button>
        </div>` : '';
    view.innerHTML = `
      <div class="kpis">
        ${kpi('Total produk', num(all.length), `<span class="muted">${all.filter((p) => p.active).length} tampil di website</span>`)}
        ${kpi('Total varian warna', num(all.reduce((s, p) => s + p.colors.length, 0)))}
        ${kpi('Kategori', num(D().categories.length))}
        ${canFinance ? kpi('Rata-rata margin', pct(all.reduce((s, p) => s + (p.price - p.cost) / p.price, 0) / (all.length || 1))) : ''}
      </div>
      <div class="card">
        ${prodTabs}
        ${f.tab === 'cat' ? prodCatHTML() : `<div class="toolbar" style="margin-bottom:14px">
          <input class="input search grow" placeholder="Cari nama, SKU, bahan, warna…" data-filter="products.q" data-soft value="${esc(f.q)}" />
          <select class="select" data-filter="products.category"><option value="">Semua kategori</option>${D().categories.map((c) => `<option ${f.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
          <select class="select" data-filter="products.state">
            ${[['', 'Semua status'], ['active', 'Tampil'], ['hidden', 'Disembunyikan'], ['low', 'Ada stok menipis']].map(([v, l]) => `<option value="${v}" ${f.state === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          ${canSupplier && suppliers().length ? `<select class="select" data-filter="products.supplier"><option value="">Semua supplier</option>${suppliers().map((s) => `<option ${f.supplier === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}<option value="-" ${f.supplier === '-' ? 'selected' : ''}>(tanpa supplier)</option></select>` : ''}
          <button class="btn btn-ghost" data-action="exportProducts" title="Export Excel">${ICO_DL}Excel</button>
          ${canEditCatalog && DB.isTrial() && 'partnerSourceSlug' in D().settings && D().settings.partnerSourceSlug !== DB.shareSlug() ? '<button class="btn btn-ghost" data-action="importAlawa" title="Salin produk dari katalog ALAWA untuk dijual lagi">Ambil produk ALAWA</button>' : ''}
          ${canEditCatalog ? '<button class="btn btn-primary" data-action="newProduct">+ Tambah Produk</button>' : ''}
        </div>
        <div class="table-wrap" id="productTable"></div>`}
      </div>`;
    if (f.tab === 'cat') return bindProdCat();
    REFRESH.produk();
  };
  const ICO_EDIT = '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>';
  const ICO_DEL = '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/></svg>';
  const ICO_VIEW = '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  REFRESH.produk = function () {
    if (!$('#productTable')) return;
    // urut abjad nama produk (A-Z)
    const list = filteredProducts().slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'id', { sensitivity: 'base', numeric: true }));
    const updText = (p) => { const iso = p.updatedAt || p.createdAt; if (!iso) return '<span class="muted">-</span>';
      const d = new Date(iso); if (isNaN(d)) return '<span class="muted">-</span>';
      return `${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}${p.updatedAt ? `<br><small class="muted">${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB</small>` : ''}${p.updatedBy ? `<br><small class="upd-by">oleh ${whoText(p.updatedBy, p.updatedRole)}</small>` : ''}`; };
    $('#productTable').innerHTML = `
      <table class="table">
        <thead><tr><th>Produk</th><th>Kategori${canSupplier ? ' · Supplier' : ''}</th><th class="num">Harga</th><th>Warna</th><th>Stok</th><th>Terakhir diubah</th><th class="num">Aksi</th></tr></thead>
        <tbody>${list.map((p) => {
          const t = DB.totalStock(p);
          const worst = !p.stockOff && p.colors.some((c) => c.stock <= 0) ? 'Ada warna habis' : '';
          return `<tr>
            <td>${prodCell(p)}</td>
            <td>${esc(p.category)}<br><small class="muted">${esc(p.material)}</small>${canSupplier && p.supplier ? `<br><small class="muted">🏭 ${esc(p.supplier)}</small>` : ''}</td>
            <td class="num">${(p.sellRetail !== undefined ? p.sellRetail : p.sellAlawa !== false && !p.noRetail) ? rupiah(p.price) + (p.minOrder > 1 ? `<br><small class="muted">min ${p.minOrder}</small>` : '') : '<span class="muted">-</span>'}${p.privateLabel ? `<br><small class="muted nw">Label ${rupiah(p.plPrice)} · min ${p.plMin}</small>` : ''}${p.nonLabel && p.nonLabelPrice ? `<br><small class="muted nw">Non label ${rupiah(p.nonLabelPrice)} · min ${p.nonLabelMin || 1}</small>` : ''}${p.sellAlawa !== false && p.resellerPrice ? `<br><small class="muted">Reseller ${rupiah(p.resellerPrice)} · min ${p.resellerMin || 1}</small>` : ''}</td>
            <td><div class="dots" title="${esc(p.colors.map((c) => `${c.name}: ${c.stock}`).join(', '))}">${p.colors.slice(0, 5).map((c) => `<span class="dot" style="background:${esc(c.hex)}"></span>`).join('')}${p.colors.length > 5 ? `<span class="dot-more">+${p.colors.length - 5}</span>` : ''}</div><small class="muted">${p.colors.length} warna</small></td>
            <td><b class="num">${p.stockOff ? '' : t + ' pcs'}</b>${p.stockOff ? '' : '<br>'}${p.stockOff ? '<span class="badge ok">Cek stok via WA</span>' : stockBadge(t, lowMin(p))}${worst ? `<br><small class="muted">${worst}</small>` : ''}${p.active ? '' : '<br><small class="muted">Disembunyikan dari website</small>'}</td>
            <td class="upd-cell">${updText(p)}</td>
            <td class="actions num"><div class="row-actions">
              <button class="row-ico" data-action="editProduct" data-id="${p.id}" title="${canEditCatalog ? 'Edit' : 'Lihat'}" aria-label="${canEditCatalog ? 'Edit' : 'Lihat'} ${esc(p.name)}">${canEditCatalog ? ICO_EDIT : ICO_VIEW}</button>
              ${canDelete ? `<button class="row-ico danger" data-action="deleteProduct" data-id="${p.id}" title="Hapus" aria-label="Hapus ${esc(p.name)}">${ICO_DEL}</button>` : ''}
            </div></td></tr>`;
        }).join('') || '<tr><td colspan="7" class="empty-row">Belum ada produk.</td></tr>'}
        </tbody>
      </table>`;
  };
  const suppliers = () => [...new Set(D().products.map((p) => (p.supplier || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  /* ---------- Kategori produk (tab di halaman Produk) ---------- */
  const prodCatHTML = () => `
    <div class="cat-panel">
      <p class="muted" style="margin:0 0 12px;font-size:.88rem">Pengelompokan produk di katalog dan di menu "Kategori" website.</p>
      <ul class="cat-list">${sortCats().map((c, i) => {
        const n = D().products.filter((p) => p.category === c).length;
        return `<li><span class="cat-name">${esc(c)}</span><span class="cat-count">${n} produk</span>
          <span class="cat-actions"><button class="mini-btn" data-action="renameCat" data-i="${i}">Ubah</button>${canDelete ? `<button class="mini-btn danger" data-action="deleteCat" data-i="${i}">Hapus</button>` : ''}</span></li>`;
      }).join('') || '<li class="muted">Belum ada kategori</li>'}</ul>
      <form class="cat-add" id="catForm"><input class="input" name="cat" placeholder="Nama kategori baru" required autocomplete="off" /><button class="btn btn-primary btn-sm">+ Tambah</button></form>
    </div>`;
  function bindProdCat() {
    $('#catForm').onsubmit = (e) => {
      e.preventDefault(); const v = e.target.cat.value.trim();
      if (D().categories.includes(v)) return toast('Kategori sudah ada', 'error');
      D().categories.push(v); sortCats(); logAct('product', `Menambah kategori ${v}`); save(); toast('Kategori ditambahkan'); render();
    };
  }
  /* ---------- Kategori biaya (tab di halaman Keuangan) ---------- */
  const expCatHTML = () => `
    <div class="cat-panel">
      <p class="muted" style="margin:0 0 12px;font-size:.88rem">Dipakai saat mencatat pengeluaran. Centang <b>Beli stok</b> untuk pembelian bahan / ongkos produksi agar tidak terhitung dua kali dengan HPP di Laba Rugi.</p>
      <ul class="cat-list">${D().expenseCategories.map((c, i) => `<li><span class="cat-name">${esc(c.name)}</span>
        <label class="cat-check" title="Pembelian persediaan"><input type="checkbox" data-stockcat="${i}" ${c.stock ? 'checked' : ''}/> Beli stok</label>
        <span class="cat-actions">${canDelete ? `<button class="mini-btn danger" data-action="deleteExpCat" data-i="${i}">Hapus</button>` : ''}</span></li>`).join('')}</ul>
      <form class="cat-add" id="expCatForm"><input class="input" name="cat" placeholder="Nama kategori biaya baru" required autocomplete="off" /><button class="btn btn-primary btn-sm">+ Tambah</button></form>
    </div>`;
  function bindExpCat() {
    $('#expCatForm').onsubmit = (e) => {
      e.preventDefault(); const v = e.target.cat.value.trim();
      if (D().expenseCategories.some((c) => c.name === v)) return toast('Kategori sudah ada', 'error');
      D().expenseCategories.push({ name: v, stock: false }); logAct('finance', `Menambah kategori biaya ${v}`); save(); toast('Kategori ditambahkan'); render();
    };
    $$('[data-stockcat]').forEach((cb) => cb.onchange = () => { D().expenseCategories[+cb.dataset.stockcat].stock = cb.checked; save(); toast('Tersimpan'); });
  }
  ACTIONS.prodTab = ({ tab }) => { ui.products.tab = tab; render(); };

  /* SKU otomatis dari kategori + nama: tiap kata diambil huruf depannya (satu kata: 3 huruf pertama) */
  const skuCode = (s, n) => {
    const w = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
    if (!w.length) return '';
    return (w.length === 1 ? w[0] : w.map((x) => x[0]).join('')).slice(0, n);
  };
  function makeSku(name, cat, selfId) {
    const nm = skuCode(name, 4); if (!nm) return '';
    const base = ['ALW', skuCode(cat, 3), nm].filter(Boolean).join('-');
    const used = new Set(D().products.filter((x) => x.id !== selfId).map((x) => String(x.sku || '').toUpperCase()));
    let sku = base, i = 2;
    while (used.has(sku)) sku = `${base}-${i++}`;
    return sku;
  }
  ACTIONS.newProduct = () => canEditCatalog && productForm();
  ACTIONS.editProduct = ({ id }) => productForm(DB.product(id));
  ACTIONS.deleteProduct = async ({ id }) => {
    const p = DB.product(id);
    if (!canDelete) return;
    if (!(await confirmDlg(`Hapus produk <b>${esc(p.name)}</b>? Riwayat pesanan tetap tersimpan.`))) return;
    logAct('product', `Menghapus produk ${p.name}`);
    D().products = D().products.filter((x) => x.id !== id); save(); toast('Produk dihapus'); render();
  };
  ACTIONS.deleteVariant = async ({ id, color }) => {
    const p = DB.product(id);
    if (!canDelete || !p) return;
    if (p.colors.length <= 1) return confirmDlg(`<b>${esc(color)}</b> adalah satu-satunya warna di <b>${esc(p.name)}</b>. Untuk menghapusnya, hapus produknya di menu Produk.`, 'Mengerti');
    const c = p.colors.find((x) => x.name === color);
    if (!(await confirmDlg(`Hapus warna <b>${esc(color)}</b> (stok ${c.stock} pcs) dari <b>${esc(p.name)}</b>? Warna ini juga hilang dari katalog. Riwayat pesanan & mutasi tetap tersimpan.`))) return;
    logAct('stock', `Menghapus warna ${color} dari ${p.name} (stok ${c.stock} pcs)`);
    p.colors = p.colors.filter((x) => x.name !== color);
    save(); toast(`Warna ${color} dihapus`); render();
  };
  ACTIONS.exportProducts = () => {
    const fin = canFinance;
    const rows = [['SKU', 'Nama', 'Kategori', 'Bahan', 'Ukuran', ...(canSupplier ? ['Supplier', 'Harga beli supplier', 'Biaya tambahan/pcs'] : []), ...(fin ? ['HPP'] : []), 'Harga jual', ...(fin ? ['Laba/pcs', 'Margin %', 'Harga reseller', 'Min reseller (pcs)', 'Non label', 'Min non label (pcs)', 'Harga non label'] : []), 'Warna', 'Kode warna', 'Stok', 'Min stok', 'Tampil']];
    filteredProducts().forEach((p) => p.colors.forEach((c) => rows.push([p.sku, p.name, p.category, p.material, p.size,
      ...(canSupplier ? [p.supplier || '', p.buyPrice ?? p.cost, p.extraCost || 0] : []), ...(fin ? [p.cost] : []), p.price,
      ...(fin ? [p.price - p.cost, p.price ? Math.round((p.price - p.cost) / p.price * 1000) / 10 : 0, p.resellerPrice || '', p.resellerPrice ? p.resellerMin || 1 : '', p.nonLabel ? 'Ya' : 'Tidak', p.nonLabel ? p.nonLabelMin || '' : '', p.nonLabel ? p.nonLabelPrice || '' : ''] : []),
      c.name, c.hex, c.stock, lowMin(p), p.active ? 'Ya' : 'Tidak'])));
    downloadExcel(`produk-${todayISO()}.xlsx`, rows);
  };

  /* Draf form produk: isi form (teks, harga, foto, warna) disimpan otomatis di perangkat ini,
     jadi walau halaman di-refresh / tertutup, pop up Tambah/Edit Produk terbuka lagi dengan isinya. */
  const PDRAFT = 'alawa_prod_draft';
  // daftar kategori = kategori tersimpan + kategori yang dipakai produk (jaga-jaga daftar kategori di server kosong)
  const allCats = (extra) => {
    const set = [...(D().categories || [])];
    D().products.forEach((x) => { if (x.category && !set.includes(x.category)) set.push(x.category); });
    if (set.length !== (D().categories || []).length) { D().categories = set; sortCats(); }
    if (extra && !set.includes(extra)) set.push(extra);
    return set.sort((a, b) => a.localeCompare(b, 'id', { sensitivity: 'base' }));
  };
  // draf disimpan di localStorage + IndexedDB (foto besar bisa membuat localStorage penuh)
  let pdMem = null;
  const idb = (mode, fn) => new Promise((res) => {
    try {
      const rq = indexedDB.open('alawa_drafts', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('d');
      rq.onsuccess = () => { try { const tx = rq.result.transaction('d', mode), r = fn(tx.objectStore('d')); tx.oncomplete = () => res(r && r.result); tx.onerror = () => res(null); } catch (e) { res(null); } };
      rq.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  const pdLoad = () => { try { return JSON.parse(localStorage.getItem(PDRAFT) || 'null') || pdMem; } catch (e) { return pdMem; } };
  const pdPut = (d) => { pdMem = d; idb('readwrite', (s) => s.put(JSON.stringify(d), PDRAFT)); try { localStorage.setItem(PDRAFT, JSON.stringify(d)); } catch (e) { try { localStorage.removeItem(PDRAFT); } catch (x) {} } };
  const pdClear = () => { pdMem = null; idb('readwrite', (s) => s.delete(PDRAFT)); try { localStorage.removeItem(PDRAFT); } catch (e) {} };
  const pdReady = idb('readonly', (s) => s.get(PDRAFT)).then((v) => { try { if (v && !pdMem) pdMem = JSON.parse(v); } catch (e) {} });
  function productForm(existing) {
    const dkey = existing ? existing.id : 'new';
    const draft = canEditCatalog && (() => { const d = pdLoad(); return d && d.key === dkey ? d : null; })();
    const p = draft ? draft.p : existing ? JSON.parse(JSON.stringify(existing)) : {
      id: uid('p'), sku: '', name: '', category: '', material: '', size: '', price: 0, cost: 0,
      description: '', image: '', colors: [{ name: '', hex: '#d9c2a0', stock: 0 }], minStock: D().settings.lowStockDefault || 5,
      active: true, featured: false, isNew: true, createdAt: todayISO()
    };
    const isNew = !existing;
    if (p.buyPrice === undefined) { p.buyPrice = p.cost || 0; p.extraCost = 0; } // produk lama: HPP lama = harga beli
    if (!isNew) p.colors.forEach((c) => (c._orig = c.name)); // lacak nama asli agar rename warna tidak menghapus stok
    const variantRow = (c, i) => `
      <div class="variant-row${c._unknown ? ' unknown' : ''}" data-v="${i}">
        <button type="button" class="vimg${c.image ? ' has' : ''}" data-vimg="${i}" title="${c.image ? 'Lihat foto besar' : 'Pilih foto untuk warna ini'}">${c._busy ? '<span>Membaca…</span>' : c.image ? `<img src="${esc(mediaSrc(c.image))}" alt="" />` : '<span>+ Foto</span>'}</button>
        <label class="swatch-pick" style="background:${esc(c.hex)}" title="Klik untuk pilih warna manual"><input type="color" data-k="pick" value="${esc(c.hex)}" /></label>
        <input class="input" data-k="name" placeholder="Ketik warna: pink, sage, dusty rose…" value="${esc(c.name)}" required autocomplete="off" />
        <input class="input mono" data-k="hex" value="${esc(c.hex)}" placeholder="#hex" maxlength="7" autocomplete="off" title="Kode warna (otomatis, bisa diubah)" />
        <input class="input" type="number" min="0" data-k="stock" value="${c._orig || c.stock ? c.stock : ''}" ${c._orig ? 'readonly title="Ubah stok lewat menu Inventori"' : ''} placeholder="0" inputmode="numeric" />
        <button type="button" class="btn btn-ghost btn-sm" data-del="${i}" title="Hapus warna">×</button>
      </div>`;

    const dlg = openModal({
      title: isNew ? 'Tambah Produk' : canEditCatalog ? 'Edit Produk' : 'Detail Produk', wide: true,
      body: `
        <form class="form" id="prodForm">
          ${canEditCatalog ? '' : '<p class="alert" style="margin:0">🔒 Hanya <b>Admin</b> dan <b>Owner</b> yang bisa mengubah harga, foto, dan warna. Untuk menambah / mengurangi stok atau stock opname, pakai menu <b>Inventori</b>.</p>'}
          <div class="form-grid">
            <label class="field">Nama produk<input class="input" name="name" required value="${esc(p.name)}" /></label>
            <label class="field">SKU<input class="input mono" name="sku" value="${esc(p.sku)}" placeholder="Terisi otomatis" autocomplete="off" /></label>
            <label class="field">Kategori<select class="select" name="category" required><option value="" disabled ${p.category ? '' : 'selected'}>Pilih kategori</option>${allCats(p.category).map((c) => `<option ${p.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new">＋ Tambah kategori baru…</option></select></label>
            <label class="field">Bahan<input class="input" name="material" value="${esc(p.material)}" /></label>
            <label class="field">Ukuran<input class="input" name="size" value="${esc(p.size)}" placeholder="115 x 115 cm" /></label>
            <label class="field">Batas stok menipis (per warna)<input class="input" type="number" min="0" name="minStock" value="${p.minStock}" /></label>
            ${canFinance ? `
            <div class="field full price-box">
              <div class="price-box-head"><b>${canSupplier ? 'Harga &amp; modal' : 'Harga'}</b>${canSupplier ? '<span class="field-hint">HPP, laba &amp; margin dihitung otomatis</span>' : ''}</div>
              <div class="form-grid">
                ${canSupplier ? `<label class="field">Supplier / distributor<input class="input" name="supplier" list="supplierList" value="${esc(p.supplier || '')}" placeholder="mis. Konveksi Bu Rina / produksi sendiri" autocomplete="off" />
                  <datalist id="supplierList">${suppliers().map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label>
                <label class="field">Harga beli dari supplier (Rp/pcs)<input class="input" type="number" min="0" name="buyPrice" value="${p.buyPrice || ''}" placeholder="0" /><span class="field-hint">Harga khusus reseller / private label dari supplier</span></label>
                <label class="field">Biaya tambahan per pcs (Rp)<input class="input" type="number" min="0" name="extraCost" value="${p.extraCost || ''}" placeholder="0" /><span class="field-hint">Opsional: ongkir dari supplier, packing, label, hangtag</span></label>` : ''}
              </div>
              <div class="sell-modes">
                <span>Jenis penjualan <small class="muted">(boleh lebih dari satu)</small></span>
                <label class="check"><input type="checkbox" name="sellRetail" ${(p.sellRetail !== undefined ? p.sellRetail : !p.id || (p.sellAlawa !== false && !p.noRetail)) ? 'checked' : ''} /> <span><b>ALAWA satuan</b> — merek ALAWA, beli satuan (harga ecer), tanpa daftar</span></label>
                <label class="check"><input type="checkbox" name="sellAlawa" ${(p.sellRetail !== undefined ? p.sellAlawa !== false : p.sellAlawa !== false && p.resellerPrice > 0) ? 'checked' : ''} /> <span><b>Reseller ALAWA</b> — merek ALAWA, harga reseller (wajib daftar)</span></label>
                <label class="check"><input type="checkbox" name="privateLabel" ${p.privateLabel ? 'checked' : ''} /> <span><b>Private label</b> — pakai label / brand pembeli sendiri, beli paket minimal</span></label>
                <label class="check"><input type="checkbox" name="nonLabel" ${p.nonLabel ? 'checked' : ''} /> <span><b>Non label</b> — tanpa merek, beli paket minimal</span></label>
              </div>
              <div class="mode-box" data-mode="sellRetail">
                <div class="mode-head">ALAWA satuan (ecer)</div>
                <div class="form-grid">
                  <label class="field">Harga ecer (Rp/pcs)<input class="input" type="number" min="0" name="price" required value="${!p.noRetail && p.price ? p.price : ''}" placeholder="0" /></label>
                  <label class="field">Minimal pembelian (pcs)<input class="input" type="number" min="1" name="minOrder" value="${p.minOrder > 1 ? p.minOrder : ''}" placeholder="1 (boleh beli satuan)" /><span class="field-hint">Kosongkan bila boleh beli satuan</span></label>
                  <div class="field full po-field"><label class="check"><input type="checkbox" name="ecerPo" ${p.ecerPo ? 'checked' : ''} /> <span><b>PO</b> (pre-order)</span></label>
                    <span class="po-days"><input class="input" type="number" min="1" name="ecerPoDays" value="${p.ecerPoDays || ''}" placeholder="mis. 14" inputmode="numeric" /><span>Hari</span></span></div>
                </div>
              </div>
              <div class="mode-box" data-mode="sellAlawa">
                <div class="mode-head">Reseller ALAWA <small class="muted">· wajib daftar</small></div>
                <div class="form-grid">
                  <label class="field">Harga reseller ALAWA (Rp/pcs)<input class="input" type="number" min="0" name="resellerPrice" required value="${p.resellerPrice || ''}" placeholder="0" /></label>
                  <label class="field">Minimal beli harga reseller (pcs)<input class="input" type="number" min="1" name="resellerMin" value="${p.resellerMin || 6}" /><span class="field-hint">Dihitung per produk, boleh campur warna</span></label>
                  <div class="field full po-field"><label class="check"><input type="checkbox" name="alawaPo" ${p.alawaPo ? 'checked' : ''} /> <span><b>PO</b> (pre-order)</span></label>
                    <span class="po-days"><input class="input" type="number" min="1" name="alawaPoDays" value="${p.alawaPoDays || ''}" placeholder="mis. 14" inputmode="numeric" /><span>Hari</span></span></div>
                </div>
              </div>
              <div class="mode-box" data-mode="privateLabel">
                <div class="mode-head">Private label (brand sendiri) <small class="muted">· tanpa harga ecer</small></div>
                <div class="form-grid">
                  <label class="field">Harga private label (Rp/pcs)<input class="input" type="number" min="0" name="plPrice" required value="${p.plPrice || ''}" placeholder="0" /></label>
                  <label class="field">Minimal paket (pcs)<input class="input" type="number" min="1" name="plMin" required value="${p.plMin || ''}" placeholder="mis. 50" /><span class="field-hint">Boleh campur warna</span></label>
                  <div class="field full po-field"><label class="check"><input type="checkbox" name="plPo" ${p.plPo ? 'checked' : ''} /> <span><b>PO</b> (pre-order)</span></label>
                    <span class="po-days"><input class="input" type="number" min="1" name="plPoDays" value="${p.plPoDays || ''}" placeholder="mis. 14" inputmode="numeric" /><span>Hari</span></span></div>
                </div>
              </div>
              <div class="mode-box" data-mode="nonLabel">
                <div class="mode-head">Non label (tanpa merek) <small class="muted">· tanpa harga ecer</small></div>
                <div class="form-grid">
                  <label class="field">Harga non label (Rp/pcs)<input class="input" type="number" min="0" name="nonLabelPrice" required value="${p.nonLabelPrice || ''}" placeholder="0" /></label>
                  <label class="field">Minimal paket (pcs)<input class="input" type="number" min="1" name="nonLabelMin" required value="${p.nonLabelMin || ''}" placeholder="mis. 50" /><span class="field-hint">Boleh campur warna</span></label>
                  <div class="field full po-field"><label class="check"><input type="checkbox" name="nlPo" ${p.nlPo ? 'checked' : ''} /> <span><b>PO</b> (pre-order)</span></label>
                    <span class="po-days"><input class="input" type="number" min="1" name="nlPoDays" value="${p.nlPoDays || ''}" placeholder="mis. 14" inputmode="numeric" /><span>Hari</span></span></div>
                </div>
              </div>
              ${canSupplier ? '<div class="summary-box" id="costSum"></div>' : ''}
            </div>` : `<label class="field">Harga jual (Rp)<input class="input" type="number" min="0" name="price" required value="${p.price || ''}" placeholder="0" /></label>
            <label class="field">Harga reseller (Rp/pcs)<input class="input" type="number" name="resellerPrice" value="${p.resellerPrice || ''}" /></label>`}
            <label class="field full">Deskripsi<textarea class="input" name="description" rows="3">${esc(p.description)}</textarea></label>
            <div class="field full">Foto &amp; video produk
              <div class="media-grid" id="mediaGrid"></div>
              <div class="media-add" id="mediaAdd">
                <label class="btn btn-ghost btn-sm">+ Foto<input type="file" accept="image/*" multiple hidden id="addPhotos" /></label>
                <label class="btn btn-ghost btn-sm">+ Video<input type="file" accept="video/mp4,video/webm,video/quicktime" hidden id="addVideo" /></label>
                <button type="button" class="btn btn-ghost btn-sm" id="addYt">+ Link YouTube</button>
              </div>
              <span class="field-hint">Boleh banyak foto &amp; video. Klik <b>☆</b> untuk memilih <b>foto sampul</b> yang tampil di katalog; foto &amp; video lain muncul saat produk diklik. Urutan bisa digeser dengan ‹ ›. Video maks. 25 MB.</span>
            </div>
            <div class="field full${p.stockOff ? ' no-stock' : ''}" id="varBox">Varian warna & stok awal
              <label class="check stock-tgl"><input type="checkbox" id="stockOn" ${p.stockOff ? '' : 'checked'} ${canEditCatalog ? '' : 'disabled'} /> <span><b>Isi stok</b> <small class="muted">· matikan bila stok tiap warna dikonfirmasi dulu lewat WhatsApp</small></span></label>
              ${canEditCatalog ? `<div class="bulk-stock"><span>Isi stok semua warna sekaligus</span>
                <input class="input" type="number" min="0" id="bulkStock" placeholder="mis. 10" inputmode="numeric" />
                <button type="button" class="btn btn-ghost btn-sm" id="bulkApply">Terapkan ke semua</button></div>` : ''}
              <div class="variant-head"><span>Foto</span><span></span><span>Nama warna</span><span>Kode warna</span><span>Stok</span><span></span></div>
              <div id="variants"></div>
              <div class="variant-add"><button type="button" class="btn btn-ghost btn-sm" id="addVariant">+ Tambah warna</button><label class="btn btn-ghost btn-sm" title="Pilih banyak foto sekaligus: 1 foto = 1 warna">+ Banyak foto warna<input type="file" accept="image/*" multiple hidden id="addColorPhotos" /></label><button type="button" class="btn btn-ghost btn-sm" id="importColors">+ Import nama &amp; kode warna</button><button type="button" class="btn btn-ghost btn-sm" id="addPalette">+ Pilih dari palet warna</button></div>
              <span class="field-hint" id="colorPhotoHint"></span>
            </div>
            <div class="full toolbar">
              <label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}/> Tampilkan di website</label>
              <label class="check"><input type="checkbox" name="featured" ${p.featured ? 'checked' : ''}/> Best seller / unggulan</label>
              <label class="check"><input type="checkbox" name="isNew" ${p.isNew ? 'checked' : ''}/> Label "New"</label>
            </div>
          </div>
        </form>`,
      foot: canEditCatalog ? `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="saveProd">Simpan</button>`
        : `<a class="btn btn-ghost" href="#admin/inventori" data-close>Buka Inventori</a><button class="btn btn-primary" data-close>Tutup</button>`
    });

    const form = $('#prodForm', dlg);
    const vbox = $('#variants', dlg);
    /* Galeri: [{ t: 'img' | 'video' | 'yt', src }], sampul = p.image */
    const media = (draft ? draft.media : p.media || []).map((m) => ({ ...m }));
    if (!draft && p.image && !media.some((m) => m.src === p.image)) media.unshift({ t: 'img', src: p.image });
    let cover = draft ? draft.cover || '' : p.image || '';
    const drawMedia = () => {
      if (!cover || !media.some((m) => m.t === 'img' && m.src === cover)) cover = (media.find((m) => m.t === 'img') || {}).src || '';
      const edit = canEditCatalog;
      $('#mediaGrid', dlg).innerHTML = media.map((m, i) => `<div class="media-tile ${m.src === cover ? 'is-cover' : ''} ${m.busy ? 'busy' : ''}">
          ${mediaThumb(m)}
          ${m.t !== 'img' ? `<span class="media-kind">${m.t === 'yt' ? 'YouTube' : 'Video'}</span>` : ''}
          ${m.src === cover ? '<span class="media-kind cover">Sampul</span>' : ''}
          ${m.busy ? '<span class="media-busy">Mengunggah…</span>' : edit ? `<div class="media-ctrl">
            ${m.t === 'img' ? `<button type="button" data-mcover="${i}" title="Jadikan sampul">${m.src === cover ? '★' : '☆'}</button>` : ''}
            <button type="button" data-mleft="${i}" title="Geser ke kiri" ${i === 0 ? 'disabled' : ''}>‹</button>
            <button type="button" data-mright="${i}" title="Geser ke kanan" ${i === media.length - 1 ? 'disabled' : ''}>›</button>
            <button type="button" data-mdel="${i}" title="Hapus">×</button></div>` : ''}
        </div>`).join('') || `<div class="media-empty">Belum ada foto. Katalog memakai gambar otomatis sesuai warna.</div>`;
    };
    const drawVariants = () => { vbox.innerHTML = p.colors.map(variantRow).join(''); };
    const preview = () => {
      if (form.sellAlawa) $$('.mode-box', form).forEach((box) => { const on = form[box.dataset.mode].checked; box.hidden = !on; $$('input', box).forEach((i) => (i.disabled = !on)); });
      ['ecerPo', 'alawaPo', 'plPo', 'nlPo'].forEach((n) => { const d = form[n + 'Days']; if (!d) return; d.disabled = form[n].disabled || !form[n].checked; d.required = !d.disabled; });
      if (canSupplier) {
        const pr = form.sellRetail.checked ? +form.price.value || 0 : 0, buy = +form.buyPrice.value || 0, extra = +form.extraCost.value || 0, co = buy + extra, gain = pr - co;
        $('#costSum', dlg).innerHTML = `
          <div><span>Harga beli supplier</span><span>${rupiah(buy)}</span></div>
          <div><span>Biaya tambahan</span><span>${rupiah(extra)}</span></div>
          <div><span><b>HPP / modal per pcs</b></span><span><b>${rupiah(co)}</b></span></div>
          ${form.sellRetail.checked && pr ? `<div class="big"><span>Laba harga ecer</span><span style="color:var(--${gain < 0 ? 'out' : 'ok'})">${rupiah(gain)}</span></div>
          <div><span>Margin (dari harga ecer)</span><span>${pr ? pct(gain / pr) : '-'}</span></div>
          ${pr && gain < 0 ? '<div class="neg"><span>⚠️ Harga ecer di bawah modal</span></div>' : ''}` : ''}
          ${(() => { const rp = form.sellAlawa.checked ? +form.resellerPrice.value || 0 : 0; if (!rp) return ''; const g = rp - co;
            return `<div class="big"><span>Laba harga reseller</span><span style="color:var(--${g < 0 ? 'out' : 'ok'})">${rupiah(g)}</span></div>
              <div><span>Margin reseller</span><span>${pct(g / rp)}</span></div>
              ${g < 0 ? '<div class="neg"><span>⚠️ Harga reseller di bawah modal</span></div>' : ''}${pr && rp >= pr ? '<div class="neg"><span>⚠️ Harga reseller harus lebih murah dari harga ecer</span></div>' : ''}`; })()}
          ${[['privateLabel', 'plPrice', 'private label'], ['nonLabel', 'nonLabelPrice', 'non label']].map(([m, f, l]) => { const v = form[m].checked ? +form[f].value || 0 : 0; if (!v) return '';
            return `<div class="big"><span>Laba ${l}</span><span style="color:var(--${v - co < 0 ? 'out' : 'ok'})">${rupiah(v - co)}</span></div><div><span>Margin ${l}</span><span>${pct((v - co) / v)}</span></div>${v - co < 0 ? `<div class="neg"><span>⚠️ Harga ${l} di bawah modal</span></div>` : ''}`; }).join('')}`;
      }
    };
    const setHex = (row, c, hex, from) => {
      c.hex = hex;
      $('.swatch-pick', row).style.background = hex;
      $('[data-k=pick]', row).value = hex;
      if (from !== 'hex') $('[data-k=hex]', row).value = hex;
      if (+row.dataset.v === 0) preview();
    };
    vbox.addEventListener('input', (e) => {
      const row = e.target.closest('[data-v]'); if (!row) return;
      const c = p.colors[+row.dataset.v]; const k = e.target.dataset.k; const v = e.target.value;
      if (k === 'stock') c.stock = +v;
      if (k === 'name') {
        c.name = v;
        const hex = !c._manual && AlawaColors.resolve(v);
        if (hex) setHex(row, c, hex);
        c._unknown = !!v.trim() && !c._manual && !AlawaColors.resolve(v);
        row.classList.toggle('unknown', c._unknown);
      }
      if (k === 'hex') {
        const hex = AlawaColors.resolve(v);
        if (hex) { c._manual = true; c._unknown = false; row.classList.remove('unknown'); setHex(row, c, hex, 'hex'); }
      }
      if (k === 'pick') { c._manual = true; c._unknown = false; row.classList.remove('unknown'); setHex(row, c, v); }
    });
    vbox.addEventListener('focusout', (e) => {
      if (e.target.dataset.k !== 'hex') return;
      const row = e.target.closest('[data-v]'); e.target.value = p.colors[+row.dataset.v].hex;
    });
    vbox.addEventListener('click', (e) => {
      const vb = e.target.closest('[data-vimg]');
      if (vb) {
        if (!canEditCatalog) return;
        const c = p.colors[+vb.dataset.vimg];
        const forcePick = vb.dataset.pick; delete vb.dataset.pick;
        if (c.image && !forcePick) return previewColor(+vb.dataset.vimg);
        const imgs = media.filter((m) => m.t === 'img' && m.src && !m.busy);
        $$('.vimg-pop', dlg).forEach((x) => x.remove());
        const pop = document.createElement('div'); pop.className = 'vimg-pop';
        pop.innerHTML = `<b>Foto untuk warna ${esc(c.name || 'ini')}</b>
          ${imgs.length ? `<div class="vimg-grid">${imgs.map((m) => `<button type="button" data-src="${esc(m.src)}" class="${c.image === m.src ? 'on' : ''}"><img src="${esc(mediaSrc(m.src))}" alt="" /></button>`).join('')}</div>`
            : '<p class="muted">Belum ada foto produk. Tambahkan dulu lewat <b>+ Foto</b> di bagian "Foto &amp; video produk".</p>'}
          <div class="vimg-act">${c.image ? '<button type="button" class="btn btn-ghost btn-sm" data-src="">Tanpa foto</button>' : ''}<button type="button" class="btn btn-ghost btn-sm" data-x>Tutup</button></div>`;
        vb.closest('.variant-row').after(pop);
        pop.onclick = (ev) => {
          const t = ev.target.closest('button'); if (!t) return;
          if (t.dataset.src != null) { c.image = t.dataset.src; drawVariants(); }
          else pop.remove();
        };
        return;
      }
      const d = e.target.closest('[data-del]'); if (!d) return;
      if (p.colors.length === 1) return toast('Minimal 1 warna', 'error');
      p.colors.splice(+d.dataset.del, 1); drawVariants();
    });
    /* Foto warna dibuka besar: baca tulisan di foto sambil mengetik nama warnanya */
    const previewColor = (start) => {
      const withImg = () => p.colors.map((c, i) => (c.image ? i : -1)).filter((i) => i >= 0);
      let at = start;
      const wrap = document.createElement('div'); wrap.className = 'modal mini-modal vprev';
      wrap.innerHTML = `<div class="modal-backdrop"></div><div class="modal-dialog"><div class="vprev-img"><img alt="" /><button type="button" class="vprev-nav prev" data-go="-1" aria-label="Sebelumnya">‹</button><button type="button" class="vprev-nav next" data-go="1" aria-label="Berikutnya">›</button></div>
        <div class="vprev-bar"><span class="vprev-n muted"></span><input class="input" id="vprevName" placeholder="Ketik nama warna sesuai tulisan di foto" autocomplete="off" />
          <button type="button" class="btn btn-ghost btn-sm" data-change>Ganti foto</button><button type="button" class="btn btn-primary btn-sm" data-x>Selesai</button></div></div>`;
      document.body.appendChild(wrap);
      const inp = wrap.querySelector('#vprevName');
      const show = () => {
        const c = p.colors[at], list = withImg(), k = list.indexOf(at);
        wrap.querySelector('img').src = mediaSrc(c.image);
        inp.value = c.name; wrap.querySelector('.vprev-n').textContent = `${k + 1} / ${list.length}`;
        wrap.querySelector('.prev').hidden = k <= 0; wrap.querySelector('.next').hidden = k >= list.length - 1;
        setTimeout(() => inp.focus(), 30);
      };
      const commit = () => {
        const c = p.colors[at], v = inp.value; if (v === c.name) return;
        c.name = v; const hex = !c._manual && AlawaColors.resolve(v); if (hex) c.hex = hex;
      };
      const go = (d) => { commit(); const list = withImg(), k = list.indexOf(at) + d; if (list[k] != null) { at = list[k]; show(); } };
      const close = () => { commit(); wrap.remove(); document.removeEventListener('keydown', key, true); drawVariants(); };
      const key = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
        else if (e.key === 'Enter') { e.preventDefault(); const list = withImg(); if (list.indexOf(at) >= list.length - 1) close(); else go(1); }
        else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && (e.target !== inp || !inp.value)) go(e.key === 'ArrowRight' ? 1 : -1);
      };
      document.addEventListener('keydown', key, true);
      wrap.onclick = (e) => {
        const g = e.target.closest('[data-go]'); if (g) return go(+g.dataset.go);
        if (e.target.closest('[data-x]') || e.target.classList.contains('modal-backdrop')) return close();
        if (e.target.closest('[data-change]')) { const i = at; close(); const b = $(`#variants [data-vimg="${i}"]`, dlg); if (b) { b.dataset.pick = '1'; b.click(); } }
      };
      show();
    };
    $('#addVariant', dlg).onclick = () => { p.colors.push({ name: '', hex: '#cccccc', stock: 0 }); drawVariants(); };
    const bulkApply = () => {
      const inp = $('#bulkStock', dlg); const v = inp.value.trim();
      if (v === '' || +v < 0) { inp.focus(); return toast('Isi jumlah stok dulu', 'error'); }
      let n = 0;
      p.colors.forEach((c, i) => { if (c._orig) return; c.stock = Math.floor(+v); n++;
        const el = $(`[data-v="${i}"] [data-k=stock]`, vbox); if (el) el.value = c.stock || ''; });
      if (!n) return toast('Stok warna lama diubah lewat menu Inventori', 'error');
      toast(`Stok ${Math.floor(+v)} diterapkan ke ${n} warna${p.colors.length > n ? ' baru' : ''}`);
    };
    if ($('#bulkApply', dlg)) {
      $('#bulkApply', dlg).onclick = bulkApply;
      $('#bulkStock', dlg).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); bulkApply(); } };
    }
    delete D().settings.palette; // palet tidak disimpan lagi
    $('#addPalette', dlg).onclick = async () => {
      const picked = await palettePicker(p.colors.map((c) => c.name.trim().toLowerCase()));
      if (!picked || !picked.length) return;
      p.colors = p.colors.filter((c) => c._orig || c.name.trim()); // buang baris kosong
      picked.forEach(([name, hex]) => p.colors.push({ name, hex, stock: 0 }));
      drawVariants(); toast(`${picked.length} warna ditambahkan, tinggal isi stoknya`);
    };
    const addMedia = async (t, file) => {
      const item = { t, src: '', busy: true }; media.push(item); drawMedia();
      try {
        if (DB.isTrial() && DB.ensureMainGh) await DB.ensureMainGh();
        if (t === 'img') {
          const data = await readImage(file, 1280, 0.82);
          const g = ghConf();
          if (g.token) { // simpan sebagai file di website: katalog tetap ringan
            const ext = data.startsWith('data:image/webp') ? 'webp' : 'jpg';
            item.src = await uploadMedia(g, `media/${p.id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}.${ext}`, data.split(',')[1]);
            mediaLocal[item.src] = data;
          } else item.src = data; // belum terhubung GitHub: disimpan di data produk
        } else {
          const g = ghConf();
          if (!g.token) throw new Error(isOwner ? 'Koneksi ke website terputus, jadi video belum bisa diunggah. Coba muat ulang halaman; kalau masih, buka Dashboard → "Hubungkan dashboard ke website". Sementara bisa pakai Link YouTube.' : 'Upload video hanya bisa oleh Owner (butuh koneksi ke website). Bisa pakai Link YouTube.');
          if (file.size > 25 * 1024 * 1024) throw new Error('Video lebih dari 25 MB. Kompres dulu atau pakai Link YouTube.');
          const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
          const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(file); });
          item.src = await uploadMedia(g, `media/${p.id}-${Date.now().toString(36)}.${ext}`, b64);
          mediaLocal[item.src] = URL.createObjectURL(file);
        }
        delete item.busy;
      } catch (err) { media.splice(media.indexOf(item), 1); toast(err.message || 'Gagal mengunggah', 'error'); item.src = ''; }
      drawMedia();
      return item;
    };
    $('#importColors', dlg).onclick = () => {
      const wrap = document.createElement('div'); wrap.className = 'modal mini-modal';
      wrap.innerHTML = `<div class="modal-backdrop"></div><div class="modal-dialog" style="max-width:560px"><div class="modal-head"><h3>Import nama &amp; kode warna</h3></div>
        <div class="modal-body"><p class="field-hint" style="margin:0 0 8px">Satu warna per baris: <b>nama</b> lalu <b>kode warna</b> (boleh dipisah spasi, koma, titik koma, atau tempel langsung dari Excel). Kode boleh dikosongkan, nanti diisi otomatis dari nama. Nama yang <b>sudah ada</b> di daftar warna (mis. dari foto) akan <b>diperbarui kodenya</b>, tidak ditambah dobel.</p>
          <textarea class="input mono" id="impText" rows="10" placeholder="Navy #323a51&#10;Dusty Rose, #c9a0a0&#10;Sage&#9;#9caf88&#10;Mocca"></textarea>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;gap:8px;flex-wrap:wrap"><label class="btn btn-ghost btn-sm">Ambil dari file (.csv / .txt)<input type="file" accept=".csv,.txt,text/csv,text/plain" hidden id="impFile" /></label><span class="field-hint" id="impInfo"></span></div></div>
        <div class="modal-foot"><button class="btn btn-ghost" data-x>Batal</button><button class="btn btn-primary" data-ok>Tambahkan</button></div></div>`;
      document.body.appendChild(wrap);
      const ta = wrap.querySelector('#impText'), info = wrap.querySelector('#impInfo');
      const parse = () => ta.value.split(/\r?\n/).map((l) => {
        const m = l.match(/#?\b([0-9a-f]{6}|[0-9a-f]{3})\b/i);
        let name = (m ? l.replace(m[0], ' ') : l).replace(/[,;\t|]+/g, ' ').replace(/^\s*\d+[.)]\s+/, '').replace(/\s+/g, ' ').trim();
        if (!m && name.split(' ').every((w) => /^(nama|name|warna|kode|code|hex|color|colour|no)$/i.test(w))) return null; // judul kolom
        if (!name) return null;
        name = name.replace(/\b\w/g, (x) => x.toUpperCase());
        let hex = m ? '#' + m[1].toLowerCase() : AlawaColors.resolve(name) || '';
        if (hex.length === 4) hex = '#' + [...hex.slice(1)].map((x) => x + x).join('');
        return { name, hex: hex || '#cccccc', code: !!m };
      }).filter(Boolean);
      const upd = () => { const n = parse().length; info.textContent = n ? `${n} warna siap ditambahkan` : ''; };
      ta.addEventListener('input', upd);
      wrap.querySelector('#impFile').onchange = (e) => { const f = e.target.files[0]; if (!f) return; const fr = new FileReader(); fr.onload = () => { ta.value = String(fr.result); upd(); }; fr.readAsText(f); };
      wrap.onclick = (e) => {
        if (e.target.closest('[data-x]') || e.target.classList.contains('modal-backdrop')) return wrap.remove();
        if (!e.target.closest('[data-ok]')) return;
        const list = parse(); if (!list.length) return ta.focus();
        p.colors = p.colors.filter((c) => c._orig || c.name.trim() || c.image);
        let add = 0, upd = 0;
        const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
          for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
        const key = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
        const used = new Set();
        list.forEach((x) => {
          // cocokkan dengan baris yang sudah ada (mis. hasil baca foto); ejaan sedikit beda tetap dianggap sama
          const k = key(x.name); let hit = null, bd = 9;
          p.colors.forEach((c) => { if (used.has(c) || !c.name.trim()) return; const d = lev(key(c.name), k); if (d <= Math.floor(k.length / 5) && d < bd) { bd = d; hit = c; } });
          if (hit) { used.add(hit); hit.name = x.name; if (x.code) { hit.hex = x.hex; hit._manual = true; hit._unknown = false; } upd++; return; }
          p.colors.push({ name: x.name, hex: x.hex, stock: 0, _manual: !!x.code }); add++;
        });
        if (!p.colors.length) p.colors.push({ name: '', hex: '#cccccc', stock: 0 });
        drawVariants(); wrap.remove();
        toast([upd && `${upd} warna yang sudah ada diperbarui kodenya`, add && `${add} warna baru ditambahkan`].filter(Boolean).join(' · ') || 'Tidak ada perubahan');
      };
      setTimeout(() => ta.focus(), 50);
    };
    $('#stockOn', dlg).onchange = (e) => { p.stockOff = !e.target.checked; $('#varBox', dlg).classList.toggle('no-stock', p.stockOff); };
    $('#addColorPhotos', dlg).onchange = async (e) => {
      const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
      p.colors = p.colors.filter((c) => c._orig || c.name.trim() || c.image); // buang baris kosong
      const rows = files.map(() => { const c = { name: '', hex: '#cccccc', stock: 0, _busy: true }; p.colors.push(c); return c; });
      drawVariants();
      const hint = $('#colorPhotoHint', dlg);
      let worker = null;
      const getWorker = async () => {
        if (worker) return worker;
        await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
        worker = await Tesseract.createWorker('eng', 1);
        await worker.setParameters({ tessedit_pageseg_mode: '11' });
        return worker;
      };
      let named = 0;
      for (let i = 0; i < files.length; i++) {
        hint.textContent = `Mengunggah & membaca foto ${i + 1} dari ${files.length}…`;
        const c = rows[i];
        const [item, got] = await Promise.all([addMedia('img', files[i]), nameFromPhoto(files[i], getWorker)]);
        c._busy = false;
        if (!item.src) { p.colors.splice(p.colors.indexOf(c), 1); drawVariants(); continue; }
        c.image = item.src;
        if (got.hex) c.hex = got.hex;
        if (got.name && !p.colors.some((x) => x !== c && x.name.trim().toLowerCase() === got.name.toLowerCase())) { c.name = got.name; named++; }
        drawVariants();
      }
      if (worker) worker.terminate();
      hint.innerHTML = `${files.length} foto masuk jadi baris warna. ${named ? `<b>${named}</b> nama warna terbaca dari foto, <b>cek lagi</b> ejaannya.` : ''} ${files.length - named ? `${files.length - named} baris belum ada namanya: <b>ketik nama warnanya</b>.` : ''}`;
      const empty = $('#variants [data-k=name]:placeholder-shown', dlg); if (empty) empty.focus();
    };
    $('#addPhotos', dlg).onchange = async (e) => { const files = [...e.target.files]; e.target.value = ''; for (const f of files) await addMedia('img', f); };
    $('#addVideo', dlg).onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) addMedia('video', f); };
    $('#addYt', dlg).onclick = async () => {
      const url = await promptDlg('Link video YouTube', 'https://youtu.be/… atau https://www.youtube.com/watch?v=…');
      if (url == null) return;
      if (!ytId(url)) return toast('Link YouTube tidak dikenali', 'error');
      media.push({ t: 'yt', src: url.trim() }); drawMedia();
    };
    $('#mediaGrid', dlg).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const i = +(b.dataset.mcover ?? b.dataset.mleft ?? b.dataset.mright ?? b.dataset.mdel);
      if (b.dataset.mcover != null) cover = media[i].src;
      if (b.dataset.mleft != null && i > 0) [media[i - 1], media[i]] = [media[i], media[i - 1]];
      if (b.dataset.mright != null && i < media.length - 1) [media[i + 1], media[i]] = [media[i], media[i + 1]];
      if (b.dataset.mdel != null) { const gone = media.splice(i, 1)[0]; p.colors.forEach((c) => { if (c.image === gone.src) c.image = ''; }); drawVariants(); }
      drawMedia();
    });
    drawMedia();
    form.addEventListener('input', (e) => { if (['price', 'buyPrice', 'extraCost', 'resellerPrice', 'nonLabelPrice', 'plPrice'].includes(e.target.name)) preview(); });
    if (form.sellAlawa) ['sellRetail', 'sellAlawa', 'privateLabel', 'nonLabel', 'ecerPo', 'alawaPo', 'plPo', 'nlPo'].forEach((n) => form[n].addEventListener('change', preview));
    if (draft) Object.entries(draft.f || {}).forEach(([n, v]) => { const el = form.elements[n]; if (!el || el.type === 'file') return; if (el.type === 'checkbox') el.checked = !!v; else el.value = v; });
    drawVariants(); preview();
    // "+ Tambah kategori baru…" langsung dari form produk
    let lastCat = form.category.value;
    form.category.addEventListener('change', () => {
      if (form.category.value !== '__new') { lastCat = form.category.value; return; }
      const v = (prompt('Nama kategori baru:') || '').trim().replace(/\s+/g, ' ');
      if (!v) { form.category.value = lastCat; return; }
      if (!D().categories.some((c) => c.toLowerCase() === v.toLowerCase())) { D().categories.push(v); sortCats(); logAct('product', `Menambah kategori ${v}`); save(); }
      const name = D().categories.find((c) => c.toLowerCase() === v.toLowerCase());
      if (![...form.category.options].some((o) => o.value === name)) form.category.querySelector('option[value="__new"]').before(new Option(name, name));
      form.category.value = name; lastCat = name; form.category.dispatchEvent(new Event('input', { bubbles: true }));
    });
    if (draft) toast('Isian produk yang belum disimpan dikembalikan');
    if (canEditCatalog) {
      const snap = () => {
        if (!document.body.contains(form)) return;
        const f = {}; Array.from(form.elements).forEach((el) => { if (!el.name || el.type === 'file') return; f[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
        const pc = JSON.parse(JSON.stringify(p)); pc.colors = (pc.colors || []).map((c) => { delete c._busy; return c; });
        pdPut({ key: dkey, existing: !!existing, p: pc, media: media.filter((m) => !m.busy), cover, f, at: Date.now() });
      };
      let snapT = 0; const later = () => { clearTimeout(snapT); snapT = setTimeout(snap, 300); };
      ['input', 'change', 'click'].forEach((ev) => dlg.addEventListener(ev, later));
      new MutationObserver(later).observe(dlg, { childList: true, subtree: true });
      window.addEventListener('pagehide', snap);
      // Batal / × = sengaja dibuang
      $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => { clearTimeout(snapT); pdClear(); }));
    }
    // SKU otomatis: ALW-<kode kategori>-<kode nama>, mis. Segitiga / Square + Syahla Paris Jadul -> ALW-SS-SPJ
    let skuManual = !isNew && !!p.sku; // produk lama tetap memakai SKU-nya
    const fillSku = () => { form.sku.value = makeSku(form.name.value, form.category.value, p.id); };
    form.sku.addEventListener('input', () => { skuManual = !!form.sku.value.trim(); });
    form.name.addEventListener('input', () => { if (!skuManual) fillSku(); });
    form.category.addEventListener('change', () => { if (!skuManual) fillSku(); });
    if (!canEditCatalog) {
      // staff: kolom ditutup, tidak bisa diubah
      $$('input, select, textarea', form).forEach((el) => { el.disabled = true; });
      $$('#addVariant, [data-del], #mediaAdd', form).forEach((el) => el.remove());
      form.classList.add('form-locked');
      return;
    }

    $('#saveProd', dlg).onclick = async () => {
      if (!form.reportValidity()) return;
      if ($('#saveProd', dlg).disabled) return;
      if (media.some((m) => m.busy)) return toast('Tunggu sampai upload selesai', 'error');
      // hanya nama yang PERSIS sama yang ditolak (stok dicatat per nama warna); "Cream" & "Soft Cream" tetap boleh
      const key = (c) => c.name.trim().replace(/\s+/g, ' ').toLowerCase();
      $$('.variant-row.dup', vbox).forEach((r) => r.classList.toggle('dup', false));
      const dupKeys = p.colors.map(key).filter((k, i, arr) => k && arr.indexOf(k) !== i);
      if (dupKeys.length) {
        const rows = p.colors.map((c, i) => dupKeys.includes(key(c)) ? $(`[data-v="${i}"]`, vbox) : null).filter(Boolean);
        rows.forEach((r) => r.classList.add('dup')); rows[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
        const shown = [...new Set(dupKeys)].map((k) => `"${p.colors.find((c) => key(c) === k).name.trim()}"`).join(', ');
        return toast(`Warna ${shown} tertulis lebih dari sekali, hapus salah satunya (×)`, 'error');
      }
      if (!form.category.value) { form.category.focus(); return toast('Pilih kategori dulu', 'error'); }
      if (form.sellAlawa && !form.sellRetail.checked && !form.sellAlawa.checked && !form.privateLabel.checked && !form.nonLabel.checked) { form.sellAlawa.focus(); return toast('Centang minimal satu jenis penjualan', 'error'); }
      if (form.price && !form.price.disabled && !+form.price.value && !+form.resellerPrice.value) { form.price.focus(); return toast('Isi harga ecer atau harga reseller ALAWA', 'error'); }
      if (form.resellerPrice && (!form.sellRetail || form.sellRetail.checked) && (!form.sellAlawa || form.sellAlawa.checked) && !form.resellerPrice.disabled && +form.resellerPrice.value && +form.price.value && +form.resellerPrice.value >= +form.price.value) return toast('Harga reseller harus lebih murah dari harga ecer', 'error');
      const fd = new FormData(form);
      const data = {
        name: fd.get('name').trim(), sku: fd.get('sku').trim() || makeSku(fd.get('name'), fd.get('category'), p.id), category: fd.get('category'), material: fd.get('material').trim(),
        size: fd.get('size').trim(), minStock: +fd.get('minStock') || 0, price: +fd.get('price') || 0,
        // tanpa harga ecer (hanya paket): "harga dasar" = harga paket termurah, dipakai laporan & urutan harga
        ...(form.sellAlawa && !form.sellRetail.checked ? { price: Math.min(...[form.sellAlawa.checked && +fd.get('resellerPrice'), form.privateLabel.checked && +fd.get('plPrice'), form.nonLabel.checked && +fd.get('nonLabelPrice')].filter((x) => x > 0)) || 0 } : {}),
        ...(canSupplier ? { supplier: (fd.get('supplier') || '').trim(), buyPrice: +fd.get('buyPrice') || 0, extraCost: +fd.get('extraCost') || 0 } : {}),
        ...(canFinance ? {
          sellRetail: !!fd.get('sellRetail'), sellAlawa: !!fd.get('sellAlawa'), noRetail: !fd.get('sellRetail'),
          resellerPrice: fd.get('sellAlawa') ? +fd.get('resellerPrice') || 0 : 0, resellerMin: Math.max(1, +fd.get('resellerMin') || p.resellerMin || 1), minOrder: fd.get('sellRetail') ? Math.max(1, +fd.get('minOrder') || 1) : 1,
          ...Object.fromEntries(['ecerPo', 'alawaPo', 'plPo', 'nlPo'].flatMap((n) => [[n, !!fd.get(n)], [n + 'Days', fd.get(n) ? Math.max(1, +fd.get(n + 'Days') || 1) : 0]])),
          privateLabel: !!fd.get('privateLabel'), plPrice: +fd.get('plPrice') || p.plPrice || 0, plMin: +fd.get('plMin') || p.plMin || 0,
          nonLabel: !!fd.get('nonLabel'), nonLabelMin: +fd.get('nonLabelMin') || p.nonLabelMin || 0, nonLabelPrice: +fd.get('nonLabelPrice') || p.nonLabelPrice || 0 } : {}),
        cost: canSupplier ? (+fd.get('buyPrice') || 0) + (+fd.get('extraCost') || 0) : p.cost || 0, description: fd.get('description').trim(), stockOff: !!p.stockOff,
        updatedBy: session.name, updatedRole: session.role, updatedAt: new Date().toISOString(),
        image: cover, media: media.map(({ t, src }) => ({ t, src })), active: !!fd.get('active'), featured: !!fd.get('featured'), isNew: !!fd.get('isNew')
      };
      const colors = p.colors.map((c) => ({ name: c.name.trim(), hex: c.hex, stock: p.stockOff ? 0 : +c.stock || 0, _orig: c._orig, ...(c.image ? { image: c.image } : {}) }));
      const clean = ({ _orig, ...c }) => c;

      const undo = JSON.stringify({ products: D().products, stockMoves: D().stockMoves, activity: D().activity });
      if (isNew) logAct('product', `Menambah produk ${data.name} · ${rupiah(data.price)} · ${colors.length} warna`);
      else {
        const ch = [];
        if (existing.name !== data.name) ch.push(`nama "${existing.name}" → "${data.name}"`);
        if (existing.price !== data.price) ch.push(`harga ${rupiah(existing.price)} → ${rupiah(data.price)}`);
        if (canFinance && (existing.resellerPrice || 0) !== data.resellerPrice) ch.push(`harga reseller ${rupiah(existing.resellerPrice || 0)} → ${rupiah(data.resellerPrice)}`);
        if (existing.cost !== data.cost) ch.push(`HPP ${rupiah(existing.cost)} → ${rupiah(data.cost)}`);
        if (canSupplier && (existing.supplier || '') !== data.supplier) ch.push(`supplier "${existing.supplier || '-'}" → "${data.supplier || '-'}"`);
        if ((existing.image || '') !== data.image) ch.push('foto diganti');
        const before = existing.colors.map((c) => c.name), after = colors.map((c) => c._orig);
        const added = colors.filter((c) => !c._orig).map((c) => c.name), removed = before.filter((n) => !after.includes(n));
        const renamed = colors.filter((c) => c._orig && c._orig !== c.name).map((c) => `${c._orig} → ${c.name}`);
        if (added.length) ch.push('tambah warna ' + added.join(', '));
        if (removed.length) ch.push('hapus warna ' + removed.join(', '));
        if (renamed.length) ch.push('ganti nama warna ' + renamed.join(', '));
        if (existing.active !== data.active) ch.push(data.active ? 'ditampilkan' : 'disembunyikan');
        logAct('product', `Mengedit ${existing.name}${ch.length ? ': ' + ch.join(' · ') : ''}`);
      }
      if (isNew) {
        const prod = { ...p, ...data, colors: colors.map((c) => ({ ...clean(c), stock: 0 })) };
        D().products.push(prod);
        colors.forEach((c) => { if (c.stock > 0) DB.moveStock(prod.id, c.name, c.stock, 'in', 'Stok awal produk baru'); });
      } else {
        const target = DB.product(p.id);
        Object.assign(target, data);
        target.colors = colors.map((c) => {
          const old = c._orig && existing.colors.find((x) => x.name === c._orig);
          if (old && c._orig !== c.name) {
            // warna diganti nama: ikutkan riwayat mutasi
            D().stockMoves.forEach((m) => { if (m.productId === target.id && m.color === c._orig) m.color = c.name; });
          }
          return { ...clean(c), stock: old ? old.stock : 0 };
        });
        colors.forEach((c) => { if (!c._orig && c.stock > 0) DB.moveStock(target.id, c.name, c.stock, 'in', 'Stok awal warna baru'); });
      }
      try { save(); } catch { return; }
      // akun online: tunggu sampai benar-benar tersimpan di server; gagal -> batalkan & isian tetap di form
      if (DB.pushNow) {
        const btn = $('#saveProd', dlg), txt = btn.textContent; btn.disabled = true; btn.textContent = 'Menyimpan…';
        try { await DB.pushNow(); }
        catch (err) {
          Object.assign(D(), JSON.parse(undo)); try { DB.save(); } catch (e) {}
          btn.disabled = false; btn.textContent = txt;
          return toast('Produk BELUM tersimpan ke akun: ' + (navigator.onLine ? (err.message || 'server menolak') : 'tidak ada internet') + '. Isian tetap di sini, klik Simpan lagi.', 'error');
        }
      }
      pdClear(); toast('Produk tersimpan'); closeModal(); render();
    };
  }

  /* =========================================================
     4. INVENTORI
     ========================================================= */
  const MOVE_TYPES = { in: ['Masuk', 'ok'], out: ['Keluar', 'out'], sale: ['Terjual', 'info'], return: ['Retur / batal', 'brand'], adjust: ['Penyesuaian', 'low'] };

  function variants() {
    const f = ui.inv, q = f.q.trim().toLowerCase(), rows = [];
    D().products.forEach((p) => p.colors.forEach((c) => {
      const st = DB.stockStatus(c.stock, lowMin(p)).key;
      if (f.state && st !== f.state) return;
      if (f.category && p.category !== f.category) return;
      if (q && ![p.name, p.sku, c.name].join(' ').toLowerCase().includes(q)) return;
      rows.push({ p, c, st });
    }));
    const order = { out: 0, low: 1, ok: 2 };
    return rows.sort((a, b) => order[a.st] - order[b.st] || a.c.stock - b.c.stock);
  }

  RENDER.inventori = function () {
    const f = ui.inv;
    const all = []; D().products.forEach((p) => p.colors.forEach((c) => all.push({ p, c })));
    const pcs = all.reduce((s, x) => s + x.c.stock, 0);
    const low = all.filter((x) => x.c.stock > 0 && x.c.stock <= lowMin(x.p)).length;
    const out = all.filter((x) => x.c.stock <= 0).length;
    view.innerHTML = `
      <div class="kpis">
        ${kpi('Total stok', num(pcs) + ' pcs', `<span class="muted">${all.length} varian warna</span>`)}
        ${canFinance ? kpi('Nilai stok (HPP)', rupiah(all.reduce((s, x) => s + x.c.stock * x.p.cost, 0)), `<span class="muted">Nilai jual ${rupiah(all.reduce((s, x) => s + x.c.stock * x.p.price, 0))}</span>`) : ''}
        ${kpi('Stok menipis', num(low) + ' varian', `<span class="badge low">Perlu restock</span>`)}
        ${kpi('Stok habis', num(out) + ' varian', `<span class="badge out">Tidak bisa dipesan</span>`)}
      </div>
      <div class="card">
        <div class="tabs">
          <button class="tab ${f.tab === 'stok' ? 'active' : ''}" data-action="invTab" data-tab="stok">Stok per varian</button>
          <button class="tab ${f.tab === 'mutasi' ? 'active' : ''}" data-action="invTab" data-tab="mutasi">Riwayat mutasi</button>
        </div>
        <div style="height:14px"></div>
        ${f.tab === 'stok' ? `
          <div class="toolbar" style="margin-bottom:14px">
            <input class="input search grow" placeholder="Cari produk / warna…" data-filter="inv.q" data-soft value="${esc(f.q)}" />
            <select class="select" data-filter="inv.category"><option value="">Semua kategori</option>${D().categories.map((c) => `<option ${f.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
            <select class="select" data-filter="inv.state">${[['', 'Semua status'], ['ok', 'Tersedia'], ['low', 'Stok menipis'], ['out', 'Habis']].map(([v, l]) => `<option value="${v}" ${f.state === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <button class="btn btn-ghost" data-action="exportStock" title="Export Excel">${ICO_DL}Excel</button>
            <button class="btn btn-primary" data-action="stockMove">+ Mutasi Stok</button>
          </div>
          <div class="table-wrap" id="invTable"></div>` : `
          <div class="toolbar" style="margin-bottom:14px">
            <select class="select" data-filter="inv.mtype"><option value="">Semua jenis</option>${Object.entries(MOVE_TYPES).map(([k, [l]]) => `<option value="${k}" ${f.mtype === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
            ${periodControls(f.period, 'inv.period')}
            <span class="grow"></span>
            <button class="btn btn-ghost" data-action="exportMoves" title="Export Excel">${ICO_DL}Excel</button>
          </div>
          <div class="table-wrap" id="moveTable"></div>`}
      </div>`;
    REFRESH.inventori();
  };
  /* "Terakhir diubah": mutasi stok terbaru per varian, atau perubahan produk */
  const MOVE_SHORT = { in: 'Stok masuk', out: 'Stok keluar', adjust: 'Stock opname', sale: 'Terjual', return: 'Dikembalikan' };
  const whenShort = (iso) => { if (!iso) return ''; const d = new Date(iso), m = Math.floor((Date.now() - d) / 60000);
    return m < 1 ? 'baru saja' : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} jam lalu` : d.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const whoText = (by, role) => by ? `${esc(by)}${ROLE_LABEL[role] ? ` (${ROLE_LABEL[role]})` : ''}` : '';
  function lastMoveText(p, c) {
    const m = D().stockMoves.find((x) => x.productId === p.id && x.color === c.name);
    if (m) {
      const qty = m.type === 'adjust' ? `${m.qty > 0 ? '+' : ''}${m.qty}` : Math.abs(m.qty);
      return `<small class="last-upd">${MOVE_SHORT[m.type] || m.type} ${qty}${m.by ? ' · oleh ' + whoText(m.by, m.role) : ''}${m.at ? ' · ' + whenShort(m.at) : m.date ? ' · ' + fmtDate(m.date) : ''}</small>`;
    }
    return p.updatedBy ? `<small class="last-upd">Produk diubah oleh ${whoText(p.updatedBy, p.updatedRole)}${p.updatedAt ? ' · ' + whenShort(p.updatedAt) : ''}</small>` : '';
  }
  REFRESH.inventori = function () {
    if (ui.inv.tab === 'stok') {
      const rows = variants();
      const row = ({ p, c }) => `
            <tr class="inv-var">
              <td colspan="2" class="inv-vname"><span class="dot" style="background:${esc(c.hex)}"></span>${esc(c.name)}${lastMoveText(p, c)}</td>
              <td class="num" title="Minimal stok ${lowMin(p)}"><strong>${c.stock}</strong></td>
              <td>${stockBadge(c.stock, lowMin(p))}</td>
              ${canFinance ? `<td class="num">${rupiah(c.stock * p.cost)}</td>` : ''}
              <td></td>
              <td class="actions">
                <button class="btn btn-ghost btn-sm" data-action="stockMove" data-id="${p.id}" data-color="${esc(c.name)}" data-type="in">+ Masuk</button>
                <button class="btn btn-ghost btn-sm" data-action="stockMove" data-id="${p.id}" data-color="${esc(c.name)}" data-type="out">− Keluar</button>
                <button class="btn btn-ghost btn-sm" data-action="stockMove" data-id="${p.id}" data-color="${esc(c.name)}" data-type="adjust">Opname</button>
                ${canDelete ? `<button class="row-ico danger" data-action="deleteVariant" data-id="${p.id}" data-color="${esc(c.name)}" title="Hapus warna ini" aria-label="Hapus warna ${esc(c.name)}">${ICO_DEL}</button>` : ''}
              </td>
            </tr>`;
      $('#invTable').innerHTML = `
        <table class="table">
          <thead><tr><th>Produk</th><th>Warna</th><th class="num">Stok</th><th>Status</th>${canFinance ? '<th class="num">Nilai HPP</th>' : ''}<th>Terakhir diubah</th><th></th></tr></thead>
          <tbody>${(() => {
            const groups = new Map();
            rows.forEach((r) => { if (!groups.has(r.p.id)) groups.set(r.p.id, []); groups.get(r.p.id).push(r); });
            const open = ui.inv.open || (ui.inv.open = new Set()), all = !!(ui.inv.q.trim() || ui.inv.state);
            // terakhir diubah: mutasi stok terbaru produk ini atau edit produk, mana yang paling baru
            const lastUpd = (p) => {
              const when = (m) => m.at ? new Date(m.at).getTime() : m.date ? new Date(m.date + 'T00:00:00').getTime() : 0;
              const m = D().stockMoves.filter((x) => x.productId === p.id).sort((a, b) => when(b) - when(a))[0];
              const cands = [];
              if (m) cands.push({ t: when(m), hasTime: !!m.at, by: m.by, role: m.role });
              if (p.updatedAt) cands.push({ t: new Date(p.updatedAt).getTime(), hasTime: true, by: p.updatedBy, role: p.updatedRole });
              const x = cands.sort((a, b) => b.t - a.t)[0];
              if (!x || !x.t) return '<span class="muted">-</span>';
              const d = new Date(x.t);
              return `${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}${x.hasTime ? `<br><small class="muted">${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB</small>` : ''}${x.by ? `<br><small class="upd-by">oleh ${whoText(x.by, x.role)}</small>` : ''}`;
            };
            const byName = (a, b) => String(a[0].p.name || '').localeCompare(String(b[0].p.name || ''), 'id', { sensitivity: 'base', numeric: true });
            return [...groups.values()].sort(byName).map((g) => {
              const p = g[0].p, isOpen = all || open.has(p.id), tot = g.reduce((s, x) => s + x.c.stock, 0);
              const low = g.filter((x) => x.c.stock <= lowMin(p)).length;
              return `<tr class="inv-grp${isOpen ? ' open' : ''}" data-action="invToggle" data-id="${p.id}">
                <td>${prodCell(p, '', p.category)}</td>
                <td><span class="inv-car">${isOpen ? '▾' : '▸'}</span> ${g.length} warna <span class="inv-dots">${g.slice(0, 8).map((x) => `<span class="dot" style="background:${esc(x.c.hex)}"></span>`).join('')}</span></td>
                <td class="num"><strong>${tot}</strong></td>
                <td>${low ? `<span class="badge low">${low} warna menipis</span>` : '<span class="badge ok">Aman</span>'}</td>
                ${canFinance ? `<td class="num">${rupiah(tot * p.cost)}</td>` : ''}<td class="upd-cell">${lastUpd(p)}</td><td></td></tr>` + (isOpen ? g.map(row).join('') : '');
            }).join('');
          })() || '<tr><td colspan="8" class="empty-row">Tidak ada varian.</td></tr>'}
          </tbody>
        </table>`;
    } else {
      const r = range(ui.inv.period);
      const list = D().stockMoves.filter((m) => inRange(m.date, r) && (!ui.inv.mtype || m.type === ui.inv.mtype));
      $('#moveTable').innerHTML = `
        <table class="table">
          <thead><tr><th>Tanggal</th><th>Produk</th><th>Warna</th><th>Jenis</th><th class="num">Qty</th><th>Keterangan</th></tr></thead>
          <tbody>${list.slice(0, 400).map((m) => {
            const p = DB.product(m.productId); const [l, b] = MOVE_TYPES[m.type] || [m.type, ''];
            return `<tr><td class="nowrap">${fmtDate(m.date)}</td><td>${esc(p ? p.name : '(produk dihapus)')}</td><td>${esc(m.color)}</td>
              <td><span class="badge ${b}">${l}</span></td>
              <td class="num ${m.qty < 0 ? 'neg' : 'pos'}">${m.qty > 0 ? '+' : ''}${m.qty}</td><td class="muted">${esc(m.note)}${m.by ? `<br><small>oleh ${whoText(m.by, m.role)}${m.at ? ' · ' + whenShort(m.at) : ''}</small>` : ''}</td></tr>`;
          }).join('') || '<tr><td colspan="6" class="empty-row">Tidak ada mutasi pada periode ini.</td></tr>'}
          </tbody>
        </table>
        ${list.length > 400 ? `<p class="muted" style="font-size:.85rem">Menampilkan 400 dari ${list.length}. Export Excel untuk data lengkap.</p>` : ''}`;
    }
  };
  ACTIONS.invToggle = ({ id }) => { const o = ui.inv.open || (ui.inv.open = new Set()); o.has(id) ? o.delete(id) : o.add(id); REFRESH.inventori(); };
  ACTIONS.invTab = ({ tab }) => { ui.inv.tab = tab; render(); };
  ACTIONS.exportStock = () => {
    const rows = [['SKU', 'Produk', 'Kategori', 'Warna', 'Stok', 'Min', 'Status', 'HPP', 'Nilai HPP', 'Harga jual', 'Nilai jual']];
    variants().forEach(({ p, c }) => rows.push([p.sku, p.name, p.category, c.name, c.stock, lowMin(p), DB.stockStatus(c.stock, lowMin(p)).label,
      canFinance ? p.cost : '', canFinance ? p.cost * c.stock : '', p.price, p.price * c.stock]));
    downloadExcel(`stok-${todayISO()}.xlsx`, rows);
  };
  ACTIONS.exportMoves = () => {
    const r = range(ui.inv.period);
    const rows = [['Tanggal', 'Produk', 'Warna', 'Jenis', 'Qty', 'Keterangan']];
    D().stockMoves.filter((m) => inRange(m.date, r) && (!ui.inv.mtype || m.type === ui.inv.mtype))
      .forEach((m) => { const p = DB.product(m.productId); rows.push([m.date, p ? p.name : m.productId, m.color, (MOVE_TYPES[m.type] || [m.type])[0], m.qty, m.note]); });
    downloadExcel(`mutasi-stok-${todayISO()}.xlsx`, rows);
  };
  ACTIONS.stockMove = ({ id, color, type }) => {
    const products = D().products;
    const sel = { pid: id || products[0]?.id, color: color || '', type: type || 'in' };
    const colorOpts = () => { const p = DB.product(sel.pid); return p ? p.colors.map((c) => `<option value="${esc(c.name)}" ${c.name === sel.color ? 'selected' : ''}>${esc(c.name)} — stok ${c.stock}</option>`).join('') : ''; };
    const dlg = openModal({
      title: 'Mutasi Stok',
      body: `
        <form class="form" id="moveForm">
          <div class="seg" id="moveType">
            <button type="button" data-t="in">+ Stok masuk</button>
            <button type="button" data-t="out">− Stok keluar</button>
            <button type="button" data-t="adjust">Stock opname</button>
          </div>
          <div class="form-grid">
            <label class="field">Produk<select class="select" name="pid">${products.map((p) => `<option value="${p.id}" ${p.id === sel.pid ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
            <label class="field">Warna<select class="select" name="color" id="mvColor">${colorOpts()}</select></label>
            <label class="field"><span id="qtyLabel">Jumlah</span><input class="input" type="number" name="qty" min="0" required placeholder="0" inputmode="numeric" /></label>
            <label class="field">Tanggal<input class="input" type="date" name="date" value="${todayISO()}" required /></label>
            <label class="field full">Keterangan<input class="input" name="note" id="mvNote" placeholder="mis. Restock dari konveksi / barang rusak / sampel endorse" /></label>
          </div>
          <p class="alert" id="mvInfo"></p>
        </form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="saveMove">Simpan</button>`
    });
    const form = $('#moveForm', dlg);
    const sync = () => {
      $$('#moveType button', dlg).forEach((b) => b.classList.toggle('active', b.dataset.t === sel.type));
      const p = DB.product(form.pid.value); const c = p && p.colors.find((x) => x.name === form.color.value);
      $('#qtyLabel', dlg).textContent = sel.type === 'adjust' ? 'Jumlah fisik hasil hitung' : 'Jumlah (pcs)';
      const q = +form.qty.value || 0, cur = c ? c.stock : 0;
      form.qty.placeholder = sel.type === 'adjust' ? String(cur) : '0';
      const after = sel.type === 'in' ? cur + q : sel.type === 'out' ? Math.max(0, cur - q) : q;
      $('#mvInfo', dlg).innerHTML = `Stok saat ini <b>${cur}</b> → setelah disimpan <b>${after}</b> pcs${sel.type === 'adjust' ? ` (selisih ${after - cur >= 0 ? '+' : ''}${after - cur})` : ''}`;
    };
    $('#moveType', dlg).onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { sel.type = b.dataset.t; sync(); } };
    form.pid.onchange = () => { sel.pid = form.pid.value; sel.color = ''; $('#mvColor', dlg).innerHTML = colorOpts(); sync(); };
    form.addEventListener('input', sync); form.addEventListener('change', sync);
    sync(); setTimeout(() => form.qty.focus(), 60);
    $('#saveMove', dlg).onclick = () => {
      if (!form.reportValidity()) return;
      const p = DB.product(form.pid.value), c = p.colors.find((x) => x.name === form.color.value);
      const q = +form.qty.value || 0, note = form.note.value.trim();
      if (!canEditOrder && !note) { form.note.focus(); return toast('Isi keterangan dulu (mis. hasil hitung gudang, barang rusak)', 'error'); }
      const before = c.stock;
      let delta;
      if (sel.type === 'in') delta = q;
      else if (sel.type === 'out') { if (q > c.stock) return toast(`Stok ${c.name} hanya ${c.stock}`, 'error'); delta = -q; }
      else delta = q - c.stock;
      if (!delta) return toast('Tidak ada perubahan stok');
      DB.moveStock(p.id, c.name, delta, sel.type, note || { in: 'Stok masuk', out: 'Stok keluar', adjust: 'Stock opname' }[sel.type], form.date.value);
      logAct('stock', `${{ in: 'Stok masuk', out: 'Stok keluar', adjust: 'Stock opname' }[sel.type]} ${p.name} (${c.name}): ${before} → ${c.stock} pcs${note ? ' · ' + note : ''}`);
      save(); toast(`Stok ${p.name} (${c.name}) sekarang ${c.stock}`); closeModal(); render();
    };
  };

  /* =========================================================
     5. KEUANGAN
     ========================================================= */
  function finData(r) {
    const paid = D().orders.filter((o) => isPaid(o) && inRange(o.date, r));
    const other = D().incomes.filter((i) => inRange(i.date, r));
    const exp = D().expenses.filter((e) => inRange(e.date, r));
    const receivable = D().orders.filter((o) => o.status !== 'Batal' && o.payment !== 'Lunas' && o.payment !== 'Batal');
    return { paid, other, exp, receivable };
  }
  RENDER.keuangan = function () {
    const f = ui.fin, r = range(f.period);
    const { paid, other, exp, receivable } = finData(r);
    const cashIn = paid.reduce((s, o) => s + o.total, 0) + other.reduce((s, i) => s + i.amount, 0);
    const cashOut = exp.reduce((s, e) => s + e.amount, 0);
    const byCat = {}; exp.forEach((e) => (byCat[e.category] = (byCat[e.category] || 0) + e.amount));
    const catList = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const catMax = catList[0]?.[1] || 1;

    view.innerHTML = `
      <div class="toolbar">${periodControls(f.period, 'fin.period')}<span class="muted">${rangeText(f.period)}</span></div>
      <div class="kpis">
        ${kpi('Uang masuk', rupiah(cashIn), `<span class="muted">${paid.length} pesanan lunas${other.length ? ` + ${other.length} lainnya` : ''}</span>`)}
        ${kpi('Uang keluar', rupiah(cashOut), `<span class="muted">${exp.length} transaksi biaya</span>`)}
        ${kpi('Arus kas bersih', `<span class="${cashIn - cashOut < 0 ? 'neg' : ''}">${rupiah(cashIn - cashOut)}</span>`)}
        ${kpi('Piutang (belum bayar)', rupiah(receivable.reduce((s, o) => s + o.total, 0)), `<span class="muted">${receivable.length} pesanan, semua periode</span>`)}
      </div>
      <div class="grid grid-2-1">
        <div class="card">
          <div class="tabs">
            <button class="tab ${f.tab === 'expense' ? 'active' : ''}" data-action="finTab" data-tab="expense">Pengeluaran</button>
            <button class="tab ${f.tab === 'income' ? 'active' : ''}" data-action="finTab" data-tab="income">Pemasukan</button>
            <button class="tab ${f.tab === 'receivable' ? 'active' : ''}" data-action="finTab" data-tab="receivable">Piutang</button>
            <button class="tab ${f.tab === 'cats' ? 'active' : ''}" data-action="finTab" data-tab="cats">Kategori biaya</button>
          </div>
          <div style="height:14px"></div>
          <div id="finBody"></div>
        </div>
        <div class="card">
          <div class="card-head"><div><h3>Pengeluaran per kategori</h3><p>${rangeText(f.period)}</p></div></div>
          <ul class="list">${catList.map(([k, v]) => `
            <li style="display:block"><div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(k)}${stockCats().has(k) ? ' <span class="badge plain brand" title="Pembelian persediaan">stok</span>' : ''}</span><strong class="num">${rupiah(v)}</strong></div>
            <div class="bar-mini"><span style="width:${(v / catMax) * 100}%"></span></div></li>`).join('') || '<li class="muted">Belum ada pengeluaran</li>'}
          </ul>
          <p class="field-hint" style="margin-top:12px">Kategori bertanda <b>stok</b> adalah pembelian persediaan: dihitung di arus kas, tetapi di Laba Rugi diwakili oleh HPP.</p>
        </div>
      </div>`;
    REFRESH.keuangan();
  };
  REFRESH.keuangan = function () {
    const f = ui.fin, r = range(f.period);
    const { paid, other, exp, receivable } = finData(r);
    const el = $('#finBody');
    if (f.tab === 'cats') { el.innerHTML = expCatHTML(); return bindExpCat(); }
    if (f.tab === 'expense') {
      const list = exp.filter((e) => !f.category || e.category === f.category);
      el.innerHTML = `
        <div class="toolbar" style="margin-bottom:12px">
          <select class="select" data-filter="fin.category"><option value="">Semua kategori</option>${D().expenseCategories.map((c) => `<option ${f.category === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
          <span class="grow"></span>
          <button class="btn btn-ghost" data-action="exportExpenses" title="Export Excel">${ICO_DL}Excel</button>
          <button class="btn btn-primary" data-action="newExpense">+ Catat Pengeluaran</button>
        </div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th class="num">Jumlah</th><th></th></tr></thead>
          <tbody>${list.map((e) => `<tr><td class="nowrap">${fmtDate(e.date)}</td><td>${esc(e.category)}</td><td>${esc(e.description)}</td><td class="num">${rupiah(e.amount)}</td>
            <td class="actions">${canDelete ? `<button class="btn btn-ghost btn-sm" data-action="editExpense" data-id="${e.id}">Edit</button><button class="btn btn-danger btn-sm" data-action="deleteExpense" data-id="${e.id}">Hapus</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty-row">Belum ada pengeluaran.</td></tr>'}</tbody>
          ${list.length ? `<tfoot><tr><td colspan="3">Total</td><td class="num">${rupiah(list.reduce((s, e) => s + e.amount, 0))}</td><td></td></tr></tfoot>` : ''}
        </table></div>`;
    } else if (f.tab === 'income') {
      const rows = [
        ...paid.map((o) => ({ date: o.date, src: `Penjualan ${o.code}`, sub: `${o.customer} · ${o.channel}`, amount: o.total })),
        ...other.map((i) => ({ date: i.date, src: i.description, sub: 'Pemasukan lain', amount: i.amount, id: i.id }))
      ].sort((a, b) => b.date.localeCompare(a.date));
      el.innerHTML = `
        <div class="toolbar" style="margin-bottom:12px"><span class="muted" style="font-size:.88rem">Penjualan lunas otomatis tercatat dari menu Pesanan.</span><span class="grow"></span>
          <button class="btn btn-primary" data-action="newIncome">+ Pemasukan Lain</button></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Tanggal</th><th>Sumber</th><th class="num">Jumlah</th><th></th></tr></thead>
          <tbody>${rows.slice(0, 300).map((x) => `<tr><td class="nowrap">${fmtDate(x.date)}</td><td>${esc(x.src)}<br><small class="muted">${esc(x.sub)}</small></td><td class="num">${rupiah(x.amount)}</td>
            <td class="actions">${x.id && canDelete ? `<button class="btn btn-danger btn-sm" data-action="deleteIncome" data-id="${x.id}">Hapus</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="empty-row">Belum ada pemasukan.</td></tr>'}</tbody>
          ${rows.length ? `<tfoot><tr><td colspan="2">Total</td><td class="num">${rupiah(rows.reduce((s, x) => s + x.amount, 0))}</td><td></td></tr></tfoot>` : ''}
        </table></div>`;
    } else {
      el.innerHTML = `
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Kode</th><th>Tanggal</th><th>Pelanggan</th><th>Status</th><th>Bayar</th><th class="num">Total</th><th></th></tr></thead>
          <tbody>${receivable.map((o) => `<tr><td class="nowrap">${esc(o.code)}</td><td class="nowrap">${fmtDate(o.date)}</td><td>${esc(o.customer)}</td><td>${statusBadge(o.status)}</td><td>${payBadge(o.payment)}</td><td class="num">${rupiah(o.total)}</td>
            <td class="actions"><button class="btn btn-ghost btn-sm" data-action="markPaid" data-id="${o.id}">Tandai lunas</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty-row">Tidak ada piutang 👍</td></tr>'}</tbody>
        </table></div>`;
    }
  };
  ACTIONS.finTab = ({ tab }) => { ui.fin.tab = tab; render(); };
  ACTIONS.markPaid = ({ id }) => { if (!canPay) return; const o = D().orders.find((x) => x.id === id); o.payment = 'Lunas'; logAct('order', `Menandai lunas ${o.code} (${o.customer}) · ${rupiah(o.total)}`); save(); toast(`${o.code} lunas`); render(); };
  ACTIONS.newExpense = () => expenseForm();
  ACTIONS.editExpense = ({ id }) => canDelete && expenseForm(D().expenses.find((e) => e.id === id));
  ACTIONS.deleteExpense = async ({ id }) => {
    if (!canDelete) return;
    if (!(await confirmDlg('Hapus catatan pengeluaran ini?'))) return;
    const e = D().expenses.find((x) => x.id === id); if (e) logAct('finance', `Menghapus pengeluaran ${e.description} · ${rupiah(e.amount)}`);
    D().expenses = D().expenses.filter((e) => e.id !== id); save(); toast('Pengeluaran dihapus'); render();
  };
  ACTIONS.exportExpenses = () => {
    const r = range(ui.fin.period);
    const rows = [['Tanggal', 'Kategori', 'Keterangan', 'Jumlah']];
    D().expenses.filter((e) => inRange(e.date, r)).forEach((e) => rows.push([e.date, e.category, e.description, e.amount]));
    downloadExcel(`pengeluaran-${todayISO()}.xlsx`, rows);
  };
  function expenseForm(ex) {
    const dlg = openModal({
      title: ex ? 'Edit Pengeluaran' : 'Catat Pengeluaran',
      body: `<form class="form" id="expForm"><div class="form-grid">
        <label class="field">Tanggal<input class="input" type="date" name="date" required value="${ex ? ex.date : todayISO()}" /></label>
        <label class="field">Kategori<select class="select" name="category">${D().expenseCategories.map((c) => `<option ${ex && ex.category === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="field full">Keterangan<input class="input" name="description" required value="${esc(ex ? ex.description : '')}" placeholder="mis. Beli kain voile 50 yard" /></label>
        <label class="field full">Jumlah (Rp)<input class="input" type="number" min="1" name="amount" required value="${ex ? ex.amount : ''}" /></label>
      </div></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="saveExp">Simpan</button>`
    });
    $('#saveExp', dlg).onclick = () => {
      const form = $('#expForm', dlg); if (!form.reportValidity()) return;
      const d = Object.fromEntries(new FormData(form)); d.amount = +d.amount;
      if (ex) { logAct('finance', `Mengedit pengeluaran ${ex.description}${ex.amount !== d.amount ? `: ${rupiah(ex.amount)} → ${rupiah(d.amount)}` : ''}`); Object.assign(D().expenses.find((e) => e.id === ex.id), d); }
      else { logAct('finance', `Mencatat pengeluaran ${d.description} (${d.category}) · ${rupiah(d.amount)}`); D().expenses.unshift({ id: uid('e'), ...d }); }
      D().expenses.sort((a, b) => b.date.localeCompare(a.date));
      save(); toast('Pengeluaran tersimpan'); closeModal(); render();
    };
  }
  ACTIONS.newIncome = () => {
    const dlg = openModal({
      title: 'Pemasukan Lain',
      body: `<form class="form" id="incForm"><div class="form-grid">
        <label class="field">Tanggal<input class="input" type="date" name="date" required value="${todayISO()}" /></label>
        <label class="field">Jumlah (Rp)<input class="input" type="number" min="1" name="amount" required /></label>
        <label class="field full">Keterangan<input class="input" name="description" required placeholder="mis. Setoran modal, jual kain sisa" /></label>
        <label class="check full"><input type="checkbox" name="capital" /> Ini setoran modal (tidak dihitung sebagai pendapatan di Laba Rugi)</label>
      </div></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="saveInc">Simpan</button>`
    });
    $('#saveInc', dlg).onclick = () => {
      const form = $('#incForm', dlg); if (!form.reportValidity()) return;
      const d = Object.fromEntries(new FormData(form));
      D().incomes.unshift({ id: uid('i'), date: d.date, amount: +d.amount, description: d.description, capital: !!d.capital });
      logAct('finance', `Mencatat pemasukan ${d.description} · ${rupiah(+d.amount)}`);
      save(); toast('Pemasukan tersimpan'); closeModal(); render();
    };
  };
  ACTIONS.deleteIncome = async ({ id }) => {
    if (!canDelete) return;
    if (!(await confirmDlg('Hapus pemasukan ini?'))) return;
    const inc = D().incomes.find((x) => x.id === id); if (inc) logAct('finance', `Menghapus pemasukan ${inc.description} · ${rupiah(inc.amount)}`);
    D().incomes = D().incomes.filter((i) => i.id !== id); save(); render();
  };

  /* =========================================================
     6. LAPORAN
     ========================================================= */
  function plData(r) {
    const sales = D().orders.filter((o) => isSale(o) && inRange(o.date, r));
    const gross = sales.reduce((s, o) => s + subtotal(o), 0);
    const disc = sales.reduce((s, o) => s + (o.discount || 0), 0);
    const net = gross - disc;
    const cogs = sales.reduce((s, o) => s + hpp(o), 0);
    const sc = stockCats();
    const opexList = {};
    D().expenses.filter((e) => inRange(e.date, r) && !sc.has(e.category)).forEach((e) => (opexList[e.category] = (opexList[e.category] || 0) + e.amount));
    const opex = Object.values(opexList).reduce((a, b) => a + b, 0);
    const otherInc = D().incomes.filter((i) => inRange(i.date, r) && !i.capital).reduce((s, i) => s + i.amount, 0);
    return { sales, gross, disc, net, cogs, gp: net - cogs, opexList, opex, otherInc, np: net - cogs - opex + otherInc };
  }

  RENDER.laporan = function () {
    const f = ui.rep;
    view.innerHTML = `
      <div class="card">
        <div class="tabs">
          ${[['pl', 'Laba Rugi'], ['cash', 'Arus Kas'], ['sales', 'Penjualan'], ['stock', 'Inventori']].map(([k, l]) => `<button class="tab ${f.tab === k ? 'active' : ''}" data-action="repTab" data-tab="${k}">${l}</button>`).join('')}
        </div>
        <div class="toolbar" style="margin:14px 0 4px">
          ${f.tab !== 'cash' ? periodControls(f.period, 'rep.period') : '<span class="muted">12 bulan terakhir</span>'}
          ${f.tab !== 'cash' ? `<span class="muted">${rangeText(f.period)}</span>` : ''}
          <span class="grow"></span>
          <button class="btn btn-ghost" data-action="repExport" title="Export Excel">${ICO_DL}Excel</button>
          <button class="btn btn-ghost" data-action="repPrint">Cetak / PDF</button>
        </div>
      </div>
      <div class="print-only"><h2 style="font-family:var(--serif)">${esc(D().settings.storeName)} — Laporan ${{ pl: 'Laba Rugi', cash: 'Arus Kas', sales: 'Penjualan', stock: 'Inventori' }[f.tab]}</h2><p>${f.tab === 'cash' ? '12 bulan terakhir' : rangeText(f.period)} · dicetak ${fmtDate(todayISO())}</p></div>
      <div id="repBody" class="grid"></div>`;
    ({ pl: repPL, cash: repCash, sales: repSales, stock: repStock })[f.tab]();
  };
  ACTIONS.repTab = ({ tab }) => { ui.rep.tab = tab; render(); };
  ACTIONS.repPrint = () => window.print();
  let repCSV = () => [];
  const REP_FILE = { pl: 'laba-rugi', cash: 'arus-kas', sales: 'penjualan-per-produk', stock: 'persediaan' };
  ACTIONS.repExport = () => downloadExcel(`laporan-${REP_FILE[ui.rep.tab] || ui.rep.tab}-${todayISO()}.xlsx`, repCSV());

  function repPL() {
    const r = range(ui.rep.period), d = plData(r);
    const nM = [3, 6, 12, 24].includes(+ui.rep.plMonths) ? +ui.rep.plMonths : 6;
    const months = lastMonths(nM);
    const mData = months.map((k) => {
      const [y, m] = k.split('-').map(Number);
      return plData([`${k}-01`, localISO(new Date(y, m, 0))]);
    });
    const row = (label, v, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="num ${v < 0 ? 'neg' : ''}">${v < 0 ? '(' + rupiah(-v) + ')' : rupiah(v)}</td></tr>`;
    $('#repBody').innerHTML = `
      <div class="kpis">
        ${kpi('Penjualan bersih', rupiah(d.net), `<span class="muted">${d.sales.length} pesanan</span>`)}
        ${kpi('Laba kotor', rupiah(d.gp), `<span class="muted">Margin ${pct(d.net ? d.gp / d.net : NaN)}</span>`)}
        ${kpi('Biaya operasional', rupiah(d.opex))}
        ${kpi('Laba bersih', `<span class="${d.np < 0 ? 'neg' : ''}">${rupiah(d.np)}</span>`, `<span class="muted">Margin bersih ${pct(d.net ? d.np / d.net : NaN)}</span>`)}
      </div>
      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><div><h3>Laporan Laba Rugi</h3><p>${rangeText(ui.rep.period)}</p></div></div>
          <table class="pl">
            <tr class="section"><td colspan="2">Pendapatan</td></tr>
            ${row('Penjualan kotor', d.gross, 'indent')}
            ${row('Diskon penjualan', -d.disc, 'indent')}
            ${row('Penjualan bersih', d.net, 'total')}
            ${row('Harga pokok penjualan (HPP)', -d.cogs, 'indent')}
            ${row('Laba kotor', d.gp, 'total')}
            <tr class="section"><td colspan="2">Biaya operasional</td></tr>
            ${Object.entries(d.opexList).sort((a, b) => b[1] - a[1]).map(([k, v]) => row(esc(k), -v, 'indent')).join('') || '<tr class="indent"><td>Tidak ada biaya</td><td class="num">-</td></tr>'}
            ${row('Total biaya operasional', -d.opex, 'total')}
            ${d.otherInc ? row('Pendapatan lain-lain', d.otherInc, 'indent') : ''}
            ${row('Laba bersih', d.np, 'grand')}
          </table>
          <p class="field-hint" style="margin-top:12px">Ongkir tidak dihitung sebagai pendapatan (titipan ke kurir). Pesanan Pending & Batal tidak dihitung.</p>
        </div>
        <div class="card">
          <div class="card-head"><div><h3>Penjualan bersih vs total biaya</h3><p>${nM} bulan terakhir (biaya = HPP + operasional)</p></div>
            <select class="select" data-filter="rep.plMonths" aria-label="Rentang bulan" style="width:auto">${[3, 6, 12, 24].map((n) => `<option value="${n}" ${n === nM ? 'selected' : ''}>${n} bulan terakhir</option>`).join('')}</select></div>
          <div id="plChart"></div>
          <div class="table-wrap" style="margin-top:12px"><table class="table">
            <thead><tr><th>Bulan</th><th class="num">Penjualan</th><th class="num">Laba kotor</th><th class="num">Laba bersih</th></tr></thead>
            <tbody>${months.map((k, i) => `<tr><td>${monthLabel(k, true)}</td><td class="num">${rupiah(mData[i].net)}</td><td class="num">${rupiah(mData[i].gp)}</td><td class="num ${mData[i].np < 0 ? 'neg' : ''}">${rupiah(mData[i].np)}</td></tr>`).join('')}</tbody>
          </table></div>
        </div>
      </div>`;
    barChart($('#plChart'), {
      title: 'Penjualan bersih dan total biaya per bulan',
      labels: months.map((k) => monthLabel(k)), fullLabels: months.map((k) => monthLabel(k, true)),
      series: [
        { name: 'Penjualan bersih', color: C1, values: mData.map((x) => x.net) },
        { name: 'Total biaya', color: C2, values: mData.map((x) => x.cogs + x.opex) }
      ], format: rupiah
    });
    repCSV = () => [
      ['Laporan Laba Rugi', rangeText(ui.rep.period)], [],
      ['Penjualan kotor', d.gross], ['Diskon', -d.disc], ['Penjualan bersih', d.net], ['HPP', -d.cogs], ['Laba kotor', d.gp],
      ...Object.entries(d.opexList).map(([k, v]) => ['Biaya: ' + k, -v]), ['Total biaya operasional', -d.opex],
      ['Pendapatan lain-lain', d.otherInc], ['Laba bersih', d.np]
    ];
  }

  function repCash() {
    const months = lastMonths(12);
    let bal = 0;
    const rows = months.map((k) => {
      const [y, m] = k.split('-').map(Number);
      const r = [`${k}-01`, localISO(new Date(y, m, 0))];
      const { paid, other, exp } = finData(r);
      const sales = paid.reduce((s, o) => s + o.total, 0);
      const oth = other.reduce((s, i) => s + i.amount, 0);
      const sc = stockCats();
      const stockBuy = exp.filter((e) => sc.has(e.category)).reduce((s, e) => s + e.amount, 0);
      const opex = exp.filter((e) => !sc.has(e.category)).reduce((s, e) => s + e.amount, 0);
      const net = sales + oth - stockBuy - opex; bal += net;
      return { k, sales, oth, stockBuy, opex, net, bal };
    });
    $('#repBody').innerHTML = `
      <div class="card">
        <div class="card-head"><div><h3>Uang masuk vs uang keluar</h3><p>12 bulan terakhir</p></div></div>
        <div id="cashChart"></div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Laporan Arus Kas</h3><p>Berdasarkan pesanan lunas & pengeluaran tercatat</p></div></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Bulan</th><th class="num">Penjualan lunas</th><th class="num">Pemasukan lain</th><th class="num">Beli stok/produksi</th><th class="num">Biaya operasional</th><th class="num">Arus kas bersih</th><th class="num">Kumulatif</th></tr></thead>
          <tbody>${rows.map((x) => `<tr><td>${monthLabel(x.k, true)}</td><td class="num">${rupiah(x.sales)}</td><td class="num">${rupiah(x.oth)}</td><td class="num">${rupiah(x.stockBuy)}</td><td class="num">${rupiah(x.opex)}</td><td class="num ${x.net < 0 ? 'neg' : 'pos'}">${rupiah(x.net)}</td><td class="num">${rupiah(x.bal)}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Total</td>${['sales', 'oth', 'stockBuy', 'opex', 'net'].map((k) => `<td class="num">${rupiah(rows.reduce((s, x) => s + x[k], 0))}</td>`).join('')}<td></td></tr></tfoot>
        </table></div>
      </div>`;
    barChart($('#cashChart'), {
      title: 'Uang masuk dan keluar per bulan',
      labels: months.map((k) => monthLabel(k)), fullLabels: months.map((k) => monthLabel(k, true)),
      series: [
        { name: 'Uang masuk', color: C1, values: rows.map((x) => x.sales + x.oth) },
        { name: 'Uang keluar', color: C2, values: rows.map((x) => x.stockBuy + x.opex) }
      ], format: rupiah, height: 240
    });
    repCSV = () => [['Bulan', 'Penjualan lunas', 'Pemasukan lain', 'Beli stok/produksi', 'Biaya operasional', 'Arus kas bersih', 'Kumulatif'],
      ...rows.map((x) => [monthLabel(x.k, true), x.sales, x.oth, x.stockBuy, x.opex, x.net, x.bal])];
  }

  function repSales() {
    const r = range(ui.rep.period);
    const sales = D().orders.filter((o) => isSale(o) && inRange(o.date, r));
    const agg = (keyFn) => {
      const m = {};
      sales.forEach((o) => o.items.forEach((it) => {
        const k = keyFn(it, o); m[k] = m[k] || { qty: 0, rev: 0, cost: 0, orders: new Set() };
        m[k].qty += it.qty; m[k].rev += it.qty * it.price; m[k].cost += it.qty * (it.cost || 0); m[k].orders.add(o.id);
      }));
      return Object.entries(m).sort((a, b) => b[1].rev - a[1].rev);
    };
    const byProduct = agg((it) => it.name);
    const byVariant = agg((it) => `${it.name} — ${it.color}`).sort((a, b) => b[1].qty - a[1].qty).slice(0, 10);
    const byCat = agg((it) => DB.product(it.productId)?.category || 'Lainnya');
    const byCh = agg((it, o) => o.channel);
    const totRev = byProduct.reduce((s, [, v]) => s + v.rev, 0) || 1;
    const totQty = byProduct.reduce((s, [, v]) => s + v.qty, 0);
    const aov = sales.length ? sales.reduce((s, o) => s + netSales(o), 0) / sales.length : 0;
    const customers = new Set(sales.map((o) => o.phone || o.customer)).size;
    const shareList = (list) => `<ul class="list">${list.map(([k, v]) => `
      <li style="display:block"><div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(k)}</span><span><strong class="num">${rupiah(v.rev)}</strong> <span class="muted">${pct(v.rev / totRev)}</span></span></div>
      <div class="bar-mini"><span style="width:${(v.rev / (list[0][1].rev || 1)) * 100}%"></span></div></li>`).join('') || '<li class="muted">Tidak ada data</li>'}</ul>`;

    $('#repBody').innerHTML = `
      <div class="kpis">
        ${kpi('Total pesanan', num(sales.length))}
        ${kpi('Produk terjual', num(totQty) + ' pcs')}
        ${kpi('Rata-rata per pesanan', rupiah(aov))}
        ${kpi('Pelanggan unik', num(customers))}
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Penjualan per produk</h3><p>${rangeText(ui.rep.period)}</p></div></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Produk</th><th class="num">Pesanan</th><th class="num">Qty</th><th class="num">Omzet</th><th class="num">HPP</th><th class="num">Laba kotor</th><th class="num">Margin</th><th class="num">Kontribusi</th></tr></thead>
          <tbody>${byProduct.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.orders.size}</td><td class="num">${v.qty}</td><td class="num">${rupiah(v.rev)}</td><td class="num">${rupiah(v.cost)}</td><td class="num">${rupiah(v.rev - v.cost)}</td><td class="num">${pct((v.rev - v.cost) / v.rev)}</td><td class="num">${pct(v.rev / totRev)}</td></tr>`).join('') || '<tr><td colspan="8" class="empty-row">Tidak ada penjualan pada periode ini.</td></tr>'}</tbody>
          ${byProduct.length ? `<tfoot><tr><td>Total</td><td></td><td class="num">${totQty}</td><td class="num">${rupiah(totRev)}</td><td class="num">${rupiah(byProduct.reduce((s, [, v]) => s + v.cost, 0))}</td><td class="num">${rupiah(byProduct.reduce((s, [, v]) => s + v.rev - v.cost, 0))}</td><td></td><td></td></tr></tfoot>` : ''}
        </table></div>
      </div>
      <div class="grid grid-3">
        <div class="card"><div class="card-head"><h3>Per channel</h3></div>${shareList(byCh)}</div>
        <div class="card"><div class="card-head"><h3>Per kategori</h3></div>${shareList(byCat)}</div>
        <div class="card"><div class="card-head"><h3>10 varian terlaris</h3></div>
          <ul class="list">${byVariant.map(([k, v], i) => `<li><span><span class="muted">${i + 1}.</span> ${esc(k)}</span><strong>${v.qty} pcs</strong></li>`).join('') || '<li class="muted">Tidak ada data</li>'}</ul></div>
      </div>`;
    repCSV = () => [['Produk', 'Pesanan', 'Qty', 'Omzet', 'HPP', 'Laba kotor', 'Margin %'],
      ...byProduct.map(([k, v]) => [k, v.orders.size, v.qty, v.rev, v.cost, v.rev - v.cost, ((v.rev - v.cost) / v.rev * 100).toFixed(1)]),
      [], ['Channel', 'Qty', 'Omzet'], ...byCh.map(([k, v]) => [k, v.qty, v.rev]),
      [], ['Kategori', 'Qty', 'Omzet'], ...byCat.map(([k, v]) => [k, v.qty, v.rev])];
  }

  function repStock() {
    const r = range(ui.rep.period);
    const days = Math.max(1, Math.round((Math.min(new Date(r[1]), new Date()) - new Date(r[0] === '2000-01-01' ? (D().stockMoves.at(-1)?.date || todayISO()) : r[0])) / 864e5) + 1);
    const moves = D().stockMoves.filter((m) => inRange(m.date, r));
    const rows = D().products.map((p) => {
      const mv = moves.filter((m) => m.productId === p.id);
      const sum = (t) => mv.filter((m) => m.type === t).reduce((s, m) => s + m.qty, 0);
      const stock = DB.totalStock(p);
      const sold = -sum('sale') - sum('return');
      const perDay = Math.max(0, sold) / days;
      return { p, stock, in: sum('in'), out: -sum('out'), sold, adj: sum('adjust'), value: stock * p.cost, retail: stock * p.price, cover: perDay ? Math.round(stock / perDay) : null };
    }).sort((a, b) => b.value - a.value);
    const lowVars = []; D().products.forEach((p) => p.colors.forEach((c) => { if (c.stock <= lowMin(p)) lowVars.push({ p, c }); }));
    lowVars.sort((a, b) => a.c.stock - b.c.stock);
    const totVal = rows.reduce((s, x) => s + x.value, 0);
    const dead = rows.filter((x) => x.stock > 0 && x.sold <= 0);

    $('#repBody').innerHTML = `
      <div class="kpis">
        ${kpi('Nilai persediaan (HPP)', rupiah(totVal), `<span class="muted">Nilai jual ${rupiah(rows.reduce((s, x) => s + x.retail, 0))}</span>`)}
        ${kpi('Stok masuk', num(rows.reduce((s, x) => s + x.in, 0)) + ' pcs', `<span class="muted">${rangeText(ui.rep.period)}</span>`)}
        ${kpi('Terjual (bersih retur)', num(rows.reduce((s, x) => s + x.sold, 0)) + ' pcs')}
        ${kpi('Varian perlu restock', num(lowVars.length), `<span class="muted">${dead.length} produk tidak terjual di periode ini</span>`)}
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Laporan persediaan per produk</h3><p>Mutasi pada ${rangeText(ui.rep.period)} · stok akhir = saat ini</p></div></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Produk</th><th class="num">Masuk</th><th class="num">Terjual</th><th class="num">Keluar lain</th><th class="num">Opname</th><th class="num">Stok akhir</th><th class="num">Nilai HPP</th><th class="num">Perkiraan habis</th></tr></thead>
          <tbody>${rows.map((x) => `<tr><td>${prodCell(x.p, null, x.p.category)}</td><td class="num">${x.in}</td><td class="num">${x.sold}</td><td class="num">${x.out}</td><td class="num">${x.adj > 0 ? '+' : ''}${x.adj}</td>
            <td class="num"><strong>${x.stock}</strong></td><td class="num">${rupiah(x.value)}</td>
            <td class="num">${x.cover === null ? '<span class="muted">-</span>' : x.cover <= 14 ? `<span class="badge low">${x.cover} hari</span>` : x.cover + ' hari'}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Total</td>${['in', 'sold', 'out', 'adj', 'stock'].map((k) => `<td class="num">${rows.reduce((s, x) => s + x[k], 0)}</td>`).join('')}<td class="num">${rupiah(totVal)}</td><td></td></tr></tfoot>
        </table></div>
        <p class="field-hint" style="margin-top:10px">Perkiraan habis = stok saat ini ÷ rata-rata terjual per hari pada periode terpilih.</p>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Daftar restock</h3><p>Varian dengan stok ≤ batas minimum</p></div><a class="link" href="#admin/inventori">Buka inventori →</a></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Produk</th><th>Warna</th><th class="num">Stok</th><th class="num">Min.</th><th>Status</th><th class="num">Saran restock</th></tr></thead>
          <tbody>${lowVars.map(({ p, c }) => `<tr><td>${esc(p.name)}</td><td><span class="dot" style="background:${esc(c.hex)}"></span>${esc(c.name)}</td><td class="num">${c.stock}</td><td class="num">${lowMin(p)}</td><td>${stockBadge(c.stock, lowMin(p))}</td><td class="num">${Math.max(lowMin(p) * 3 - c.stock, 0)} pcs</td></tr>`).join('') || '<tr><td colspan="6" class="empty-row">Semua stok aman</td></tr>'}</tbody>
        </table></div>
      </div>`;
    repCSV = () => [['Produk', 'Kategori', 'Masuk', 'Terjual', 'Keluar lain', 'Opname', 'Stok akhir', 'Nilai HPP', 'Nilai jual', 'Perkiraan habis (hari)'],
      ...rows.map((x) => [x.p.name, x.p.category, x.in, x.sold, x.out, x.adj, x.stock, x.value, x.retail, x.cover ?? '']),
      [], ['Restock', 'Warna', 'Stok', 'Min'], ...lowVars.map(({ p, c }) => [p.name, c.name, c.stock, lowMin(p)])];
  }

  /* =========================================================
     7. RESELLER
     ========================================================= */
  RENDER.reseller = function () {
    const f = ui.res, q = f.q.trim().toLowerCase();
    const all = D().resellers;
    const list = all.filter((r) => (!f.status || r.status === f.status) && (!q || [r.name, r.store, r.city, r.phone].join(' ').toLowerCase().includes(q)))
      .slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')); // terbaru di atas
    const salesBy = {};
    D().orders.filter((o) => isSale(o) && o.channel === 'Reseller').forEach((o) => { salesBy[o.customer] = (salesBy[o.customer] || 0) + o.total; });
    view.innerHTML = `
      <div class="kpis">
        ${kpi('Total mitra', num(all.length))}
        ${kpi('Aktif', num(all.filter((r) => r.status === 'Aktif').length))}
        ${kpi('Pendaftar baru', num(all.filter((r) => r.status === 'Baru').length), '<span class="badge low">Perlu follow-up</span>')}
        ${kpi('Private label', num(all.filter((r) => r.type === 'Private Label').length))}
      </div>
      <div class="card">
        <div class="toolbar" style="margin-bottom:14px">
          <input class="input search grow" placeholder="Cari nama, toko, kota…" data-filter="res.q" value="${esc(f.q)}" />
          <select class="select" data-filter="res.status"><option value="">Semua status</option>${['Baru', 'Aktif', 'Nonaktif'].map((s) => `<option ${f.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
          ${canReseller ? '<button class="btn btn-primary" data-action="newReseller">+ Tambah Mitra</button>' : ''}
        </div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Nama</th><th>Toko / brand</th><th>Kota</th><th>Program</th><th>Status</th><th>Bergabung</th><th class="num">Pembelian</th><th></th></tr></thead>
          <tbody>${list.map((r) => `<tr>
            <td><strong>${esc(r.name)}</strong><br><small class="muted">${esc(r.phone)}</small></td>
            <td>${esc(r.store || '-')}</td><td>${esc(r.city)}</td><td>${esc(r.type)}</td>
            <td><span class="badge ${r.status === 'Aktif' ? 'ok' : r.status === 'Baru' ? 'low' : ''}">${esc(r.status)}</span></td>
            <td class="nowrap">${fmtDate(r.date)}</td>
            <td class="num">${salesBy[r.name] ? rupiah(salesBy[r.name]) : '<span class="muted">-</span>'}</td>
            <td class="actions">
              <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://wa.me/${String(r.phone).replace(/\D/g, '').replace(/^0/, '62')}">WA</a>
              ${session.role === 'owner' && !PARTNER_STORE() && !r.account && r.type === 'Private Label' && !/non ?aktif/i.test(r.status || '') ? `<button class="btn btn-ghost btn-sm" data-action="partnerAccount" data-id="${r.id}" title="Aktifkan & buat akun jualan">Buat akun</button>` : ''}
              ${r.account ? `<small class="muted" title="Akun jualan mitra">👤 ${esc(r.account)}</small>` : ''}
              ${canReseller ? `<button class="btn btn-ghost btn-sm" data-action="editReseller" data-id="${r.id}">Edit</button>` : ''}
              ${canDelete ? `<button class="btn btn-danger btn-sm" data-action="deleteReseller" data-id="${r.id}">Hapus</button>` : ''}
            </td></tr>`).join('') || '<tr><td colspan="8" class="empty-row">Belum ada mitra.</td></tr>'}</tbody>
        </table></div>
        <p class="field-hint" style="margin-top:10px">Pembelian dihitung dari pesanan channel "Reseller" dengan nama pelanggan yang sama.</p>
      </div>`;
  };
  ACTIONS.newReseller = () => canReseller && resellerForm();
  ACTIONS.partnerAccount = ({ id }) => { const r = D().resellers.find((x) => x.id === id); if (r && session.role === 'owner' && !PARTNER_STORE() && r.type === 'Private Label') partnerAccountDialog(r, null); };
  ACTIONS.editReseller = ({ id }) => canReseller && resellerForm(D().resellers.find((r) => r.id === id));
  ACTIONS.deleteReseller = async ({ id }) => {
    if (!canDelete) return;
    if (!(await confirmDlg('Hapus data mitra ini?'))) return;
    const r = D().resellers.find((x) => x.id === id); if (r) logAct('reseller', `Menghapus mitra ${r.name} (${r.type})`);
    D().resellers = D().resellers.filter((r) => r.id !== id); save(); render();
  };
  function resellerForm(r) {
    const v = r || { name: '', phone: '', city: '', store: '', type: 'Reseller', status: 'Baru', date: todayISO(), note: '' };
    const dlg = openModal({
      title: r ? 'Edit Mitra' : 'Tambah Mitra',
      body: `<form class="form" id="resForm"><div class="form-grid">
        <label class="field">Nama<input class="input" name="name" required value="${esc(v.name)}" /></label>
        <label class="field">No. WhatsApp<input class="input" name="phone" required value="${esc(v.phone)}" /></label>
        <label class="field">Kota<input class="input" name="city" value="${esc(v.city)}" /></label>
        <label class="field">Toko / brand<input class="input" name="store" value="${esc(v.store)}" /></label>
        <label class="field">Program<select class="select" name="type">${['Reseller', 'Private Label'].map((s) => `<option ${v.type === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="field">Status<select class="select" name="status">${['Baru', 'Aktif', 'Nonaktif'].map((s) => `<option ${v.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="field">Tanggal bergabung<input class="input" type="date" name="date" value="${v.date}" /></label>
        <label class="field full">Catatan<input class="input" name="note" value="${esc(v.note || '')}" /></label>
      </div></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="saveRes">Simpan</button>`
    });
    $('#saveRes', dlg).onclick = () => {
      const form = $('#resForm', dlg); if (!form.reportValidity()) return;
      const d = Object.fromEntries(new FormData(form));
      if (r) { logAct('reseller', `Mengedit mitra ${d.name}${r.status !== d.status ? `: status ${r.status} → ${d.status}` : ''}`); Object.assign(D().resellers.find((x) => x.id === r.id), d); }
      else { logAct('reseller', `Menambah mitra ${d.name} (${d.type})`); D().resellers.unshift({ id: uid('r'), ...d }); }
      save(); toast('Data mitra tersimpan'); closeModal(); render();
    };
  }

  /* =========================================================
     8. PENGATURAN
     ========================================================= */
  RENDER.pengaturan = function () {
    const t = ui.set.tab, s = D().settings;
    const tabs = [['toko', 'Profil toko'], ['akun', 'Akun saya'], ...(isOwner ? [['users', 'Pengguna'], ['aktivitas', 'Riwayat aktivitas']] : [])];
    if (!tabs.some(([k]) => k === t)) { ui.set.tab = 'toko'; return RENDER.pengaturan(); }
    let body = '';
    if (t === 'toko') body = `
      <form class="set-form" id="storeForm">
        <section class="set-section">
          <div class="set-intro"><h3>WhatsApp admin</h3><p>Tujuan pesanan dari keranjang dan pendaftaran reseller / kemitraan. Nomor paling atas menjadi tujuan utama.</p></div>
          <div class="set-fields">
            <div class="wa-head"><span>Nama admin</span><span>Nomor WhatsApp</span><span></span></div>
            <div id="waList"></div>
            <button type="button" class="btn btn-ghost btn-sm" id="addWa">+ Tambah admin</button>
          </div>
        </section>
        <section class="set-section">
          <div class="set-intro"><h3>Identitas toko</h3><p>Nama dan teks yang tampil di halaman depan website.</p></div>
          <div class="set-fields form-grid">
            <label class="field">Nama toko<input class="input" name="storeName" value="${esc(s.storeName)}" required /></label>
            <label class="field">Sub judul<input class="input" name="subtitle" value="${esc(s.subtitle)}" /></label>
            <label class="field full">Tagline (judul besar)<input class="input" name="tagline" value="${esc(s.tagline)}" /></label>
            <label class="field full">Teks di bawah judul<textarea class="input" name="heroText" rows="2">${esc(s.heroText)}</textarea></label>
            <label class="field full">Pengumuman (bar paling atas)<input class="input" name="announcement" value="${esc(s.announcement)}" placeholder="Kosongkan bila tidak ada" /></label>
            <label class="field full">Tentang brand<textarea class="input" name="about" rows="3">${esc(s.about)}</textarea></label>
          </div>
        </section>
        <section class="set-section">
          <div class="set-intro"><h3>Teks & bagian website</h3><p>Klik nama bagian untuk membuka isiannya. Tulisan samar di dalam kotak = teks yang tampil sekarang; <b>biarkan kosong</b> kalau tidak mau diubah. Kalau ingin menyebut nama toko, tulis <b>{brand}</b> (otomatis ikut Nama toko).</p></div>
          <div class="set-fields form-grid">
            <p class="field full txt-group-lbl"><b>Minimal pembelian pertama mitra</b> <small class="muted">(dipakai di Syarat &amp; Ketentuan dan syarat order pertama)</small></p>
            <label class="field">Reseller (pcs)<input class="input" type="number" min="1" name="partnerMinReseller" value="${+s.partnerMinReseller || 3}" /></label>
            <label class="field">Non Label (pcs)<input class="input" type="number" min="1" name="partnerMinNonLabel" value="${+s.partnerMinNonLabel || 3}" /></label>
            <label class="field">Private Label (pcs)<input class="input" type="number" min="1" name="partnerMinPL" value="${+s.partnerMinPL || 3}" /></label>
            <div class="field full" style="display:flex;flex-wrap:wrap;gap:8px 22px">
              <label class="check"><input type="checkbox" name="showStandard" ${s.hideStandard ? '' : 'checked'} /> Tampilkan bagian Kualitas</label>
              <label class="check"><input type="checkbox" name="showPartner" ${s.hidePartner ? '' : 'checked'} /> Tampilkan Kemitraan (menu &amp; formulir daftar)</label>
              <label class="check"><input type="checkbox" name="showAbout" ${s.hideAbout ? '' : 'checked'} /> Tampilkan bagian Tentang</label>
              <label class="check"><input type="checkbox" name="showSoon" ${s.hideSoon ? '' : 'checked'} /> Tampilkan kartu Coming Soon</label>
            </div>
            ${(() => {
              const WHERE = {
                'Bagian Atas': ['Paling atas halaman, di sebelah foto besar (judul besar & tombol).', 'top'],
                'Bagian Katalog': ['Judul di atas daftar produk.', 'katalog'],
                'Menu Kemitraan': ['Tulisan kecil saat menu "Kemitraan" di bagian atas diklik.', 'top'],
                'Bagian Kualitas': ['3 kotak keunggulan produk, di bawah daftar produk.', 'standard'],
                'Bagian Kemitraan': ['Bagian ajakan jadi mitra + formulir "Daftar Sekarang".', 'reseller'],
                'Teks untuk S&K Mitra': ['Kotak syarat di bagian Kemitraan (di bawah kartu Reseller / Private Label).', 'reseller'],
                'Bagian Tentang': ['Judul cerita brand. Isi ceritanya diubah di "Tentang brand" di atas.', 'tentang'],
                'Footer': ['Bagian paling bawah halaman.', 'lacak']
              };
              const brandOf = (t) => t.replace(/\{brand\}/g, s.storeName || '').replace(/\{sub\}/g, s.subtitle || '').replace(/\{minReseller\}/g, +s.partnerMinReseller || 3).replace(/\{minNonLabel\}/g, +s.partnerMinNonLabel || 3).replace(/\{minPL\}/g, +s.partnerMinPL || 3);
              const shopUrl = ($('.side-store') && $('.side-store').getAttribute('href')) || './';
              return [...new Set((window.ALAWA_TEXTS || []).map((t) => t.g))].map((g) => {
                const list = (window.ALAWA_TEXTS || []).filter((t) => t.g === g), [where, anchor] = WHERE[g] || ['', ''];
                const changed = list.filter((t) => (s.texts || {})[t.k]).length;
                const openG = (() => { try { return JSON.parse(sessionStorage.getItem('alawa_txt_open') || '[]'); } catch (e) { return []; } })();
                return `<details class="field full txt-group" data-g="${esc(g)}" ${openG.includes(g) ? 'open' : ''}><summary><b>${esc(g)}${changed ? ` <span class="badge ok">${changed} diubah</span>` : ''}</b><small>${esc(where)}</small>
                  ${anchor ? `<a class="txt-see" href="${esc(shopUrl.split('#')[0])}#${anchor}" target="_blank" rel="noopener">Lihat di website ↗</a>` : ''}</summary>
                  <div class="form-grid">${list.map((t) => `<label class="field ${t.d.length > 45 ? 'full' : ''}">${esc(t.l)}${t.d.length > 45
                    ? `<textarea class="input" rows="${t.d.includes('\n') ? 9 : 2}" name="txt_${t.k}" data-def="${esc(brandOf(t.d))}">${esc((s.texts || {})[t.k] || brandOf(t.d))}</textarea>${t.d.includes('\n') ? '<small class="field-hint">Baris yang diawali tanda \"- \" tampil sebagai poin, baris lain sebagai paragraf biasa. {minReseller}, {minNonLabel}, {minPL} otomatis diganti angka minimal di bawah, {brand} jadi nama toko.</small>' : ''}`
                    : `<input class="input" name="txt_${t.k}" data-def="${esc(brandOf(t.d))}" value="${esc((s.texts || {})[t.k] || brandOf(t.d))}" />`}</label>`).join('')}</div></details>`;
              }).join('');
            })()}
          </div>
        </section>
        <section class="set-section">
          <div class="set-intro"><h3>Halaman login</h3><p>Tulisan di halaman <b>Masuk</b> dashboard (kotak cokelat sebelah kiri). <a href="./${DB.isTrial() && s.shareSlug ? '?toko=' + esc(s.shareSlug) : ''}#login" target="_blank" rel="noopener">Lihat ↗</a></p></div>
          <div class="set-fields form-grid">
            <label class="field">Nama besar<input class="input" name="loginTitle" value="${esc(s.loginTitle || 'ALAWA')}" /></label>
            <label class="field">Tulisan kecil di bawahnya<input class="input" name="loginSub" value="${esc(s.loginSub || 'Seller Studio')}" /></label>
            <label class="field full">Kalimat pembuka<textarea class="input" name="loginQuote" rows="2">${esc(s.loginQuote || 'Kelola katalog, stok, pesanan, dan keuangan butik hijab kamu dalam satu tempat.')}</textarea></label>
            <label class="field full">Daftar keunggulan (1 baris = 1 poin)<textarea class="input" name="loginPoints" rows="3">${esc(s.loginPoints || 'Dashboard penjualan real-time\nLaporan keuangan & laba rugi\nLaporan inventori per warna')}</textarea></label>
          </div>
        </section>
        <section class="set-section">
          <div class="set-intro"><h3>Kontak & sosial media</h3><p>Tampil di bagian bawah (footer) website. Kosongkan yang tidak dipakai.</p></div>
          <div class="set-fields form-grid">
            <label class="field">Kota<input class="input" name="city" value="${esc(s.city)}" /></label>
            <div class="field full">Sosial media &amp; marketplace
              <div id="socList" class="soc-list">${AlawaSocials.of(s).map(socRow).join('')}</div>
              <div class="soc-add"><button type="button" class="btn btn-ghost btn-sm" id="socAdd">+ Tambah sosial media</button>
                <div class="soc-menu" id="socMenu" hidden>${AlawaSocials.LIST.map((p) => `<button type="button" data-soc-pick="${p.k}">${p.icon}<span>${esc(p.name)}</span></button>`).join('')}</div></div>
              <span class="field-hint">Pilih sosial medianya, ikon muncul otomatis, lalu isi nama akun (tanpa @) atau link toko.</span>
            </div>
            <label class="field full">Jam operasional<input class="input" name="hours" value="${esc(s.hours)}" /></label>
          </div>
        </section>
        ${isOwner ? `<section class="set-section">
          <div class="set-intro"><h3>Pesanan online</h3><p>Keranjang website langsung masuk ke dashboard lewat Google Sheets. Cara pasang: <b>tools/PANDUAN-PESANAN-ONLINE.md</b>.</p>
            ${DB.isTrial() ? '<p><b>Toko ini memakai Google Sheet sendiri</b>, terpisah dari toko utama: buat Google Sheet baru + pasang skripnya, lalu isi link &amp; kuncinya di sini. Selama kosong, pesanan dari link katalog toko ini dikirim lewat WhatsApp.</p>' : ''}</div>
          <div class="set-fields form-grid">
            ${DB.cloud ? `<div class="field full drive-box" id="driveBox"><div class="drive-row"><span class="drive-ico"><svg viewBox="0 0 24 24"><path d="M8.6 3h6.8l6.1 10.6-3.4 5.9H5.9L2.5 13.6 8.6 3Z"/><path d="m8.6 3 6.4 10.6H2.5M15.4 3 9 13.6l-3.1 5.9M21.5 13.6H9"/></svg></span>
              <div class="drive-txt"><b>Google Drive untuk bukti bayar</b><span id="driveState">Memeriksa…</span></div>
              <div class="drive-btns" id="driveBtns"></div></div></div>` : ''}
            <label class="field full">Link Google Apps Script<input class="input" name="orderApi" value="${esc(DB.isTrial() && !s.orderApiOwn ? '' : s.orderApi || '')}" placeholder="https://script.google.com/macros/s/…/exec" /></label>
            <label class="field full">Kunci rahasia<input class="input" type="password" name="orderKey" value="${esc(s.orderKey || '')}" autocomplete="off" /><span class="field-hint">Sama dengan KUNCI di skrip Google. Kunci tidak ikut tampil di website.</span></label>
            ${sheetOn() ? `<div class="field full"><button type="button" class="btn btn-ghost btn-sm" data-action="syncOrders" style="justify-self:start">Ambil pesanan sekarang</button>${s.orderSyncAt ? `<span class="field-hint">Terakhir dicek: ${new Date(s.orderSyncAt).toLocaleString('id-ID')}</span>` : ''}</div>` : ''}
          </div>
        </section>` : ''}
        ${isOwner ? `<section class="set-section">
          <div class="set-intro"><h3>Metode pembayaran</h3><p>Pilihan bayar di keranjang website. Centang yang dipakai, isi nomor rekening / HP &amp; atas nama. Untuk QRIS, upload gambar QRIS-nya. Nomor yang kosong: pembeli diberi tahu admin akan mengirim detail lewat WhatsApp.</p></div>
          <div class="set-fields"><div id="payRows" class="pay-rows"></div></div>
        </section>` : ''}
        <section class="set-section">
          <div class="set-intro"><h3>Metode pengiriman</h3><p>Pilihan kurir yang tampil di checkout. Yang ongkirnya paling murah otomatis jadi <b>Rekomendasi</b>. Kosongkan semua bila ongkir mau dikonfirmasi admin lewat WhatsApp.</p></div>
          <div class="set-fields">
            <div id="shipRows" class="ship-rows"></div>
            <button type="button" class="btn btn-ghost btn-sm" id="addShip" style="justify-self:start">+ Tambah kurir</button>
            <label class="field" style="max-width:260px">Biaya asuransi (Rp)<input class="input" type="number" min="0" name="shipInsurance" value="${+s.shipInsurance || 0}" /><span class="field-hint">Pembeli bisa centang asuransi. Isi 0 bila tidak ada.</span></label>
          </div>
        </section>
        <section class="set-section">
          <div class="set-intro"><h3>Aturan toko</h3><p>Pengaturan untuk keranjang belanja dan peringatan stok.</p></div>
          <div class="set-fields form-grid">
            <label class="field">Titik lokasi toko (untuk GoSend)<input class="input" name="storePin" value="${esc(s.storePin || '')}" placeholder="Tempel link Google Maps toko, atau -6.9175,107.6191" /><span class="field-hint">Buka Google Maps → tekan lama di lokasi toko → salin koordinat / link, lalu tempel di sini.</span></label>
            <label class="field">Jarak maksimal GoSend (km)<input class="input" type="number" min="1" name="gosendMaxKm" value="${+s.gosendMaxKm || 10}" /><span class="field-hint">Di luar jarak ini, pilihan GoSend disembunyikan dari pembeli.</span></label>
            <label class="field">Gratis ongkir minimal (pcs)<input class="input" type="number" min="0" name="freeShipMin" value="${s.freeShipMin}" /><span class="field-hint">Isi 0 bila tidak ada promo gratis ongkir.</span></label>
            <label class="field">Batas stok menipis (pcs)<input class="input" type="number" min="0" name="lowStockDefault" value="${s.lowStockDefault}" /><span class="field-hint">Untuk produk baru. Bisa diubah per produk.</span></label>
          </div>
        </section>
        <div class="set-actions"><button class="btn btn-primary" type="submit">Simpan perubahan</button></div>
      </form>
`;
    if (t === 'akun') body = `
      <form class="form" id="passForm" style="max-width:420px">
        <p class="muted" style="margin:0">Masuk sebagai <b>${esc(session.username)}</b> (${ROLE_LABEL[ROLE]})</p>
        <label class="field">Password lama<input class="input" type="password" name="old" required autocomplete="current-password" /></label>
        <label class="field">Password baru (min. 8 karakter)<input class="input" type="password" name="new1" minlength="8" required autocomplete="new-password" /></label>
        <label class="field">Ulangi password baru<input class="input" type="password" name="new2" minlength="8" required autocomplete="new-password" /></label>
        <div><button class="btn btn-primary">Ganti password</button></div>
      </form>
      ${isOwner && !DB.isTrial() ? `<div class="restore-box">
        <h3>Pulihkan dari file backup</h3>
        <p class="muted">Pakai bila pindah laptop / browser. Pilih file <b>alawa-backup-….json</b> dari folder Download. Semua data toko di browser ini akan diganti.</p>
        <label class="btn btn-ghost btn-sm">Pilih file backup<input type="file" id="restoreFile" accept="application/json,.json" hidden /></label>
      </div>` : ''}`;
    if (t === 'users') body = `
      <h4 class="users-sec" style="margin-top:0">Akun saya &amp; tim <small class="muted">(${D().users.length + extStores().filter((st) => !st.partner).reduce((n, st) => n + st.userList.length, 0)})</small></h4>
      <div class="toolbar" style="margin-bottom:12px"><span class="muted">Owner: akses penuh &amp; satu-satunya yang bisa menghapus · Admin: produk, harga, foto, pesanan, keuangan &amp; reseller (tanpa hapus) · Staff Gudang: stok, opname &amp; proses kirim pesanan (produk hanya bisa dilihat)</span><span class="grow"></span><button class="btn btn-primary" data-action="newUser">+ Tambah pengguna</button></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Nama</th><th>Username</th><th>Peran</th><th></th></tr></thead>
        <tbody>${D().users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td><span class="badge plain brand">${ROLE_LABEL[u.role]}</span></td>
          <td class="actions"><button class="btn btn-ghost btn-sm" data-action="editUser" data-id="${u.id}">Edit</button><button class="btn btn-ghost btn-sm" data-action="resetUser" data-id="${u.id}">Reset password</button>
          ${u.id !== session.userId ? `<button class="btn btn-danger btn-sm" data-action="deleteUser" data-id="${u.id}">Hapus</button>` : ''}</td></tr>`).join('')}
        ${extStores().filter((st) => !st.partner).map((st) => st.userList.map((u) => `<tr class="ext-user"><td>${esc(u.name)}<br><small class="muted">Toko owner ${esc(ownerNames(st.userList))} · ${st.products} produk · ${st.orders} pesanan</small></td><td>${esc(u.username)}</td>
          <td><span class="badge plain brand">${ROLE_LABEL[u.role]}</span> ${st.partner ? '<span class="badge ok">Akun mitra</span>' : '<span class="badge plain">Toko terpisah</span>'}</td>
          <td class="actions"><button class="btn btn-ghost btn-sm" data-action="editExtUser" data-store="${esc(st.key)}" data-id="${esc(u.id)}">Edit</button><button class="btn btn-ghost btn-sm" data-action="resetExtUser" data-store="${esc(st.key)}" data-id="${esc(u.id)}">Reset password</button>
          <button class="btn btn-danger btn-sm" data-action="deleteExtUser" data-store="${esc(st.key)}" data-id="${esc(u.id)}">Hapus</button></td></tr>`).join('')).join('')}</tbody>
      </table></div>
      ${isOwner && !DB.isTrial() ? (() => `<h4 class="users-sec">Akun mitra <small class="muted">(${extStores().filter((st) => st.partner).length})</small></h4>
      <p class="muted" style="margin:0 0 10px;font-size:.88rem">Mitra yang sudah order pertama & diaktifkan. Setiap mitra punya 1 akun owner untuk tokonya sendiri.</p>
      ${extStores().some((st) => st.partner) ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Nama</th><th>Username</th><th>Peran</th><th></th></tr></thead>
        <tbody>        ${extStores().filter((st) => st.partner).map((st) => st.userList.map((u) => `<tr class="ext-user"><td>${esc(u.name)}<br><small class="muted">Mitra · ${st.products} produk · ${st.orders} pesanan</small></td><td>${esc(u.username)}</td>
          <td><span class="badge plain brand">${ROLE_LABEL[u.role]}</span> ${st.partner ? '<span class="badge ok">Akun mitra</span>' : '<span class="badge plain">Toko terpisah</span>'}</td>
          <td class="actions"><button class="btn btn-ghost btn-sm" data-action="editExtUser" data-store="${esc(st.key)}" data-id="${esc(u.id)}">Edit</button><button class="btn btn-ghost btn-sm" data-action="resetExtUser" data-store="${esc(st.key)}" data-id="${esc(u.id)}">Reset password</button>
          <button class="btn btn-danger btn-sm" data-action="deleteExtUser" data-store="${esc(st.key)}" data-id="${esc(u.id)}">Hapus</button></td></tr>`).join('')).join('')}</tbody></table></div>` : '<p class="muted" style="font-size:.88rem">Belum ada akun mitra. Akun dibuat saat kamu mengaktifkan mitra di Pesanan / menu Reseller.</p>'}`)() : ''}
      ${extStores().filter((st) => !st.partner).length ? `<p class="field-hint" style="margin-top:10px">Akun bertanda <b>Toko terpisah</b> dibuat dengan peran "Owner (toko baru, data kosong)". Data tokonya terpisah dari toko ini — buka dengan keluar lalu masuk memakai username-nya.</p>` : ''}`;
    if (t === 'aktivitas') {
      const a = D().activity || [], fa = ui.set.act = ui.set.act || { user: '', type: '', period: { key: 'this-month' } };
      const r = range(fa.period);
      const people = [...new Set(a.map((x) => x.by))];
      const list = a.filter((x) => inRange(localISO(new Date(x.at)), r) && (!fa.user || x.by === fa.user) && (!fa.type || x.type === fa.type));
      const when = (t) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      body = `
        <div class="toolbar" style="margin-bottom:12px">
          <select class="select" data-filter="set.act.user"><option value="">Semua pengguna</option>${people.map((n) => `<option ${fa.user === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
          <select class="select" data-filter="set.act.type"><option value="">Semua jenis</option>${Object.entries(ACT_TYPES).map(([k, l]) => `<option value="${k}" ${fa.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${periodControls(fa.period, 'set.act.period')}
        </div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Waktu</th><th>Pengguna</th><th>Jenis</th><th>Aktivitas</th></tr></thead>
          <tbody>${list.slice(0, 400).map((x) => `<tr><td class="nowrap">${when(x.at)}</td><td class="nowrap">${esc(x.by)}<br><small class="muted">${ROLE_LABEL[x.role] || ''}</small></td>
            <td><span class="badge plain">${ACT_TYPES[x.type] || esc(x.type)}</span></td><td>${esc(x.text)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty-row">Belum ada aktivitas pada filter ini.</td></tr>'}</tbody>
        </table></div>
        <p class="field-hint" style="margin-top:10px">Mencatat siapa yang membuat / mengubah / menghapus pesanan, produk (harga, foto, warna), stok, keuangan &amp; reseller. Hanya Owner yang bisa melihat halaman ini.</p>`;
    }
    view.innerHTML = `
      <div class="card">
        <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${t === k ? 'active' : ''}" data-action="setTab" data-tab="${k}">${l}</button>`).join('')}</div>
        <div style="padding-top:18px">${body}</div>
      </div>`;
    bindSettings(t);
  };
  ACTIONS.setTab = ({ tab }) => { ui.set.tab = tab; render(); };

  function bindSettings(t) {
    const s = D().settings;
    if (t === 'toko') {
      const wa = JSON.parse(JSON.stringify(s.whatsapp || []));
      const draw = () => {
        $('#waList').innerHTML = wa.map((w, i) => `<div class="wa-row" data-wa="${i}">
          <input class="input" data-k="name" value="${esc(w.name)}" placeholder="mis. Admin ALAWA" />
          <input class="input" data-k="number" value="${esc(w.number)}" placeholder="0817xxxxxxxx" inputmode="tel" />
          <button type="button" class="btn btn-ghost btn-sm" data-delwa="${i}" title="Hapus">×</button></div>`).join('') ||
          '<p class="field-hint">Belum ada nomor. Tambahkan minimal satu.</p>';
      };
      draw();
      $('#waList').addEventListener('input', (e) => { const r = e.target.closest('[data-wa]'); wa[+r.dataset.wa][e.target.dataset.k] = e.target.value; });
      $('#waList').addEventListener('click', (e) => { const d = e.target.closest('[data-delwa]'); if (d) { wa.splice(+d.dataset.delwa, 1); draw(); } });
      $('#addWa').onclick = () => { wa.push({ name: '', number: '' }); draw(); };
      const pay = Alawa.payMethods(s);
      const drawPay = () => {
        const box = $('#payRows'); if (!box) return;
        box.innerHTML = pay.map((m, i) => `<div class="pay-row ${m.on ? '' : 'off'}" data-pay="${i}">
          <label class="pay-on"><input type="checkbox" data-k="on" ${m.on ? 'checked' : ''} /> <b>${esc(m.name)}</b><small>${esc(m.info)}</small></label>
          <input class="input" data-k="number" value="${esc(m.number || '')}" placeholder="${m.kind === 'bank' ? 'No. rekening' : m.kind === 'qris' ? 'NMID / no. DANA (opsional)' : 'No. HP ' + m.name}" />
          <input class="input" data-k="holder" value="${esc(m.holder || '')}" placeholder="Atas nama" />
          ${m.kind === 'qris' ? `<div class="pay-qris">${m.qris ? `<img src="${m.qris}" alt="QRIS" /><button type="button" class="btn btn-ghost btn-sm" data-delqris="${i}">Hapus</button>` : ''}
            <label class="btn btn-ghost btn-sm">${m.qris ? 'Ganti' : 'Upload'} gambar QRIS<input type="file" accept="image/*" data-qris="${i}" hidden /></label></div>` : ''}
        </div>`).join('');
      };
      drawPay();
      const ship = (s.shipping || []).map((x) => ({ name: x.name || '', service: x.service || '', eta: x.eta || '', price: x.price || 0 }));
      const drawShip = () => {
        const box = $('#shipRows'); if (!box) return;
        box.innerHTML = ship.map((x, i) => `<div class="ship-row" data-ship="${i}">
          <input class="input" data-k="name" value="${esc(x.name)}" placeholder="Kurir (mis. Lion Parcel)" />
          <input class="input" data-k="service" value="${esc(x.service)}" placeholder="Layanan (mis. Reg Pack)" />
          <input class="input" data-k="eta" value="${esc(x.eta)}" placeholder="Estimasi (mis. 2 - 3 hari)" />
          <input class="input" data-k="price" type="number" min="0" value="${x.price || ''}" placeholder="Ongkir (Rp)" />
          <button type="button" class="btn btn-ghost btn-sm" data-delship="${i}" aria-label="Hapus kurir">×</button></div>`).join('') || '<p class="muted" style="margin:0">Belum ada kurir — ongkir dikonfirmasi admin.</p>';
      };
      drawShip();
      if ($('#shipRows')) {
        $('#shipRows').addEventListener('input', (e) => { const r = e.target.closest('[data-ship]'); if (r && e.target.dataset.k) ship[+r.dataset.ship][e.target.dataset.k] = e.target.value; });
        $('#shipRows').addEventListener('click', (e) => { const d = e.target.closest('[data-delship]'); if (d) { ship.splice(+d.dataset.delship, 1); drawShip(); } });
        $('#addShip').onclick = () => { ship.push({ name: '', service: '', eta: '', price: '' }); drawShip(); $('#shipRows .ship-row:last-child input').focus(); };
      }
      driveRefresh();
      if ($('#payRows')) {
        $('#payRows').addEventListener('input', (e) => {
          const r = e.target.closest('[data-pay]'); if (!r || !e.target.dataset.k) return;
          const m = pay[+r.dataset.pay];
          if (e.target.dataset.k === 'on') { m.on = e.target.checked; r.classList.toggle('off', !m.on); if (m.on) r.querySelector('[data-k=number]').focus(); } else m[e.target.dataset.k] = e.target.value;
        });
        $('#payRows').addEventListener('change', async (e) => {
          const inp = e.target.closest('[data-qris]'); if (!inp || !inp.files[0]) return;
          try { pay[+inp.dataset.qris].qris = await readImage(inp.files[0], 900, 0.92); drawPay(); toast('Gambar QRIS siap — klik Simpan perubahan'); }
          catch { toast('Gagal membaca gambar', 'error'); }
        });
        $('#payRows').addEventListener('click', (e) => { const d = e.target.closest('[data-delqris]'); if (d) { pay[+d.dataset.delqris].qris = ''; drawPay(); } });
      }
      if (!isOwner) {
        // admin: profil toko hanya bisa dilihat
        const f = $('#storeForm');
        $$('input, textarea, select, button', f).forEach((el) => { el.disabled = true; });
        $$('#addWa, [data-delwa], .set-actions', f).forEach((el) => el.remove());
        f.insertAdjacentHTML('afterbegin', '<p class="alert" style="margin:0 0 6px">🔒 Profil toko hanya bisa diubah oleh <b>Owner</b>.</p>');
        f.onsubmit = (e) => e.preventDefault();
      }
      // ingat bagian teks yang sedang dibuka (tetap terbuka saat kembali ke Pengaturan)
      $$('details.txt-group').forEach((d) => d.addEventListener('toggle', () => {
        try { sessionStorage.setItem('alawa_txt_open', JSON.stringify($$('details.txt-group[open]').map((x) => x.dataset.g))); } catch (e) {}
      }));
      if (isOwner) $('#storeForm').onsubmit = (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        ['instagram', 'tiktok'].forEach((k) => { if (k in d) d[k] = d[k].trim().replace(/^@/, ''); }); ['shopee', 'tokopedia'].forEach((k) => { if (k in d) d[k] = d[k].trim(); });
        if ($('#socList', e.target)) {
          d.socials = $$('#socList .soc-row', e.target).map((r) => { const k = $('[data-soc-k]', r).value; return { k, v: AlawaSocials.clean(AlawaSocials.BY[k], $('[data-soc-v]', r).value) }; }).filter((x) => x.v);
          const bad = d.socials.find((x) => AlawaSocials.BY[x.k].kind === 'url' && !/^https?:\/\//i.test(x.v));
          if (bad) return toast(`Isi link lengkap untuk ${AlawaSocials.BY[bad.k].name}, diawali https://`);
          // kolom lama diisi dari daftar baru (cadangan untuk tampilan lama)
          ['instagram', 'tiktok', 'shopee', 'tokopedia'].forEach((k) => { d[k] = (d.socials.find((x) => x.k === k) || {}).v || ''; });
        }
        if ('txt_' + ((window.ALAWA_TEXTS || [])[0] || {}).k in d) {
          // teks sama dengan bawaan -> tidak disimpan (tetap ikut nama toko / angka minimal bila berubah)
          const tx = {}; Object.keys(d).filter((k) => k.startsWith('txt_')).forEach((k) => { const v = d[k].trim(), el = e.target.elements[k], def = el ? String(el.dataset.def || '').trim() : '';
            if (v && v.replace(/\s+/g, ' ') !== def.replace(/\s+/g, ' ')) tx[k.slice(4)] = v; delete d[k]; });
          s.texts = tx; s.hideStandard = !d.showStandard; s.hidePartner = !d.showPartner; s.hideAbout = !d.showAbout;
          s.hideSoon = !d.showSoon; delete d.showSoon;
          delete d.showStandard; delete d.showPartner; delete d.showAbout;
        }
        ['partnerMinReseller', 'partnerMinNonLabel', 'partnerMinPL'].forEach((k) => { if (k in d) d[k] = Math.max(1, +d[k] || 0) || undefined; });
        if ('storePin' in d) { const v = d.storePin.trim(), m = v.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{2,3}\.\d{3,})/); if (v && !m) return toast('Titik lokasi toko tidak dikenali. Tempel link Google Maps atau koordinat seperti -6.9175,107.6191'); d.storePin = m ? `${(+m[1]).toFixed(6)},${(+m[2]).toFixed(6)}` : ''; }
        if ('gosendMaxKm' in d) d.gosendMaxKm = +d.gosendMaxKm || 10;
        Object.assign(s, d, { freeShipMin: +d.freeShipMin || 0, lowStockDefault: +d.lowStockDefault || 0 });
        showMe();
        if ('orderApi' in d) {
          s.orderApi = d.orderApi.trim(); s.orderKey = d.orderKey.trim();
          if (DB.isTrial()) { if (s.orderApi) s.orderApiOwn = true; else delete s.orderApiOwn; }
        }
        s.whatsapp = wa.filter((w) => w.number).map((w) => ({ name: w.name || 'Admin', number: w.number.replace(/\D/g, '').replace(/^0/, '62') }));
        s.payments = pay.map((m) => ({ key: m.key, on: !!m.on, number: (m.number || '').trim(), holder: (m.holder || '').trim(), ...(m.kind === 'qris' ? { qris: m.qris || '' } : {}) }));
        s.shipping = ship.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim(), service: x.service.trim(), eta: x.eta.trim(), price: +x.price || 0 })); s.shipInsurance = +d.shipInsurance || 0;
        logAct('settings', 'Mengubah profil toko'); save(); toast('Profil toko tersimpan'); render();
      };
    }
    if (t === 'akun') {
      $('#passForm').onsubmit = async (e) => {
        e.preventDefault(); const f = e.target;
        if (f.new1.value !== f.new2.value) return toast('Password baru tidak sama', 'error');
        try { await DB.changeMyPassword(f.old.value, f.new1.value); } catch (err) { return toast(err.message, 'error'); }
        f.reset(); toast('Password berhasil diganti');
      };
      const rf = $('#restoreFile');
      if (rf) rf.onchange = async () => {
        const file = rf.files[0]; rf.value = '';
        if (!file) return;
        try {
          const data = JSON.parse(await file.text());
          if (!data.products || !data.orders || !data.users) throw new Error('format tidak dikenali');
          if (!(await confirmDlg(`Ganti semua data toko dengan isi file <b>${esc(file.name)}</b>?<br>(${data.products.length} produk, ${data.orders.length} pesanan)`, 'Pulihkan'))) return;
          if (DB.cloud) { const users = D().users; delete data.users; Object.assign(D(), data, { users }); } else DB.data = data;
          save(); await DB.flush();
          toast('Data berhasil dipulihkan. Silakan masuk lagi.');
          setTimeout(() => { DB.logout(); location.hash = 'login'; location.reload(); }, 1200);
        } catch (err) { toast('File backup tidak valid: ' + err.message, 'error'); }
      };
    }
  }

  const statusPath = (g) => (g.path || 'data/catalog.json').replace(/[^/]*$/, 'status.json');
  async function publishGithub(g) {
    await putFile(g, g.path || 'data/catalog.json', JSON.stringify(DB.publicCatalog(), null, 2));
    await putFile(g, statusPath(g), JSON.stringify(await DB.publicStatus()));
  }
  async function putFile(g, path, json, attempt = 1) {
    const api = `https://api.github.com/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
    const headers = { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json' };
    let sha;
    // no-store: GitHub mengirim cache 60 detik -> sha lama -> 409 conflict
    const cur = await fetch(`${api}?ref=${encodeURIComponent(g.branch)}&t=${Date.now()}`, { headers, cache: 'no-store' });
    if (cur.ok) sha = (await cur.json()).sha;
    else if (cur.status !== 404) throw new Error(`GitHub ${cur.status}: ${(await cur.json().catch(() => ({}))).message || ''}`);
    const bytes = new TextEncoder().encode(json);
    let bin = ''; bytes.forEach((b) => (bin += String.fromCharCode(b)));
    const res = await fetch(api, {
      method: 'PUT', headers, cache: 'no-store',
      body: JSON.stringify({ message: `Update ${path} ${new Date().toISOString()}`, content: btoa(bin), branch: g.branch, ...(sha ? { sha } : {}) })
    });
    if ((res.status === 409 || res.status === 422) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      return putFile(g, path, json, attempt + 1);
    }
    if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.json().catch(() => ({}))).message || ''}`);
  }

  /* ---------- Bagikan katalog (tiap owner punya link sendiri) ---------- */
  const shareUrl = () => location.origin + location.pathname + (DB.isTrial() ? `?toko=${DB.shareSlug()}` : '');
  ACTIONS.shareCatalog = () => {
    if (!isOwner) return;
    const s = D().settings, online = !DB.isTrial() || s.shareOn, url = shareUrl();
    const msg = `Assalamu'alaikum, ini katalog ${s.storeName || 'kami'} 🌸\nSilakan pilih produknya di sini:\n${url}`;
    openModal({
      title: 'Bagikan Katalog',
      body: online ? `
        <p class="muted" style="margin-top:0">Kirim link ini ke pembeli atau reseller. Mereka hanya melihat katalog, tanpa harga modal & supplier.</p>
        <label class="field">Link katalog<input class="input mono" id="shareLink" readonly value="${esc(url)}" /></label>
        <div class="share-actions">
          <button class="btn btn-primary" id="shareCopy">Salin link</button>
          <a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">Kirim via WhatsApp</a>
          <a class="btn btn-ghost" target="_blank" rel="noopener" href="${esc(url)}">Buka katalog</a>
        </div>
        ${DB.isTrial() ? '<p class="muted" style="font-size:.85rem">Setiap perubahan produk otomatis ikut ter-update di link ini. <button class="link" id="shareStop">Hentikan berbagi</button></p>' : ''}`
      : `<p style="margin-top:0">Katalog toko ini belum online. Tekan <b>Aktifkan</b> untuk mengunggah produk yang "Tampil di website" supaya bisa dibuka pembeli lewat link khusus toko ini.</p>
        <p class="muted" style="font-size:.85rem">Yang diunggah hanya nama, foto, harga jual/reseller, warna & stok. Harga modal, supplier, pesanan & keuangan tetap di perangkat ini.</p>`,
      foot: online ? '<button class="btn btn-ghost" data-close>Tutup</button>' : '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="shareOn">Aktifkan</button>',
      onMount: (dlg) => {
        const copy = $('#shareCopy', dlg);
        if (copy) copy.onclick = async () => {
          try { await navigator.clipboard.writeText(url); }
          catch (e) { const t = document.createElement('textarea'); t.value = url; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
          toast('Link katalog disalin');
        };
        const on = $('#shareOn', dlg);
        if (on) on.onclick = async () => {
          const g = ghConf();
          if (!g.token) return toast('Website belum terhubung. Login ke akun toko utama lalu hubungkan website di Dashboard dulu.', 'error');
          on.disabled = true; on.textContent = 'Mengunggah...';
          try {
            s.shareOn = true; await publishGithub(g); DB.save();
            logAct('settings', 'Mengaktifkan link katalog toko'); toast('Katalog online. Link siap dibagikan (butuh ±1 menit sampai bisa dibuka).');
            closeModal(); ACTIONS.shareCatalog();
          } catch (err) { delete s.shareOn; DB.save(); on.disabled = false; on.textContent = 'Aktifkan'; toast('Gagal mengunggah: ' + err.message, 'error'); }
        };
        const stop = $('#shareStop', dlg);
        if (stop) stop.onclick = async () => {
          if (!(await confirmDlg('Link katalog toko ini akan dikosongkan dan tidak menampilkan produk lagi. Lanjutkan?', 'Hentikan'))) return;
          const g = ghConf(); delete s.shareOn; DB.save();
          try { if (g.token) await putFile(g, g.path, JSON.stringify({ ...DB.publicCatalog(), products: [] }, null, 2)); toast('Berbagi katalog dihentikan'); }
          catch (err) { toast('Link belum dikosongkan: ' + err.message, 'error'); }
          logAct('settings', 'Menghentikan link katalog toko');
        };
      }
    });
  };
  async function deleteFile(g, path) {
    const api = `https://api.github.com/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
    const headers = { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json' };
    const cur = await fetch(`${api}?ref=${encodeURIComponent(g.branch)}&t=${Date.now()}`, { headers, cache: 'no-store' });
    if (cur.status === 404) return;
    if (!cur.ok) throw new Error(`GitHub ${cur.status}`);
    const res = await fetch(api, { method: 'DELETE', headers, body: JSON.stringify({ message: `Hapus ${path}`, sha: (await cur.json()).sha, branch: g.branch }) });
    if (!res.ok && res.status !== 404) throw new Error(`GitHub ${res.status}`);
  }
  /* Kode link lama (dibuat dari nama owner) -> diganti kode acak; katalog dipindah ke alamat baru */
  if (isOwner && DB.isTrial() && /-/.test(D().settings.shareSlug || '')) {
    const oldSlug = D().settings.shareSlug;
    delete D().settings.shareSlug; DB.shareSlug(); DB.save();
    $('.side-store').href = `./?toko=${DB.shareSlug()}`;
    if (D().settings.shareOn) setTimeout(async () => {
      const g = ghConf(); if (!g.token) return;
      try {
        await publishGithub(g);
        for (const f of ['catalog.json', 'status.json']) await deleteFile(g, `data/toko/${oldSlug}/${f}`);
        toast('Link katalog diganti dengan kode baru tanpa nama. Bagikan ulang link dari tombol Bagikan Katalog.');
      } catch (err) { toast('Link katalog lama belum terhapus: ' + err.message, 'error'); }
    }, 1500);
  }
  ACTIONS.downloadCatalog = () => download('catalog.json', JSON.stringify(DB.publicCatalog(), null, 2));
  ACTIONS.downloadStatus = async () => download('status.json', JSON.stringify(await DB.publicStatus()));
  ACTIONS.moveToTrial = async () => {
    if (!(await confirmDlg(`Akun <b>${esc(session.username)}</b> dan semua datanya akan menjadi <b>akun coba</b>.<br><br>Setelah ini kamu diminta membuat <b>akun owner baru</b> untuk toko asli yang masih kosong. Lanjutkan?`, 'Lanjutkan'))) return;
    ACTIONS.backup();
    DB.moveToTrial();
    DB.logout(); location.hash = 'login'; location.reload();
  };
  ACTIONS.clearData = async () => {
    const n = D().products.length, o = D().orders.length;
    if (!(await confirmDlg(`Hapus <b>${n} produk</b>, <b>${o} pesanan</b>, serta semua data keuangan, stok & reseller?<br><br>File backup akan diunduh dulu. Akun, profil toko & kategori tetap ada.`, 'Kosongkan'))) return;
    ACTIONS.backup();
    DB.clearData(); save(); updateBadges();
    toast('Data sudah kosong. Silakan tambahkan produk kamu.');
    location.hash = 'admin/produk';
  };
  ACTIONS.backup = () => download(`alawa-backup-${todayISO()}.json`, JSON.stringify(D()));
  /* Backup otomatis seminggu sekali (owner) -> file masuk folder Download */
  const BK = 'alawa_last_backup_v1';
  if (isOwner && !DB.isTrial()) {
    const last = +localStorage.getItem(BK);
    if (!last) localStorage.setItem(BK, Date.now());
    else if (Date.now() - last > 7 * 864e5) setTimeout(() => {
      ACTIONS.backup(); localStorage.setItem(BK, Date.now());
      toast('Backup mingguan otomatis tersimpan di folder Download');
    }, 1500);
  }
  ACTIONS.resetDemo = async () => {
    if (!(await confirmDlg('Semua data akan dihapus dan diganti data demo. Lanjutkan?', 'Reset'))) return;
    await DB.reset(); DB.logout(); location.hash = 'login'; location.reload();
  };
  ACTIONS.renameCat = ({ i }) => {
    const old = D().categories[i];
    const dlg = openModal({
      title: 'Ubah Kategori',
      body: `<form class="form" id="rnForm"><label class="field">Nama kategori<input class="input" name="v" required value="${esc(old)}" /></label></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="rnOk">Simpan</button>`
    });
    $('#rnOk', dlg).onclick = () => {
      const v = $('#rnForm', dlg).v.value.trim(); if (!v) return;
      D().categories[i] = v; sortCats(); D().products.forEach((p) => { if (p.category === old) p.category = v; });
      save(); closeModal(); render();
    };
  };
  ACTIONS.deleteCat = async ({ i }) => {
    const c = D().categories[i];
    if (D().products.some((p) => p.category === c)) return toast('Kategori masih dipakai produk. Pindahkan produknya dulu.', 'error');
    if (!canDelete) return;
    if (!(await confirmDlg(`Hapus kategori <b>${esc(c)}</b>?`))) return;
    logAct('settings', `Menghapus kategori ${c}`);
    D().categories.splice(i, 1); save(); render();
  };
  ACTIONS.deleteExpCat = async ({ i }) => {
    const c = D().expenseCategories[i];
    if (!canDelete) return;
    if (!(await confirmDlg(`Hapus kategori biaya <b>${esc(c.name)}</b>? Catatan lama tetap tersimpan.`))) return;
    logAct('settings', `Menghapus kategori biaya ${c.name}`);
    D().expenseCategories.splice(i, 1); save(); render();
  };
  /* Pilihan toko (owner) untuk akun admin / staff gudang — hanya owner toko utama, mode database */
  const canMove = () => isOwner && !DB.isTrial() && DB.cloud && extStores().length > 0;
  const ownerNames = (list) => list.filter((x) => x.role === 'owner').map((x) => x.name).join(', ') || '-';
  // Toko utama (mode database): bisa pilih owner. Toko lain: otomatis ikut owner toko ini (tidak bisa diubah).
  const storeSelect = (cur, role) => `<label class="field" id="storePick" ${role === 'owner' ? 'hidden' : ''}>Ikut owner
      ${canMove()
        ? `<select class="select" name="store"><option value="">${esc(ownerNames(D().users))}</option>
          ${extStores().map((st) => `<option value="${esc(st.key)}" ${cur === st.key ? 'selected' : ''}>${esc(ownerNames(st.userList))}</option>`).join('')}</select>`
        : `<select class="select" disabled><option>${esc(ownerNames(D().users))}</option></select>`}
      <span class="field-hint">Hanya bisa membuka data toko owner ini.</span></label>`;
  ACTIONS.newUser = () => userForm();
  ACTIONS.editUser = ({ id }) => userForm(D().users.find((x) => x.id === id));
  function userForm(u) {
    const self = u && u.id === session.userId;
    const opt = (v, l) => `<option value="${v}" ${u && u.role === v ? 'selected' : ''}>${l}</option>`;
    const dlg = openModal({
      title: u ? 'Edit Pengguna' : 'Tambah Pengguna',
      body: `<form class="form" id="userForm"><div class="form-grid">
        <label class="field">Nama<input class="input" name="name" required value="${esc(u ? u.name : '')}" /></label>
        <label class="field">Username<input class="input" name="username" required pattern="[a-zA-Z0-9_.]+" value="${esc(u ? u.username : '')}" /></label>
        <label class="field">Peran<select class="select" name="role" ${self ? 'disabled' : ''}>${opt('admin', 'Admin')}${opt('staff', 'Staff Gudang')}${PARTNER_STORE() && !(u && u.role === 'owner') ? '' : opt('owner', u ? 'Owner' : 'Owner (toko baru, data kosong)')}</select>${PARTNER_STORE() ? '<small class="muted">Akun mitra hanya punya 1 owner. Tambah Admin / Staff Gudang bila perlu.</small>' : ''}
          ${self ? '<span class="field-hint">Peran akun sendiri tidak bisa diubah.</span>' : ''}
</label>
        ${self || (u && u.role === 'owner') ? '' : storeSelect('', u ? u.role : 'admin')}
        ${u ? '' : `<label class="field">Password (min. 8)<input class="input" type="password" name="password" minlength="8" required autocomplete="new-password" /></label>
        <p class="alert full" id="ownerHint" hidden style="margin:0">Owner baru mendapat <b>toko sendiri yang kosong</b>. Data toko ini tidak ikut dan tidak berubah.</p>`}
      </div></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="saveUser">Simpan</button>`
    });
    const hint = $('#ownerHint', dlg), pick = $('#storePick', dlg);
    $('#userForm', dlg).role.onchange = (e) => { if (hint) hint.hidden = e.target.value !== 'owner'; if (pick) pick.hidden = e.target.value === 'owner'; };
    $('#saveUser', dlg).onclick = async () => {
      const f = $('#userForm', dlg); if (!f.reportValidity()) return;
      const d = Object.fromEntries(new FormData(f));
      if (DB.usernameTaken(d.username, u && u.id)) return toast('Username sudah dipakai', 'error');
      if (PARTNER_STORE() && d.role === 'owner' && !(u && u.role === 'owner')) return toast('Akun mitra hanya boleh punya 1 owner', 'error');
      const btn = $('#saveUser', dlg); btn.disabled = true;
      try {
        if (!u && d.role === 'owner') {
          await DB.createStoreOwner(d.name, d.username, d.password);
          logAct('settings', `Membuat owner toko baru ${d.username}`); save();
          closeModal(); render();
          return toast(`Owner ${d.username} dibuat dengan toko baru yang kosong. Keluar lalu masuk dengan username itu untuk membukanya.`);
        }
        if (u) {
          const role = self ? u.role : d.role;
          if (u.role === 'owner' && role !== 'owner' && D().users.filter((x) => x.role === 'owner').length < 2) { btn.disabled = false; return toast('Minimal harus ada satu Owner', 'error'); }
          if (u.role !== role) logAct('settings', `Mengubah peran ${u.username}: ${ROLE_LABEL[u.role]} → ${ROLE_LABEL[role]}`);
          await DB.updateUser(u.id, { name: d.name, username: d.username, role });
          if (d.store && role !== 'owner') {
            await DB.moveUser(u.id, d.store);
            logAct('settings', `Memindahkan ${d.username} ke toko owner ${ownerNames(extStores().find((x) => x.key === d.store)?.userList || [])}`);
          }
          save(); toast(d.store && role !== 'owner' ? 'Pengguna dipindah ke toko owner yang dipilih' : 'Pengguna diperbarui'); if (self) showMe();
        } else {
          await DB.addUser({ name: d.name, username: d.username, password: d.password, role: d.role });
          if (d.store) { const nu = D().users.find((x) => x.username.toLowerCase() === d.username.trim().toLowerCase()); if (nu) await DB.moveUser(nu.id, d.store); }
          logAct('settings', `Menambah pengguna ${d.username} (${ROLE_LABEL[d.role]})${d.store ? ' untuk toko terpisah' : ''}`);
          save(); toast('Pengguna ditambahkan');
        }
      } catch (err) { btn.disabled = false; return toast(err.message, 'error'); }
      closeModal(); render();
    };
  }
  ACTIONS.resetUser = ({ id }) => {
    const u = D().users.find((x) => x.id === id);
    const dlg = openModal({
      title: `Reset Password — ${esc(u.username)}`,
      body: `<form class="form" id="rpForm"><label class="field">Password baru (min. 8)<input class="input" type="password" name="p" minlength="8" required autocomplete="new-password" /></label></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="rpOk">Simpan</button>`
    });
    $('#rpOk', dlg).onclick = async () => {
      const f = $('#rpForm', dlg); if (!f.reportValidity()) return;
      try { await DB.updateUser(u.id, { password: f.p.value }); } catch (err) { return toast(err.message, 'error'); }
      logAct('settings', `Mereset password ${u.username}`); save(); toast('Password direset'); closeModal();
    };
  };
  /* Akun di toko terpisah (hanya dikelola dari toko utama) */
  const extStores = () => (isOwner && !DB.isTrial() ? DB.otherStores() : []);
  if (isOwner && !DB.isTrial() && DB.cloud) { try { DB._others = await DB.otherStoresAsync(); } catch (e) { DB._others = []; } }
  const extUser = (store, id) => { const st = extStores().find((x) => x.key === store); return st && { st, u: st.userList.find((x) => x.id === id) }; };
  ACTIONS.editExtUser = ({ store, id }) => {
    const r = extUser(store, id); if (!r || !r.u) return;
    const dlg = openModal({
      title: 'Edit Pengguna (toko terpisah)',
      body: `<form class="form" id="extForm"><div class="form-grid">
        <label class="field">Nama<input class="input" name="name" required value="${esc(r.u.name)}" /></label>
        <label class="field">Username<input class="input" name="username" required pattern="[a-zA-Z0-9_.]+" value="${esc(r.u.username)}" /></label>
        <label class="field">Peran<select class="select" disabled><option>${ROLE_LABEL[r.u.role]} · toko terpisah</option></select></label>
        ${r.u.role !== 'owner' && canMove() ? storeSelect(store, r.u.role) : ''}
      </div></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="extOk">Simpan</button>`
    });
    $('#extOk', dlg).onclick = async () => {
      const f = $('#extForm', dlg); if (!f.reportValidity()) return;
      try {
        await DB.updateStoreUser(store, id, { name: f.name.value, username: f.username.value });
        if (f.store && f.store.value !== store) { await DB.moveUser(id, f.store.value); logAct('settings', `Memindahkan ${f.username.value} ke ${f.store.value ? 'toko terpisah lain' : 'toko utama'}`); }
      } catch (err) { return toast(err.message, 'error'); }
      logAct('settings', `Mengedit akun toko terpisah ${f.username.value}`); save(); toast('Pengguna diperbarui'); closeModal(); render();
    };
  };
  ACTIONS.resetExtUser = ({ store, id }) => {
    const r = extUser(store, id); if (!r || !r.u) return;
    const dlg = openModal({
      title: `Reset Password — ${esc(r.u.username)}`,
      body: `<form class="form" id="rpForm"><label class="field">Password baru (min. 8)<input class="input" type="password" name="p" minlength="8" required autocomplete="new-password" /></label></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="rpOk">Simpan</button>`
    });
    $('#rpOk', dlg).onclick = async () => {
      const f = $('#rpForm', dlg); if (!f.reportValidity()) return;
      try { await DB.updateStoreUser(store, id, { password: f.p.value }); } catch (err) { return toast(err.message, 'error'); }
      logAct('settings', `Mereset password ${r.u.username} (toko terpisah)`); save(); toast('Password direset'); closeModal();
    };
  };
  ACTIONS.deleteExtUser = async ({ store, id }) => {
    const r = extUser(store, id); if (!r || !r.u) return;
    const lastOwner = r.u.role === 'owner' && r.st.userList.filter((x) => x.role === 'owner').length < 2;
    const msg = lastOwner
      ? `Hapus akun <b>${esc(r.u.username)}</b>?<br><br>Ini owner terakhir, jadi <b>toko terpisahnya ikut dihapus</b> (${r.st.products} produk, ${r.st.orders} pesanan, ${r.st.users} pengguna). Data toko ini tidak berubah.`
      : `Hapus akun <b>${esc(r.u.username)}</b> dari toko terpisah?`;
    if (!(await confirmDlg(msg))) return;
    try { await DB.removeStoreUser(store, id); } catch (err) { return toast(err.message, 'error'); }
    logAct('settings', `Menghapus akun ${r.u.username} (toko terpisah)${lastOwner ? ' beserta tokonya' : ''}`); save(); toast('Akun dihapus'); render();
  };
  ACTIONS.deleteUser = async ({ id }) => {
    const u = D().users.find((x) => x.id === id);
    if (!(await confirmDlg(`Hapus pengguna <b>${esc(u.username)}</b>?`))) return;
    logAct('settings', `Menghapus pengguna ${u.username} (${ROLE_LABEL[u.role]})`);
    try { await DB.removeUser(id); } catch (err) { return toast(err.message, 'error'); }
    save(); render();
  };

  /* ---------- Pesanan online (Google Sheets) -> dashboard ---------- */
  let syncing = false;
  const sheetSig = (x) => [x.status, x.payment, x.courier || '', x.resi || ''].join('|');
  const isOnline = (o) => o.channel === 'Website' && /^WEB-\d+$/.test(o.code);

  /* Dashboard -> Sheet: kirim perubahan status/pembayaran/kurir/resi pesanan website */
  let pushT;
  function schedulePush() { clearTimeout(pushT); pushT = setTimeout(pushSheet, 3000); }
  /* Toko utama: Sheet toko utama. Toko terpisah: hanya Sheet yang diisi owner-nya sendiri. */
  const sheetOn = () => { const s = D().settings; return !!(s.orderApi && s.orderKey && (!DB.isTrial() || s.orderApiOwn)); };
  async function pushSheet() {
    const s = D().settings;
    if (!sheetOn()) return;
    const dirty = D().orders.filter((o) => isOnline(o) && o._sheetSig !== undefined && sheetSig(o) !== o._sheetSig);
    if (!dirty.length) return;
    try {
      const res = await fetch(s.orderApi, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ kind: 'update', key: s.orderKey, updates: dirty.map((o) => ({ code: o.code, status: o.status, payment: o.payment, courier: o.courier || '', resi: o.resi || '' })) }) });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error);
      dirty.forEach((o) => (o._sheetSig = sheetSig(o)));
      DB.save();
    } catch (err) { console.warn('Gagal kirim status ke Google Sheets, dicoba lagi nanti:', err); }
  }

  async function syncOrders(manual) {
    const s = D().settings;
    if (syncing || !sheetOn()) { if (manual) toast('Isi link & kunci pesanan online dulu', 'error'); return; }
    syncing = true;
    try {
      const res = await fetch(`${s.orderApi}?action=list&key=${encodeURIComponent(s.orderKey)}&after=0&afterPartner=0`);
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || 'gagal');
      let added = 0;
      // dikenali dari nomor pesanan (bukan nomor baris), jadi aman walau baris di Sheet dihapus/diurutkan.
      // Pesanan yang sudah pernah diambil tidak diambil lagi walau dihapus di dashboard.
      const seen = new Set(s.importedOrders || []);
      for (const w of j.orders) {
        if (seen.has(w.code) || D().orders.some((o) => o.ref === w.code || o.code === w.code)) { seen.add(w.code); continue; }
        seen.add(w.code);
        D().orders.unshift({
          id: uid('o'), code: w.code, ref: w.code, date: w.date || todayISO(),
          customer: w.name, phone: w.phone, city: w.city, channel: 'Website',
          items: w.items.map((i) => { const p = DB.product(i.productId) || D().products.find((x) => x.name === i.name); return { productId: p ? p.id : i.productId, name: i.name, color: i.color, qty: i.qty, price: i.price, cost: p ? p.cost : 0 }; }),
          discount: 0, shipping: 0, total: w.total, status: 'Pending', payment: 'Belum Bayar', payMethod: w.payMethod || ((w.note || '').match(/^Bayar via ([^·]+)/) || [])[1]?.trim() || '', note: w.note || '', stockApplied: false,
          history: [{ status: 'Pending', at: w.date || todayISO() }],
          _sheetSig: 'Pending|Belum Bayar||'
        });
        added++;
      }
      // status yang diubah langsung di Google Sheet -> ikut ke dashboard (stok ikut dipotong/dikembalikan)
      let changed = 0;
      for (const st of j.states || []) {
        const o = D().orders.find((x) => x.code === st.code && isOnline(x));
        if (!o) continue;
        if (st.proof && o.proof !== st.proof) { o.proof = st.proof; changed++; } // foto bukti bayar (Google Drive)
        const remote = sheetSig(st);
        if (o._sheetSig === undefined) o._sheetSig = remote;
        if (remote === o._sheetSig) continue;          // Sheet tidak berubah
        if (sheetSig(o) !== o._sheetSig) continue;      // dashboard juga berubah -> dashboard menang (dikirim ke Sheet)
        if (st.status !== o.status && !setOrderStatus(o, st.status)) continue; // stok tidak cukup
        o.payment = st.status === 'Batal' ? 'Batal' : st.payment;
        o.courier = st.courier; o.resi = st.resi;
        o._sheetSig = sheetSig(o);
        changed++;
      }
      let partners = 0;
      const seenP = new Set(s.importedPartners || []);
      for (const w of j.partners || []) {
        const ph = Alawa.normPhone(w.phone), pk = [ph, w.date, w.type].join('|');
        if (seenP.has(pk) || D().resellers.some((r) => Alawa.normPhone(r.phone) === ph && r.date === w.date && r.type === w.type)) { seenP.add(pk); continue; }
        seenP.add(pk);
        D().resellers.unshift({ id: uid('r'), name: w.name, phone: w.phone, city: w.city, store: w.store || '', type: w.type, status: 'Baru', date: w.date || todayISO(), note: 'Daftar dari website' });
        partners++;
      }
      s.importedOrders = [...seen]; s.importedPartners = [...seenP];
      s.orderSyncAt = new Date().toISOString();
      if (added || partners || changed) {
        save();
        toast([added && `${added} pesanan baru`, partners && `${partners} pendaftar kemitraan baru`, changed && `${changed} status diperbarui dari Google Sheet`].filter(Boolean).join(' & '));
        if (partners && page === 'reseller') render();
        if (page === 'pesanan' || page === 'dashboard' || page === 'inventori') render();
      } else { DB.save(); if (manual) toast('Belum ada pesanan baru'); }
      pushSheet();
    } catch (err) {
      if (manual) toast('Gagal mengambil pesanan online: ' + err.message, 'error');
    }
    syncing = false;
  }
  ACTIONS.syncOrders = () => syncOrders(true);

  /* ---------- Hubungkan Google Drive (pesanan online tanpa Google Sheet, bukti bayar ke Drive brand) ---------- */
  const DRIVE_FN = ((window.ALAWA_CLOUD || {}).url || '') + '/functions/v1/drive';
  async function driveCall(path, body) {
    const tok = DB.accessToken && (await DB.accessToken());
    const r = await fetch(`${DRIVE_FN}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({ ok: false, error: 'Server Google Drive belum dipasang' }));
    if (!j.ok) throw new Error(j.error || 'gagal');
    return j;
  }
  // terhubung -> pesanan online toko ini memakai link & kunci dari server (bukan Google Sheet)
  const driveApply = (j) => {
    const s = D().settings;
    if (!j.connected || !j.orderApi) return false;
    if (s.orderApi === j.orderApi && s.orderKey === j.orderKey) return false;
    s.orderApi = j.orderApi; s.orderKey = j.orderKey; if (DB.isTrial()) s.orderApiOwn = true;
    save(); return true;
  };
  async function driveRefresh() {
    const box = $('#driveBox'); if (!box) return;
    const stEl = $('#driveState'), btns = $('#driveBtns');
    try {
      const j = await driveCall('status');
      if (!document.body.contains(box)) return;
      driveApply(j);
      box.classList.toggle('on', j.connected);
      stEl.innerHTML = j.connected ? `Terhubung ke <b>${esc(j.email || 'akun Google')}</b>. Foto bukti dari pembeli otomatis masuk ke folder <b>Bukti Bayar ${esc(D().settings.storeName || '')}</b> di Drive itu.`
        : (j.ready ? 'Belum terhubung. Pembeli yang mengirim bukti bayar akan diarahkan ke WhatsApp admin.' : 'Fitur ini belum disiapkan di server.');
      btns.innerHTML = j.connected ? '<button type="button" class="btn btn-ghost btn-sm" data-action="driveOff">Putuskan</button>'
        : j.ready ? '<button type="button" class="btn btn-primary btn-sm" data-action="driveOn">Hubungkan Google Drive</button>' : '';
    } catch (e) { if (document.body.contains(box)) { stEl.textContent = 'Fitur ini belum disiapkan di server.'; btns.innerHTML = ''; } }
  }
  ACTIONS.driveOn = async (d, btn) => {
    const s = D().settings;
    if (/script\.google/.test(s.orderApi || '') && !(await confirmDlg('Pesanan online toko ini sekarang masuk ke Google Sheet. Setelah Google Drive terhubung, pesanan baru masuk langsung ke dashboard (tanpa Google Sheet) dan bukti bayar ke Google Drive. Lanjutkan?', 'Lanjutkan'))) return;
    btn.disabled = true; btn.textContent = 'Membuka Google…';
    try { const j = await driveCall('connect', { ret: location.origin + location.pathname + '#admin/pengaturan' }); location.href = j.url; }
    catch (e) { btn.disabled = false; btn.textContent = 'Hubungkan Google Drive'; toast(e.message, 'error'); }
  };
  ACTIONS.driveOff = async (d, btn) => {
    if (!(await confirmDlg('Putuskan Google Drive? Bukti bayar yang sudah tersimpan tetap ada di Drive. Bukti bayar berikutnya dari pembeli akan diarahkan ke WhatsApp admin.', 'Putuskan'))) return;
    btn.disabled = true;
    try { await driveCall('disconnect'); toast('Google Drive diputuskan'); } catch (e) { toast(e.message, 'error'); }
    driveRefresh();
  };
  // kembali dari halaman izin Google
  (async () => {
    const q = new URLSearchParams(location.search), r = q.get('drive'); if (!r) return;
    q.delete('drive'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    if (r === 'ok') {
      try { const j = await driveCall('status'); driveApply(j); toast(`Google Drive terhubung${j.email ? ' (' + j.email + ')' : ''}. Bukti bayar pembeli sekarang masuk ke Drive itu.`); syncOrders(); }
      catch (e) { toast('Google Drive terhubung, tapi gagal membaca statusnya: ' + e.message, 'error'); }
      if (page === 'pengaturan') render();
    } else toast(r === 'batal' ? 'Menghubungkan Google Drive dibatalkan' : r === 'izin' ? 'Centang izin "Lihat, edit, buat file Google Drive" supaya bukti bayar bisa disimpan, lalu coba lagi.' : 'Gagal menghubungkan Google Drive. Coba lagi.', 'error');
  })();

  /* ---------- Start ---------- */
  routeFn = route;
  // PEMULIHAN: profil toko / kategori di server sempat terhapus -> isi lagi dari katalog yang terakhir tampil di website
  let recovered = false, recovering = false;
  const recoverFromPublished = async (force) => {
    if (!canEditCatalog || recovering || (recovered && D().settings.storeName && force !== true)) return;
    recovering = true;
    const s = D().settings;
    try {
      const getJ = async (u) => { const r = await fetch(u + (u.includes('?') ? '&' : '?') + 'r=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.json(); };
      let pub = null, recFix = 0;
      if (!DB.isTrial()) pub = await getJ('./data/catalog.json');
      else {
        // kode link toko bisa ikut terhapus -> cari katalog toko ini di website lewat produk yang sama
        const ids = new Set(D().products.map((p) => p.id));
        const tryOne = async (slug) => { try { const c = await getJ(`./data/toko/${slug}/catalog.json`); return { c, slug, score: (c.products || []).filter((p) => ids.has(p.id)).length }; } catch (e) { return null; } };
        let best = s.shareSlug ? await tryOne(s.shareSlug) : null;
        if (!best || !best.score) {
          const list = await getJ('https://api.github.com/repos/alawahijab/byalawa/contents/data/toko');
          const found = (await Promise.all((Array.isArray(list) ? list : []).filter((x) => x.type === 'dir').map((x) => tryOne(x.name)))).filter((x) => x && x.score > 0);
          found.sort((a, b) => b.score - a.score); best = found[0] || best;
        }
        if (best && best.score) {
          pub = best.c;
          // kode link toko sekarang tidak punya katalog di website -> kembalikan kode link lama (link ?toko= yang sudah dibagikan tetap jalan)
          if (s.shareSlug !== best.slug) { const cur = s.shareSlug ? await tryOne(s.shareSlug) : null; if (!cur || !cur.score) { s.shareSlug = best.slug; recFix++; } }
        }
      }
      if (!pub || !pub.settings) throw new Error('kosong');
      let fixed = recFix;
      if (!s.storeName && pub.settings.storeName) {
        Object.entries(pub.settings).forEach(([k, v]) => { const cur = s[k]; if (cur === undefined || cur === '' || cur === null || (Array.isArray(cur) && !cur.length)) { s[k] = v; fixed++; } });
      }
      (pub.categories || []).forEach((c) => { if (c && !D().categories.includes(c)) { D().categories.push(c); fixed++; } });
      // link Google Sheet toko ini ada di website -> berarti milik toko ini sendiri (penanda ikut terhapus)
      if (DB.isTrial() && pub.settings.orderApi && !s.orderApiOwn && (!s.orderApi || s.orderApi === pub.settings.orderApi)) { s.orderApi = pub.settings.orderApi; s.orderApiOwn = true; fixed++; }
      // katalog toko ini sudah pernah dibagikan (ada di website) -> nyalakan lagi pembaruan otomatis ke website
      if (DB.isTrial() && !s.shareOn) { s.shareOn = true; fixed++; }
      recovered = true;
      if (fixed) { sortCats(); save(); render(); toast('Pengaturan & kategori toko dipulihkan dari data website terakhir'); }
    } catch (e) { /* belum pernah tampil di website */ }
    recovering = false;
  };
  window.alawaRecover = recoverFromPublished;
  setTimeout(recoverFromPublished, 2500);
  // daftar kategori kosong/kurang padahal produk punya kategori -> isi lagi dari produk lalu simpan
  if (canEditCatalog) { const n0 = (D().categories || []).length; allCats(); if (D().categories.length !== n0) save(); }
  setupLayout();
  // ada draf produk yang belum disimpan (mis. halaman ter-refresh) -> buka lagi pop up-nya
  setTimeout(async () => {
    // ?pulih=<id produk> : foto yang sudah terunggah tapi produknya belum sempat disimpan -> jadi draf Tambah Produk
    await pdReady;
    const rid = (new URLSearchParams(location.search).get('pulih') || '').replace(/[^\w-]/g, '');
    if (rid && canEditCatalog && !pdLoad() && !DB.product(rid)) {
      try {
        const g = D().settings.github || {}, owner = g.owner || 'alawahijab', repo = g.repo || 'byalawa';
        const list = await (await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/media?ref=${g.branch || 'main'}`, { cache: 'no-store' })).json();
        const files = (Array.isArray(list) ? list : []).map((f) => f.path).filter((x) => x.startsWith(`media/${rid}-`)).sort();
        if (files.length) {
          pdPut(({ key: 'new', existing: false, cover: files[0], f: {},
            media: files.map((src) => ({ t: /\.(mp4|webm|mov)$/i.test(src) ? 'video' : 'img', src })),
            p: { id: rid, sku: '', name: '', category: '', material: '', size: '', price: 0, cost: 0, description: '', image: files[0],
              colors: [{ name: '', hex: '#d9c2a0', stock: 0 }], minStock: D().settings.lowStockDefault || 5, active: true, featured: false, isNew: true, createdAt: todayISO() } }));
          toast(`${files.length} foto produk yang belum tersimpan berhasil dipulihkan`);
        } else toast('Foto untuk dipulihkan tidak ditemukan', 'error');
      } catch (e) { toast('Gagal memulihkan foto: ' + e.message, 'error'); }
      history.replaceState(null, '', location.pathname + location.hash);
    }
    const d = canEditCatalog && pdLoad(); if (!d) return;
    if (d.key !== 'new' && !DB.product(d.key)) return pdClear();
    if (location.hash !== '#admin/produk') location.hash = '#admin/produk';
    setTimeout(() => { if ($('#modal').hidden) productForm(d.key === 'new' ? null : DB.product(d.key)); }, 150);
  }, 300);
  syncOrders();
  setInterval(syncOrders, 60000); // cek pesanan baru tiap 1 menit
  }
})();

/* HP: tabel jadi kartu (tanpa geser ke samping). Setiap sel diberi label dari judul kolomnya. */
(function tableCards() {
  const label = () => document.querySelectorAll('.table-wrap:not(.invoice-table) table.table').forEach((t) => {
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    t.classList.add('tcard');
    t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => {
      if (td.hasAttribute('data-label')) return;
      td.setAttribute('data-label', td.colSpan > 1 ? '' : heads[i] || '');
      // isi sel dibungkus satu kotak agar bertumpuk rapi di kanan (event listener tetap ikut)
      if (td.childNodes.length > 1) { const w = document.createElement('div'); w.className = 'tc-v'; while (td.firstChild) w.appendChild(td.firstChild); td.appendChild(w); }
    }));
  });
  /* navigasi halaman: maks. PER baris per halaman; halaman diingat per menu + tabel */
  const PER = 10, pageOf = {};
  window.alawaPagerReset = () => Object.keys(pageOf).forEach((k) => delete pageOf[k]);
  const paginate = () => document.querySelectorAll('.table-wrap:not(.invoice-table) table.table').forEach((tb, ti) => {
    const wrap = tb.closest('.table-wrap'), rows = [...tb.tBodies[0] ? tb.tBodies[0].rows : []].filter((r) => !r.querySelector('td[colspan]'));
    let nav = wrap.nextElementSibling && wrap.nextElementSibling.classList.contains('pager') ? wrap.nextElementSibling : null;
    const pages = Math.ceil(rows.length / PER);
    if (pages <= 1) { rows.forEach((r) => { r.style.display = ''; }); if (nav) nav.remove(); return; }
    const key = location.hash.split('?')[0] + '#' + ti;
    let cur = Math.min(pageOf[key] || 1, pages);
    rows.forEach((r, i) => { r.style.display = i >= (cur - 1) * PER && i < cur * PER ? '' : 'none'; });
    if (!nav) { nav = document.createElement('div'); nav.className = 'pager no-print'; wrap.after(nav); }
    const nums = []; for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - cur) <= 1) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…');
    const html = `<button type="button" data-pg="${cur - 1}" ${cur === 1 ? 'disabled' : ''} aria-label="Sebelumnya">‹</button>${nums.map((n) => n === '…' ? '<span>…</span>' : `<button type="button" data-pg="${n}" class="${n === cur ? 'on' : ''}">${n}</button>`).join('')}<button type="button" data-pg="${cur + 1}" ${cur === pages ? 'disabled' : ''} aria-label="Berikutnya">›</button><small>${(cur - 1) * PER + 1}–${Math.min(cur * PER, rows.length)} dari ${rows.length}</small>`;
    if (nav._html !== html) { nav._html = html; nav.innerHTML = html; } // bandingkan dgn teks asli (innerHTML browser beda format -> loop tanpa henti)
    nav.onclick = (e) => { const b = e.target.closest('[data-pg]'); if (!b || b.disabled) return; pageOf[key] = +b.dataset.pg; paginate(); wrap.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  });
  let t = 0; new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { label(); paginate(); }, 30); }).observe(document.body, { childList: true, subtree: true });
  label(); paginate();
})();
