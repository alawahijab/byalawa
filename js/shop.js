/* =========================================================
   ALAWA — Storefront logic
   ========================================================= */
(function () {
  'use strict';
  const { DB, rupiah, esc, fabricArt } = Alawa;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  // ?toko=<slug> -> katalog milik toko lain (dibagikan owner-nya); tanpa parameter -> toko utama
  // kode toko = 8 huruf/angka acak. Format lama (memuat nama, mis. nama-xxxx) sudah tidak berlaku.
  const RAW_SLUG = (new URLSearchParams(location.search).get('toko') || '').toLowerCase();
  const SLUG = /^[a-z0-9]{8}$/.test(RAW_SLUG) ? RAW_SLUG : '';
  const BAD_LINK = !!RAW_SLUG && !SLUG;
  let base = 'data/';

  let catalog = null;   // { settings, categories, products }
  let source = 'local'; // 'json' | 'local'
  const state = { category: 'Semua', color: null, q: '', sort: 'new', onlyAvailable: false, best: false };
  // Keranjang hanya disimpan selama halaman terbuka: refresh = keranjang kosong.
  // disimpan per tab (sessionStorage): refresh tetap ada, tutup tab = kosong
  let cart = (() => { try { return JSON.parse(sessionStorage.getItem('alawa_cart_tab') || '[]'); } catch (e) { return []; } })();
  Object.keys(localStorage).filter((k) => k.startsWith('alawa_cart_v1')).forEach((k) => localStorage.removeItem(k)); // sisa versi lama
  let current = null; // { product, color }

  /* ---------- Load data ----------
     1. Jika ada akun yang login di browser ini -> pakai katalog toko akun itu (asli atau dummy).
     2. Selain itu coba data/catalog.json (hasil "Publish" dari dashboard).
     3. Fallback ke data lokal / demo. */
  async function load() {
    if (BAD_LINK) { // link lama / salah: jangan tampilkan katalog apa pun
      let s = {};
      try { s = (await (await fetch('data/catalog.json', { cache: 'no-store' })).json()).settings || {}; } catch (e) { /* offline */ }
      catalog = { settings: { ...s, orderApi: '' }, categories: [], products: [] }; source = 'json'; return;
    }
    // Akun yang login di tab ini & membuka katalog tokonya sendiri -> data lokal (paling baru)
    if (DB.session()) {
      await DB.init();
      if (DB.shareSlug() === SLUG) { catalog = DB.publicCatalog(); source = 'local'; return; }
    }
    base = SLUG ? `data/toko/${SLUG}/` : 'data/';
    try {
      const res = await fetch(base + 'catalog.json', { cache: 'no-store' });
      if (res.ok) { catalog = await res.json(); source = 'json'; return; }
    } catch (e) { /* file:// atau belum dipublish */ }
    // belum online: pakai data di perangkat ini bila tokonya ada
    const key = DB.storeBySlug(SLUG);
    if (key) { if (!DB.data) await DB.init(); DB.openStore(key); catalog = DB.publicCatalog(); }
    else { if (!DB.data) await DB.init(); DB.openStore(DB.storeBySlug('')); catalog = { ...DB.publicCatalog(), products: [] }; } // link salah -> katalog kosong
    source = 'local';
  }

  const totalStock = (p) => p.colors.reduce((s, c) => s + (Number(c.stock) || 0), 0);
  const status = (qty, min) => DB.stockStatus(qty, min ?? 5);
  const img = (p, color) => DB.imageFor(p, color);

  /* ---------- Render: settings ---------- */
  function renderSettings() {
    const s = catalog.settings;
    // aman walau HTML versi lama/elemen tidak ada
    const el = (sel) => document.querySelector(sel) || document.createElement('div');
    const text = (sel, v) => { el(sel).textContent = v ?? ''; };
    document.title = `${s.storeName} ${s.subtitle} — Katalog Hijab`;
    text('#announce', s.announcement); el('#announce').hidden = !s.announcement;
    text('#brandName', s.storeName); text('#brandSub', s.subtitle); text('#footBrand', s.storeName); text('#footSub', s.subtitle); ['#brandName', '#footBrand'].forEach((q) => { const el = $(q); if (el) el.classList.toggle('long', (s.storeName || '').length > 6); });
    const tx = s.texts || {};
    (window.ALAWA_TEXTS || []).forEach((t) => { const el = document.querySelector(`[data-txt="${t.k}"]`); if (!el) return;
      const pm = PARTNER_MIN();
      let raw = tx[t.k] || t.d;
      if (t.k === 'skBody' && !tx.skBody && ['skIntro', 'skReseller', 'skNL', 'skPL', 'skPaket', 'skAfter'].some((k) => tx[k])) { // teks lama yang pernah diubah
        const d0 = t.d.split('\n'); raw = ['skIntro', 'skReseller', 'skNL', 'skPL', 'skPaket', 'skAfter'].map((k, i) => (i && i < 5 ? '- ' : '') + String(tx[k] || d0[i] || '').replace(/^- /, '')).join('\n');
      }
      const val = String(raw).replace(/\{brand\}/g, s.storeName || '').replace(/\{sub\}/g, s.subtitle || '')
        .replace(/\{minReseller\}/g, pm['Reseller']).replace(/\{minNonLabel\}/g, pm['Non Label']).replace(/\{minPL\}/g, pm['Private Label']).trim();
      if (el.hasAttribute('data-list')) { el.innerHTML = ''; let ul = null; val.split('\n').map((x) => x.trim()).filter(Boolean).forEach((x) => { const pt = /^[-•*]\s*/.test(x); if (pt) { if (!ul) { ul = document.createElement('ul'); el.appendChild(ul); } const li = document.createElement('li'); li.textContent = x.replace(/^[-•*]\s*/, ''); ul.appendChild(li); } else { ul = null; const pp = document.createElement('p'); pp.textContent = x; el.appendChild(pp); } }); }
      else el.textContent = val; });
    const hide = (sel, h) => document.querySelectorAll(sel).forEach((el) => { el.hidden = !!h; });
    hide('#standard', s.hideStandard); hide('#tentang', s.hideAbout);
    hide('#reseller', s.hidePartner); hide('#nav .nav-dd:has([data-partner])', s.hidePartner); hide('.foot-links a[href="#reseller"]', s.hidePartner); hide('.hero a[href="#reseller"]', s.hidePartner);
    hide('.foot-links a[href="#standard"]', s.hideStandard); hide('.foot-links a[href="#tentang"]', s.hideAbout);
    text('#heroTitle', s.tagline); text('#heroText', s.heroText); text('#aboutText', s.about);
    text('#footTagline', s.tagline); text('#footHours', s.hours); text('#footCity', s.city);
    el('#footCityRow').hidden = !s.city;
    // tombol header selalu "Masuk" (bila sudah login, #login langsung membuka dashboard)
    text('#loginLinkText', 'Masuk');
    el('#loginLink').setAttribute('href', '#login');
    text('#year', new Date().getFullYear());
    el('#footContact').innerHTML =
      (s.whatsapp || []).map((w) => `<li><a href="https://wa.me/${esc(w.number)}" target="_blank" rel="noopener">${ICON_WA}<span>WhatsApp<small>${esc(w.name)}</small></span></a></li>`).join('') +
      AlawaSocials.of(s).map((x) => { const href = AlawaSocials.link(x), p = AlawaSocials.BY[x.k]; if (!href) return '';
        return `<li><a href="${esc(href)}" target="_blank" rel="noopener">${p.icon}<span>${esc(p.name)}<small>${esc(AlawaSocials.label(x))}</small></span></a></li>`; }).join('');
    // teks halaman login (Pengaturan -> Halaman login); nama brand mitra yang pernah login di perangkat ini tetap diutamakan
    let partnerBrand = ''; try { partnerBrand = localStorage.getItem('alawa_brand_login') || ''; } catch (e) {}
    if (!partnerBrand && s.loginTitle) { text('#loginBrand', s.loginTitle); el('#loginBrand').classList.toggle('long', s.loginTitle.length > 6); }
    if (s.loginSub) text('#loginSub', s.loginSub);
    if (s.loginQuote) text('#loginQuote', s.loginQuote);
    if (s.loginPoints) { const ul = el('#loginPoints'); ul.innerHTML = ''; String(s.loginPoints).split('\n').map((x) => x.trim()).filter(Boolean).forEach((x) => { const li = document.createElement('li'); li.textContent = x; ul.appendChild(li); }); }
    el('#adminSelect').innerHTML = (s.whatsapp || []).map((w, i) => `<option value="${i}">Kirim ke ${esc(w.name)}</option>`).join('');
    el('#adminSelect').hidden = !!s.orderApi || (s.whatsapp || []).length < 2;
    text('#checkoutBtn', s.orderApi ? 'Order Sekarang' : 'Order via WhatsApp');

    const active = catalog.products;
    $('#statProducts').textContent = active.length;
    $('#statColors').textContent = active.reduce((s, p) => s + p.colors.length, 0);
    el('.hero-stats').style.display = active.length ? '' : 'none'; // "0 model" tidak perlu tampil

    const feat = active.filter((p) => p.featured).slice(0, 2);
    const heroP = feat.length >= 2 ? feat : active.slice(0, 2);
    $('#heroVisual').innerHTML = heroP.length
      ? heroP.map((p) => `<figure><img src="${img(p)}" alt="${esc(p.name)}" /><figcaption>${esc(p.name)}</figcaption></figure>`).join('')
      // belum ada produk: tampilkan ilustrasi kain bawaan
      : [['#d8c3b5', 'Koleksi segera hadir'], ['#b8a08f', s.storeName]].map(([c, l]) => `<figure><img src="${Alawa.fabricArt(c)}" alt="" /><figcaption>${esc(l)}</figcaption></figure>`).join('');
  }

  /* ---------- Render: filters ---------- */
  function renderFilters() {
    // kategori yang belum punya produk disembunyikan; muncul otomatis begitu ada produknya
    const used = new Set(catalog.products.map((p) => p.category));
    const cats = ['Semua', ...[...catalog.categories].filter((c) => used.has(c)).sort((a, b) => a.localeCompare(b, 'id', { sensitivity: 'base' }))];
    catalog.products.forEach((p) => { if (p.category && !cats.includes(p.category)) cats.push(p.category); });
    $('#categoryChips').innerHTML = cats.map((c) => {
      const n = c === 'Semua' ? catalog.products.length : catalog.products.filter((p) => p.category === c).length;
      return `<button class="chip ${state.category === c ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}<span class="count">${n}</span></button>`;
    }).join('');

    // Kumpulan warna unik (berdasar nama)
    const map = new Map();
    catalog.products.forEach((p) => p.colors.forEach((c) => { if (!map.has(c.name)) map.set(c.name, c.hex); }));
    $('#colorFilter').innerHTML = [...map].map(([name, hex]) =>
      `<button class="color-dot ${state.color === name ? 'active' : ''}" style="background:${esc(hex)}" title="${esc(name)}" data-color="${esc(name)}"></button>`
    ).join('');

    // Dropdown "Kategori" di menu atas
    $('#navCategories').innerHTML = cats.map((c) => {
      const n = c === 'Semua' ? catalog.products.length : catalog.products.filter((p) => p.category === c).length;
      return `<button type="button" data-navcat="${esc(c)}" class="${state.category === c && c !== 'Semua' ? 'active' : ''}">${c === 'Semua' ? 'Semua Kategori' : esc(c)}<span class="count">${n}</span></button>`;
    }).join('');
    updateNav();
  }

  /* Tandai menu aktif sesuai filter yang dipakai */
  function updateNav() {
    const set = (k, on) => { const b = $(`#nav [data-nav="${k}"]`); if (b) b.classList.toggle('active', on); };
    set('ready', state.onlyAvailable && !state.best);
    set('best', state.best);
    set('cat', state.category !== 'Semua');
    set('home', !state.onlyAvailable && !state.best && state.category === 'Semua');
    $('#onlyAvailable').checked = state.onlyAvailable;
  }
  const closeMenus = () => $$('#nav .nav-dd.open').forEach((d) => { d.classList.toggle('open', false); $('.dd-toggle', d).setAttribute('aria-expanded', 'false'); });
  const ICON_WA = '<svg viewBox="0 0 24 24" class="ico-fill"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 2.9 2.9 0 0 0-.9 2.2 5 5 0 0 0 1.1 2.7 11.5 11.5 0 0 0 4.4 3.9c1.6.7 2.3.8 3.1.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3Z"/></svg>';
  const ICON_TT = '<svg viewBox="0 0 24 24" class="ico-line"><path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3c.5 2.6 2.4 4.4 5 4.6"/></svg>';
  const ICON_BAG = '<svg viewBox="0 0 24 24" class="ico-line"><path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>';
  const ICON_IG = '<svg viewBox="0 0 24 24" class="ico-line"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6" fill="currentColor"/></svg>';
  const closeMobileNav = () => $('#nav').classList.toggle('open', false);
  const goKatalog = () => { closeMobileNav(); closeMenus(); $('#katalog').scrollIntoView({ behavior: 'smooth' }); };
  /* Halaman yang dibuka disimpan di alamat (?kategori=…&produk=…): refresh tetap di halaman itu */
  let urlReady = false;
  function syncUrl() {
    if (!urlReady) return;
    const q = new URLSearchParams(location.search);
    const set = (k, v) => (v ? q.set(k, v) : q.delete(k));
    set('kategori', state.category !== 'Semua' ? state.category : '');
    set('warna', state.color || '');
    set('ready', state.onlyAvailable ? '1' : '');
    set('best', state.best ? '1' : '');
    set('produk', current && !$('#productModal').hidden ? current.product.id : '');
    const cd = $('#cartDrawer');
    set('keranjang', cd && !cd.hidden ? ($('#checkoutForm').hidden ? '1' : 'checkout') : '');
    const qs = q.toString().replace(/%2F/g, '/').replace(/%20/g, '+');
    history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }
  function applyUrl() {
    const q = new URLSearchParams(location.search);
    const cat = q.get('kategori');
    if (cat && (catalog.categories || []).includes(cat)) state.category = cat;
    if (q.get('warna')) state.color = q.get('warna');
    if (q.get('ready')) { state.onlyAvailable = true; const c = $('#onlyAvailable'); if (c) c.checked = true; }
    if (q.get('best')) state.best = true;
    return q.get('produk');
  }
  const CO_KEY = 'alawa_co_form';
  function saveCoForm() { try { const f = $('#checkoutForm'), o = {}; ['name', 'phone', 'area', 'pin', 'city', 'rt', 'rw', 'zip', 'note'].forEach((k) => { o[k] = f[k].value; }); sessionStorage.setItem(CO_KEY, JSON.stringify(o)); } catch (e) {} }
  function loadCoForm() { try { const o = JSON.parse(sessionStorage.getItem(CO_KEY) || 'null'); if (!o) return; const f = $('#checkoutForm'); Object.keys(o).forEach((k) => { if (f[k] && o[k] && !f[k].value) f[k].value = o[k]; }); f.dispatchEvent(new Event('alawa-restore')); } catch (e) {} }
  function applyNav(changes) {
    Object.assign(state, { color: null, q: '' }, changes);
    $('#searchInput').value = '';
    renderFilters(); renderGrid(); goKatalog();
  }

  /* ---------- Render: grid ---------- */
  function filtered() {
    const q = state.q.trim().toLowerCase();
    let list = catalog.products.filter((p) => {
      if (state.category !== 'Semua' && p.category !== state.category) return false;
      if (state.color && !p.colors.some((c) => c.name === state.color)) return false;
      if (state.onlyAvailable && !p.stockOff && totalStock(p) <= 0) return false;
      if (state.best && !p.featured) return false;
      if (q) {
        const hay = [p.name, p.category, p.material, p.sku, ...p.colors.map((c) => c.name)].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // produk yang paling baru dimasukkan tampil paling atas (tanggal sama -> urutan input terakhir dulu)
    const idx = new Map(catalog.products.map((p, i) => [p.id, i]));
    const newer = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || (idx.get(b.id) - idx.get(a.id));
    const nm = (a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' });
    const sorters = {
      featured: newer, new: newer,
      'price-asc': (a, b) => (a.price - b.price) || newer(a, b),
      'price-desc': (a, b) => (b.price - a.price) || newer(a, b),
      name: nm, 'name-desc': (a, b) => nm(b, a)
    };
    return list.sort(sorters[state.sort]);
  }

  const PER_PAGE = 12; let gridPage = 1, gridSig = '';
  function renderGridPager(pages, total) {
    let nav = $('#gridPager');
    if (!nav) { nav = document.createElement('div'); nav.id = 'gridPager'; nav.className = 'pager'; $('#productGrid').after(nav);
      nav.addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (!b || b.disabled) return; gridPage = +b.dataset.pg; renderGrid(); $('#katalog').scrollIntoView({ behavior: 'smooth', block: 'start' }); }); }
    nav.hidden = pages <= 1; if (pages <= 1) return;
    const cur = gridPage, nums = []; for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - cur) <= 1) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…');
    nav.innerHTML = `<button type="button" data-pg="${cur - 1}" ${cur === 1 ? 'disabled' : ''} aria-label="Sebelumnya">‹</button>${nums.map((n) => n === '…' ? '<span>…</span>' : `<button type="button" data-pg="${n}" class="${n === cur ? 'on' : ''}">${n}</button>`).join('')}<button type="button" data-pg="${cur + 1}" ${cur === pages ? 'disabled' : ''} aria-label="Berikutnya">›</button><small>${(cur - 1) * PER_PAGE + 1}–${Math.min(cur * PER_PAGE, total)} dari ${total} produk</small>`;
  }
  function renderGrid() {
    setTimeout(syncUrl, 0);
    const list = filtered();
    const tags = [state.best && 'Best Seller', state.onlyAvailable && 'Ready Stock', state.category !== 'Semua' && state.category].filter(Boolean);
    $('#resultInfo').innerHTML = `Menampilkan ${list.length} dari ${catalog.products.length} produk` +
      tags.map((t) => `<span class="active-filter">${esc(t)}</span>`).join('') +
      (tags.length || state.color || state.q ? '<button class="link-btn reset" data-reset>Tampilkan semua</button>' : '');
    updateNav();
    $('#emptyState').hidden = list.length > 0;
    $('#emptyState p').textContent = catalog.products.length
      ? 'Produk tidak ditemukan. Coba ubah filter atau kata kunci.'
      : 'Koleksi baru segera hadir. Hubungi kami lewat WhatsApp untuk info produk terbaru.';
    // navigasi halaman katalog: maks. PER_PAGE produk per halaman (kembali ke hal. 1 bila filter berubah)
    const sig = JSON.stringify([state.category, state.color, state.q, state.sort, state.onlyAvailable, state.best]);
    if (sig !== gridSig) { gridSig = sig; gridPage = 1; }
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE)); gridPage = Math.min(gridPage, pages);
    renderGridPager(pages, list.length);
    $('#productGrid').innerHTML = list.slice((gridPage - 1) * PER_PAGE, gridPage * PER_PAGE).map((p) => {
      const color = state.color && p.colors.some((c) => c.name === state.color) ? state.color : p.colors[0]?.name;
      const st = p.stockOff ? { key: 'ok', label: 'Cek stok via WA' } : status(totalStock(p), p.minStock);
      return `
      <article class="card-product" data-id="${p.id}" data-color="${esc(color)}" tabindex="0">
        <div class="card-media">
          <img src="${state.color === color || !p.image ? img(p, color) : esc(p.image)}" alt="${esc(p.name)}" loading="lazy" />
          <div class="card-tags">
            ${p.isNew ? '<span class="tag dark">New</span>' : ''}
            ${p.featured ? '<span class="tag">Best Seller</span>' : ''}
          </div>
        </div>
        <div class="card-body">
          <span class="card-cat">${esc(p.category)} · ${esc(p.material)}</span>
          <h3 class="card-title">${esc(p.name)}</h3>
          <span class="badge ${st.key} card-status">${st.label}</span>
          ${cardPrice(p)}
          <div class="card-foot">
            <div class="swatches">${p.colors.slice(0, 6).map((c) => `<span class="swatch ${c.stock <= 0 && !p.stockOff ? 'soldout' : ''}" style="background:${esc(c.hex)}" title="${esc(c.name)}${c.stock <= 0 && !p.stockOff ? ' (habis)' : ''}"></span>`).join('')}${p.colors.length > 6 ? `<span class="swatch-more">+${p.colors.length - 6} warna</span>` : ''}</div>
          </div>
        </div>
      </article>`;
    }).join('') + soonCard(gridPage === pages && !state.q.trim() && list.length);
  }
  // kartu "Coming Soon" berbayang: selalu ada di akhir katalog (halaman terakhir), menandakan produk baru akan datang
  function soonCard(show) {
    if (!show || catalog.settings.hideSoon) return '';
    const s = catalog.settings, tx = s.texts || {}, T = (k) => String(tx[k] || ((window.ALAWA_TEXTS || []).find((t) => t.k === k) || {}).d || '').replace(/\{brand\}/g, s.storeName || '');
    const bg = (catalog.products.find((p) => p.image) || {}).image;
    return `<article class="card-product card-soon" aria-label="${esc(T('soonTag'))}">
        <div class="card-media soon-media">${bg ? `<img src="${esc(bg)}" alt="" loading="lazy" />` : ''}<span class="soon-pill">${esc(T('soonTag'))}</span></div>
        <div class="card-body">
          <span class="card-cat">Segera hadir</span>
          <h3 class="card-title">${esc(T('soonTitle'))}</h3>
          <p class="soon-text">${esc(T('soonText'))}</p>
        </div>
      </article>`;
  }

  /* ---------- Harga reseller (otomatis bila jumlah per produk >= minimal) ---------- */
  const hasReseller = (p) => p.resellerPrice > 0 && p.resellerPrice < p.price;
  const resellerMin = (p) => Math.max(1, p.resellerMin || 1);
  const minOrd = (p) => Math.max(1, p.minOrder || 1); // paket usaha: minimal beli per produk (boleh campur warna)
  const shortOf = () => { const seen = new Set(), out = [];
    cart.forEach((it) => { const m = modeOf(it), k = it.id + '|' + m, { p } = findVariant(it); if (!p || seen.has(k)) return; seen.add(k);
      const need = modeMin(p, m) - modeQty(p.id, m); if (need > 0) out.push({ p, m, need }); });
    firstShort().forEach((x) => out.push({ p: null, m: x.m, need: x.need, first: true }));
    return out; };
  /* Mitra terdaftar (disimpan di perangkat setelah isi form kemitraan) */
  // status mitra hanya selama halaman terbuka: refresh / tutup tab = harus masuk lagi
  // login mitra disimpan di tab ini selama keranjang masih berisi produk harga mitra (refresh tidak mengunci lagi)
  const MB_KEY = 'alawa_member_tab';
  let MEMBER = (() => { try { const m = JSON.parse(sessionStorage.getItem(MB_KEY) || 'null'); return m && cart.some((it) => it.mode && it.mode !== 'ecer') ? m : null; } catch (e) { return null; } })();
  localStorage.removeItem('alawa_member');
  const keepMember = () => { try { MEMBER ? sessionStorage.setItem(MB_KEY, JSON.stringify(MEMBER)) : sessionStorage.removeItem(MB_KEY); } catch (e) {} };
  const member = () => MEMBER;
  const needsMember = (p, m) => m !== 'ecer';
  const memberTypes = (mb) => mb ? (mb.types || (mb.type ? [mb.type] : [])) : [];
  const isMemberOf = (m) => memberTypes(member()).includes(REG_TYPE[m]);
  // terdaftar sebagai mitra jenis apa pun = boleh beli dengan harga semua jenis mitra (Reseller / Private Label / Non Label)
  const saveMember = (data, type, first) => { const old = member() || {}; const types = Object.values(REG_TYPE);
    MEMBER = { ...old, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v)), types, regType: type || old.regType, first: first ? types : [] }; keepMember(); };
  /* Mitra baru (belum aktif): order pertama wajib minimal sekian pcs per jenis (boleh campur produk & warna) */
  // minimal pembelian pertama per jenis mitra (Pengaturan -> Syarat mitra)
  const PARTNER_MIN = () => { const s = catalog.settings || {}; return { 'Reseller': +s.partnerMinReseller || 3, 'Non Label': +s.partnerMinNonLabel || 3, 'Private Label': +s.partnerMinPL || 3 }; };
  const FIRST_MIN = (type) => PARTNER_MIN()[type || (member() || {}).regType] || 3;
  const isFirst = (m) => m !== 'ecer' && ((member() || {}).first || []).includes(REG_TYPE[m]);
  const firstShort = () => { let q = 0, m0 = null; cart.forEach((it) => { const m = modeOf(it); if (isFirst(m)) { q += it.qty; m0 = m0 || m; } });
    return m0 && q < FIRST_MIN() ? [{ m: m0, need: FIRST_MIN() - q }] : []; };
  // produk yang sudah ada di keranjang dengan jenis harga ini tidak dikunci lagi (tetap bisa ubah jumlah)
  const locked = (p, m) => needsMember(p, m) && !isMemberOf(m) && !cart.some((it) => it.id === p.id && modeOf(it) === m);
  function syncRegBrand() { const f = $('#resellerForm'), pl = f.type.value === 'Private Label'; $('#regBrandBox').hidden = !pl; f.store.required = pl; if (!pl) f.store.value = ''; }
  const REG_TYPE = { alawa: 'Reseller', pl: 'Private Label', nl: 'Non Label' };
  // ke formulir pendaftaran: pastikan benar-benar berhenti di bagian formulir (browser kadang mengembalikan posisi scroll lama)
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  function scrollToReg() {
    const go = (smooth) => $('#reseller').scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    setTimeout(() => go(true), 150);
    setTimeout(() => { const t = $('#reseller').getBoundingClientRect().top; if (Math.abs(t) > 120) go(false); $('#resellerForm').name.focus({ preventScroll: true }); }, 1100);
  }
  function goRegister(m) {
    const p = current.product;
    hideProduct(); if (history.state && history.state.pd) history.back();
    closeCart();
    $('#resellerForm').type.value = REG_TYPE[m] || 'Reseller'; syncRegBrand();
    scrollToReg();
    toast(`Daftar ${REG_TYPE[m] || 'mitra'} dulu ya untuk membeli ${p ? p.name : 'produk ini'}`);
  }

  /* Jenis penjualan: alawa (ecer/reseller ALAWA), pl (private label), nl (non label) */
  const MODE_LABEL = { ecer: 'ALAWA satuan', alawa: 'Reseller ALAWA', pl: 'Private label', nl: 'Non label' };
  const PILL = { ecer: 'Alawa', alawa: 'Reseller', pl: 'Label', nl: 'Non label' };
  const retailOn = (p) => p.price > 0 && (p.sellRetail !== undefined ? !!p.sellRetail : p.sellAlawa !== false && !p.noRetail);
  const resOn = (p) => p.sellAlawa !== false && p.resellerPrice > 0;
  const modesOf = (p) => { const m = []; if (retailOn(p)) m.push('ecer'); if (resOn(p)) m.push('alawa'); if (p.privateLabel && p.plPrice > 0) m.push('pl'); if (p.nonLabel && p.nonLabelPrice > 0) m.push('nl'); return m.length ? m : ['ecer']; };
  const modeOf = (it) => it.mode || 'ecer';
  const needBrand = (m) => m === 'pl';
  const modeQty = (id, m) => cart.filter((x) => x.id === id && modeOf(x) === m).reduce((s, x) => s + x.qty, 0);
  const modeMin = (p, m) => m === 'pl' ? Math.max(1, p.plMin || 1) : m === 'nl' ? Math.max(1, p.nonLabelMin || 1) : m === 'alawa' ? resellerMin(p) : minOrd(p);
  const unitPrice = (p, m = 'ecer') => m === 'pl' ? p.plPrice : m === 'nl' ? p.nonLabelPrice : m === 'alawa' ? (p.resellerPrice || p.price) : p.price;
  const free = (p, m) => poOf(p, m) || !!p.stockOff; // PO / stok dikonfirmasi via WA: boleh dipesan tanpa batas stok
  const poOf = (p, m) => { const k = { ecer: 'ecerPo', alawa: 'alawaPo', pl: 'plPo', nl: 'nlPo' }[m] || 'ecerPo'; return p[k] ? Math.max(1, p[k + 'Days'] || 1) : 0; };
  const itemName = (p, m, brand) => p.name + (m !== 'ecer' ? ` (${MODE_LABEL[m]})` : '') + (brand ? ` · Brand: ${brand}` : '') + (poOf(p, m) ? ` · PO ${poOf(p, m)} hari` : '');
  function cardPrice(p) {
    const ms = modesOf(p), retail = ms[0] === 'ecer';
    const others = ms.filter((m, i) => i > 0).map((m) => MODE_LABEL[m]);
    const poTag = poOf(p, ms[0]) ? `<span class="card-reseller card-po">PO ${poOf(p, ms[0])} hari</span>` : '';
    if (retail) return `<span class="card-price">${rupiah(p.price)}</span>
      ${minOrd(p) > 1 ? `<span class="card-reseller">Minimal beli ${minOrd(p)} pcs</span>` : ''}
      ${resOn(p) ? `<span class="card-reseller">Reseller ${rupiah(p.resellerPrice)} · min. ${resellerMin(p)} pcs</span>` : ''}
      ${poTag}${others.length ? `<span class="card-reseller">Tersedia juga: ${others.join(' · ')}</span>` : ''}`;
    const m = ms[0];
    return `<span class="card-price">${rupiah(unitPrice(p, m))} <small>/ pcs</small></span>
      <span class="card-reseller">${MODE_LABEL[m]} · min. ${modeMin(p, m)} pcs</span>
      ${poTag}${others.length ? `<span class="card-reseller">Tersedia juga: ${others.join(' · ')}</span>` : ''}`;
  }
  const adminWA = () => ((catalog.settings.whatsapp || [])[0] || {}).number;

  /* ---------- Product modal ---------- */
  function openProduct(id, color) {
    const p = catalog.products.find((x) => x.id === id);
    if (!p) return;
    current = { product: p, color: null, sel: {} }; // belum ada warna terpilih
    // formulir "Sudah pernah daftar" selalu mulai bersih (nomor & peringatan lama dihapus)
    { const lf = $('#pdLogin'); if (lf) { lf.reset(); lf.hidden = true; } const nt = $('#pdLoginNote'); if (nt) nt.remove(); }
    $('#pdTopName').textContent = p.name;
    $('#pdCategory').textContent = p.category;
    $('#pdName').textContent = p.name;
    { const inCart = cart.filter((it) => it.id === p.id), m0 = inCart.map(modeOf).find((m) => modesOf(p).includes(m) && !locked(p, m));
      current.mode = m0 || modesOf(p)[0]; $('#pdBrand').value = ''; loadSel(); }
    $('#pdTiers').innerHTML = false ? `
      <div class="row"><span>Harga ecer</span><b>${rupiah(p.price)} / pcs</b></div>
      <div class="row"><span>Harga reseller<br><small>min. ${resellerMin(p)} pcs, boleh campur warna</small></span><b>${rupiah(p.resellerPrice)} / pcs</b></div>
      <small>${isMemberOf('alawa') ? 'Harga reseller otomatis dipakai di keranjang saat jumlahnya cukup.' : '🔒 Harga reseller khusus mitra terdaftar — daftar reseller dulu (gratis).'}</small>` : '';

    $('#pdDesc').textContent = p.description || '';
    $('#pdMaterial').textContent = p.material || '-';
    $('#pdSize').textContent = p.size || '-';
    $('#pdSku').textContent = p.sku || '-';
    // Shopee-style: spesifikasi & deskripsi lengkap di bawah foto
    const spec = [['Kategori', p.category], ['Bahan', p.material], ['Ukuran', p.size], ['SKU', p.sku], ['Pilihan warna', `${p.colors.length} warna`],
      ['Stok', p.stockOff ? 'Konfirmasi lewat WhatsApp' : `${p.colors.reduce((a, c) => a + Math.max(0, c.stock), 0)} pcs`]].filter(([, v]) => v);
    $('#pdSpec').innerHTML = spec.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    $('#pdLongDesc').textContent = p.description || 'Belum ada deskripsi.';
    renderMode();
    galKey = '';
    renderProductColor();
    $('#productModal').hidden = false;
    $('#productModal').querySelector('.modal-dialog').scrollTop = 0;
    document.body.style.overflow = 'hidden';
    if (!(history.state && history.state.pd)) history.pushState({ pd: p.id }, '', location.href); // tombol Kembali HP menutup halaman produk
    syncUrl();
  }

  /* Galeri produk: foto warna terpilih (bila ada) + semua foto & video dari dashboard */
  const ytId = (u) => (String(u || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/) || [])[1] || '';
  function gallery(p, color) {
    const c = p.colors.find((x) => x.name === color);
    const list = (p.media || []).filter((m) => m && m.src && (m.t !== 'yt' || ytId(m.src)));
    p.colors.forEach((x) => { if (x.image && !list.some((m) => m.src === x.image)) list.push({ t: 'img', src: x.image }); });
    if (!list.length) list.push({ t: 'img', src: img(p, color) });
    else if (p.image) { const k = list.findIndex((m) => m.src === p.image); if (k > 0) list.unshift(...list.splice(k, 1)); }
    return list;
  }
  let gal = [], galKey = '';
  function renderGallery(p, color) {
    const key = p.id;
    if (key === galKey) { // galeri sama: cukup geser ke foto warna yang dipilih
      const im = (p.colors.find((x) => x.name === color) || {}).image, k = im ? gal.findIndex((m) => m.src === im) : -1;
      if (k >= 0) galGo(k);
      return;
    }
    galKey = key;
    gal = gallery(p, color);
    $('#pdStage').innerHTML = gal.map((m, i) => `<div class="pd-slide" data-i="${i}">${
      m.t === 'video' ? `<video src="${esc(m.src)}" controls playsinline preload="metadata"></video>`
      : m.t === 'yt' ? `<iframe src="https://www.youtube-nocookie.com/embed/${ytId(m.src)}?rel=0" title="Video ${esc(p.name)}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`
      : `<img src="${esc(m.src)}" alt="${esc(p.name)} — foto ${i + 1}" ${i ? 'loading="lazy"' : ''} />`}</div>`).join('');
    $('#pdThumbs').hidden = !gal.length;
    $('#pdThumbs').innerHTML = gal.map((m, i) => `<button type="button" class="pd-thumb ${i ? '' : 'on'}" data-g="${i}" aria-label="Media ${i + 1}">${
      m.t === 'yt' ? `<img src="https://i.ytimg.com/vi/${ytId(m.src)}/default.jpg" alt="" /><span class="play">▶</span>`
      : m.t === 'video' ? `<video src="${esc(m.src)}#t=0.5" muted playsinline preload="metadata"></video><span class="play">▶</span>`
      : `<img src="${esc(m.src)}" alt="" loading="lazy" />`}</button>`).join('');
    $('#pdStage').scrollLeft = 0; galIdx = 0; galNav();
    { const im = (p.colors.find((x) => x.name === color) || {}).image, k = im ? gal.findIndex((m) => m.src === im) : -1; if (k > 0) requestAnimationFrame(() => galGo(k)); }
  }
  let galIdx = 0;
  const galNav = () => {
    $('#pdPrev').hidden = gal.length < 2 || galIdx === 0;
    $('#pdNext').hidden = gal.length < 2 || galIdx >= gal.length - 1;
    document.querySelectorAll('.pd-thumb').forEach((t) => t.classList.toggle('on', +t.dataset.g === galIdx));
  };
  const galGo = (i) => {
    i = Math.max(0, Math.min(gal.length - 1, i));
    const st = $('#pdStage'); st.scrollTo({ left: st.clientWidth * i, behavior: Math.abs(i - galIdx) > 1 || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); // lompat jauh (pilih warna): langsung
    galIdx = i; galNav();
    st.querySelectorAll('video').forEach((v, k) => { if (+v.closest('.pd-slide').dataset.i !== i) v.pause(); });
    const th = document.querySelector(`.pd-thumb[data-g="${i}"]`); if (th) th.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const stopMedia = () => { document.querySelectorAll('#pdStage video').forEach((v) => v.pause()); $('#pdStage').querySelectorAll('iframe').forEach((f) => { f.src = f.src; }); };

  function renderMode() {
    const { product: p, mode: m } = current, ms = modesOf(p);
    $('#pdModes').hidden = ms.length < 2;
    $('#pdModes').innerHTML = ms.length < 2 ? '' : `<span>Pilih jenis</span>` + ms.map((x) => `<button type="button" class="pd-mode ${x === m ? 'on' : ''}" data-mode="${x}">${PILL[x]}</button>`).join('');
    const retail = m === 'ecer';
    $('#pdPrice').innerHTML = retail ? rupiah(p.price) : `${rupiah(unitPrice(p, m))} <small>/ pcs</small>`;
    $('#pdTiers').hidden = true;
    const mb = member();
    $('#pdBrandBox').hidden = !needBrand(m) || !isMemberOf(m);
    $('#pdBrandLabel').textContent = 'Nama brand kamu (untuk label)';
    if (needBrand(m) && mb && !$('#pdBrand').value) $('#pdBrand').value = mb.store || '';
    const mn = modeMin(p, m);
    const po = poOf(p, m);
    $('#pdMinOrder').hidden = mn <= 1 && m === 'ecer' && !po;
    $('#pdMinOrder').innerHTML = m === 'pl' ? `🏷️ <b>Private label</b>: produk memakai label / brand kamu sendiri. Minimal <b>${mn} pcs</b> (boleh campur warna).`
      : m === 'nl' ? `📦 <b>Non label</b> (tanpa merek). Minimal <b>${mn} pcs</b> (boleh campur warna).`
      : mn > 1 ? `📦 ${m === 'alawa' ? 'Harga reseller ALAWA, ' : ''}minimal beli <b>${mn} pcs</b> (boleh campur warna).` : '';
    if (po) $('#pdMinOrder').innerHTML += `${$('#pdMinOrder').innerHTML ? '<br>' : ''}⏳ <b>PO ${po} hari</b>: pesanan disiapkan sekitar ${po} hari setelah pembayaran.`;
    $('#pdMinOrder').hidden = !$('#pdMinOrder').innerHTML.trim();
    if (current.sel) renderPick();
  }

  function renderProductColor() {
    const { product: p, color } = current;
    const c = color ? p.colors.find((x) => x.name === color) : null;
    renderGallery(p, color);
    const po = poOf(p, current.mode || 'ecer'); // PO: boleh dipesan walau stok habis
    $('#pdColorName').textContent = c ? color : '';
    $('#pdStock').hidden = !c && !po;
    if (c) { const st = status(c.stock, p.minStock); $('#pdStock').className = 'badge ' + st.key; $('#pdStock').textContent = st.key === 'out' ? 'Habis' : st.key === 'low' ? `Sisa ${c.stock} pcs` : `Stok ${c.stock} pcs`; }
    if (c && p.stockOff) { $('#pdStock').className = 'badge ok'; $('#pdStock').textContent = 'Stok dikonfirmasi via WA'; }
    if (po) { $('#pdStock').className = 'badge low'; $('#pdStock').textContent = `PO ${po} hari`; }
    $('#pdStockQty').textContent = c && po ? `Stok ${Math.max(0, c.stock)} pcs` : '';
    $('#pdSwatches').innerHTML = p.colors.map((x) =>
      `<button type="button" class="vchip ${current.sel[x.name] ? 'picked' : ''} ${x.name === color ? 'active' : ''} ${x.stock <= 0 && !free(p, current.mode || 'ecer') ? 'soldout' : ''}" title="${esc(x.name)}${x.stock <= 0 && !free(p, current.mode || 'ecer') ? ' (habis)' : ''}" aria-pressed="${!!current.sel[x.name]}" data-pick="${esc(x.name)}">${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy" />` : `<i style="background:${esc(x.hex)}"></i>`}<span>${esc(x.name)}</span></button>`
    ).join('');
    renderPick();
    // Non label (tanpa merek): harga khusus & minimal beli -> tanya lewat WhatsApp admin
    const nl = $('#pdNonLabel'), wa = adminWA();
    nl.hidden = !p.nonLabel || p.nonLabelPrice > 0 || !wa; // ada harga -> bisa langsung masuk keranjang
    if (!nl.hidden) {
      const qty = Math.max(p.nonLabelMin || 1, Object.values(current.sel || {}).reduce((a, b) => a + b, 0));
      const text = `Assalamu'alaikum ${catalog.settings.storeName}, saya mau ${p.nonLabelPrice ? 'pesan' : 'tanya harga'} *non label* (tanpa merek):\n\n${p.name}${p.sku ? ` (${p.sku})` : ''}\nWarna: ${Object.keys(current.sel || {}).join(', ') || '-'}\nRencana beli: ${qty} pcs\n\nTerima kasih.`;
      nl.innerHTML = `<p><b>Tersedia versi non label</b> (tanpa merek)${p.nonLabelPrice ? `: <b>${rupiah(p.nonLabelPrice)} / pcs</b>` : ' dengan harga khusus'}${p.nonLabelMin ? `, minimal beli <b>${p.nonLabelMin} pcs</b>` : ''}.</p>
        <a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(text)}">${p.nonLabelPrice ? 'Pesan' : 'Tanya harga'} non label via WhatsApp</a>`;
    }
  }

  function hideProduct() { if (!$('#productModal').hidden) stopMedia(); $('#productModal').hidden = true; document.body.style.overflow = ''; syncUrl(); }
  function closeModal() {
    if ($('#productModal').hidden) return;
    if (history.state && history.state.pd) history.back(); else hideProduct(); // popstate -> hideProduct
  }
  window.addEventListener('popstate', () => { if (!(history.state && history.state.pd)) hideProduct(); });

  /* Warna yang dipilih pembeli: boleh banyak warna, jumlah per warna bebas; total harus memenuhi minimal */
  const pickTotal = () => Object.values(current.sel).reduce((a, b) => a + b, 0);
  const pickMax = (p, c) => (free(p, current.mode || 'ecer') ? 9999 : c.stock);
  const CART_ICO = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L20.5 8H6.2"/><circle cx="10" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/><path d="M13 9v4M11 11h4"/></svg>';
  function renderPick() {
    syncSel();
    const p = current.product, m = current.mode || 'ecer', names = Object.keys(current.sel);
    $('#pdPick').innerHTML = names.map((n) => { const c = p.colors.find((x) => x.name === n) || {}; return `<div class="pick-row">
        <i style="background:${esc(c.hex)}"></i><span>${esc(n)}<small>${poOf(p, m) ? 'PO' : p.stockOff ? 'cek stok WA' : `stok ${c.stock}`}</small></span>
        <div class="qty"><button type="button" data-pdec="${esc(n)}" aria-label="Kurangi">−</button><input type="number" min="1" inputmode="numeric" data-pq="${esc(n)}" value="${current.sel[n]}" aria-label="Jumlah ${esc(n)}" /><button type="button" data-pinc="${esc(n)}" aria-label="Tambah" ${current.sel[n] >= pickMax(p, c) ? 'disabled' : ''}>+</button></div>
        <button type="button" class="link-btn" data-prm="${esc(n)}" aria-label="Hapus ${esc(n)}">×</button></div>`; }).join('');
    const total = pickTotal(), mn = modeMin(p, m), already = modeQty(p.id, m), need = Math.max(0, mn - already);
    const ok = total > 0; // minimal pesanan dicek di keranjang, bukan di pilihan warna
    $('#pdPickSum').innerHTML = !names.length ? `Pilih warna dulu${p.colors.length > 1 && m !== 'ecer' ? ' (boleh lebih dari satu)' : ''}.`
      : `Total <b>${total} pcs</b> · ${rupiah(unitPrice(p, m) * total)}`;
    $('#addToCart').disabled = $('#buyNow').disabled = !ok;
    $('#addToCart').innerHTML = CART_ICO + '<span>Keranjang</span>'; $('#addToCart').title = poOf(p, m) ? 'Masukkan keranjang (PO)' : 'Masukkan keranjang';
    $('#buyNow').hidden = false; $('#pdHaveAcc').hidden = true; if (!locked(p, m)) $('#pdLogin').hidden = true;
    { const box = $('#pdInCart'); if (box) { box.hidden = !current.linked; box.innerHTML = current.linked ? '🛒 Warna &amp; jumlah di atas adalah <b>isi keranjang kamu</b>. Ubah jumlahnya di sini, keranjang langsung ikut berubah. <button type="button" class="link-btn" id="pdSeeCart">Lihat keranjang →</button>' : ''; } }
    { const mb = member(), on = needsMember(p, m) && isMemberOf(m);
      $('#pdWho').hidden = !on;
      if (on) $('#pdWho').innerHTML = `✓ Masuk sebagai mitra${mb.regType ? ' (' + esc(mb.regType) + ')' : ''} · harga ${esc(REG_TYPE[m])}${mb.store && m === 'pl' ? ' · ' + esc(mb.store) : ''}${mb.name ? ' · ' + esc(mb.name) : ''} · ${esc(mb.phone || '')} <button type="button" class="link-btn" id="pdLogout">Keluar</button>`; }
    if (needBrand(m) && !locked(p, m) && !$('#pdBrand').value.trim()) {
      $('#addToCart').disabled = $('#buyNow').disabled = true;
      $('#pdPickSum').innerHTML += ` · <span class="short">isi ${m === 'pl' ? 'nama brand' : 'nama kamu / toko'} dulu</span>`;
    }
    if (locked(p, m)) {
      $('#pdPickSum').innerHTML = `🔒 Harga <b>${MODE_LABEL[m]}</b> khusus mitra terdaftar. Daftar dulu (gratis), setelah itu produk bisa dimasukkan ke keranjang.`;
      $('#addToCart').disabled = false; $('#addToCart').innerHTML = `🔒 Daftar ${REG_TYPE[m]} dulu`; $('#addToCart').title = ''; $('#buyNow').hidden = true;
      $('#pdHaveAcc').hidden = false; $('#pdPick').innerHTML = '';
    }
  }

  /* ---------- Cart ---------- */
  const saveCart = () => { try { sessionStorage.setItem('alawa_cart_tab', JSON.stringify(cart)); } catch (e) {} renderCart(); };
  const findVariant = (it) => {
    const p = catalog.products.find((x) => x.id === it.id);
    return p ? { p, c: p.colors.find((c) => c.name === it.color) } : {};
  };

  /* Halaman produk = editor isi keranjang: warna & jumlah yang sudah di keranjang langsung tampil dan bisa diubah */
  function loadSel() {
    const p = current.product, m = current.mode || 'ecer', items = cart.filter((x) => x.id === p.id && modeOf(x) === m);
    current.sel = {}; items.forEach((x) => { current.sel[x.color] = (current.sel[x.color] || 0) + x.qty; });
    current.linked = items.length > 0 && !locked(p, m);
    if (items.length) { current.color = items[0].color; const br = items.find((x) => x.brand); if (br) $('#pdBrand').value = br.brand; }
  }
  function syncSel() {
    const p = current.product, m = current.mode || 'ecer'; if (!current.linked || locked(p, m)) return;
    const brand = needBrand(m) ? $('#pdBrand').value.trim() : ''; if (needBrand(m) && !brand) return;
    const keep = cart.filter((x) => !(x.id === p.id && modeOf(x) === m)), add = Object.entries(current.sel).filter(([, q]) => q > 0).map(([color, qty]) => ({ id: p.id, color, qty, mode: m, ...(brand ? { brand } : {}) }));
    const sig = (l) => JSON.stringify(l.filter((x) => x.id === p.id && modeOf(x) === m).map((x) => [x.color, x.qty, x.brand || '']).sort());
    if (sig(cart) === sig(add)) return;
    cart = [...keep, ...add]; saveCart();
    if (!add.length) current.linked = false;
  }
  function addToCart(buy) {
    const p = current.product, mode = current.mode || 'ecer';
    if (locked(p, mode)) return goRegister(mode);
    const brand = needBrand(mode) ? $('#pdBrand').value.trim() : '';
    if (needBrand(mode) && !brand) { $('#pdBrand').focus(); return toast(mode === 'pl' ? 'Isi nama brand kamu dulu' : 'Isi nama kamu / toko dulu'); }
    const names = Object.keys(current.sel); if (!names.length) return toast('Pilih warna dulu');
    if (current.linked) { syncSel(); toast('Keranjang diperbarui'); if (buy === true) { hideProduct(); if (history.state && history.state.pd) history.back(); openCart(); if (!shortOf().length) cartStep(2); } return; }
    let cut = false, added = 0;
    names.forEach((color) => {
      const c = p.colors.find((x) => x.name === color); let qty = current.sel[color];
      const existing = cart.find((x) => x.id === p.id && x.color === color && modeOf(x) === mode && (x.brand || '') === brand);
      const already = existing ? existing.qty : 0;
      if (!free(p, mode) && already + qty > c.stock) { qty = c.stock - already; cut = true; }
      if (qty <= 0) return;
      added += qty;
      if (existing) existing.qty += qty; else cart.push({ id: p.id, color, qty, mode, ...(brand ? { brand } : {}) });
    });
    if (!added) return toast('Stok warna yang dipilih sudah habis di keranjang');
    toast(cut ? 'Sebagian jumlah disesuaikan dengan stok tersedia' : `${added} pcs ${p.name}${names.length === 1 ? ' · ' + names[0] : ` (${names.length} warna)`} masuk keranjang`);
    saveCart();
    if (buy !== true) { loadSel(); renderProductColor(); return; } // tetap di halaman produk; isi keranjang tampil & bisa diubah
    hideProduct();
    if (history.state && history.state.pd) history.back();
    if (buy === true) { openCart(); if (!shortOf().length) cartStep(2); }
  }

  function renderCart() {
    // Bersihkan item yang produknya tak ada lagi
    cart = cart.filter((it) => findVariant(it).c);
    const count = cart.reduce((s, it) => s + it.qty, 0);
    $('#cartCount').textContent = count; if ($('#pdTopCount')) $('#pdTopCount').textContent = count;
    let total = 0;
    $('#cartItems').innerHTML = cart.length ? cart.map((it, i) => {
      const { p, c } = findVariant(it);
      const m = modeOf(it), unit = unitPrice(p, m), tier = false, need = 0;
      total += unit * it.qty;
      return `<div class="cart-item">
        <img src="${img(p, it.color)}" alt="" />
        <div>
          <h4>${esc(p.name)}</h4>
          <small>${esc(it.color)} · ${rupiah(unit)}${tier ? '<span class="cart-tier">harga reseller</span>' : ''}${m !== 'ecer' ? `<span class="cart-tier">${MODE_LABEL[m]}</span>` : ''}${it.brand ? `<span class="cart-tier">Brand: ${esc(it.brand)}</span>` : ''}${poOf(p, m) ? `<span class="cart-tier">PO ${poOf(p, m)} hari</span>` : ''}</small>
          ${modeQty(p.id, m) < modeMin(p, m) && cart.findIndex((x) => x.id === p.id && modeOf(x) === m) === i ? `<span class="cart-hint cart-min">Minimal beli ${modeMin(p, m)} pcs${m !== 'ecer' ? ' ' + MODE_LABEL[m].toLowerCase() : ''}, kurang ${modeMin(p, m) - modeQty(p.id, m)} pcs lagi (boleh campur warna)</span>` : ''}
          ${need > 0 ? `<span class="cart-hint">Tambah ${need} pcs lagi untuk harga reseller ${rupiah(p.resellerPrice)}</span>` : ''}
          <div class="qty">
            <button data-dec="${i}">−</button>
            <input value="${it.qty}" readonly />
            <button data-inc="${i}" ${it.qty >= c.stock && !free(p, m) ? 'disabled' : ''}>+</button>
          </div>
        </div>
        <div style="text-align:right">
          <strong>${rupiah(unit * it.qty)}</strong><br />
          <button class="link-btn" data-remove="${i}">Hapus</button>
        </div>
      </div>`;
    }).join('') : '<div class="cart-empty">Keranjang masih kosong.</div>';
    $('#cartTotal').textContent = rupiah(total);
    const min = catalog.settings.freeShipMin || 0;
    $('#shipNote').textContent = !min ? '' : count >= min
      ? '✓ Pesananmu dapat gratis ongkir!'
      : `Tambah ${min - count} pcs lagi untuk gratis ongkir.`;
    $('#shipNote').hidden = !min || !cart.length;
    $('#cartNext').hidden = !cart.length;
    $('#cartNext').classList.toggle('is-blocked', shortOf().length > 0);
    { const box = $('#cartFirstNote') || (() => { const d = document.createElement('div'); d.id = 'cartFirstNote'; d.className = 'cart-first'; $('#shipNote').before(d); return d; })();
      const fs = firstShort(); box.hidden = !fs.length;
      box.innerHTML = fs.map((x) => `🎉 <b>Order pertama mitra</b> minimal ${FIRST_MIN()} pcs (boleh campur produk, warna &amp; jenis harga) — kurang <b>${x.need} pcs</b> lagi. Setelah pesanan ini dikonfirmasi, kamu dapat akun mitra untuk jualan.`).join('<br>'); }
    if (!cart.length) cartStep(1);
  }

  /* Keranjang 2 langkah: 1 = daftar pesanan, 2 = data penerima + pembayaran */
  // hanya metode yang sudah ada nomor rekening / gambar QRIS-nya (supaya pembeli tahu harus transfer ke mana)
  const payList = () => Alawa.payMethods(catalog.settings).filter((m) => m.on && (m.kind === 'qris' ? !!m.qris : !!String(m.number || '').trim()));
  function cartStep(n) {
    $('#cartStep1').hidden = n !== 1;
    $('#checkoutForm').hidden = n !== 2;
    $('#cartBack').hidden = n !== 2;
    $('#cartTitle').textContent = n === 2 ? 'Checkout' : 'Keranjang Belanja';
    $('#cartDrawer').classList.toggle('co-page', n === 2);
    syncUrl();
    if (n !== 2) return;
    let total = 0, pcs = 0;
    // ringkas: 1 baris per produk + jenis (bukan per warna)
    const groups = new Map();
    cart.forEach((it) => {
      const { p } = findVariant(it), m = modeOf(it), k = p.id + '|' + m + '|' + (it.brand || '');
      const g = groups.get(k) || { p, m, brand: it.brand, qty: 0, sub: 0, colors: [] };
      g.qty += it.qty; g.sub += unitPrice(p, m) * it.qty; g.colors.push(it.color);
      groups.set(k, g); total += unitPrice(p, m) * it.qty; pcs += it.qty;
    });
    const lines = [...groups.values()].map((g) => `<div class="co-item">
        <img src="${img(g.p, g.colors[0])}" alt="" />
        <div><b>${esc(g.p.name)}</b>
          <small>${esc(MODE_LABEL[g.m])}${g.brand ? ` · Brand: ${esc(g.brand)}` : ''}${poOf(g.p, g.m) ? ` · PO ${poOf(g.p, g.m)} hari` : ''}</small>
          <small>${g.colors.length} warna · Jumlah: ${g.qty}</small></div>
        <span>${rupiah(g.sub)}</span></div>`).join('');
    co.lines = lines; co.total = total; co.pcs = pcs;
    const pays = payList(), form = $('#checkoutForm');
    if (!pays.find((m) => m.key === co.pay)) co.pay = (pays[0] || {}).key || '';
    $('#paySection').hidden = !pays.length;
    renderShip(); syncPay();
    $('#checkoutForm .drawer-body').scrollTop = 0;
    const mb = member();
    if (window.alawaAbRender) window.alawaAbRender();
    const fe = form.elements;
    if (mb) { if (!fe.name.value && mb.name) fe.name.value = mb.name; if (!fe.phone.value && mb.phone) fe.phone.value = mb.phone; }
    setTimeout(() => { const t = fe.name.value ? fe.city : fe.name; if (t && t.offsetParent) t.focus(); }, 60);
  }

  /* ---------- Checkout: pengiriman, pembayaran, ringkasan ---------- */
  const co = { pay: '', ship: -1, ins: false, pick: '', shipPick: -1, insPick: false, more: true, total: 0, pcs: 0, lines: '' };
  const QRIS_LOGO = '<svg class="qris-logo" viewBox="0 0 62 24" role="img" aria-label="QRIS"><path d="M1.5 7V1.5H7M60.5 17v5.5H55" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="31" y="18.6" text-anchor="middle" textLength="50" lengthAdjust="spacingAndGlyphs" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="18" fill="currentColor">QRIS</text></svg>';
  const PAY_ICON = { seabank: ['#FF6A13', 'S'], bca: ['#0060AF', 'BCA'], bsi: ['#00A39D', 'BSI'], bri: ['#00529C', 'BRI'], mandiri: ['#003D79', 'M'], bni: ['#F15A23', 'BNI'],
    shopeepay: ['#EE4D2D', 'S'], gopay: ['#00AED6', 'G'], ovo: ['#4C3494', 'OVO'], dana: ['#118EEA', 'D'], linkaja: ['#E82529', 'L'] };
  const payIcon = (m) => {
    const k = String(m.name || '').toLowerCase().replace(/[^a-z]/g, ''), ic = PAY_ICON[k];
    if (ic) return `<i class="pay-ic" style="background:${ic[0]}"${ic[1].length > 2 ? ' data-long' : ''}>${ic[1]}</i>`;
    const bank = m.kind !== 'ewallet';
    return `<i class="pay-ic gen">${bank ? '<svg viewBox="0 0 24 24"><path d="M3 10h18M5 10v8m4.7-8v8m4.6-8v8M19 10v8M3 20h18M12 3l9 5H3z"/></svg>' : '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M16 12.5h2M3 9h15V6"/></svg>'}</i>`;
  };
  const PAY_IMG = { seabank: 1, shopeepay: 1, bca: 1, bsi: 1, dana: 1, gopay: 1 };
  const payLogo = (m) => { const k = String(m.name || '').toLowerCase().replace(/[^a-z]/g, ''); return PAY_IMG[k] ? `<img class="pay-img pay-img-${k}" src="img/pay/${k}.png" alt="${esc(m.name)}" />` : payLogo0(m); };
  const payLogo0 = (m) => m.kind === 'qris' ? QRIS_LOGO : `<span class="pay-brand">${payIcon(m)}<b class="pay-word">${esc(m.name)}</b></span>`;
  const shipOpts = () => (catalog.settings.shipping || []).filter((x) => x && x.name);
  const freeShip = () => { const min = catalog.settings.freeShipMin || 0; return !!(min && co.pcs >= min); };
  const shipPrice = (o) => (freeShip() ? 0 : +o.price || 0);
  const insFee = () => +catalog.settings.shipInsurance || 0;
  const shipCost = () => { const o = shipOpts()[co.ship]; return o ? shipPrice(o) + (co.ins && insFee() ? insFee() : 0) : 0; };
  const addrOk = () => { const f = $('#checkoutForm'); return f.area.value.trim().length >= 3 && f.city.value.trim().length >= 5; };
  const cheapest = () => { const l = shipOpts(); let k = -1; l.forEach((o, i) => { if (k < 0 || shipPrice(o) < shipPrice(l[k])) k = i; }); return k; };
  // kurir pilihan pembeli (ongkir dicek admin): [kunci, nama, warna latar, warna teks, logo]
  const KURIR = [['jnt', 'J&T Express', '#E3001B', '#fff', 'J&amp;T', 'EZ (2 - 4 hari)'], ['jne', 'JNE', '#00428D', '#fff', 'JNE', 'Reguler (2 - 4 hari)'], ['gosend', 'GoSend', '#00AA13', '#fff', 'GoSend', 'Instan / Sameday (hari ini)'], ['lion', 'Lion Parcel', '#E31E24', '#fff', 'LION', 'Reg Pack (2 - 3 hari)']];
  co.kurir = (() => { try { return sessionStorage.getItem('alawa_kurir') || ''; } catch (e) { return ''; } })();
  const kurirName = () => (KURIR.find((x) => x[0] === co.kurir) || [])[1] || '';
  /* GoSend hanya untuk alamat dalam jarak tertentu dari toko (Pengaturan → titik lokasi toko & jarak maks) */
  const gsDist = {};
  const gsKey = () => { const f = $('#checkoutForm'); return f.elements.pin.value || f.elements.area.value; };
  function gsCheck() {
    const sp = catalog.settings.storePin, key = gsKey();
    if (!sp || !key || key in gsDist) return;
    gsDist[key] = null; // sedang dihitung
    const [sa, so] = sp.split(',').map(Number);
    const coords = /^-?\d+\.\d+,-?\d+\.\d+$/.test(key) ? Promise.resolve(key.split(',').map(Number))
      : fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=id&q=${encodeURIComponent(key.replace(/Kab\. /, ''))}`).then((r) => r.json()).then((d) => (d && d[0] ? [+d[0].lat, +d[0].lon] : null));
    coords.then((c) => {
      if (!c) return Infinity;
      const R = 6371, rad = (x) => x * Math.PI / 180, dLa = rad(c[0] - sa), dLo = rad(c[1] - so);
      const air = 2 * R * Math.asin(Math.sqrt(Math.sin(dLa / 2) ** 2 + Math.cos(rad(sa)) * Math.cos(rad(c[0])) * Math.sin(dLo / 2) ** 2));
      // jarak jalan (OSRM); bila gagal pakai jarak lurus x 1.3
      return fetch(`https://router.project-osrm.org/route/v1/driving/${so},${sa};${c[1]},${c[0]}?overview=false`).then((r) => r.json())
        .then((j) => (j && j.routes && j.routes[0] ? j.routes[0].distance / 1000 : air * 1.3)).catch(() => air * 1.3);
    }).catch(() => Infinity).then((km) => { gsDist[key] = km; renderShip(); });
  }
  const gsOk = () => { const km = gsDist[gsKey()]; return typeof km === 'number' && km <= (+catalog.settings.gosendMaxKm || 10); };
  const kurirAvail = () => KURIR.filter((k) => k[0] !== 'gosend' || gsOk());
  const kurirLogo = (k) => `<span class="kurir-logo kurir-img"><img src="img/kurir/${k[0]}.png" alt="${k[1]}" /></span>`;
  const kurirRow = (k, rec) => `<div class="ship-opt kurir-opt ${co.kurirPick === k[0] ? 'on' : ''}" data-kurir-opt="${k[0]}"><span class="radio"></span>${kurirLogo(k)}
      <span class="ship-txt"><b>${k[1]}</b><small>${k[5]}</small>${rec ? '<i class="ship-rec">Rekomendasi</i>' : ''}</span><span class="ship-price">Dicek admin</span></div>`;
  function drawKurirPop() {
    const [first, ...rest] = kurirAvail();
    $('#shipList').innerHTML = `<p class="ship-sec">Direkomendasikan untukmu!</p>${kurirRow(first, true)}
      <button type="button" class="ship-more ${co.more ? 'open' : ''}" data-kurir-more>Lainnya <svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg></button>${co.more ? `<div class="ship-rest">${rest.map((k) => kurirRow(k)).join('')}</div>` : ''}`;
    $('#shipPop [data-ship-ok]').disabled = !co.kurirPick;
  }
  function renderShip() {
    const l = shipOpts(), box = $('#shipBox');
    if (co.ship >= l.length) co.ship = -1;
    if (!l.length) {
      gsCheck(); if (co.kurir === 'gosend' && !gsOk()) co.kurir = '';
      const k = KURIR.find((x) => x[0] === co.kurir);
      box.innerHTML = `<button type="button" class="pay-pick ship-pick kurir-pick" id="kurirPick">${k ? kurirLogo(k) : '<span class="ship-ico"><svg viewBox="0 0 24 24"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/></svg></span>'}
        <span class="ship-txt"><small class="kurir-cap">Metode Pengiriman</small><b>${k ? k[1] : 'Pilih kurir'}</b>${k ? `<small>${k[5]}</small>` : ''}</span>
        <span class="ship-price">${k ? 'Dicek admin' : ''}</span><span class="pay-chev" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span></button>`;
    }
    else if (!addrOk()) box.innerHTML = '<div class="co-hint">Lengkapi rincian alamat untuk melihat metode pengiriman yang tersedia.</div>';
    else {
      if (co.ship < 0) co.ship = cheapest();
      const o = l[co.ship];
      box.innerHTML = `<button type="button" class="pay-pick ship-pick" id="shipPick"><span class="ship-ico"><svg viewBox="0 0 24 24"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/></svg></span>
        <span class="ship-txt"><b>${esc(o.name)}</b><small>${esc([o.service, o.eta ? `(${o.eta})` : ''].filter(Boolean).join(' '))}${co.ins && insFee() ? ' · + asuransi' : ''}</small></span>
        <span class="ship-price">${shipPrice(o) ? rupiah(shipPrice(o)) : 'Gratis'}</span><span class="pay-chev" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span></button>`;
    }
    renderSummary();
  }
  function renderSummary() {
    const l = shipOpts(), o = l[co.ship], cost = shipCost();
    const shipTxt = !l.length ? (kurirName() ? 'Dicek admin' : '-') : !addrOk() || !o ? 'Lengkapi alamat' : cost ? rupiah(cost) : 'Gratis';
    $('#coSummary').innerHTML = `<div class="co-items">${co.lines}</div>
      <button type="button" class="link-btn co-edit" id="coEdit">Ubah pesanan</button>
      <div class="co-row"><span>Subtotal · ${co.pcs} barang</span><span>${rupiah(co.total)}</span></div>
      <div class="co-row"><span>Pengiriman</span><span>${shipTxt}</span></div>
      <div class="co-row co-grand"><span>Total Pembayaran</span><b>${rupiah(co.total + cost)}</b></div>`;
  }
  function shipRow(o, i) {
    const on = co.shipPick === i, ins = insFee();
    return `<div class="ship-opt ${on ? 'on' : ''}" data-ship="${i}">
      <span class="radio"></span>
      <span class="ship-txt"><b>${esc(o.name)}</b><small>${esc([o.service, o.eta ? `(${o.eta})` : ''].filter(Boolean).join(' '))}</small></span>
      <span class="ship-price">${shipPrice(o) ? rupiah(shipPrice(o)) : 'Gratis'}</span>
      ${on && ins ? `<label class="ship-ins" data-ins><input type="checkbox" ${co.insPick ? 'checked' : ''} /><span><b>Pengembalian penuh dengan asuransi</b><small>Lindungi pesanan dengan asuransi pengiriman.</small></span><em>+${rupiah(ins)}</em></label>` : ''}
    </div>`;
  }
  function drawShipPop() {
    const l = shipOpts(), k = cheapest();
    const rest = l.map((o, i) => i === k ? '' : shipRow(o, i)).join('');
    $('#shipList').innerHTML = `<p class="ship-sec">Direkomendasikan untukmu!</p>${shipRow(l[k], k).replace('</span>\n      <span class="ship-price">', '<i class="ship-rec">Rekomendasi</i></span>\n      <span class="ship-price">')}
      ${rest ? `<button type="button" class="ship-more ${co.more ? 'open' : ''}" data-ship-more>Lainnya <svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg></button>${co.more ? `<div class="ship-rest">${rest}</div>` : ''}` : ''}`;
  }
  function drawPayPop() {
    const l = payList(), main = l.filter((m) => m.kind === 'qris'), other = l.filter((m) => m.kind !== 'qris');
    const tile = (m) => `<button type="button" class="pay-tile ${co.pick === m.key ? 'on' : ''}" data-pay-key="${esc(m.key)}" title="${esc(m.info || m.name)}">${payLogo(m)}</button>`;
    const GROUPS = [['bank', 'Transfer Bank / Debit'], ['ewallet', 'E-Wallet']];
    co.payOpen = co.payOpen || {};
    const groups = GROUPS.map(([k, label]) => [k, label, other.filter((m) => (m.kind === 'ewallet' ? 'ewallet' : 'bank') === k)]).filter(([, , l]) => l.length);
    $('#payList').innerHTML = (main.length ? `<div class="pay-tiles">${main.map(tile).join('')}</div>` : '') +
      groups.map(([k, label, l]) => { const open = !!co.payOpen[k], chosen = l.find((m) => m.key === co.pick);
        return `<div class="pay-group ${open ? 'open' : ''}"><button type="button" class="pay-group-head" data-pay-group="${k}"><b>${label}</b><small>${chosen ? `Dipilih: <b>${esc(chosen.name)}</b>` : l.map((m) => esc(m.name)).join(', ')}</small><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button>
          ${open ? `<div class="pay-tiles">${l.map(tile).join('')}</div>` : ''}</div>`; }).join('');
    $('#payPop [data-pay-ok]').disabled = !co.pick;
  }
  function syncPay() {
    const m = payList().find((x) => x.key === co.pay);
    $('#payPickLogo').innerHTML = m ? payLogo(m) : '';
    $('#payPickName').textContent = m ? m.name : 'Pilih metode';
  }

  /* Petunjuk bayar di popup setelah pesan */
  function payBox(m, total, freeShip, waAdmin) {
    if (!m) return '';
    const acc = m.number ? `<div class="pay-acc"><span>${esc(m.number)}</span><button type="button" class="pay-copy" data-copy-pay="${esc(m.number)}">Salin</button></div>
      ${m.holder ? `<div class="muted small">a.n. <b>${esc(m.holder)}</b></div>` : ''}` : '';
    const qr = m.kind === 'qris' && m.qris ? `<img src="${m.qris}" alt="QRIS ${esc(catalog.settings.storeName)}" />
      <a class="pay-copy" style="justify-self:center;text-decoration:none;color:inherit" href="${m.qris}" download="QRIS-${esc(catalog.settings.storeName)}.png">Simpan gambar QRIS</a>` : '';
    return `<div class="pay-box">
      <div class="pay-amount"><span>Bayar via <b style="font-size:inherit">${esc(m.name)}</b></span><b>${rupiah(total)}</b></div>
      ${qr}${acc}
      ${!qr && !acc ? '<p class="pay-note">Admin akan mengirim nomor rekening / QRIS lewat WhatsApp.</p>' : ''}
      <p class="pay-note">${freeShip ? 'Total di atas sudah termasuk ongkir.' : 'Total di atas <b>belum termasuk ongkir</b>. Admin akan mengonfirmasi ongkir lewat WhatsApp — bayar setelah total akhir dikonfirmasi.'}</p>
      ${waAdmin ? `<div class="proof">
        <label class="proof-pick"><input type="file" accept="image/*" data-proof-file hidden /><span class="proof-ph">📷 Upload foto bukti bayar</span><img class="proof-img" alt="Bukti bayar" hidden /></label>
        <button type="button" class="btn btn-primary btn-block" data-proof-send data-wa="${esc(waAdmin)}" disabled style="margin:0;min-width:0">Kirim bukti ke WhatsApp admin</button>
      </div>` : ''}
    </div>`;
  }

  /* Kirim ke Google Sheets -> { ok, code: 'WEB-0001' } */
  async function sendOnline(api, body) {
    // maks. 25 detik: bila Google lambat, pesanan tetap lanjut lewat WhatsApp (tidak menunggu lama)
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 25000);
    const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal }).finally(() => clearTimeout(t));
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || 'gagal');
    return j;
  }

  /* Popup terima kasih */
  function showThanks({ title, html, warn }) {
    $('#thanksTitle').textContent = title;
    $('#thanksBody').innerHTML = html;
    $('#thanksIcon').textContent = warn ? '!' : '✓';
    $('#thanksIcon').classList.toggle('warn', !!warn);
    $('#thanksModal').hidden = false; document.body.style.overflow = 'hidden';
    thanksLock(!!$('#thanksBody [data-proof-send]'));
    setTimeout(() => $('#thanksModal [data-close-thanks].btn').focus(), 50);
  }
  // popup terkunci sampai pembeli mengirim foto bukti bayar
  function thanksLock(on) {
    const m = $('#thanksModal'), b = $('#thanksModal [data-close-thanks].btn');
    m.classList.toggle('locked', on); b.disabled = on; b.textContent = on ? 'Kirim bukti bayar dulu' : 'Oke, lanjut belanja';
  }
  const closeThanks = () => { if ($('#thanksModal').classList.contains('locked')) return; $('#thanksModal').hidden = true; document.body.style.overflow = ''; };
  let proofFile = null;
  // perkecil foto (maks. 1280px, JPEG) supaya cepat diunggah & hemat Drive
  const shrink = (file) => new Promise((ok, no) => {
    const im = new Image(); im.onload = () => {
      const k = Math.min(1, 1280 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      ok(c.toDataURL('image/jpeg', 0.82)); URL.revokeObjectURL(im.src);
    }; im.onerror = no; im.src = URL.createObjectURL(file);
  });
  document.addEventListener('change', (e) => {
    if (!e.target.matches('[data-proof-file]')) return;
    proofFile = e.target.files && e.target.files[0]; if (!proofFile) return;
    const box = e.target.closest('.proof'), img = box.querySelector('.proof-img');
    img.src = URL.createObjectURL(proofFile); img.hidden = false; box.querySelector('.proof-ph').textContent = 'Ganti foto';
    box.querySelector('[data-proof-send]').disabled = false;
  });
  document.addEventListener('click', (e) => {
    const rt = e.target.closest('[data-proof-retry]');
    if (rt) { const box = rt.closest('.proof'), send = box.querySelector('[data-proof-send]'); box.querySelector('.proof-ask').remove(); send.hidden = false; send.click(); return; }
    if (e.target.closest('[data-proof-yes]')) { thanksLock(false); if (window.alawaProofSent) window.alawaProofSent(); return; }
    const no = e.target.closest('[data-proof-no]'); if (!no) return;
    const box = no.closest('.proof'), send = box.querySelector('[data-proof-send]');
    box.querySelector('.proof-ask').remove(); send.hidden = false; send.click();
  });
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-proof-send]'); if (!btn || !proofFile || btn.dataset.busy) return;
    const wa = btn.dataset.wa, api = catalog.settings.orderApi, o = window.alawaOrder && window.alawaOrder();
    // 1) foto diunggah ke Google Drive toko (lewat Apps Script); link fotonya ikut di pesan WhatsApp
    if (api && o && /^WEB-\d+$/.test(o.code || '')) { // pesanan yang tercatat di Google Sheet
      btn.dataset.busy = '1'; const label = btn.textContent; btn.textContent = 'Mengunggah bukti…'; btn.disabled = true;
      try {
        const image = await shrink(proofFile);
        const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 30000);
        const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ kind: 'proof', code: o.code, phone: o.buyer.phone, channel: 'Website', sku: [...new Set((o.items || []).map((i) => i.sku).filter(Boolean))].join('+'), image }), signal: ctl.signal }).finally(() => clearTimeout(tm));
        const j = await r.json(); if (!j.ok || !j.url) throw new Error(j.error || 'gagal');
        const text = decodeURIComponent((wa.split('?text=')[1] || '').replace(/\+/g, ' ')) + `\n${j.url}\n(No. pesanan ${o.code})`;
        const link = wa.split('?')[0] + '?text=' + encodeURIComponent(text);
        // tombol jadi link WhatsApp asli: diketuk langsung oleh pembeli, jadi tidak pernah membuka halaman kosong (iPhone)
        thanksLock(false); if (window.alawaProofSent) window.alawaProofSent(true, link);
      } catch (err) {
        // unggah ke Drive gagal (mis. internet / server) -> tetap bisa kirim manual lewat WhatsApp admin
        btn.textContent = label; btn.disabled = false; btn.hidden = true;
        const box = btn.closest('.proof'); box.querySelector('.proof-ask')?.remove();
        box.insertAdjacentHTML('beforeend', `<div class="proof-ask"><p>Foto belum bisa diunggah otomatis. Ketuk tombol di bawah, <b>lampirkan foto bukti bayar</b> di chat WhatsApp admin, lalu tekan <b>Kirim</b>.</p>
          <a class="btn btn-primary btn-block" href="${esc(wa)}" target="_blank" rel="noopener">Buka WhatsApp admin</a>
          <div><button type="button" class="btn btn-ghost" data-proof-retry>Coba unggah lagi</button><button type="button" class="btn btn-primary" data-proof-yes>Sudah terkirim</button></div></div>`);
      }
      delete btn.dataset.busy; return;
    }
    // 2) tanpa Google Sheet: buka chat WA admin, foto dilampirkan manual, lalu konfirmasi
    window.open(wa, '_blank');
    const box = btn.closest('.proof');
    box.querySelector('.proof-ask')?.remove();
    box.insertAdjacentHTML('beforeend', `<div class="proof-ask"><p>Di chat WhatsApp admin yang terbuka, <b>lampirkan foto bukti bayar</b> lalu tekan <b>Kirim</b>.<br>Sudah terkirim?</p>
      <div><button type="button" class="btn btn-ghost" data-proof-no>Belum, buka lagi</button><button type="button" class="btn btn-primary" data-proof-yes>Sudah terkirim</button></div></div>`);
    btn.hidden = true;
  });

  async function checkout(e) {
    e.preventDefault();
    const form = e.target, f = new FormData(form);
    const s = catalog.settings;
    const admin = (s.whatsapp || [])[Number(f.get('admin')) || 0] || (s.whatsapp || [])[0];
    if (!s.orderApi && !admin) return toast('Nomor WhatsApp admin belum diatur');
    const btn = form.querySelector('[type=submit]');
    // tanpa Google Sheets: pesanan dikirim lewat chat WA ke admin (tab dibuka saat klik agar tidak diblokir browser)
    const waTab = s.orderApi ? null : window.open('', '_blank');
    btn.disabled = true; const label = btn.textContent; btn.textContent = 'Mengirim pesanan…';

    const items = cart.map((it) => { const { p } = findVariant(it); return { productId: p.id, name: itemName(p, modeOf(it), it.brand), color: it.color, qty: it.qty, price: unitPrice(p, modeOf(it)) }; });
    const total = items.reduce((a, i) => a + i.price * i.qty, 0);
    const count = items.reduce((a, i) => a + i.qty, 0);
    const pay = payList().find((m) => m.key === co.pay) || null;
    const so = shipOpts()[co.ship], ship = so && addrOk() ? shipCost() : 0;
    if (window.alawaAddrAutoSave) window.alawaAddrAutoSave();
    if (!so && !kurirName()) { toast('Pilih kurir pengiriman dulu'); $('#shipBox').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    const courier = so ? `${so.name}${so.service ? ' ' + so.service : ''}${co.ins && insFee() ? ' + asuransi' : ''}` : '';
    const buyer = { name: f.get('name'), phone: f.get('phone'), city: (() => { const g = (k) => String(f.get(k) || '').trim(), rt = g('rt'), rw = g('rw'); return [g('city'), rt || rw ? `RT ${rt || '-'}/RW ${rw || '-'}` : '', g('area'), g('zip')].filter(Boolean).join(', '); })(), note: f.get('note') || '' };
    const pinV = String(f.get('pin') || '');
    const mbr = member(), usedModes = [...new Set(cart.map(modeOf).filter((m) => m !== 'ecer'))];
    const partnerNote = mbr && usedModes.length ? `Mitra ${mbr.regType || ''}${mbr.first && mbr.first.length ? ' (order pertama)' : ''} beli harga ${usedModes.map((m) => REG_TYPE[m]).join(' + ')}`.replace(/\s+/g, ' ') : '';
    const noteOut = [partnerNote, pay ? `Bayar via ${pay.name}` : '', courier ? `Kirim: ${courier} ${ship ? rupiah(ship) : 'gratis'}` : kurirName() ? `Kurir: ${kurirName()} (ongkir dicek admin)` : '', buyer.note, pinV ? `Peta: https://maps.google.com/?q=${pinV}` : ''].filter(Boolean).join(' · ');
    const freeShip = !!courier; // ongkir sudah dihitung (kurir berharga); selain itu ongkir dicek admin

    let res = null;
    if (s.orderApi) {
      try { res = await sendOnline(s.orderApi, { ...buyer, note: noteOut, payMethod: pay ? pay.name : '', courier: courier || kurirName(), shipping: ship, items, total: total + ship }); }
      catch (err) { console.warn('Pesanan online gagal:', err); }
    }
    const ref = res ? res.code : 'WEB-' + Date.now().toString(36).toUpperCase().slice(-6);
    const msg = [
      `Assalamu'alaikum ${s.storeName}, saya mau pesan:`,
      `No. pesanan: ${ref}`, '',
      ...items.map((i, n) => `${n + 1}. ${i.name} — ${i.color} x${i.qty} = ${rupiah(i.price * i.qty)}`), '',
      courier ? `Subtotal: ${rupiah(total)} (${count} pcs)` : `Total: ${rupiah(total)} (${count} pcs) — belum termasuk ongkir`,
      courier ? `Ongkir (${courier}): ${ship ? rupiah(ship) : 'Gratis'}` : '', courier ? `Total: ${rupiah(total + ship)}` : '', !courier && kurirName() ? `Kurir: ${kurirName()} (ongkir dicek admin)` : '', '',
      `Nama: ${buyer.name}`, `WA: ${buyer.phone}`, `Alamat: ${buyer.city}`,
      pay ? `Pembayaran: ${pay.name}` : '',
      buyer.note ? `Catatan: ${buyer.note}` : ''
    ].join('\n');
    const waAdmin = admin && `https://wa.me/${admin.number}?text=${encodeURIComponent(msg)}`;

    btn.disabled = false; btn.textContent = label;
    if (s.orderApi && !res) {
      // Sheet tidak bisa dihubungi: keranjang tetap disimpan, tawarkan kirim lewat WA
      if (waTab) waTab.close();
      return showThanks({ warn: true, title: 'Pesanan belum terkirim',
        html: `<p>Koneksi ke server sedang bermasalah. Coba lagi sebentar lagi, atau kirim pesanan langsung lewat WhatsApp admin.</p>
          ${waAdmin ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="${waAdmin}">Kirim lewat WhatsApp</a>` : ''}` });
    }

    // Jika berjalan dengan data lokal (browser yang sama dengan admin), simpan sebagai pesanan Pending
    if (source === 'local' && DB.data) {
      DB.data.orders.unshift({
        id: Alawa.uid('o'), code: res ? ref : DB.nextOrderCode(), ref, date: Alawa.todayISO(),
        customer: buyer.name, phone: buyer.phone, city: buyer.city, channel: 'Website',
        items: items.map((i) => { const full = DB.product(i.productId); return { ...i, cost: full ? full.cost : 0 }; }),
        discount: 0, shipping: ship, total: total + ship, status: 'Pending', payment: 'Belum Bayar', payMethod: pay ? pay.name : '', note: noteOut, stockApplied: false,
        history: [{ status: 'Pending', at: Alawa.todayISO() }]
      });
      DB.save();
    }
    statusCache = null;
    // order selesai: checkout kosong lagi untuk order berikutnya (mitra yang login diisi ulang dari akunnya)
    cart = []; saveCart(); form.reset(); ['area', 'pin'].forEach((k) => { form.elements[k].value = ''; });
    try { sessionStorage.removeItem(CO_KEY); sessionStorage.removeItem('alawa_kurir'); } catch (x) {}
    co.ship = -1; co.ins = false; co.kurir = ''; $('#addrCount').textContent = '0 / 250'; form.dispatchEvent(new Event('alawa-restore')); closeCart();

    const proof = admin && pay && `https://wa.me/${admin.number}?text=${encodeURIComponent(
      `Assalamu'alaikum ${s.storeName}, saya ${buyer.name} (${buyer.phone}) sudah membayar pesanan sebesar ${rupiah(total)} via ${pay.name}. Berikut bukti pembayarannya:`)}`;
    if (!res) { if (waTab) waTab.location.href = waAdmin; else window.open(waAdmin, '_blank'); } // mode tanpa Sheet: chat WA ke admin
    if (!pay) return toast('Pesanan dikirim. Admin akan menghubungi kamu lewat WhatsApp. Terima kasih!');
    showOrderPage({
      code: res ? res.code : ref, at: Date.now(), exp: Date.now() + PAY_WINDOW_H * 3600e3, total, wa: proof || '', proofSent: false,
      pay: { name: pay.name, kind: pay.kind, number: pay.number || '', holder: pay.holder || '', qris: pay.qris || '' },
      items: items.map((i) => { const p = catalog.products.find((x) => x.id === i.productId); return { name: i.name, color: i.color, qty: i.qty, price: i.price, sku: p ? p.sku || '' : '', img: p ? img(p, i.color) : '' }; }),
      courier: courier || kurirName(), buyer: { name: buyer.name, phone: buyer.phone, city: buyer.city }
    });
  }


  /* ---------- Halaman "pesanan selesai" (bukan popup): detail bayar, hitung mundur, upload bukti ---------- */
  const PAY_WINDOW_H = 2, OD_KEY = 'alawa_order_done';
  let odTimer = 0;
  // halaman pembayaran disimpan di localStorage + cadangan di alamat (#bayar=...), jadi tetap tampil walau di-refresh
  // (juga di browser HP yang membersihkan penyimpanan, mis. dibuka dari WhatsApp/Instagram)
  const odHash = () => { const m = location.hash.match(/^#bayar=([A-Za-z0-9_-]+)$/); if (!m) return null;
    try { return JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return null; } };
  const odLoad = () => { let o = null; try { o = JSON.parse(localStorage.getItem(OD_KEY) || 'null'); } catch (e) {} return o || odHash(); };
  const odSave = (o) => {
    try { o ? localStorage.setItem(OD_KEY, JSON.stringify(o)) : localStorage.removeItem(OD_KEY); } catch (e) {}
    try {
      const h = o ? '#bayar=' + btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '';
      if (o || location.hash.startsWith('#bayar=')) history.replaceState(history.state, '', location.pathname + location.search + h);
    } catch (e) {}
  };
  const fmtLeft = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 3600)}j ${String(Math.floor(t % 3600 / 60)).padStart(2, '0')}m ${String(t % 60).padStart(2, '0')}d`; };
  const fmtWhen = (ms) => new Date(ms).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  function showOrderPage(o) { odSave(o); try { history.pushState({ od: 1 }, '', location.href); } catch (e) {} renderOrderPage(); }
  function renderOrderPage() {
    const o = odLoad(), el = $('#orderDone'); clearInterval(odTimer);
    if (!o) { el.hidden = true; document.body.classList.remove('od-open'); return; }
    const expired = !o.proofSent && Date.now() > o.exp, done = o.proofSent;
    const status = done ? 'Bukti bayar terkirim' : expired ? 'Waktu bayar habis' : 'Belum dibayar';
    const m = o.pay, cp = (v) => `<button type="button" class="od-copy" data-copy-pay="${esc(v)}" aria-label="Salin">⧉</button>`;
    el.innerHTML = `<div class="od-wrap">
      <div class="od-hero"><span class="od-heart">♡</span><h1>Terima kasih sudah berbelanja!</h1><p>Pesanan kamu di <b>${esc((catalog && catalog.settings && catalog.settings.storeName) || 'ALAWA')}</b> sudah kami terima ✨</p></div>
      <div class="od-card">
        <small class="muted">Order Saya</small>
        <div class="od-id">ID #${esc(o.code)} ${cp(o.code)}</div>
        <div class="od-row"><span>Status</span><b class="od-st ${done ? 'ok' : expired ? 'bad' : ''}">${status}</b></div>
        <div class="od-row"><span>Tanggal Pemesanan</span><span>${new Date(o.at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
        <div class="od-row"><span>Total Pembayaran</span><b>${rupiah(o.total)} ${cp(o.total)}</b></div>
        ${done ? '' : `<div class="od-row"><span>Waktu yang tersisa</span><span class="od-left"><b id="odLeft">${expired ? 'Habis' : fmtLeft(o.exp - Date.now())}</b><small>Berlaku hingga ${fmtWhen(o.exp)}</small></span></div>`}
        <p class="od-note">Total di atas <b>belum termasuk ongkir</b>. Admin akan mengirim ongkir lewat WhatsApp.</p>
      </div>
      <div class="od-card od-pay">
        <small class="muted">Ke: ${esc(m.name)}</small>
        ${m.kind === 'qris' && m.qris ? `<img class="od-qris" src="${m.qris}" alt="QRIS" />` : `<div class="od-acc">${esc(m.number)} ${cp(m.number)}</div>${m.holder ? `<small class="muted">a.n. ${esc(m.holder)}</small>` : ''}`}
        ${done ? '<p class="od-ok">✓ Terima kasih, bukti bayar sudah terunggah. Admin akan segera memproses pesananmu.</p>' + (o.waLink ? `<a class="btn btn-primary btn-block" href="${esc(o.waLink)}" target="_blank" rel="noopener">Kirim ke WhatsApp admin</a>` : '')
          : expired ? '<p class="od-bad">Waktu pembayaran sudah habis. Hubungi admin lewat WhatsApp bila masih ingin melanjutkan pesanan ini.</p>'
          : o.wa ? `<div class="proof">
            <label class="proof-pick"><input type="file" accept="image/*" data-proof-file hidden /><span class="proof-ph">📷 Upload foto bukti bayar</span><img class="proof-img" alt="Bukti bayar" hidden /></label>
            <button type="button" class="btn btn-primary btn-block" data-proof-send data-wa="${esc(o.wa)}" disabled>Kirim bukti ke WhatsApp admin</button></div>` : ''}
      </div>
      <div class="od-card">
        <h3>Ringkasan Pesanan</h3>
        ${o.items.map((i) => `<div class="od-item">${i.img ? `<img src="${esc(i.img)}" alt="" />` : '<span></span>'}<div><b>${esc(i.name)}</b><small>${esc(i.color)} · x${i.qty}</small></div><span>${rupiah(i.price * i.qty)}</span></div>`).join('')}
        <div class="od-row od-sep"><span>Subtotal · ${o.items.reduce((a, i) => a + i.qty, 0)} barang</span><span>${rupiah(o.total)}</span></div>
        <div class="od-row"><span>Ongkos Kirim</span><span>Dicek admin</span></div>
        <div class="od-row od-grand"><span>Total Pembayaran</span><b>${rupiah(o.total)}</b></div>
      </div>
      <div class="od-card">
        <h3>Rincian Pesanan</h3>
        ${o.courier ? `<p><b>Metode Pengiriman</b><br>${esc(o.courier)}</p>` : ''}
        <p><b>Alamat Penerima</b><br>${esc(o.buyer.name)}<br>${esc(o.buyer.phone)}<br>${esc(o.buyer.city)}</p>
      </div>
      <button type="button" class="btn btn-primary btn-block od-continue" data-od-close ${done || expired ? '' : 'disabled'}>${done || expired ? 'Lanjutkan berbelanja' : 'Kirim bukti bayar dulu'}</button>
      <p class="muted small" style="text-align:center">Cek status kapan saja di <b>Cek Status Pesanan</b> dengan nomor pesanan + nomor WhatsApp kamu.</p>
    </div>`;
    el.hidden = false; document.body.classList.add('od-open'); window.scrollTo(0, 0);
    if (!done && !expired) odTimer = setInterval(() => { const l = $('#odLeft'); if (Date.now() > o.exp) return renderOrderPage(); if (l) l.textContent = fmtLeft(o.exp - Date.now()); }, 1000);
  }
  window.alawaOrder = odLoad;
  window.alawaProofSent = (x, link) => { const o = odLoad(); if (!o) return; o.proofSent = true; if (link) o.waLink = link; odSave(o); renderOrderPage(); };
  document.addEventListener('click', (e) => {
    const cp = e.target.closest('#orderDone [data-copy-pay]');
    if (cp) { navigator.clipboard?.writeText(String(cp.dataset.copyPay).replace(/[^\dA-Za-z-]/g, '')); return toast('Disalin ✓'); }
    const b = e.target.closest('[data-od-close]'); if (!b || b.disabled) return;
    odSave(null); renderOrderPage();
  });
  // saat halaman dibuka/di-refresh: tampilkan halaman pembayaran segera, lalu sekali lagi setelah katalog termuat
  setTimeout(() => { const o = odLoad(); if (o) odSave(o); try { renderOrderPage(); } catch (e) {} ready.then(() => { if (odLoad()) renderOrderPage(); }); }, 0);
  // tombol Kembali / geser-kembali di HP tidak menutup halaman pembayaran: hanya "Lanjutkan berbelanja" yang menutupnya
  window.addEventListener('popstate', () => {
    const o = odLoad(); if (!o) return;
    odSave(o); history.pushState({ od: 1 }, '', location.href); renderOrderPage();
  });

  const openCart = () => {
    cartStep(1);
    $('#cartDrawer').hidden = false; document.body.style.overflow = 'hidden'; syncUrl();
  };
  const closeCart = () => { $('#cartDrawer').hidden = true; if ($('#productModal').hidden) document.body.style.overflow = ''; syncUrl(); };

  /* ---------- Reseller form ---------- */
  async function resellerSubmit(e) {
    e.preventDefault();
    const form = e.target, f = Object.fromEntries(new FormData(form));
    const s = catalog.settings;
    const admin = (s.whatsapp || [])[0];
    const waTab = admin ? window.open('', '_blank') : null; // buka saat klik agar tidak diblokir
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    // catat di Google Sheets (bila diatur) -> otomatis masuk menu Reseller di dashboard
    if (s.orderApi) {
      try { await sendOnline(s.orderApi, { kind: 'partner', ...f }); }
      catch (err) { console.warn('Pendaftaran online gagal, lanjut via WhatsApp:', err); }
    }
    btn.disabled = false;
    const msg = `Assalamu'alaikum ${s.storeName}, saya ingin mendaftar program ${f.type}.\n\nNama: ${f.name}\nWA: ${f.phone}\nKota: ${f.city}${f.store ? `\nNama brand: ${f.store}` : ''}`;
    if (source === 'local' && DB.data) {
      DB.data.resellers.unshift({ id: Alawa.uid('r'), ...f, status: 'Baru', date: Alawa.todayISO(), note: 'Daftar dari website' });
      DB.save();
    }
    const wa = admin && `https://wa.me/${admin.number}?text=${encodeURIComponent(msg)}`;
    if (waTab) waTab.location.href = wa; else if (wa) window.open(wa, '_blank');
    saveMember({ name: f.name, phone: f.phone, store: f.store || '' }, f.type, true);
    form.reset(); syncRegBrand();
    renderCart(); if (current.product) renderMode();
    showThanks({ title: 'Pendaftaran terkirim!',
      html: `<p>Terima kasih sudah mendaftar program <b>${esc(f.type)}</b> ${esc(s.storeName)} 🤍</p>
        <p class="muted">Langkah berikutnya: lakukan <b>order pertama minimal ${FIRST_MIN(f.type)} pcs</b> (boleh campur produk &amp; warna). Setelah pesanan dikonfirmasi admin, kamu mendapat <b>akun mitra + link katalog sendiri</b> untuk jualan.</p>` });
  }

  /* ---------- Pesanan Saya / Lacak pesanan ---------- */
  const MY_KEY = 'alawa_my_orders_v1', PROFILE_KEY = 'alawa_profile_v1';
  localStorage.removeItem(MY_KEY); // dulu menyimpan nomor pesanan di perangkat; kini hanya lewat WA
  // data pembeli tidak disimpan di perangkat: form pesanan selalu kosong (HP bisa dipakai orang lain)
  localStorage.removeItem(PROFILE_KEY);
  let statusCache = null;

  /* Sumber status: data/status.json (hasil publish admin) atau data lokal */
  async function statusData() {
    if (statusCache) return statusCache;
    if (source === 'json') {
      try {
        const res = await fetch(base + 'status.json', { cache: 'no-store' });
        if (res.ok) return (statusCache = await res.json());
      } catch (e) { /* belum dipublish */ }
      return (statusCache = { orders: {} });
    }
    if (!DB.data) await DB.init();
    return (statusCache = await DB.publicStatus());
  }
  async function findOrder(code, phone) {
    const data = await statusData();
    const hit = data.orders[await Alawa.trackKey(code, phone)];
    if (hit) return hit;
    // belum diproses admin: cek langsung ke Google Sheets (pesanan online)
    const api = catalog.settings.orderApi;
    if (!api) return null;
    try {
      const res = await fetch(`${api}?action=track&code=${encodeURIComponent(code.trim())}&phone=${encodeURIComponent(phone.trim())}`);
      const j = await res.json();
      return (j.ok && j.order) || null;
    } catch (e) { return null; }
  }

  const STEPS = ['Pending', 'Diproses', 'Dikirim', 'Selesai'];
  const STEP_TEXT = {
    Pending: 'Menunggu konfirmasi admin', Diproses: 'Pesanan sedang disiapkan', Dikirim: 'Dalam perjalanan', Selesai: 'Pesanan selesai', Batal: 'Pesanan dibatalkan'
  };
  function orderCard(o) {
    const idx = STEPS.indexOf(o.status);
    const when = (st) => { const h = (o.history || []).filter((x) => x.status === st).pop(); return h ? Alawa.fmtDate(h.at) : ''; };
    return `<div class="track-card">
      <div class="track-head"><div><strong>${esc(o.code)}</strong><small>${Alawa.fmtDate(o.date)}</small></div>
        <span class="badge ${o.status === 'Batal' ? 'out' : o.status === 'Selesai' ? 'ok' : 'low'}">${esc(o.status)}</span></div>
      ${o.status === 'Batal' ? `<p class="muted small">${STEP_TEXT.Batal}. Hubungi admin bila ada pertanyaan.</p>` : `
      <ol class="steps">${STEPS.map((st, i) => `<li class="${i < idx ? 'done' : i === idx ? 'current' : ''}">
        <span class="step-dot"></span><div><b>${st}</b><small>${i === idx ? STEP_TEXT[st] : ''}${when(st) ? ' · ' + when(st) : ''}</small></div></li>`).join('')}</ol>`}
      ${o.resi ? `<div class="resi-box"><span>No. resi ${esc(o.courier || '')}</span><b>${esc(o.resi)}</b><div><button class="link-btn copy" data-copy="${esc(o.resi)}">Salin</button><a class="btn btn-primary btn-sm" href="https://cekresi.com/?noresi=${encodeURIComponent(o.resi)}" target="_blank" rel="noopener">Lacak paket ↗</a></div></div>`
        : o.status === 'Dikirim' ? '<p class="muted small">Nomor resi akan segera diperbarui admin.</p>' : ''}
      <ul class="track-items">${o.items.map((i) => `<li>${esc(i.name)} — ${esc(i.color)} <span>x${i.qty}</span></li>`).join('')}</ul>
      <div class="track-total"><span>Total</span><b>${rupiah(o.total)}</b>${o.payment ? `<small>${esc(o.payment)}</small>` : ''}</div>
    </div>`;
  }

  async function track(code, phone) {
    const out = $('#trackResult');
    out.innerHTML = '<p class="muted small">Mencari pesanan…</p>';
    const o = await findOrder(code, phone);
    out.innerHTML = o ? orderCard(o) : `<div class="track-empty">Pesanan <b>${esc(code)}</b> belum ditemukan. Pastikan kode & nomor WhatsApp sama seperti saat memesan. Pesanan baru akan muncul setelah dikonfirmasi admin.</div>`;
  }

  /* Bagian "Cek Status Pesanan" ada di halaman katalog (#lacak) */
  function openAccount(smooth) {
    $('#lacak').scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }

  /* ---------- Toast ---------- */
  let toastT;
  function toast(text) {
    const t = $('#shopToast'); t.textContent = text; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }

  /* ---------- Events ---------- */
  function bind() {
    $('#categoryChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      state.category = b.dataset.cat; renderFilters(); renderGrid();
    });
    $('#colorFilter').addEventListener('click', (e) => {
      const b = e.target.closest('[data-color]'); if (!b) return;
      state.color = state.color === b.dataset.color ? null : b.dataset.color; renderFilters(); renderGrid();
    });
    $('#searchInput').addEventListener('input', (e) => { state.q = e.target.value; renderGrid(); });
    $('#sortSelect').addEventListener('change', (e) => { state.sort = e.target.value; renderGrid(); });
    $('#onlyAvailable').addEventListener('change', (e) => { state.onlyAvailable = e.target.checked; renderGrid(); });
    // satu kolom cari: ikon di header membuka kolom cari di bawah header
    const hs = $('#headerSearch');
    const openSearch = () => { hs.hidden = false; $('#searchToggle').classList.add('on'); setTimeout(() => $('#searchInput').focus(), 30); };
    const closeSearch = () => { hs.hidden = true; $('#searchToggle').classList.remove('on'); };
    $('#searchToggle').addEventListener('click', () => (hs.hidden ? openSearch() : closeSearch()));
    $('#searchClose').addEventListener('click', () => { if ($('#searchInput').value) { $('#searchInput').value = ''; state.q = ''; renderGrid(); } closeSearch(); });
    $('#searchInput').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSearch(); if (e.key === 'Enter') { e.preventDefault(); $('#katalog').scrollIntoView({ behavior: 'smooth' }); } });
    $('#searchInput').addEventListener('input', () => { const k = $('#katalog').getBoundingClientRect(); if (k.top > innerHeight * .6 || k.bottom < 120) $('#katalog').scrollIntoView({ behavior: 'smooth' }); });
    $('#shopMenuToggle').addEventListener('click', () => $('#nav').classList.toggle('open'));
    $$('#nav a').forEach((a) => a.addEventListener('click', () => { closeMobileNav(); closeMenus(); }));
    // Home: hapus semua filter lalu kembali ke atas
    $('#nav [data-nav="home"]').addEventListener('click', (e) => {
      e.preventDefault();
      Object.assign(state, { onlyAvailable: false, best: false, category: 'Semua', color: null, q: '' });
      $('#searchInput').value = '';
      renderFilters(); renderGrid();
      history.replaceState(null, '', location.pathname + location.search);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    $('#nav').addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.classList.contains('dd-toggle')) {
        const dd = t.parentElement, open = !dd.classList.contains('open');
        closeMenus(); dd.classList.toggle('open', open); t.setAttribute('aria-expanded', String(open));
        return;
      }
      if (t.dataset.nav === 'ready') return applyNav({ onlyAvailable: true, best: false, category: 'Semua' });
      if (t.dataset.nav === 'best') return applyNav({ best: true, onlyAvailable: false, category: 'Semua' });
      if (t.dataset.navcat) return applyNav({ category: t.dataset.navcat, best: false });
      if (t.dataset.partner) {
        $('#resellerForm').type.value = t.dataset.partner;
        closeMobileNav(); closeMenus();
        scrollToReg();
      }
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.nav-dd')) closeMenus(); });
    // Desktop: hanya satu dropdown terbuka; tertutup saat kursor keluar
    const desk = matchMedia('(hover: hover) and (min-width: 901px)');
    const shut = (d) => { d.classList.toggle('open', false); $('.dd-toggle', d).setAttribute('aria-expanded', 'false'); };
    $$('#nav .nav-dd').forEach((dd) => {
      dd.addEventListener('mouseenter', () => { if (desk.matches) $$('#nav .nav-dd.open').forEach((o) => { if (o !== dd) shut(o); }); });
      dd.addEventListener('mouseleave', () => { dd.classList.toggle('picked', false); if (desk.matches) shut(dd); });
      // setelah memilih item, menu langsung tertutup walau kursor masih di atasnya
      $('.dd-menu', dd).addEventListener('click', (e) => { if (e.target.closest('button')) { dd.classList.toggle('picked', true); shut(dd); } });
    });
    $('#resultInfo').addEventListener('click', (e) => {
      if (e.target.closest('[data-reset]')) applyNav({ onlyAvailable: false, best: false, category: 'Semua' });
    });

    $('#productGrid').addEventListener('click', (e) => {
      const card = e.target.closest('.card-product:not(.card-soon)'); if (card) openProduct(card.dataset.id, card.dataset.color);
    });
    $('#productGrid').addEventListener('keydown', (e) => {
      const card = e.target.closest('.card-product:not(.card-soon)'); if (card && e.key === 'Enter') openProduct(card.dataset.id, card.dataset.color);
    });
    $('#productModal').addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) return closeModal();
      const sw = e.target.closest('[data-pick]');
      if (sw) {
        const n = sw.dataset.pick, p = current.product, c = p.colors.find((x) => x.name === n);
        if (locked(p, current.mode || 'ecer')) { current.color = n; renderProductColor(); return; }
        if ((current.mode || 'ecer') === 'ecer' && !current.linked) { // Alawa (satuan): ala marketplace, pilih 1 warna -> atur jumlah -> keranjang
          if (c.stock <= 0 && !free(p, 'ecer')) { current.color = n; renderProductColor(); return toast(`Warna ${n} sedang habis`); }
          current.sel = { [n]: current.sel[n] || 1 }; current.color = n; renderProductColor(); return;
        }
        if (current.sel[n] && current.color === n) delete current.sel[n];
        else if (!current.sel[n]) { if (c.stock <= 0 && !free(p, current.mode || 'ecer')) { current.color = n; renderProductColor(); return toast(`Warna ${n} sedang habis`); } current.sel[n] = 1; }
        current.color = n; renderProductColor(); return;
      }
      const inc = e.target.closest('[data-pinc]'), dec = e.target.closest('[data-pdec]'), rm = e.target.closest('[data-prm]');
      if (inc || dec || rm) {
        const n = (inc || dec || rm).dataset[inc ? 'pinc' : dec ? 'pdec' : 'prm'], c = current.product.colors.find((x) => x.name === n);
        if (inc) current.sel[n] = Math.min(pickMax(current.product, c), current.sel[n] + 1);
        if (dec) { current.sel[n]--; if (current.sel[n] <= 0) delete current.sel[n]; }
        if (rm) delete current.sel[n];
        return renderProductColor();
      }
      if (e.target.closest('#pdTopCart, #pdSeeCart')) return openCart();
      const md = e.target.closest('[data-mode]');
      if (md) { current.mode = md.dataset.mode; loadSel(); renderMode(); renderProductColor(); }
    });
    $('#qtyMinus').addEventListener('click', () => { const i = $('#qtyInput'); i.value = Math.max(1, (+i.value || 1) - 1); });
    $('#qtyPlus').addEventListener('click', () => { const i = $('#qtyInput'); i.value = Math.min(+i.max || 99, (+i.value || 1) + 1); });
    $('#addToCart').addEventListener('click', () => addToCart(false));
    $('#buyNow').addEventListener('click', () => addToCart(true));
    $('#pdPick').addEventListener('change', (e) => {
      const n = e.target.dataset.pq; if (!n) return;
      const c = current.product.colors.find((x) => x.name === n), v = Math.floor(+e.target.value || 0);
      if (v <= 0) delete current.sel[n]; else current.sel[n] = Math.min(pickMax(current.product, c), v);
      if (v > pickMax(current.product, c)) toast(`Stok ${n} tersedia ${c.stock} pcs`);
      renderProductColor();
    });
    $('#pdPrev').addEventListener('click', () => galGo(galIdx - 1));
    $('#pdNext').addEventListener('click', () => galGo(galIdx + 1));
    $('#pdThumbs').addEventListener('click', (e) => { const t = e.target.closest('[data-g]'); if (t) galGo(+t.dataset.g); });
    let galT; $('#pdStage').addEventListener('scroll', () => { clearTimeout(galT); galT = setTimeout(() => { const st = $('#pdStage'); const i = Math.round(st.scrollLeft / (st.clientWidth || 1)); if (i !== galIdx) { galIdx = i; galNav(); st.querySelectorAll('video').forEach((v) => { if (+v.closest('.pd-slide').dataset.i !== i) v.pause(); }); } }, 90); });
    $('#productModal').addEventListener('keydown', (e) => { if (e.target.matches('input, textarea')) return; if (e.key === 'ArrowLeft') galGo(galIdx - 1); if (e.key === 'ArrowRight') galGo(galIdx + 1); });

    $('#cartOpen').addEventListener('click', openCart);
    $('#cartDrawer').addEventListener('click', (e) => {
      if (e.target.closest('[data-close-cart]')) return closeCart();
      if (e.target.closest('#cartNext')) {
        const s = shortOf(); if (s.length) return toast(s[0].first ? `Order pertama mitra minimal ${FIRST_MIN()} pcs, kurang ${s[0].need} pcs lagi` : `${itemName(s[0].p, s[0].m)}: minimal beli ${modeMin(s[0].p, s[0].m)} pcs, kurang ${s[0].need} pcs lagi`);
        return cart.length && cartStep(2);
      }
      if (e.target.closest('#cartBack, #coEdit')) return cartStep(1);
      if (e.target.closest('#payPick')) { co.pick = co.pay; co.payOpen = {}; drawPayPop(); $('#payPop').hidden = false; return; }
      if (e.target.closest('[data-pay-close]') || e.target.id === 'payPop') { $('#payPop').hidden = true; return; }
      const pt = e.target.closest('[data-pay-key]'); if (pt) { co.pick = pt.dataset.payKey; drawPayPop(); return; }
      if (e.target.closest('[data-pay-more]')) { co.more = !co.more; drawPayPop(); return; }
      { const g = e.target.closest('[data-pay-group]'); if (g) { co.payOpen = co.payOpen || {}; const k = g.dataset.payGroup; co.payOpen[k] = !g.parentElement.classList.contains('open'); drawPayPop(); return; } }
      if (e.target.closest('[data-pay-ok]')) { if (co.pick) co.pay = co.pick; $('#payPop').hidden = true; syncPay(); return; }
      if (e.target.closest('#kurirPick')) { co.kurirPop = true; co.kurirPick = co.kurir; co.more = true; drawKurirPop(); $('#shipPop').hidden = false; return; }
      { const kt = e.target.closest('[data-kurir-opt]'); if (kt) { co.kurirPick = kt.dataset.kurirOpt; drawKurirPop(); return; } }
      if (e.target.closest('[data-kurir-more]')) { co.more = !co.more; drawKurirPop(); return; }
      if (co.kurirPop && e.target.closest('[data-ship-ok]')) { co.kurir = co.kurirPick; try { sessionStorage.setItem('alawa_kurir', co.kurir); } catch (x) {} co.kurirPop = false; $('#shipPop').hidden = true; renderShip(); return; }
      if (e.target.closest('#shipPick')) co.kurirPop = false;
      if (e.target.closest('#shipPick')) { co.shipPick = co.ship; co.insPick = co.ins; drawShipPop(); $('#shipPop').hidden = false; return; }
      if (e.target.closest('[data-ship-close]') || e.target.id === 'shipPop') { $('#shipPop').hidden = true; return; }
      if (e.target.closest('[data-ins]')) { if (e.target.matches('input')) { co.insPick = e.target.checked; } return; }
      const so = e.target.closest('[data-ship]'); if (so) { const i = +so.dataset.ship; if (i !== co.shipPick) { co.shipPick = i; co.insPick = false; } drawShipPop(); return; }
      if (e.target.closest('[data-ship-more]')) { co.more = !co.more; drawShipPop(); return; }
      if (e.target.closest('[data-ship-ok]')) { co.ship = co.shipPick; co.ins = co.insPick; $('#shipPop').hidden = true; renderShip(); return; }
      const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]'), rm = e.target.closest('[data-remove]');
      if (inc) { const it = cart[inc.dataset.inc]; const { p, c } = findVariant(it); if (it.qty < c.stock || free(p, modeOf(it))) it.qty++; saveCart(); }
      if (dec) { const it = cart[dec.dataset.dec]; it.qty--; if (it.qty <= 0) cart.splice(dec.dataset.dec, 1); saveCart(); }
      if (rm) { cart.splice(rm.dataset.remove, 1); saveCart(); }
    });
    $('#checkoutForm').addEventListener('submit', checkout);
    document.querySelectorAll('a[href="#lacak"]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); closeMobileNav(); openAccount(true); }));
    $('#lacak').addEventListener('click', (e) => {
      const c = e.target.closest('[data-copy]');
      if (c) { navigator.clipboard?.writeText(c.dataset.copy); toast('Nomor resi disalin'); }
    });
    $('#trackForm').addEventListener('submit', (e) => { e.preventDefault(); track(e.target.code.value.trim(), e.target.phone.value.trim()); });
    $('#resellerForm').addEventListener('submit', resellerSubmit);
    document.addEventListener('click', (e) => { if (!e.target.closest('#pdLogout')) return;
      const mb = member(), t = REG_TYPE[current.mode]; if (!mb) return;
      MEMBER = null; keepMember();
      current.sel = {}; $('#pdBrand').value = ''; toast('Keluar dari akun mitra'); renderMode(); renderProductColor(); });
    $('#checkoutForm').addEventListener('input', (e) => {
      if (e.target.name === 'city') $('#addrCount').textContent = `${e.target.value.length} / 250`;
      saveCoForm();
      if (e.target.name === 'city' || e.target.name === 'area') renderShip();
    });

  /* ---------- Buku alamat (disimpan di perangkat pembeli): kartu alamat + popup pilih / ubah / buat baru ---------- */
  const AB_KEY = 'alawa_addr_book', AB_SEL = 'alawa_addr_sel', AB_F = ['name', 'phone', 'area', 'pin', 'city', 'rt', 'rw', 'zip'];
  // hanya untuk mitra yang login (Reseller / Private Label), disimpan per no. HP; pembeli biasa selalu isi baru
  const abWho = () => { const m = member(); const ph = m && String(m.phone || '').replace(/\D/g, ''); return ph ? ':' + ph : ''; };
  const abLoad = () => { const w = abWho(); if (!w) return []; try { return JSON.parse(localStorage.getItem(AB_KEY + w) || '[]'); } catch (e) { return []; } };
  const abSave = (b) => { const w = abWho(); if (w) try { localStorage.setItem(AB_KEY + w, JSON.stringify(b)); } catch (e) {} };
  const abSelId = () => { try { return localStorage.getItem(AB_SEL + abWho()) || ''; } catch (e) { return ''; } };
  const abSetSel = (id) => { try { localStorage.setItem(AB_SEL + abWho(), id); } catch (e) {} };
  const abForm = () => $('#checkoutForm');
  const abRead = () => { const f = abForm(), o = {}; AB_F.forEach((k) => { o[k] = String(f.elements[k].value || '').trim(); }); return o; };
  const abFill = (a) => { const f = abForm(); AB_F.forEach((k) => { f.elements[k].value = a ? a[k] || '' : ''; }); f.dispatchEvent(new Event('alawa-restore')); f.area.dispatchEvent(new Event('input', { bubbles: true })); };
  const abLine = (a) => [a.city, a.rt || a.rw ? `RT ${a.rt || '-'}/RW ${a.rw || '-'}` : '', a.area, a.zip].filter(Boolean).join(', ');
  const abCur = () => { const b = abLoad(); return b.find((x) => x.id === abSelId()) || b[0] || null; };
  const abInfo = (a) => `<b class="addr-name">${esc(a.name)}</b><div class="addr-phone">${esc(a.phone)}</div>
    ${a.pin ? '<div class="addr-pin">Titik Lokasi Sudah Ditentukan <svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg></div>' : ''}
    <div class="addr-line">${esc(abLine(a))}</div>`;
  let abEditId = null;
  function abRender() {
    const b = abLoad(), a = abCur(), card = $('#coAddrCard'), fields = $('#coAddrFields');
    if (!b.length) { card.hidden = true; if (fields.parentElement.id === 'addrEditBody') card.nextElementSibling.prepend(fields); return; }
    if (fields.parentElement.id !== 'addrEditBody' && $('#addrEditPop').hidden) $('#addrEditBody').appendChild(fields);
    card.hidden = false;
    card.innerHTML = `<button type="button" class="addr-card-btn" data-addr-open>${abInfo(a)}<span class="pay-chev" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></span></button>`;
  }
  function abList() {
    const b = abLoad(), cur = abCur();
    $('#addrList').innerHTML = b.map((a) => `<div class="addr-item ${cur && cur.id === a.id ? 'on' : ''}" data-addr-pick="${a.id}">
      ${abInfo(a)}<span class="addr-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m6 12 4 4 8-8"/></svg></span>
      <div class="addr-acts"><button type="button" data-addr-del="${a.id}" ${cur && cur.id === a.id ? 'disabled' : ''}>Hapus</button><button type="button" data-addr-edit="${a.id}">Ubah</button></div></div>`).join('');
  }
  function abOpenEdit(id) {
    abEditId = id; const a = id ? abLoad().find((x) => x.id === id) : null;
    $('#addrEditBody').appendChild($('#coAddrFields'));
    abFill(a); $('#addrEditTitle').textContent = id ? 'Ubah Alamat' : 'Alamat Baru';
    $('#addrPop').hidden = true; $('#addrEditPop').hidden = false;
  }
  // pesanan pertama: alamat yang diisi otomatis masuk buku alamat
  function addrAutoSave() {
    if (!abWho()) return; const o = abRead(); if (!o.name || !o.phone || !o.city) return;
    const b = abLoad(); if (b.length) return;
    const id = 'a' + Date.now().toString(36); b.push({ id, ...o }); abSave(b); abSetSel(id);
  }
  window.alawaAddrAutoSave = addrAutoSave;
  window.alawaAbRender = () => { if (!abForm()) return; abRender(); const a = abCur(); if (a) abFill(a); };
  (function addrBook() {
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-addr-open]')) { abList(); $('#addrPop').hidden = false; return; }
      if (e.target.closest('[data-addr-close]') || e.target.id === 'addrPop') { $('#addrPop').hidden = true; return; }
      const del = e.target.closest('[data-addr-del]'); if (del) { abSave(abLoad().filter((x) => x.id !== del.dataset.addrDel)); abList(); abRender(); return; }
      const ed = e.target.closest('[data-addr-edit]'); if (ed) return abOpenEdit(ed.dataset.addrEdit);
      if (e.target.closest('[data-addr-new]')) return abOpenEdit(null);
      const pk = e.target.closest('[data-addr-pick]'); if (pk) { abSetSel(pk.dataset.addrPick); abFill(abCur()); abRender(); $('#addrPop').hidden = true; return; }
      if (e.target.closest('[data-addr-edit-close]') || e.target.id === 'addrEditPop') { $('#addrEditPop').hidden = true; abFill(abCur()); abList(); $('#addrPop').hidden = false; return; }
      if (e.target.closest('[data-addr-save]')) {
        const f = abForm(), o = abRead();
        for (const k of ['name', 'phone', 'city']) if (!f.elements[k].reportValidity()) return;
        if (!o.area) return toast('Pilih Provinsi, Kota, Kecamatan & Kelurahan dulu');
        const b = abLoad(); let id = abEditId;
        if (id) { const i = b.findIndex((x) => x.id === id); if (i >= 0) b[i] = { id, ...o }; } else { id = 'a' + Date.now().toString(36); b.push({ id, ...o }); }
        abSave(b); abSetSel(id); $('#addrEditPop').hidden = true; abFill(abCur()); abRender(); toast('Alamat disimpan');
      }
    });
    const start = () => { if (!abForm()) return; abRender(); const a = abCur(); if (a) abFill(a); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else setTimeout(start, 0);
  })();

  /* ---------- Alamat ala Shopee: pilih Provinsi > Kota/Kabupaten > Kecamatan + tandai di peta ---------- */
  (function addressPicker() {
    const API = 'https://www.emsifa.com/api-wilayah-indonesia/api/';
    const cache = {};
    const get = (u) => cache[u] || (cache[u] = fetch(API + u).then((r) => { if (!r.ok) throw 0; return r.json(); }).catch((e) => { delete cache[u]; throw e; }));
    const nice = (s) => String(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/^Kabupaten /, 'Kab. ').replace(/\bDki\b/, 'DKI').replace(/\bDi\b/, 'DI');
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const f = () => $('#checkoutForm');
    const sel = { prov: null, kota: null, kec: null, kel: null };
    let step = 0, items = [];
    const pop = document.createElement('div'); pop.className = 'rg-pop'; pop.hidden = true;
    pop.innerHTML = `<div class="rg-box"><div class="rg-head"><b>Pilih Alamat</b><button type="button" class="rg-x" aria-label="Tutup">✕</button></div>
      <div class="rg-tabs"><button type="button" data-s="0">Provinsi</button><button type="button" data-s="1">Kota/Kabupaten</button><button type="button" data-s="2">Kecamatan</button><button type="button" data-s="3">Kelurahan/Desa</button></div>
      <input class="rg-q" placeholder="Cari…" autocomplete="off" /><div class="rg-list"></div></div>`;
    document.body.appendChild(pop);
    const list = pop.querySelector('.rg-list'), q = pop.querySelector('.rg-q');
    const draw = () => {
      pop.querySelectorAll('.rg-tabs button').forEach((b, i) => { b.classList.toggle('on', i === step); b.disabled = i > 0 && ![sel.prov, sel.kota, sel.kec][i - 1]; });
      const t = q.value.trim().toLowerCase(), cur = [sel.prov, sel.kota, sel.kec, sel.kel][step];
      const rows = items.filter((x) => !t || nice(x.name).toLowerCase().includes(t));
      list.innerHTML = rows.length ? rows.map((x) => `<button type="button" data-id="${x.id}" class="${cur && cur.id === x.id ? 'on' : ''}">${esc(nice(x.name))}</button>`).join('') : '<p class="rg-empty">Tidak ditemukan</p>';
    };
    const load = (s) => {
      step = s; q.value = ''; q.placeholder = ['Cari provinsi…', 'Cari kota / kabupaten…', 'Cari kecamatan…', 'Cari kelurahan / desa…'][s];
      list.innerHTML = '<p class="rg-empty">Memuat…</p>'; items = [];
      draw.call(); list.innerHTML = '<p class="rg-empty">Memuat…</p>';
      const u = s === 0 ? 'provinces.json' : s === 1 ? `regencies/${sel.prov.id}.json` : s === 2 ? `districts/${sel.kota.id}.json` : `villages/${sel.kec.id}.json`;
      get(u).then((d) => { if (step !== s) return; items = d; draw(); })
        .catch(() => { list.innerHTML = '<p class="rg-empty">Gagal memuat daftar wilayah. Periksa internet lalu coba lagi.</p>'; });
    };
    const label = () => {
      const b = $('#coRegion'), v = f().area.value;
      b.querySelector('span').textContent = v || 'Provinsi, Kota/Kabupaten, Kecamatan, Kelurahan/Desa'; b.classList.toggle('filled', !!v);
    };
    const pinLabel = () => {
      const v = f().pin.value, b = $('#coPin');
      b.classList.toggle('filled', !!v);
      b.querySelector('span').innerHTML = v ? 'Lokasi sudah ditandai di peta · <u>ubah</u>' : 'Tandai lokasi di peta <em>(opsional)</em>';
    };
    const close = () => { pop.hidden = true; };
    // kode pos otomatis dari kelurahan/desa (kodepos.vercel.app, data Pos Indonesia)
    const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const fillZip = (kel, kec) => {
      const z = f().zip; z.value = ''; z.placeholder = 'Mencari kode pos…';
      fetch('https://kodepos.vercel.app/search/?q=' + encodeURIComponent(kel + ' ' + kec)).then((r) => r.json()).then((d) => {
        const rows = (d && d.data) || [], hit = rows.find((r) => norm(r.village) === norm(kel) && norm(r.district) === norm(kec)) || rows.find((r) => norm(r.village) === norm(kel));
        if (hit && !z.value) { z.value = String(hit.code); f().dispatchEvent(new Event('input', { bubbles: true })); }
      }).catch(() => {}).finally(() => { z.placeholder = 'Kode pos'; });
    };
    $('#coRegion').addEventListener('click', () => { pop.hidden = false; load(sel.kel ? 3 : 0); setTimeout(() => q.focus(), 50); });
    pop.addEventListener('click', (e) => {
      if (e.target === pop || e.target.closest('.rg-x')) return close();
      const tab = e.target.closest('.rg-tabs button'); if (tab) return load(+tab.dataset.s);
      const it = e.target.closest('.rg-list button'); if (!it) return;
      const x = items.find((y) => y.id === it.dataset.id); if (!x) return;
      if (step === 0) { sel.prov = x; sel.kota = sel.kec = sel.kel = null; return load(1); }
      if (step === 1) { sel.kota = x; sel.kec = sel.kel = null; return load(2); }
      if (step === 2) { sel.kec = x; sel.kel = null; return load(3); }
      sel.kel = x;
      f().area.value = [nice(x.name), nice(sel.kec.name), nice(sel.kota.name), nice(sel.prov.name)].join(', ');
      fillZip(x.name, sel.kec.name);
      f().pin.value = ''; pinLabel(); label(); close();
      f().area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    q.addEventListener('input', draw);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) close(); });
    f().addEventListener('reset', () => setTimeout(() => { sel.prov = sel.kota = sel.kec = sel.kel = null; label(); pinLabel(); try { sessionStorage.removeItem('alawa_co_form'); } catch (e) {} }));
    ['rt', 'rw', 'zip'].forEach((k) => f()[k].addEventListener('input', (e) => { const v = e.target.value.replace(/\D/g, ''); if (v !== e.target.value) e.target.value = v; }));
    f().addEventListener('alawa-restore', () => { label(); pinLabel(); $('#addrCount').textContent = `${f().city.value.length} / 250`; });

    /* Peta (OpenStreetMap + Leaflet, dimuat saat dibutuhkan) */
    let leaflet = null, map = null;
    const loadLeaflet = () => leaflet || (leaflet = new Promise((ok, no) => {
      const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(c);
      const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = ok; s.onerror = () => { leaflet = null; no(); }; document.head.appendChild(s);
    }));
    const mp = document.createElement('div'); mp.className = 'rg-pop map-pop'; mp.hidden = true;
    mp.innerHTML = `<div class="rg-box"><div class="rg-head"><b>Tandai Lokasi</b><button type="button" class="rg-x" aria-label="Tutup">✕</button></div>
      <form class="map-search" autocomplete="off"><input type="search" placeholder="Cari nama jalan, perumahan, atau tempat…" /><button type="submit" class="btn btn-primary">Cari</button><ul class="map-res" hidden></ul></form>
      <div class="map-wrap"><div id="coMap"></div><div class="map-pin" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 22s-7-6.4-7-12a7 7 0 0 1 14 0c0 5.6-7 12-7 12z"/><circle cx="12" cy="10" r="2.6" fill="#fff"/></svg></div>
      <button type="button" class="map-me">◎ Lokasi saya</button></div>
      <p class="map-addr">Geser peta sampai pin tepat di rumah / toko kamu.</p>
      <button type="button" class="btn btn-primary map-ok">Pakai Lokasi Ini</button></div>`;
    document.body.appendChild(mp);
    const addrEl = mp.querySelector('.map-addr');
    const sForm = mp.querySelector('.map-search'), sIn = sForm.querySelector('input'), sRes = sForm.querySelector('.map-res');
    let sT = 0, sLast = '', sNum = '';
    const doSearch = () => {
      const q = sIn.value.trim(); if (q.length < 3 || q === sLast) return; sLast = q;
      // nomor rumah (No 17 / No.17 / Nomor 17) jarang ada di peta gratis: cari jalannya, nomornya diingat
      const num = (q.match(/\b(?:no|nomor|nmr)\.?\s*(\d+[a-z]?)\b/i) || [])[1] || '';
      const qq = q.replace(/\b(?:no|nomor|nmr)\.?\s*\d+[a-z]?\b/gi, ' ').replace(/\b(?:rt|rw)\.?\s*\d+\b/gi, ' ').replace(/\s+/g, ' ').trim().replace(/\b(jl|jln)\b\.?/gi, 'jalan').replace(/\bgg\b\.?/gi, 'gang').replace(/\bperum\b\.?/gi, 'perumahan');
      const c = map ? map.getCenter() : null;
      const fromPhoton = (j) => (j && j.features || []).filter((x) => (x.properties.countrycode || 'ID') === 'ID').map((x) => {
        const P = x.properties, [lon, lat] = x.geometry.coordinates;
        const ST = (t) => String(t || '').replace(/^West /, '').replace(/^East /, '').replace(/^Central /, '').replace(/^North /, '').replace(/^South /, '') !== String(t || '') ? (({ 'West Java': 'Jawa Barat', 'East Java': 'Jawa Timur', 'Central Java': 'Jawa Tengah', 'North Sumatra': 'Sumatera Utara', 'West Sumatra': 'Sumatera Barat', 'South Sumatra': 'Sumatera Selatan', 'West Kalimantan': 'Kalimantan Barat', 'East Kalimantan': 'Kalimantan Timur', 'Central Kalimantan': 'Kalimantan Tengah', 'South Kalimantan': 'Kalimantan Selatan', 'North Kalimantan': 'Kalimantan Utara', 'North Sulawesi': 'Sulawesi Utara', 'South Sulawesi': 'Sulawesi Selatan', 'Central Sulawesi': 'Sulawesi Tengah', 'West Sulawesi': 'Sulawesi Barat', 'West Nusa Tenggara': 'Nusa Tenggara Barat', 'East Nusa Tenggara': 'Nusa Tenggara Timur', 'West Papua': 'Papua Barat', 'North Maluku': 'Maluku Utara' })[t] || t) : String(t || '').replace('Special Region of ', 'DI ').replace('Jakarta Special Capital Region', 'DKI Jakarta');
        const parts = [P.name, P.street && P.street !== P.name ? `${P.street}${P.housenumber ? ' ' + P.housenumber : ''}` : '', P.district, P.city, P.county, ST(P.state), P.postcode].filter(Boolean);
        return { lat, lon, display_name: [...new Set(parts)].join(', ') };
      });
      const NS = `https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=id&accept-language=id&q=${encodeURIComponent(qq)}`;
      fetch(`https://photon.komoot.io/api/?limit=8&q=${encodeURIComponent(qq + ' indonesia')}${c ? `&lat=${c.lat}&lon=${c.lng}&zoom=14&location_bias_scale=0.1` : ''}`).then((r) => r.json()).then(fromPhoton).catch(() => [])
        .then((d) => (d && d.length ? d : fetch(NS).then((r) => r.json())))
        .then((d) => {
          // utamakan hasil di kecamatan / kota yang dipilih di alamat
          const ar = f().area.value.toLowerCase().split(',').map((x) => x.replace(/kab\.|kota/g, '').trim()).filter(Boolean);
          const sc = (x) => ar.filter((a) => x.display_name.toLowerCase().includes(a)).length;
          if (d && d.length) d = d.map((x, i) => ({ ...x, i })).sort((a, b) => sc(b) - sc(a) || a.i - b.i);
          sNum = num;
          sRes.innerHTML = d && d.length ? d.map((x) => `<li data-ll="${x.lat},${x.lon}">${esc(x.display_name)}</li>`).join('') : '<li class="none">Tidak ditemukan. Coba kata lain atau geser peta manual.</li>';
          sRes.hidden = false;
        }).catch(() => {});
    };
    sIn.addEventListener('input', () => { clearTimeout(sT); sLast = sLast === sIn.value.trim() ? sLast : ''; if (sIn.value.trim().length < 3) { sRes.hidden = true; return; } sT = setTimeout(doSearch, 500); });
    sForm.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(sT); sLast = ''; doSearch(); });
    sRes.addEventListener('click', (e) => {
      const li = e.target.closest('li[data-ll]'); if (!li || !map) return;
      const [a, b] = li.dataset.ll.split(',').map(Number); map.setView([a, b], 18); sRes.hidden = true; sIn.value = li.textContent.split(',')[0] + (sNum ? ' No. ' + sNum : '');
      if (sNum) toast(`Nomor ${sNum} tidak ada di peta. Geser peta sampai pin tepat di rumahnya ya.`);
    });
    let revT = 0, lastRev = '', lastZip = '';
    const reverse = () => { clearTimeout(revT); revT = setTimeout(() => {
      const c = map.getCenter();
      fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=18&accept-language=id&lat=${c.lat}&lon=${c.lng}`).then((r) => r.json())
        .then((d) => { lastZip = d && d.address && d.address.postcode ? String(d.address.postcode).replace(/\D/g, '').slice(0, 5) : ''; lastRev = d && d.display_name ? d.display_name : ''; addrEl.textContent = lastRev || 'Geser peta sampai pin tepat di lokasi kamu.'; }).catch(() => {});
    }, 600); };
    const openMap = async () => {
      mp.hidden = false; addrEl.textContent = 'Memuat peta…';
      clearTimeout(sT); sIn.value = ''; sLast = ''; sRes.hidden = true; sRes.innerHTML = '';
      try { await loadLeaflet(); } catch (e) { addrEl.textContent = 'Peta gagal dimuat. Periksa internet lalu coba lagi.'; return; }
      const L = window.L;
      if (!map) {
        // zoom selalu dari tengah: pin (di tengah peta) tetap di titik yang dipilih saat di-zoom
        map = L.map('coMap', { zoomControl: true, attributionControl: true, scrollWheelZoom: 'center', doubleClickZoom: 'center', touchZoom: 'center' }).setView([-2.5, 118], 5);
        const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
        // tampilan satelit gratis (Esri) + nama jalan di atasnya
        const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
        const sat = L.layerGroup([
          L.tileLayer(esri + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Citra © Esri' }),
          L.tileLayer(esri + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19 }),
          L.tileLayer(esri + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19 }),
        ]);
        L.control.layers({ 'Peta': osm, 'Satelit': sat }, null, { collapsed: false, position: 'topright' }).addTo(map);
        map.on('moveend', reverse);
      }
      setTimeout(() => map.invalidateSize(), 60);
      const pv = f().pin.value;
      if (pv) { const [a, b] = pv.split(',').map(Number); map.setView([a, b], 17); return; }
      const area = f().area.value;
      if (!area) { addrEl.textContent = 'Geser peta sampai pin tepat di lokasi kamu, atau tekan "Lokasi saya".'; return; }
      fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=id&q=${encodeURIComponent(area.replace(/Kab\. /, ''))}`).then((r) => r.json())
        .then((d) => { if (d && d[0]) map.setView([+d[0].lat, +d[0].lon], 15); }).catch(() => {});
    };
    $('#coPin').addEventListener('click', openMap);
    mp.addEventListener('click', (e) => {
      if (e.target === mp || e.target.closest('.rg-x')) { mp.hidden = true; return; }
      if (e.target.closest('.map-me')) {
        if (!navigator.geolocation) return toast('Browser tidak mendukung lokasi');
        navigator.geolocation.getCurrentPosition((p) => map && map.setView([p.coords.latitude, p.coords.longitude], 18),
          () => toast('Izin lokasi ditolak. Geser peta secara manual ya.'), { enableHighAccuracy: true, timeout: 10000 });
        return;
      }
      if (e.target.closest('.map-ok') && map) {
        const c = map.getCenter(); f().pin.value = `${c.lat.toFixed(6)},${c.lng.toFixed(6)}`;
        const ta = f().city;
        if (!ta.value.trim() && lastRev) { ta.value = lastRev.split(',').slice(0, 3).join(',').trim().slice(0, 250); $('#addrCount').textContent = `${ta.value.length} / 250`; }
        if (!f().zip.value && lastZip) f().zip.value = lastZip;
        pinLabel(); mp.hidden = true; f().area.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  })();
    $('#pdBrand').addEventListener('input', () => { if (current.product) renderPick(); });
    $('#pdHaveAcc').addEventListener('click', () => {
      const f = $('#pdLogin'); f.hidden = !f.hidden; if (f.hidden) return;
      const m = current.mode, wantName = m === 'pl' || m === 'nl', wantBrand = m === 'pl';
      f.brand.hidden = !wantBrand; f.brand.required = wantBrand; f.name.hidden = !wantName; f.name.required = wantName;
      (wantBrand ? f.brand : wantName ? f.name : f.phone).focus();
    });
    $('#resellerForm').type.addEventListener('change', syncRegBrand);
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#pdGoReg')) return;
      const t = REG_TYPE[current.mode] || 'Reseller', sel = $('#resellerForm').type;
      const opt = [...sel.options].find((o) => o.value.toLowerCase() === t.toLowerCase() || o.text.toLowerCase().includes(t.toLowerCase())); if (opt) sel.value = opt.value;
      sel.dispatchEvent(new Event('change'));
      closeModal(); scrollToReg();
    });
    $('#pdLogin').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target, phone = f.phone.value.replace(/[^\d+]/g, ''), brand = f.brand.hidden ? '' : f.brand.value.trim(), name = f.name.hidden ? '' : f.name.value.trim();
      if (phone.length < 9) return toast('Nomor WhatsApp belum benar');
      // cocokkan dengan daftar mitra di dashboard owner (termasuk pendaftar dari spreadsheet)
      const btn = f.querySelector('button[type=submit], button:not([type])'); if (btn) btn.disabled = true;
      let ok = false, lvl = 0, otherType = null;
      try {
        statusCache = null;
        const st = await statusData();
        const P = (st && st.partners) || {};
        // ketat: nomor harus ada di daftar mitra owner; jenis daftarnya boleh apa saja
        for (const t of [REG_TYPE[current.mode], ...Object.values(REG_TYPE)].filter(Boolean)) {
          const v = +P[await DB.partnerKey(t, phone)] || 0;
          if (v > lvl) { lvl = v; otherType = t; }
        }
        ok = lvl > 0;
      } catch (err) { ok = false; }
      if (btn) btn.disabled = false;
      $('#pdLoginNote') && $('#pdLoginNote').remove();
      if (!ok) {
        const t = REG_TYPE[current.mode] || 'mitra';
        if (false) {
          const om = Object.keys(REG_TYPE).find((k) => REG_TYPE[k] === otherType);
          f.insertAdjacentHTML('beforeend', `<p class="pd-login-note" id="pdLoginNote">ℹ️ Nomor <b>${esc(phone)}</b> terdaftar sebagai <b>${esc(otherType)}</b>, bukan ${esc(t)}. ${document.querySelector(`.pd-mode[data-mode="${om}"]`) ? `<button type="button" class="link-btn" id="pdSwitchMode" data-mode="${om}">Pindah ke ${esc(otherType)}</button>` : `Pilih jenis <b>${esc(otherType)}</b> di atas.`}</p>`);
          const sw = $('#pdSwitchMode'); if (sw) sw.onclick = () => { const b = document.querySelector(`.pd-mode[data-mode="${sw.dataset.mode}"]`); if (b) b.click(); setTimeout(() => { const lf = $('#pdLogin'); if (lf) { if (lf.hidden) $('#pdHaveAcc').click(); lf.phone.value = phone; lf.requestSubmit(); } }, 150); };
          return;
        }
        f.insertAdjacentHTML('beforeend', `<p class="pd-login-note" id="pdLoginNote">⚠️ Nomor <b>${esc(phone)}</b> <b>belum terdaftar</b> sebagai mitra. Pastikan nomornya sama dengan saat mendaftar, atau <button type="button" class="link-btn" id="pdGoReg">daftar ${esc(t)} dulu (gratis)</button>. Baru daftar? Tunggu sebentar sampai datamu masuk ke admin.</p>`);
        return;
      }
      saveMember({ name, phone, store: brand }, otherType || REG_TYPE[current.mode] || '', lvl === 1);
      f.hidden = true; f.reset();
      $('#pdBrand').value = brand;
      toast(lvl === 1 ? `Berhasil masuk. Order pertama minimal ${FIRST_MIN()} pcs ya` : 'Berhasil masuk. Silakan pilih warna & jumlah');
      renderMode(); renderProductColor();
    });
    $('#thanksModal').addEventListener('click', (e) => {
      const cp = e.target.closest('[data-copy-pay]');
      if (cp) { navigator.clipboard?.writeText(cp.dataset.copyPay); cp.textContent = 'Tersalin ✓'; return toast('Nomor disalin'); }
      if (e.target.closest('[data-close-thanks]')) closeThanks();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#shopApp').hidden) { closeModal(); closeCart(); closeThanks(); } });
  }

  /* ---------- Start ---------- */
  const renderAll = () => { renderSettings(); renderFilters(); renderGrid(); renderCart(); };
  // Tab dibuka lagi setelah lama: ambil katalog terbaru (harga, stok, foto yang baru diubah di dashboard)
  let loadedAt = Date.now();
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || source !== 'json' || Date.now() - loadedAt < 60000) return;
    loadedAt = Date.now();
    try {
      const res = await fetch(base + 'catalog.json', { cache: 'no-store' });
      if (!res.ok) return;
      const fresh = await res.json();
      if (fresh.generatedAt === catalog.generatedAt) return;
      catalog = fresh;
      if ($('#productModal').hidden) renderAll(); else { renderSettings(); renderFilters(); renderGrid(); renderCart(); }
    } catch (e) { /* offline */ }
  });
  const ready = load().then(() => {
    const openId = BAD_LINK ? null : applyUrl();
    const kq = BAD_LINK ? '' : new URLSearchParams(location.search).get('keranjang');
    renderAll(); bind();
    urlReady = true; syncUrl();
    if (state.category !== 'Semua' || state.best || state.onlyAvailable || state.color) setTimeout(() => { const k = $('#katalog'); if (k && !openId) k.scrollIntoView(); }, 50);
    if (openId && catalog.products.some((x) => x.id === openId)) { history.replaceState(null, '', location.href); openProduct(openId); }
    if (kq) { loadCoForm(); openCart(); if (kq === 'checkout' && cart.length) { if (!shortOf().length) cartStep(2); } }
    if (BAD_LINK) {
      const n = document.createElement('div'); n.className = 'link-expired';
      n.innerHTML = '<b>Link katalog ini sudah tidak berlaku.</b> Minta link terbaru ke penjual.';
      $('#productGrid').before(n);
    }
  });

  window.ShopApp = {
    ready,
    /* dipanggil saat kembali dari dashboard: muat ulang data terbaru */
    reload: () => ready.then(load).then(() => { statusCache = null; renderAll(); }),
    openAccount: () => ready.then(openAccount)
  };
})();
