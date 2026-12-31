/* =========================================================
   ALAWA — Edge Function "drive"
   Pesanan online + bukti bayar ke Google Drive milik tiap brand, TANPA Google Sheet.

   Bagi website, fungsi ini bekerja persis seperti skrip Google Apps Script lama:
     POST /drive/s/<id toko>             pesanan baru | {kind:'partner'} | {kind:'proof'} | {kind:'update', key}
     GET  /drive/s/<id toko>?action=track&code=&phone=
     GET  /drive/s/<id toko>?action=list&key=
   Untuk dashboard (pakai login):
     POST /drive/connect     -> link login Google
     GET  /drive/callback    -> dipanggil Google setelah owner menekan "Izinkan"
     POST /drive/status      -> sudah terhubung? + link & kunci pesanan online toko ini
     POST /drive/disconnect  -> putuskan Google Drive

   Rahasia (diisi di Supabase -> Edge Functions -> Secrets, BUKAN di kode / GitHub):
     GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
   SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY sudah otomatis tersedia di Edge Function.
   Matikan "Verify JWT" untuk fungsi ini (pembeli tidak login; login dashboard dicek sendiri di bawah).
   ========================================================= */

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const G_ID = Deno.env.get('GOOGLE_CLIENT_ID') || '';
const G_SECRET = Deno.env.get('GOOGLE_CLIENT_SECRET') || '';
const SELF = `${SB_URL}/functions/v1/drive`;
const REDIRECT = `${SELF}/callback`;
// dashboard yang boleh menerima kembali hasil login Google
const RETURN_OK = /^(https:\/\/alawahijab\.github\.io\/|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/)/;

const STATUS = ['Pending', 'Diproses', 'Dikirim', 'Selesai', 'Batal'];
const BAYAR = ['Belum Bayar', 'DP', 'Lunas', 'Batal'];

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const normPhone = (p: unknown) => { let d = String(p || '').replace(/\D/g, ''); if (d[0] === '0') d = '62' + d.slice(1); else if (d[0] === '8') d = '62' + d; return d; };
const tgl = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/* ---------- database (kunci server, hanya di sini) ---------- */
const sbHead = (extra: Record<string, string> = {}) => ({ apikey: SB_KEY, ...(SB_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${SB_KEY}` } : {}), 'Content-Type': 'application/json', ...extra });
async function db(method: string, path: string, body?: unknown, prefer?: string) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { method, headers: sbHead(prefer ? { Prefer: prefer } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) throw new Error(`DB ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
const one = async (path: string) => ((await db('GET', path)) || [])[0] || null;

async function storeOf(id: string) { return isUuid(id) ? await one(`stores?select=id,settings&id=eq.${id}`) : null; }
async function webStore(storeId: string) {
  let w = await one(`web_stores?select=store_id,order_key&store_id=eq.${storeId}`);
  if (!w) {
    const key = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
    await db('POST', 'web_stores?on_conflict=store_id', { store_id: storeId, order_key: key }, 'resolution=ignore-duplicates,return=minimal');
    w = await one(`web_stores?select=store_id,order_key&store_id=eq.${storeId}`);
  }
  return w;
}

/* ---------- login dashboard (token Supabase milik owner/admin) ---------- */
async function member(req: Request) {
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: auth } });
  if (!r.ok) return null;
  const u = await r.json();
  const m = await one(`members?select=user_id,store_id,role&user_id=eq.${u.id}`);
  return m && (m.role === 'owner' || m.role === 'admin') ? m : null;
}

/* ---------- tanda tangan "state" OAuth (supaya tidak bisa dipalsukan) ---------- */
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function hmac(data: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('alawa-drive|' + G_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data))));
}
async function signState(o: unknown) { const p = b64u(new TextEncoder().encode(JSON.stringify(o))); return p + '.' + (await hmac(p)); }
async function readState(s: string) {
  const [p, sig] = String(s || '').split('.');
  if (!p || !sig || sig !== (await hmac(p))) return null;
  const o = JSON.parse(new TextDecoder().decode(unb64u(p)));
  return o.exp > Date.now() ? o : null;
}

