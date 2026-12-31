/* =========================================================
   ALAWA — Data layer (localStorage)
   Dipakai oleh: index.html (toko), login.html, admin.html
   ========================================================= */
(function (global) {
  'use strict';

  const DB_KEY = 'alawa_db_v1';            // toko asli (terhubung ke website)
  const TRIAL_KEY = 'alawa_db_trial_v1';   // akun coba / trial (tidak pernah dipublish)
  const SESSION_KEY = 'alawa_session_v1';
  const EXTRA_PREFIX = 'alawa_db_s_';      // toko terpisah milik owner baru (data kosong, tidak mengubah website)
  const storeKeys = () => [DB_KEY, TRIAL_KEY, ...Object.keys(localStorage).filter((k) => k.startsWith(EXTRA_PREFIX)).sort()];
  const storeOf = (s) => !s || s.exp < Date.now() ? DB_KEY
    : s.store === 'trial' ? TRIAL_KEY
    : String(s.store || '').startsWith(EXTRA_PREFIX) ? s.store : DB_KEY;
  const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  // Sesi login disimpan per tab: dua tab bisa memakai akun berbeda dan refresh tetap di akun tab itu.
  const readSession = () => { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; } };
  try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* sesi lama (dulu dibagi semua tab) */ }

  /* ---------- Helpers ---------- */
  const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const rupiah = (n) => { const v = Math.round(Number(n) || 0); return (v < 0 ? '−Rp ' : 'Rp ') + Math.abs(v).toLocaleString('id-ID'); };
  const num = (n) => (Number(n) || 0).toLocaleString('id-ID');
  const localISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayISO = () => localISO(new Date());
  const fmtDate = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* Gambar placeholder kain (SVG) sesuai warna varian */
  function fabricArt(hex = '#d8c3b5', label = '') {
    const c = hex;
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500'>
      <defs>
        <linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>
          <stop offset='0' stop-color='${c}' stop-opacity='0.75'/>
          <stop offset='0.5' stop-color='${c}'/>
          <stop offset='1' stop-color='${c}' stop-opacity='0.85'/>
        </linearGradient>
        <linearGradient id='s' x1='0' y1='0' x2='1' y2='0'>
          <stop offset='0' stop-color='#fff' stop-opacity='0'/>
          <stop offset='0.5' stop-color='#fff' stop-opacity='0.28'/>
          <stop offset='1' stop-color='#fff' stop-opacity='0'/>
        </linearGradient>
      </defs>
      <rect width='400' height='500' fill='#f6f1ec'/>
      <path d='M70 60 Q200 20 330 60 L360 470 Q200 500 40 470 Z' fill='url(#g)'/>
      <path d='M120 70 Q150 280 100 480' stroke='#000' stroke-opacity='0.07' stroke-width='14' fill='none'/>
      <path d='M200 50 Q230 280 190 490' stroke='#000' stroke-opacity='0.06' stroke-width='18' fill='none'/>
      <path d='M280 65 Q300 280 300 480' stroke='#000' stroke-opacity='0.07' stroke-width='12' fill='none'/>
      <path d='M150 60 Q190 280 160 490' stroke='url(#s)' stroke-width='40' fill='none'/>
      <path d='M250 60 Q270 280 255 485' stroke='url(#s)' stroke-width='30' fill='none'/>
      ${label ? `<text x='200' y='455' text-anchor='middle' font-family='Georgia,serif' font-size='22' fill='#fff' fill-opacity='0.9' letter-spacing='4'>${esc(label).toUpperCase()}</text>` : ''}
    </svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/\s+/g, ' '));
  }

  /* Pseudo-random deterministik untuk data demo */
  function rng(seed) {
    let s = seed;
    return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  }

  /* ---------- Data awal (demo) ---------- */
  function seed() {
    const settings = {
      storeName: 'ALAWA',
      subtitle: 'Modest Wear',
      tagline: 'Keanggunan Lembut dalam Setiap Helai Kain',
      heroText: 'Hijab premium dengan kain ringan, adem, dan mudah dibentuk — untuk kamu yang ingin tampil rapi sepanjang hari.',
      announcement: 'Serenity Series 2026 telah rilis · Gratis ongkir min. belanja 3 pcs',
      freeShipMin: 3,
      whatsapp: [{ name: 'Admin ALAWA', number: '6281770921422' }],
      instagram: 'alawa.official',
      city: 'Bandung',
      hours: 'Senin – Sabtu, 09.00 – 17.00 WIB',
      about: 'ALAWA lahir dari keyakinan bahwa kesederhanaan yang elegan adalah bentuk keindahan paling jujur. Setiap helai kami pilih dan jahit dengan teliti agar nyaman dipakai seharian.',
      lowStockDefault: 5,
      github: { owner: '', repo: '', branch: 'main', path: 'data/catalog.json', token: '' }
    };

    const categories = ['Pashmina Voile', 'Premium Silk', 'Daily', 'Bergo'];

    const P = (id, sku, name, category, material, price, cost, colors, extra = {}) => ({
      id, sku, name, category, material, price, cost,
      size: extra.size || '',
      description: extra.description || '',
      image: '',
      colors: colors.map(([n, hex, stock]) => ({ name: n, hex, stock })),
      minStock: extra.minStock ?? 5,
      active: true,
      featured: !!extra.featured,
      isNew: !!extra.isNew,
      createdAt: extra.createdAt || '2026-06-01'
    });

    const products = [
      P('p1', 'ALW-SSS', 'Satin Silk Series', 'Premium Silk', 'Satin Silk', 189000, 92000,
        [['Champagne', '#d9c2a0', 14], ['Dusty Rose', '#c99a96', 4], ['Espresso', '#5b4136', 9], ['Sage', '#a7b39a', 0]],
        { size: '115 x 115 cm', featured: true, isNew: true, description: 'Silk satin dengan kilau lembut, jatuh dan mudah dibentuk. Tepi jahit butik dengan logo plate eksklusif.' }),
      P('p2', 'ALW-AVP', 'Airy Voile Pashmina', 'Pashmina Voile', 'Voile Ultrafine', 129000, 58000,
        [['Milk', '#efe6da', 22], ['Mocca', '#a58672', 12], ['Navy', '#2f3a55', 7], ['Lilac', '#b9a6c4', 3]],
        { size: '75 x 180 cm', featured: true, description: 'Voile ultrafine super ringan dan adem, tegak di dahi tanpa banyak jarum.' }),
      P('p3', 'ALW-NUV', 'Naira Ultrafine Voile', 'Pashmina Voile', 'Voile Ultrafine', 119000, 52000,
        [['Taupe', '#9d8b7c', 18], ['Olive', '#7d7e5a', 6], ['Black', '#262424', 25]],
        { size: '115 x 115 cm', isNew: true, description: 'Segi empat voile ultrafine dengan tekstur halus dan anti-licin.' }),
      P('p4', 'ALW-PCK', 'Pashmina Ceruty & Kaos', 'Daily', 'Ceruty Babydoll', 89000, 38000,
        [['Cream', '#e8dcc6', 30], ['Grey', '#9b9a99', 11], ['Maroon', '#6e2f36', 2]],
        { size: '70 x 175 cm', description: 'Pashmina inner kaos — praktis, tidak perlu ciput. Cocok untuk aktivitas harian.' }),
      P('p5', 'ALW-UVS', 'Ultrafine Voile Square', 'Pashmina Voile', 'Voile Ultrafine', 109000, 47000,
        [['Nude', '#d6b9a3', 16], ['Sky', '#a9bfd4', 8], ['Forest', '#3e5444', 5]],
        { size: '110 x 110 cm', description: 'Segi empat lasercut, mudah dibentuk dan tidak menerawang.' }),
      P('p6', 'ALW-ASS', 'Armani Silk Series', 'Premium Silk', 'Armani Silk', 159000, 74000,
        [['Pearl', '#e9e3da', 10], ['Mauve', '#a7808a', 3], ['Chocolate', '#5e4334', 12]],
        { size: '115 x 115 cm', featured: true, description: 'Armani silk lembut dengan jatuhan cantik, untuk acara spesial.' }),
      P('p7', 'ALW-BJS', 'Bergo Jersey Syari', 'Bergo', 'Jersey Premium', 99000, 41000,
        [['Black', '#222', 20], ['Army', '#5b5e45', 9], ['Soft Pink', '#e4c1bf', 0]],
        { size: 'All size', description: 'Bergo instan jersey premium, pad antem, nyaman untuk ibadah dan harian.' }),
      P('p8', 'ALW-DCV', 'Daily Cotton Voile', 'Daily', 'Cotton Voile', 79000, 33000,
        [['Sand', '#cdb99c', 26], ['Dusty Blue', '#8fa1b3', 14], ['Terracotta', '#b0674d', 6]],
        { size: '110 x 110 cm', description: 'Cotton voile dengan motif tipis, ringan dan menyerap keringat.' })
    ];

    /* Pesanan, pengeluaran & mutasi stok 6 bulan terakhir */
    const r = rng(42);
    const orders = [];
    const expenses = [];
    const stockMoves = [];
    const channels = ['Website', 'WhatsApp', 'Instagram', 'Shopee', 'Offline', 'Reseller'];
    const names = ['Nadia', 'Rahma', 'Aisyah', 'Salsa', 'Fitri', 'Dinda', 'Laila', 'Zahra', 'Putri', 'Hana', 'Syifa', 'Nurul', 'Ayu', 'Rina', 'Mega'];
    const cities = ['Bandung', 'Jakarta', 'Bekasi', 'Bogor', 'Depok', 'Surabaya', 'Cimahi', 'Garut', 'Semarang', 'Yogyakarta'];
    const now = new Date();
    let orderNo = 1;

    for (let m = 5; m >= 0; m--) {
      const base = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const daysInMonth = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
      const maxDay = m === 0 ? now.getDate() : daysInMonth;
      const count = Math.round((24 + Math.floor(r() * 10) + (5 - m) * 3) * (maxDay / daysInMonth));

      // Restock awal bulan
      products.forEach((p) => {
        const c = p.colors[Math.floor(r() * p.colors.length)];
        stockMoves.push({ id: uid('sm'), date: iso(base.getFullYear(), base.getMonth(), 2), productId: p.id, color: c.name, type: 'in', qty: 10 + Math.floor(r() * 20), note: 'Restock produksi' });
      });

      for (let i = 0; i < count; i++) {
        const day = 1 + Math.floor(r() * maxDay);
        const date = iso(base.getFullYear(), base.getMonth(), day);
        const nItems = 1 + Math.floor(r() * 3);
        const items = [];
        for (let k = 0; k < nItems; k++) {
          const p = products[Math.floor(r() * products.length)];
          const c = p.colors[Math.floor(r() * p.colors.length)];
          const qty = 1 + Math.floor(r() * 3);
          items.push({ productId: p.id, name: p.name, color: c.name, qty, price: p.price, cost: p.cost });
          stockMoves.push({ id: uid('sm'), date, productId: p.id, color: c.name, type: 'sale', qty: -qty, note: 'Pesanan ' + code(orderNo) });
        }
        const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0);
        const channel = channels[Math.floor(r() * channels.length)];
        const discount = channel === 'Reseller' ? Math.round(subtotal * 0.15) : 0;
        const shipping = channel === 'Offline' ? 0 : 10000 + Math.floor(r() * 4) * 5000;
        let status = 'Selesai';
        if (m === 0) status = ['Selesai', 'Dikirim', 'Diproses', 'Pending'][Math.floor(r() * 4)];
        if (r() < 0.04) status = 'Batal';
        orders.push({
          id: uid('o'), code: code(orderNo++), date,
          customer: names[Math.floor(r() * names.length)] + ' ' + ['A.', 'S.', 'R.', 'N.', 'P.'][Math.floor(r() * 5)],
          phone: '08' + Math.floor(1e9 + r() * 8e9), city: cities[Math.floor(r() * cities.length)],
          channel, items, discount, shipping,
          total: subtotal - discount + shipping,
          status, payment: status === 'Pending' ? 'Belum Bayar' : status === 'Batal' ? 'Batal' : 'Lunas',
          note: '', stockApplied: status !== 'Batal',
          courier: status === 'Dikirim' || status === 'Selesai' ? ['JNE', 'J&T', 'SiCepat'][Math.floor(r() * 3)] : '',
          resi: status === 'Dikirim' || status === 'Selesai' ? 'JP' + Math.floor(1e9 + r() * 8e9) : '',
          history: [{ status, at: date }]
        });
      }

      const y = base.getFullYear(), mo = base.getMonth();
      const E = (d, category, description, amount) => { if (d <= maxDay) expenses.push({ id: uid('e'), date: iso(y, mo, d), category, description, amount }); };
      E(2, 'Bahan Baku', 'Pembelian kain voile & silk', 3800000 + Math.floor(r() * 1500000));
      E(4, 'Produksi / Jahit', 'Ongkos jahit & finishing', 1500000 + Math.floor(r() * 600000));
      E(6, 'Packaging', 'Box, paper bag, label', 350000 + Math.floor(r() * 200000));
      E(10, 'Marketing / Iklan', 'Iklan Instagram & endorse', 900000 + Math.floor(r() * 700000));
      E(25, 'Gaji', 'Gaji admin & packing', 2200000);
      E(15, 'Operasional', 'Listrik, internet, sewa', 650000 + Math.floor(r() * 150000));
    }

    const resellers = [
      { id: uid('r'), name: 'Siti Maryam', phone: '081234567890', city: 'Garut', store: 'Maryam Hijab', type: 'Reseller', status: 'Aktif', date: '2026-08-12', note: '' },
      { id: uid('r'), name: 'Dewi Lestari', phone: '085712345678', city: 'Bekasi', store: 'Dewi Modest', type: 'Reseller', status: 'Aktif', date: '2026-09-03', note: '' },
      { id: uid('r'), name: 'Annisa Rahma', phone: '082198765432', city: 'Surabaya', store: 'Rahma Label', type: 'Private Label', status: 'Baru', date: '2026-11-20', note: 'Minta sampel 3 warna' }
    ];

    return {
      version: 1,
      settings, categories, products,
      orders: orders.sort((a, b) => b.date.localeCompare(a.date)),
      expenses: expenses.sort((a, b) => b.date.localeCompare(a.date)),
      stockMoves: stockMoves.sort((a, b) => b.date.localeCompare(a.date)),
      resellers,
      incomes: [],
      /* stock:true = pembelian persediaan (masuk arus kas, tidak dihitung biaya di Laba Rugi karena sudah tercermin di HPP) */
      expenseCategories: [
        { name: 'Bahan Baku', stock: true },
        { name: 'Produksi / Jahit', stock: true },
        { name: 'Packaging', stock: false },
        { name: 'Marketing / Iklan', stock: false },
        { name: 'Gaji', stock: false },
        { name: 'Operasional', stock: false },
        { name: 'Ongkir', stock: false },
        { name: 'Lainnya', stock: false }
      ],
      users: [], // diisi saat init (hash password)
      orderSeq: orderNo
    };

    function iso(y, m, d) { return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10); }
    function code(n) { return 'ALW-' + String(n).padStart(4, '0'); }
  }

  /* ---------- Password hashing ---------- */
  async function hash(text) {
    const data = new TextEncoder().encode('alawa::' + text);
    if (global.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // fallback (non-secure context)
    let h = 5381; for (const b of data) h = ((h << 5) + h + b) >>> 0;
    return 'f' + h.toString(16);
  }

  /* No. HP -> format 62xxxxxxxx */
  function normPhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (d.startsWith('0')) d = '62' + d.slice(1);
    else if (d.startsWith('8')) d = '62' + d;
    return d;
  }
  // mitra terdaftar: kunci acak dari jenis + nomor HP (nomor & nama tidak ikut dipublikasikan)
  const partnerType = (t) => (/private/i.test(t) ? 'pl' : /non/i.test(t) ? 'nl' : 'alawa');
  async function partnerKey(type, phone) { return hash('partner::' + partnerType(type) + '::' + normPhone(phone)); }
  async function trackKey(code, phone) {
    return hash('track::' + String(code).trim().toUpperCase() + '::' + normPhone(phone));
  }

  /* ---------- Store ---------- */
  const DB = {
    data: null,
    key: DB_KEY,

    async init() {
      // sesi akun coba / toko terpisah -> buka datanya; selain itu toko utama
      const k = storeOf(readSession());
      this.key = localStorage.getItem(k) ? k : DB_KEY;
      this.data = readJSON(this.key);
      if (!this.data) {
        this.key = DB_KEY;
        this.data = readJSON(DB_KEY);
      }
      if (!this.data) {
        this.data = seed();
        // Tidak ada akun bawaan: akun pemilik dibuat sendiri saat pertama kali membuka dashboard
        this.data.users = [];
        // Toko baru mulai kosong (tanpa produk/pesanan contoh)
        this.clearData();
      }
      return this.data;
    },

    save() { localStorage.setItem(this.key, JSON.stringify(this.data)); },

    /* ---------- Akun coba (trial) & toko terpisah ----------
       isTrial(): true untuk semua toko selain toko utama. Toko-toko ini tidak pernah
       mengubah website, tidak ikut pesanan online & backup mingguan. */
    isTrial() { return this.key !== DB_KEY; },
    isTrialOnly() { return this.key === TRIAL_KEY; },
    hasTrial() { return !!localStorage.getItem(TRIAL_KEY); },
    /* Data sekarang (beserta akunnya) dipindah jadi akun coba.
       Toko asli dibuat kosong: profil toko, WhatsApp, kategori & koneksi website tetap. */
    moveToTrial() {
      if (this.isTrial() || this.hasTrial()) throw new Error('Akun coba sudah ada');
      const trial = JSON.parse(JSON.stringify(this.data));
      delete trial.settings.github; // akun coba tidak boleh mengubah website
      localStorage.setItem(TRIAL_KEY, JSON.stringify(trial));
      this.data.users = [];
      this.clearData();
    },

    /* Kosongkan isi toko. Akun, profil toko & kategori tetap disimpan. */
    clearData() {
      Object.assign(this.data, { products: [], orders: [], expenses: [], incomes: [], stockMoves: [], resellers: [], orderSeq: 1 });
      this.save();
    },

    async reset() { localStorage.removeItem(DB_KEY); this.data = null; return this.init(); },

    product(id) { return this.data.products.find((p) => p.id === id); },
    totalStock(p) { return p.colors.reduce((s, c) => s + (Number(c.stock) || 0), 0); },
    stockStatus(qty, min) {
      if (qty <= 0) return { key: 'out', label: 'Habis' };
      if (qty <= min) return { key: 'low', label: 'Stok Menipis' };
      return { key: 'ok', label: 'Tersedia' };
    },
    imageFor(p, colorName) {
      const pick = p.colors.find((x) => x.name === colorName);
      if (pick && pick.image) return pick.image; // warna dipilih: foto warna itu
      if (p.image) return p.image; // selain itu: foto sampul
      const c = pick || p.colors[0];
      if (c && c.image) return c.image;
      return fabricArt(c ? c.hex : '#d8c3b5', '');
    },

    /* Ubah stok + catat mutasi */
    moveStock(productId, color, qty, type, note, date) {
      const p = this.product(productId); if (!p) return false;
      const c = p.colors.find((x) => x.name === color); if (!c) return false;
      c.stock = Math.max(0, (Number(c.stock) || 0) + qty);
      this.data.stockMoves.unshift({ id: uid('sm'), date: date || todayISO(), productId, color, type, qty, note: note || '' });
      return true;
    },

    nextOrderCode() {
      const n = this.data.orderSeq || this.data.orders.length + 1;
      this.data.orderSeq = n + 1;
      return 'ALW-' + String(n).padStart(4, '0');
    },

    /* Data publik untuk website (tanpa harga modal / data internal) */
    /* Link katalog per toko: toko utama = alamat website; toko lain = ?toko=<slug> */
    shareSlug() {
      if (!this.isTrial()) return '';
      const s = this.data.settings;
      if (!s.shareSlug) {
        s.shareSlug = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); // kode acak: link tidak memuat nama siapa pun
        this.save();
      }
      return s.shareSlug;
    },
    storeBySlug(slug) {
      if (!slug) return DB_KEY;
      return storeKeys().find((k) => k !== DB_KEY && ((readJSON(k) || {}).settings || {}).shareSlug === slug) || null;
    },
    openStore(key) { const d = readJSON(key); if (d) { this.key = key; this.data = d; } return !!d; },
    mainGithub() { return ((readJSON(DB_KEY) || {}).settings || {}).github || null; },
    async ensureMainGh() { return this.mainGithub(); },
    publicCatalog() {
      const d = this.data;
      const s = { ...d.settings };
      ['github', 'orderKey', 'shareOn', 'orderSyncRow', 'partnerSyncRow', 'orderSyncAt', 'importedOrders', 'importedPartners', 'orderApiOwn'].forEach((k) => delete s[k]);
      // toko terpisah hanya memakai Google Sheet yang diisi owner-nya sendiri (bukan salinan link toko utama)
      delete s.palette; // palet warna hanya untuk dashboard
      if (this.isTrial() && !d.settings.orderApiOwn) delete s.orderApi;
      return {
        generatedAt: new Date().toISOString(),
        settings: s,
        categories: d.categories,
        products: d.products.filter((p) => p.active).map((p) => {
          const { cost, buyPrice, extraCost, supplier, ...rest } = p; return rest;
        })
      };
    },

    /* Status pesanan untuk fitur "Lacak Pesanan" pelanggan.
       Tidak berisi nama / no. HP / alamat. Setiap pesanan hanya bisa dibuka
       dengan kunci = hash(kode pesanan + no. WA), jadi file publik ini tidak
       bisa dipakai untuk mencari pesanan orang lain. */
    partnerKey(type, phone) { return partnerKey(type, phone); },
    async publicStatus() {
      const out = {};
      for (const o of this.data.orders) {
        const phone = normPhone(o.phone);
        if (!phone) continue;
        const rec = {
          code: o.code, date: o.date, status: o.status, payment: o.payment,
          items: o.items.map((i) => ({ name: i.name, color: i.color, qty: i.qty })),
          total: o.total, courier: o.courier || '', resi: o.resi || '',
          history: (o.history || []).map((h) => ({ status: h.status, at: h.at }))
        };
        out[await trackKey(o.code, phone)] = rec;
        if (o.ref) out[await trackKey(o.ref, phone)] = rec;
      }
      const partners = {};
      for (const x of this.data.resellers || []) {
        if (!normPhone(x.phone) || /non ?aktif/i.test(x.status || '')) continue;
        partners[await partnerKey(x.type, x.phone)] = /^aktif/i.test(x.status || '') ? 2 : 1; // 1 = baru: order pertama wajib minimal
      }
      return { generatedAt: new Date().toISOString(), orders: out, partners };
    },

    /* ---------- Auth ---------- */
    /* username harus unik di semua toko di perangkat ini (login mencari di semua toko) */
    usernameTaken(username, exceptId) {
      const n = String(username).trim().toLowerCase();
      return storeKeys().some((k) => {
        const d = k === this.key ? this.data : readJSON(k);
        return d && (d.users || []).some((x) => x.id !== exceptId && x.username.toLowerCase() === n);
      });
    },
    /* Owner baru = toko baru yang kosong. Profil toko, WhatsApp & kategori disalin,
       produk/pesanan/keuangan/stok/reseller kosong. Tidak terhubung ke website & pesanan online. */
    async createStoreOwner(name, username, password) {
      if (this.data.settings && this.data.settings.partnerStore) throw new Error('Akun mitra hanya boleh punya 1 owner');
      if (this.usernameTaken(username)) throw new Error('Username sudah dipakai');
      const d = seed();
      const settings = JSON.parse(JSON.stringify(this.data.settings || {}));
      ['github', 'orderApi', 'orderApiOwn', 'orderKey', 'orderSyncRow', 'partnerSyncRow', 'orderSyncAt', 'importedOrders', 'importedPartners'].forEach((k) => delete settings[k]);
      if (settings.partnerNext) { settings.partnerStore = true; delete settings.partnerNext; }
      Object.assign(d, {
        settings: Object.assign(d.settings, settings),
        categories: [...(this.data.categories || d.categories)],
        expenseCategories: JSON.parse(JSON.stringify(this.data.expenseCategories || d.expenseCategories)),
        users: [{ id: uid('u'), name: name.trim(), username: username.trim(), role: 'owner', passHash: await hash(password) }],
        products: [], orders: [], expenses: [], incomes: [], stockMoves: [], resellers: [], orderSeq: 1
      });
      localStorage.setItem(EXTRA_PREFIX + uid('t'), JSON.stringify(d));
    },
    /* daftar owner toko lain di perangkat ini (untuk info di Pengaturan -> Pengguna) */
    otherStores() {
      return storeKeys().filter((k) => k !== this.key && k.startsWith(EXTRA_PREFIX)).map((k) => [k, readJSON(k)]).filter(([, d]) => d)
        .map(([key, d]) => ({ key, owners: (d.users || []).filter((u) => u.role === 'owner').map((u) => `${u.name} (${u.username})`),
          userList: (d.users || []).map(({ passHash, ...u }) => u), partner: !!((d.settings || {}).partnerStore || (d.settings || {}).partnerNext), users: (d.users || []).length, products: (d.products || []).length, orders: (d.orders || []).length }));
    },
    /* ubah / hapus akun di toko terpisah (dari Pengaturan -> Pengguna toko utama) */
    async updateStoreUser(key, id, patch) {
      if (!key.startsWith(EXTRA_PREFIX)) throw new Error('Toko tidak dikenal');
      const d = readJSON(key); const u = d && (d.users || []).find((x) => x.id === id); if (!u) throw new Error('Akun tidak ditemukan');
      if (patch.username !== undefined && this.usernameTaken(patch.username, id)) throw new Error('Username sudah dipakai');
      if (patch.name !== undefined) u.name = String(patch.name).trim();
      if (patch.username !== undefined) u.username = String(patch.username).trim();
      if (patch.password) u.passHash = await hash(patch.password);
      localStorage.setItem(key, JSON.stringify(d));
    },
    removeStoreUser(key, id) {
      if (!key.startsWith(EXTRA_PREFIX)) throw new Error('Toko tidak dikenal');
      const d = readJSON(key); if (!d) return;
      d.users = (d.users || []).filter((x) => x.id !== id);
      // tidak ada owner lagi -> toko terpisah ikut dihapus
      if (!d.users.some((u) => u.role === 'owner')) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(d));
    },

    needsSetup() { return !this.data.users || this.data.users.length === 0; },
    async createOwner(name, username, password) {
      if (this.isTrial() || !this.needsSetup()) throw new Error('Akun pemilik sudah ada');
      if (this.usernameTaken(username)) throw new Error('Username ini sudah dipakai akun lain. Pakai username lain.');
      this.data.users = [{ id: uid('u'), name: name.trim(), username: username.trim(), role: 'owner', passHash: await hash(password) }];
      this.save();
      return this.login(username, password);
    },
    async login(username, password) {
      // cari di toko utama dulu, lalu akun coba & toko terpisah
      const name = String(username).trim().toLowerCase(), ph = await hash(password);
      const stores = storeKeys().map((k) => [k, readJSON(k)]);
      let found = null;
      for (const [key, data] of stores) {
        const u = data && (data.users || []).find((x) => x.username.toLowerCase() === name && x.passHash === ph);
        if (u) { found = { key, data, u }; break; }
      }
      if (!found) return null;
      const { u } = found;
      this.key = found.key; this.data = found.data;
      const session = { userId: u.id, name: u.name, role: u.role, username: u.username, store: found.key === DB_KEY ? 'main' : found.key === TRIAL_KEY ? 'trial' : found.key, exp: Date.now() + 1000 * 60 * 60 * 12 };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      return session;
    },
    session() {
      try {
        const s = readSession();
        if (!s || s.exp < Date.now()) return null;
        return s;
      } catch { return null; }
    },
    logout() { sessionStorage.removeItem(SESSION_KEY); this.key = DB_KEY; this.data = readJSON(DB_KEY) || this.data; },
    /* ---- fungsi yang juga dimiliki versi Supabase (js/cloud.js) ---- */
    cloud: false,
    reloadCache() { this.data = readJSON(this.key) || this.data; return this.data; },
    async flush() {},
    startSync() {},
    async addUser({ name, username, password, role }) {
      if (this.usernameTaken(username)) throw new Error('Username sudah dipakai');
      if (role === 'owner') return this.createStoreOwner(name, username, password);
      this.data.users.push({ id: uid('u'), name: name.trim(), username: username.trim(), role, passHash: await hash(password) }); this.save();
    },
    async updateUser(id, { name, username, role, password }) {
      const u = this.data.users.find((x) => x.id === id); if (!u) throw new Error('Akun tidak ditemukan');
      if (username !== undefined && this.usernameTaken(username, id)) throw new Error('Username sudah dipakai');
      if (name !== undefined) u.name = name; if (username !== undefined) u.username = username; if (role) u.role = role;
      if (password) u.passHash = await hash(password);
      this.save();
    },
    async removeUser(id) { this.data.users = this.data.users.filter((x) => x.id !== id); this.save(); },
    async changeMyPassword(oldPw, newPw) {
      const s = this.session(), u = s && this.data.users.find((x) => x.id === s.userId);
      if (!u || u.passHash !== (await hash(oldPw))) throw new Error('Password lama salah');
      u.passHash = await hash(newPw); this.save();
    },
    async otherStoresAsync() { return this.otherStores(); },
    hash
  };

  /* Metode pembayaran bawaan (nomor rekening & gambar QRIS diisi di Pengaturan) */
  const PAY_DEFAULT = [
    { key: 'qris', name: 'QRIS', kind: 'qris', info: 'DANA Bisnis · bisa dari semua e-wallet & m-banking', on: true, number: '', holder: '', qris: '' },
    { key: 'seabank', name: 'SeaBank', kind: 'bank', info: 'Transfer bank', on: true, number: '', holder: '' },
    { key: 'bca', name: 'BCA', kind: 'bank', info: 'Transfer bank', on: true, number: '', holder: '' },
    { key: 'bsi', name: 'BSI', kind: 'bank', info: 'Transfer bank', on: true, number: '', holder: '' },
    { key: 'shopeepay', name: 'ShopeePay', kind: 'ewallet', info: 'E-wallet', on: true, number: '', holder: '' },
    { key: 'gopay', name: 'GoPay', kind: 'ewallet', info: 'E-wallet', on: false, number: '', holder: '' },
    { key: 'ovo', name: 'OVO', kind: 'ewallet', info: 'E-wallet', on: false, number: '', holder: '' },
    { key: 'dana', name: 'DANA', kind: 'ewallet', info: 'E-wallet', on: false, number: '', holder: '' },
    { key: 'linkaja', name: 'LinkAja', kind: 'ewallet', info: 'E-wallet', on: false, number: '', holder: '' }
  ];
  const payMethods = (s) => { // gabung pengaturan toko dengan daftar bawaan
    const saved = (s && s.payments) || [];
    return PAY_DEFAULT.map((d) => ({ ...d, ...(saved.find((x) => x.key === d.key) || {}) }));
  };

  global.Alawa = { PAY_DEFAULT, payMethods, DB, uid, rupiah, num, todayISO, localISO, fmtDate, esc, fabricArt, hash, normPhone, trackKey };
})(window);
