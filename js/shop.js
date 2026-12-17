/* =========================================================
   ALAWA — Storefront logic
   ========================================================= */
(function () {
  'use strict';
  const { DB, rupiah, esc, fabricArt } = Alawa;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const CART_KEY = 'alawa_cart_v1';

  let catalog = null;   // { settings, categories, products }
  let source = 'local'; // 'json' | 'local'
  const state = { category: 'Semua', color: null, q: '', sort: 'featured', onlyAvailable: false, best: false };
  let cart = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
  let current = null; // { product, color }

  /* ---------- Load data ----------
     1. Jika owner/admin toko asli sedang login di browser ini -> pakai data lokal (preview langsung).
     2. Selain itu coba data/catalog.json (hasil "Publish" dari dashboard).
     3. Fallback ke data lokal / demo. */
  async function load() {
    const s = DB.session();
    // pratinjau lokal hanya untuk toko asli; akun coba selalu melihat website yang sebenarnya
    if (!s || s.store === 'trial') {
      try {
        const res = await fetch('data/catalog.json', { cache: 'no-store' });
        if (res.ok) { catalog = await res.json(); source = 'json'; return; }
      } catch (e) { /* file:// atau belum dipublish */ }
    }
    await DB.init();
    catalog = DB.publicCatalog();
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
    text('#brandName', s.storeName); text('#brandSub', s.subtitle); text('#footBrand', s.storeName);
    text('#heroTitle', s.tagline); text('#heroText', s.heroText); text('#aboutText', s.about);
    text('#footTagline', s.tagline); text('#footHours', s.hours); text('#footCity', s.city);
    el('#footCityRow').hidden = !s.city;
    // tombol header: "Masuk" atau "Dashboard" bila sudah login
    const sess = DB.session();
    text('#loginLinkText', sess ? 'Dashboard' : 'Masuk');
    el('#loginLink').setAttribute('href', sess ? '#admin/dashboard' : '#login');
    text('#year', new Date().getFullYear());
    el('#footContact').innerHTML =
      (s.whatsapp || []).map((w) => `<li><a href="https://wa.me/${esc(w.number)}" target="_blank" rel="noopener">${ICON_WA}<span>WhatsApp<small>${esc(w.name)}</small></span></a></li>`).join('') +
      (s.instagram ? `<li><a href="https://instagram.com/${esc(s.instagram)}" target="_blank" rel="noopener">${ICON_IG}<span>Instagram<small>@${esc(s.instagram)}</small></span></a></li>` : '');
    el('#adminSelect').innerHTML = (s.whatsapp || []).map((w, i) => `<option value="${i}">Kirim ke ${esc(w.name)}</option>`).join('');
    el('#adminSelect').hidden = (s.whatsapp || []).length < 2;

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
    const cats = ['Semua', ...catalog.categories];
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
  const ICON_IG = '<svg viewBox="0 0 24 24" class="ico-line"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6" fill="currentColor"/></svg>';
  const closeMobileNav = () => $('#nav').classList.toggle('open', false);
  const goKatalog = () => { closeMobileNav(); closeMenus(); $('#katalog').scrollIntoView({ behavior: 'smooth' }); };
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
      if (state.onlyAvailable && totalStock(p) <= 0) return false;
      if (state.best && !p.featured) return false;
      if (q) {
        const hay = [p.name, p.category, p.material, p.sku, ...p.colors.map((c) => c.name)].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const sorters = {
      featured: (a, b) => (b.featured - a.featured) || (b.isNew - a.isNew),
      new: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
      'price-asc': (a, b) => a.price - b.price,
      'price-desc': (a, b) => b.price - a.price,
      name: (a, b) => a.name.localeCompare(b.name)
    };
    return list.sort(sorters[state.sort]);
  }

  function renderGrid() {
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
    $('#productGrid').innerHTML = list.map((p) => {
      const color = state.color && p.colors.some((c) => c.name === state.color) ? state.color : p.colors[0]?.name;
      const st = status(totalStock(p), p.minStock);
      return `
      <article class="card-product" data-id="${p.id}" data-color="${esc(color)}" tabindex="0">
        <div class="card-media">
          <img src="${img(p, color)}" alt="${esc(p.name)}" loading="lazy" />
          <div class="card-tags">
            ${p.isNew ? '<span class="tag dark">New</span>' : ''}
            ${p.featured ? '<span class="tag">Best Seller</span>' : ''}
          </div>
        </div>
        <div class="card-body">
          <span class="card-cat">${esc(p.category)} · ${esc(p.material)}</span>
          <h3 class="card-title">${esc(p.name)}</h3>
          <span class="card-price">${rupiah(p.price)}</span>
          <div class="card-foot">
            <div class="swatches">${p.colors.map((c) => `<span class="swatch ${c.stock <= 0 ? 'soldout' : ''}" style="background:${esc(c.hex)}" title="${esc(c.name)}${c.stock <= 0 ? ' (habis)' : ''}"></span>`).join('')}</div>
            <span class="badge ${st.key}">${st.label}</span>
          </div>
        </div>
      </article>`;
    }).join('');
  }

  /* ---------- Product modal ---------- */
  function openProduct(id, color) {
    const p = catalog.products.find((x) => x.id === id);
    if (!p) return;
    const firstAvail = p.colors.find((c) => c.stock > 0) || p.colors[0];
    current = { product: p, color: color && p.colors.find((c) => c.name === color && c.stock > 0) ? color : firstAvail.name };
    $('#pdCategory').textContent = p.category;
    $('#pdName').textContent = p.name;
    $('#pdPrice').textContent = rupiah(p.price);
    $('#pdDesc').textContent = p.description || '';
    $('#pdMaterial').textContent = p.material || '-';
    $('#pdSize').textContent = p.size || '-';
    $('#pdSku').textContent = p.sku || '-';
    $('#qtyInput').value = 1;
    renderProductColor();
    $('#productModal').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function renderProductColor() {
    const { product: p, color } = current;
    const c = p.colors.find((x) => x.name === color);
    $('#pdImage').src = img(p, color);
    $('#pdImage').alt = `${p.name} — ${color}`;
    $('#pdColorName').textContent = color;
    const st = status(c.stock, p.minStock);
    const label = st.key === 'out' ? 'Habis' : st.key === 'low' ? `Sisa ${c.stock} pcs` : `Stok ${c.stock} pcs`;
    $('#pdStock').className = 'badge ' + st.key;
    $('#pdStock').textContent = label;
    $('#pdSwatches').innerHTML = p.colors.map((x) =>
      `<button class="swatch ${x.name === color ? 'active' : ''} ${x.stock <= 0 ? 'soldout' : ''}" style="background:${esc(x.hex)}" title="${esc(x.name)}" data-pick="${esc(x.name)}"></button>`
    ).join('');
    $('#addToCart').disabled = c.stock <= 0;
    $('#addToCart').textContent = c.stock <= 0 ? 'Stok Habis' : 'Tambah ke Keranjang';
    $('#qtyInput').max = c.stock;
  }

  function closeModal() { $('#productModal').hidden = true; document.body.style.overflow = ''; }

  /* ---------- Cart ---------- */
  const saveCart = () => { localStorage.setItem(CART_KEY, JSON.stringify(cart)); renderCart(); };
  const findVariant = (it) => {
    const p = catalog.products.find((x) => x.id === it.id);
    return p ? { p, c: p.colors.find((c) => c.name === it.color) } : {};
  };

  function addToCart() {
    const { product: p, color } = current;
    const c = p.colors.find((x) => x.name === color);
    let qty = Math.max(1, parseInt($('#qtyInput').value, 10) || 1);
    const existing = cart.find((x) => x.id === p.id && x.color === color);
    const already = existing ? existing.qty : 0;
    if (already + qty > c.stock) {
      qty = c.stock - already;
      if (qty <= 0) return toast(`Stok ${color} tersisa ${c.stock} pcs`);
      toast(`Disesuaikan dengan stok tersedia (${c.stock} pcs)`);
    } else toast(`${p.name} (${color}) ditambahkan`);
    if (existing) existing.qty += qty; else cart.push({ id: p.id, color, qty });
    saveCart();
    closeModal();
  }

  function renderCart() {
    // Bersihkan item yang produknya tak ada lagi
    cart = cart.filter((it) => findVariant(it).c);
    const count = cart.reduce((s, it) => s + it.qty, 0);
    $('#cartCount').textContent = count;
    let total = 0;
    $('#cartItems').innerHTML = cart.length ? cart.map((it, i) => {
      const { p, c } = findVariant(it);
      total += p.price * it.qty;
      return `<div class="cart-item">
        <img src="${img(p, it.color)}" alt="" />
        <div>
          <h4>${esc(p.name)}</h4>
          <small>${esc(it.color)} · ${rupiah(p.price)}</small>
          <div class="qty">
            <button data-dec="${i}">−</button>
            <input value="${it.qty}" readonly />
            <button data-inc="${i}" ${it.qty >= c.stock ? 'disabled' : ''}>+</button>
          </div>
        </div>
        <div style="text-align:right">
          <strong>${rupiah(p.price * it.qty)}</strong><br />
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
    $('#checkoutForm').hidden = !cart.length;
  }

  /* Kirim pesanan ke Google Sheets (bila diatur) -> dapat nomor urut WEB-0001 */
  async function sendOnline(api, order) {
    const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(order) });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || 'gagal');
    return j.code;
  }

  async function checkout(e) {
    e.preventDefault();
    const form = e.target, f = new FormData(form);
    const s = catalog.settings;
    const admin = (s.whatsapp || [])[Number(f.get('admin')) || 0] || (s.whatsapp || [])[0];
    if (!admin) return toast('Nomor WhatsApp admin belum diatur');
    const btn = form.querySelector('[type=submit]');
    // buka tab WhatsApp sekarang (saat klik) agar tidak diblokir browser, alamatnya diisi setelah dapat nomor pesanan
    const waTab = window.open('', '_blank');
    btn.disabled = true; const label = btn.textContent; btn.textContent = 'Mengirim pesanan…';

    const items = cart.map((it) => { const { p } = findVariant(it); return { productId: p.id, name: p.name, color: it.color, qty: it.qty, price: p.price }; });
    const total = items.reduce((a, i) => a + i.price * i.qty, 0);
    const count = items.reduce((a, i) => a + i.qty, 0);
    const buyer = { name: f.get('name'), phone: f.get('phone'), city: f.get('city'), note: f.get('note') || '' };

    let ref = null, online = false;
    if (s.orderApi) {
      try { ref = await sendOnline(s.orderApi, { ...buyer, items, total }); online = true; }
      catch (err) { console.warn('Pesanan online gagal, lanjut via WhatsApp saja:', err); }
    }
    if (!ref) ref = 'WEB-' + Date.now().toString(36).toUpperCase().slice(-6);

    const msg = [
      `Assalamu'alaikum ${s.storeName}, saya mau pesan:`,
      `No. pesanan: ${ref}`, '',
      ...items.map((i, n) => `${n + 1}. ${i.name} — ${i.color} x${i.qty} = ${rupiah(i.price * i.qty)}`), '',
      `Total: ${rupiah(total)} (${count} pcs)${s.freeShipMin && count >= s.freeShipMin ? ' — gratis ongkir' : ''}`, '',
      `Nama: ${buyer.name}`, `WA: ${buyer.phone}`, `Alamat: ${buyer.city}`,
      buyer.note ? `Catatan: ${buyer.note}` : ''
    ].join('\n');

    // Jika berjalan dengan data lokal (browser yang sama dengan admin), simpan sebagai pesanan Pending
    if (source === 'local' && DB.data) {
      DB.data.orders.unshift({
        id: Alawa.uid('o'), code: online ? ref : DB.nextOrderCode(), ref, date: Alawa.todayISO(),
        customer: buyer.name, phone: buyer.phone, city: buyer.city, channel: 'Website',
        items: items.map((i) => { const full = DB.product(i.productId); return { ...i, cost: full ? full.cost : 0 }; }),
        discount: 0, shipping: 0, total, status: 'Pending', payment: 'Belum Bayar', note: buyer.note, stockApplied: false,
        history: [{ status: 'Pending', at: Alawa.todayISO() }]
      });
      DB.save();
    }

    // Ingat pesanan & data pembeli di perangkat ini
    const mine = myOrders();
    mine.unshift({ code: ref, phone: buyer.phone, date: Alawa.todayISO(), total, items: count });
    localStorage.setItem(MY_KEY, JSON.stringify(mine.slice(0, 30)));
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ name: buyer.name, phone: buyer.phone, city: buyer.city }));
    statusCache = null;

    const wa = `https://wa.me/${admin.number}?text=${encodeURIComponent(msg)}`;
    if (waTab) waTab.location.href = wa; else window.open(wa, '_blank');
    cart = []; saveCart(); form.reset();
    btn.disabled = false; btn.textContent = label;
    closeCart();
    showPlaced(ref, buyer.phone, online);
  }

  /* Tampilkan nomor pesanan di bagian "Cek Status Pesanan" */
  function showPlaced(code, phone, online) {
    const tf = $('#trackForm'); tf.code.value = code; tf.phone.value = phone;
    $('#trackResult').innerHTML = `<div class="placed-card">
      <span class="placed-icon">✓</span>
      <h3>Pesanan diterima</h3>
      <p>Nomor pesanan kamu</p>
      <div class="placed-code">${esc(code)} <button class="link-btn copy" data-copy="${esc(code)}">Salin</button></div>
      <p class="muted small">Simpan nomor ini. Cek status kapan saja dengan <b>nomor pesanan + no. WhatsApp</b> di halaman ini.${online ? '' : ' Status akan muncul setelah admin mengonfirmasi pesanan.'}</p>
    </div>`;
    renderMyOrders();
    $('#lacak').scrollIntoView({ behavior: 'smooth' });
    toast('Pesanan ' + code + ' terkirim. Terima kasih!');
  }

  const openCart = () => {
    // isi otomatis data pembeli yang tersimpan
    const pr = profile(), f = $('#checkoutForm');
    ['name', 'phone', 'city'].forEach((k) => { if (!f[k].value && pr[k]) f[k].value = pr[k]; });
    $('#cartDrawer').hidden = false; document.body.style.overflow = 'hidden';
  };
  const closeCart = () => { $('#cartDrawer').hidden = true; document.body.style.overflow = ''; };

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
      try { await fetch(s.orderApi, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ kind: 'partner', ...f }) }); }
      catch (err) { console.warn('Pendaftaran online gagal, lanjut via WhatsApp:', err); }
    }
    btn.disabled = false;
    const msg = `Assalamu'alaikum ${s.storeName}, saya ingin mendaftar program ${f.type}.\n\nNama: ${f.name}\nWA: ${f.phone}\nKota: ${f.city}\nToko/Brand: ${f.store || '-'}`;
    if (source === 'local' && DB.data) {
      DB.data.resellers.unshift({ id: Alawa.uid('r'), ...f, status: 'Baru', date: Alawa.todayISO(), note: 'Daftar dari website' });
      DB.save();
    }
    const wa = admin && `https://wa.me/${admin.number}?text=${encodeURIComponent(msg)}`;
    if (waTab) waTab.location.href = wa; else if (wa) window.open(wa, '_blank');
    form.reset();
    toast('Pendaftaran terkirim, admin akan segera menghubungi.');
  }

  /* ---------- Pesanan Saya / Lacak pesanan ---------- */
  const MY_KEY = 'alawa_my_orders_v1', PROFILE_KEY = 'alawa_profile_v1';
  const myOrders = () => { try { return JSON.parse(localStorage.getItem(MY_KEY)) || []; } catch { return []; } };
  const profile = () => { try { return JSON.parse(localStorage.getItem(PROFILE_KEY)) || {}; } catch { return {}; } };
  let statusCache = null;

  /* Sumber status: data/status.json (hasil publish admin) atau data lokal */
  async function statusData() {
    if (statusCache) return statusCache;
    if (source === 'json') {
      try {
        const res = await fetch('data/status.json', { cache: 'no-store' });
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
      ${o.resi ? `<p class="resi">Resi ${esc(o.courier)}: <b>${esc(o.resi)}</b> <button class="link-btn copy" data-copy="${esc(o.resi)}">Salin</button></p>` : ''}
      <ul class="track-items">${o.items.map((i) => `<li>${esc(i.name)} — ${esc(i.color)} <span>x${i.qty}</span></li>`).join('')}</ul>
      <div class="track-total"><span>Total</span><b>${rupiah(o.total)}</b>${o.payment ? `<small>${esc(o.payment)}</small>` : ''}</div>
    </div>`;
  }

  async function renderMyOrders() {
    const list = myOrders();
    const box = $('#myOrders');
    $('#myOrdersBox').hidden = !list.length;
    if (!list.length) return;
    box.innerHTML = '<p class="muted small">Memuat status…</p>';
    const rows = await Promise.all(list.map(async (m) => ({ m, o: await findOrder(m.code, m.phone) })));
    box.innerHTML = rows.map(({ m, o }) => o ? `
      <button class="my-order" data-track="${esc(m.code)}" data-phone="${esc(m.phone)}">
        <span><b>${esc(o.code)}</b>${o.code !== m.code ? ` <small>(${esc(m.code)})</small>` : ''}<small>${Alawa.fmtDate(o.date)} · ${o.items.reduce((s, i) => s + i.qty, 0)} pcs</small></span>
        <span class="badge ${o.status === 'Batal' ? 'out' : o.status === 'Selesai' ? 'ok' : 'low'}">${esc(o.status)}</span>
      </button>` : `
      <div class="my-order pending">
        <span><b>${esc(m.code)}</b><small>${Alawa.fmtDate(m.date)} · ${m.items} pcs · ${rupiah(m.total)}</small></span>
        <span class="badge low">Menunggu konfirmasi</span>
      </div>`).join('');
  }

  async function track(code, phone) {
    const out = $('#trackResult');
    out.innerHTML = '<p class="muted small">Mencari pesanan…</p>';
    const o = await findOrder(code, phone);
    out.innerHTML = o ? orderCard(o) : `<div class="track-empty">Pesanan <b>${esc(code)}</b> belum ditemukan. Pastikan kode & nomor WhatsApp sama seperti saat memesan. Pesanan baru akan muncul setelah dikonfirmasi admin.</div>`;
  }

  /* Bagian "Cek Status Pesanan" ada di halaman katalog (#lacak) */
  function openAccount(smooth) {
    const pr = profile(), tf = $('#trackForm');
    if (!tf.phone.value && pr.phone) tf.phone.value = pr.phone;
    renderMyOrders();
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
    $('#searchToggle').addEventListener('click', () => { location.hash = 'katalog'; setTimeout(() => $('#searchInput').focus(), 300); });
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
        $('#reseller').scrollIntoView({ behavior: 'smooth' });
        setTimeout(() => $('#resellerForm').name.focus({ preventScroll: true }), 600);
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
      const card = e.target.closest('.card-product'); if (card) openProduct(card.dataset.id, card.dataset.color);
    });
    $('#productGrid').addEventListener('keydown', (e) => {
      const card = e.target.closest('.card-product'); if (card && e.key === 'Enter') openProduct(card.dataset.id, card.dataset.color);
    });
    $('#productModal').addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) return closeModal();
      const sw = e.target.closest('[data-pick]');
      if (sw) { current.color = sw.dataset.pick; $('#qtyInput').value = 1; renderProductColor(); }
    });
    $('#qtyMinus').addEventListener('click', () => { const i = $('#qtyInput'); i.value = Math.max(1, (+i.value || 1) - 1); });
    $('#qtyPlus').addEventListener('click', () => { const i = $('#qtyInput'); i.value = Math.min(+i.max || 99, (+i.value || 1) + 1); });
    $('#addToCart').addEventListener('click', addToCart);

    $('#cartOpen').addEventListener('click', openCart);
    $('#cartDrawer').addEventListener('click', (e) => {
      if (e.target.closest('[data-close-cart]')) return closeCart();
      const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]'), rm = e.target.closest('[data-remove]');
      if (inc) { const it = cart[inc.dataset.inc]; const { c } = findVariant(it); if (it.qty < c.stock) it.qty++; saveCart(); }
      if (dec) { const it = cart[dec.dataset.dec]; it.qty--; if (it.qty <= 0) cart.splice(dec.dataset.dec, 1); saveCart(); }
      if (rm) { cart.splice(rm.dataset.remove, 1); saveCart(); }
    });
    $('#checkoutForm').addEventListener('submit', checkout);
    document.querySelectorAll('a[href="#lacak"]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); closeMobileNav(); openAccount(true); }));
    $('#lacak').addEventListener('click', (e) => {
      const t = e.target.closest('[data-track]');
      if (t) { $('#trackForm').code.value = t.dataset.track; $('#trackForm').phone.value = t.dataset.phone; track(t.dataset.track, t.dataset.phone); if (innerWidth < 900) $('#trackResult').scrollIntoView({ behavior: 'smooth' }); }
      const c = e.target.closest('[data-copy]');
      if (c) { navigator.clipboard?.writeText(c.dataset.copy); toast('Nomor resi disalin'); }
    });
    $('#trackForm').addEventListener('submit', (e) => { e.preventDefault(); track(e.target.code.value.trim(), e.target.phone.value.trim()); });
    $('#resellerForm').addEventListener('submit', resellerSubmit);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#shopApp').hidden) { closeModal(); closeCart(); } });
  }

  /* ---------- Start ---------- */
  const renderAll = () => { renderSettings(); renderFilters(); renderGrid(); renderCart(); };
  const ready = load().then(() => { renderAll(); bind(); });

  window.ShopApp = {
    ready,
    /* dipanggil saat kembali dari dashboard: muat ulang data terbaru */
    reload: () => ready.then(load).then(() => { statusCache = null; renderAll(); }),
    openAccount: () => ready.then(openAccount)
  };
})();