/* ---------- Google ---------- */
async function gToken(params: Record<string, string>) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: G_ID, client_secret: G_SECRET, ...params }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || j.error || 'Google menolak');
  return j;
}
async function makeFolder(access: string, name: string) {
  const r = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }) });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || 'Gagal membuat folder');
  return j.id as string;
}
async function upload(access: string, folder: string, name: string, mime: string, bytes: Uint8Array, desc: string) {
  const bd = 'alawa' + crypto.randomUUID().replace(/-/g, '');
  const enc = new TextEncoder();
  const head = enc.encode(`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder], description: desc })}\r\n--${bd}\r\nContent-Type: ${mime}\r\n\r\n`);
  const tail = enc.encode(`\r\n--${bd}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0); body.set(bytes, head.length); body.set(tail, head.length + bytes.length);
  return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', { method: 'POST',
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': `multipart/related; boundary=${bd}` }, body });
}
const folderName = (st: { settings?: Record<string, string> } | null) => 'Bukti Bayar ' + (clean(st?.settings?.storeName, 60) || 'Toko');

/* ---------- API toko (pengganti Google Apps Script) ---------- */
async function storeApi(req: Request, storeId: string, url: URL) {
  const st = await storeOf(storeId);
  if (!st) return json({ ok: false, error: 'Toko tidak ditemukan' });
  const rowsOf = (kind: string) => db('GET', `web_orders?select=row,code,data,status,payment,courier,resi,proof&store_id=eq.${storeId}&kind=eq.${kind}&order=row.asc`);
  const state = (r: Record<string, string>) => ({ code: r.code, status: r.status, payment: r.payment, courier: r.courier, resi: r.resi, proof: r.proof });

  if (req.method === 'GET') {
    const action = url.searchParams.get('action');
    if (action === 'track') {
      const code = clean(url.searchParams.get('code'), 20).toUpperCase(), phone = normPhone(url.searchParams.get('phone'));
      const r = await one(`web_orders?select=code,data,status,payment,courier,resi,updated_at&store_id=eq.${storeId}&kind=eq.order&code=eq.${encodeURIComponent(code)}`);
      if (!r || normPhone(r.data.phone) !== phone) return json({ ok: true, order: null });
      const history = [{ status: 'Pending', at: r.data.date }];
      if (r.status !== 'Pending') history.push({ status: r.status, at: tgl(new Date(r.updated_at)) });
      return json({ ok: true, order: { code: r.code, status: r.status, payment: r.payment, courier: r.courier, resi: r.resi, date: r.data.date, total: r.data.total, history,
        items: (r.data.items || []).map((i: Record<string, unknown>) => ({ name: i.name, color: i.color, qty: i.qty })) } });
    }
    if (action === 'list') {
      const w = await webStore(storeId);
      if (!w || url.searchParams.get('key') !== w.order_key) return json({ ok: false, error: 'Kunci salah' });
      const orders = await rowsOf('order'), partners = await rowsOf('partner');
      return json({ ok: true, orders: orders.map((r: Record<string, unknown>) => ({ row: r.row, ...(r.data as object) })), states: orders.map(state),
        partners: partners.map((r: Record<string, unknown>) => ({ row: r.row, ...(r.data as object) })) });
    }
    return json({ ok: true, app: 'ALAWA pesanan online' });
  }

  let b: Record<string, unknown>;
  try { b = JSON.parse(await req.text()); } catch { return json({ ok: false, error: 'Data tidak terbaca' }); }

  if (b.kind === 'partner') {
    const d = { type: b.type === 'Private Label' ? 'Private Label' : 'Reseller', name: clean(b.name, 80), phone: clean(b.phone, 20), city: clean(b.city, 100), store: clean(b.store, 100), date: tgl() };
    if (!d.name || normPhone(d.phone).length < 9) return json({ ok: false, error: 'Data pendaftaran tidak lengkap' });
    await db('POST', 'web_orders', { store_id: storeId, kind: 'partner', data: d }, 'return=minimal');
    return json({ ok: true });
  }

  if (b.kind === 'update') {
    const w = await webStore(storeId);
    if (!w || b.key !== w.order_key) return json({ ok: false, error: 'Kunci salah' });
    let n = 0;
    for (const u of (Array.isArray(b.updates) ? b.updates : []).slice(0, 500) as Record<string, string>[]) {
      const res = await db('PATCH', `web_orders?store_id=eq.${storeId}&kind=eq.order&code=eq.${encodeURIComponent(clean(u.code, 20))}`, {
        status: STATUS.includes(u.status) ? u.status : 'Pending', payment: BAYAR.includes(u.payment) ? u.payment : 'Belum Bayar',
        courier: clean(u.courier, 40), resi: clean(u.resi, 60), updated_at: new Date().toISOString() }, 'return=representation');
      if (res && res.length) n++;
    }
    return json({ ok: true, updated: n });
  }

  if (b.kind === 'proof') {
    const code = clean(b.code, 20).toUpperCase(), phone = normPhone(b.phone);
    const r = await one(`web_orders?select=row,code,data,payment,proof&store_id=eq.${storeId}&kind=eq.order&code=eq.${encodeURIComponent(code)}`);
    if (!r) return json({ ok: false, error: 'Pesanan tidak ditemukan' });
    if (normPhone(r.data.phone) !== phone) return json({ ok: false, error: 'Data tidak cocok' });
    const m = String(b.image || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!m) return json({ ok: false, error: 'Foto bukti tidak terbaca' });
    const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
    if (bytes.length > 4 * 1024 * 1024) return json({ ok: false, error: 'Foto terlalu besar' });
    const link = await one(`drive_links?select=refresh_token,folder_id&store_id=eq.${storeId}`);
    if (!link) return json({ ok: false, error: 'Toko belum menghubungkan Google Drive' });
    let access: string;
    try { access = (await gToken({ grant_type: 'refresh_token', refresh_token: link.refresh_token })).access_token; }
    catch { return json({ ok: false, error: 'Koneksi Google Drive toko terputus' }); }
    const ext = m[1] === 'image/png' ? 'png' : m[1] === 'image/webp' ? 'webp' : 'jpg';
    const safe = (v: unknown) => clean(v, 60).replace(/[\\/:*?"<>|]/g, '-');
    const name = `${safe(b.sku) || code} - ${safe(b.channel) || 'Website'} - ${safe(r.data.name) || 'Pembeli'}.${ext}`;
    let up = await upload(access, link.folder_id, name, m[1], bytes, 'No. pesanan ' + code);
    if (up.status === 404) { // folder terhapus di Drive -> buat lagi
      const folder = await makeFolder(access, folderName(st));
      await db('PATCH', `drive_links?store_id=eq.${storeId}`, { folder_id: folder }, 'return=minimal');
      up = await upload(access, folder, name, m[1], bytes, 'No. pesanan ' + code);
    }
    const f = await up.json();
    if (!up.ok) return json({ ok: false, error: (f.error && f.error.message) || 'Gagal menyimpan ke Google Drive' });
    await db('PATCH', `web_orders?row=eq.${r.row}`, { proof: f.webViewLink, payment: r.payment === 'Belum Bayar' ? 'Lunas' : r.payment, data: { ...r.data, proof: f.webViewLink }, updated_at: new Date().toISOString() }, 'return=minimal');
    return json({ ok: true, url: f.webViewLink });
  }

  // pesanan baru dari keranjang website
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((i: Record<string, unknown>) => ({
    productId: clean(i.productId, 40), name: clean(i.name, 80), color: clean(i.color, 40),
    qty: Math.max(1, Math.min(999, parseInt(String(i.qty), 10) || 1)), price: Math.max(0, Number(i.price) || 0) }));
  const name = clean(b.name, 80), phone = clean(b.phone, 20), city = clean(b.city, 200), note = clean(b.note, 300), payMethod = clean(b.payMethod, 40);
  if (!items.length || !name || normPhone(phone).length < 9) return json({ ok: false, error: 'Data pesanan tidak lengkap' });
  const total = items.reduce((s: number, i: { qty: number; price: number }) => s + i.qty * i.price, 0);
  const seq = await db('POST', 'rpc/web_next_seq', { p_store: storeId });
  const code = 'WEB-' + String(seq).padStart(4, '0');
  await db('POST', 'web_orders', { store_id: storeId, kind: 'order', code, data: { code, date: tgl(), name, phone, city, note, payMethod, items, total } }, 'return=minimal');
  return json({ ok: true, code });
}

/* ---------- Hubungkan / putuskan Google Drive (dashboard) ---------- */
async function connect(req: Request) {
  if (!G_ID || !G_SECRET) return json({ ok: false, error: 'Google Drive belum disiapkan di server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)' });
  const m = await member(req);
  if (!m) return json({ ok: false, error: 'Hanya owner / admin toko' }, 401);
  const b = await req.json().catch(() => ({}));
  const ret = String(b.ret || '');
  if (!RETURN_OK.test(ret)) return json({ ok: false, error: 'Alamat dashboard tidak dikenal' });
  const state = await signState({ store: m.store_id, ret, exp: Date.now() + 15 * 60e3 });
  const q = new URLSearchParams({ client_id: G_ID, redirect_uri: REDIRECT, response_type: 'code', access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true',
    scope: 'openid email https://www.googleapis.com/auth/drive.file', state });
  return json({ ok: true, url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q });
}

async function callback(url: URL) {
  const st = await readState(url.searchParams.get('state') || '');
  if (!st) return new Response('Link sudah kedaluwarsa. Kembali ke dashboard lalu klik "Hubungkan Google Drive" lagi.', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const back = (o: Record<string, string>) => { const u = new URL(st.ret); Object.entries(o).forEach(([k, v]) => u.searchParams.set(k, v)); return Response.redirect(u.toString(), 302); };
  if (url.searchParams.get('error')) return back({ drive: 'batal' });
  try {
    const t = await gToken({ grant_type: 'authorization_code', code: url.searchParams.get('code') || '', redirect_uri: REDIRECT });
    if (!String(t.scope || '').includes('drive.file')) return back({ drive: 'izin' }); // kotak izin Drive tidak dicentang
    let refresh = t.refresh_token as string | undefined;
    const old = await one(`drive_links?select=refresh_token,folder_id&store_id=eq.${st.store}`);
    if (!refresh && old) refresh = old.refresh_token;
    if (!refresh) return back({ drive: 'gagal' });
    let email = '';
    try { email = JSON.parse(new TextDecoder().decode(unb64u(String(t.id_token).split('.')[1]))).email || ''; } catch { /* abaikan */ }
    const store = await storeOf(st.store);
    const folder = await makeFolder(t.access_token, folderName(store));
    await db('POST', 'drive_links?on_conflict=store_id', { store_id: st.store, email, refresh_token: refresh, folder_id: folder, created_at: new Date().toISOString() }, 'resolution=merge-duplicates,return=minimal');
    await webStore(st.store);
    return back({ drive: 'ok' });
  } catch (e) {
    console.error('callback', e);
    return back({ drive: 'gagal' });
  }
}

async function status(req: Request) {
  const m = await member(req);
  if (!m) return json({ ok: false, error: 'Hanya owner / admin toko' }, 401);
  const link = await one(`drive_links?select=email&store_id=eq.${m.store_id}`);
  const w = link ? await webStore(m.store_id) : null;
  return json({ ok: true, ready: !!(G_ID && G_SECRET), connected: !!link, email: link ? link.email : '',
    orderApi: link ? `${SELF}/s/${m.store_id}` : '', orderKey: w ? w.order_key : '' });
}

async function disconnect(req: Request) {
  const m = await member(req);
  if (!m) return json({ ok: false, error: 'Hanya owner / admin toko' }, 401);
  const link = await one(`drive_links?select=refresh_token&store_id=eq.${m.store_id}`);
  if (link) {
    await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(link.refresh_token), { method: 'POST' }).catch(() => {});
    await db('DELETE', `drive_links?store_id=eq.${m.store_id}`, undefined, 'return=minimal');
  }
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const i = parts.indexOf('drive'), p = i >= 0 ? parts.slice(i + 1) : parts;
  try {
    if (p[0] === 's' && p[1]) return await storeApi(req, p[1], url);
    if (p[0] === 'connect' && req.method === 'POST') return await connect(req);
    if (p[0] === 'callback') return await callback(url);
    if (p[0] === 'status' && req.method === 'POST') return await status(req);
    if (p[0] === 'disconnect' && req.method === 'POST') return await disconnect(req);
    return json({ ok: true, app: 'ALAWA drive' });
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: 'Server sedang bermasalah, coba lagi' });
  }
});
