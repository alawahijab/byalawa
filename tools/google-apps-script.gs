/* =========================================================
   ALAWA — Penampung pesanan online (Google Apps Script)
   Cara pasang: lihat tools/PANDUAN-PESANAN-ONLINE.md

   - Website (keranjang) mengirim pesanan ke sini -> dicatat di sheet "Pesanan"
     dan mendapat nomor urut WEB-0001, WEB-0002, ...
   - Pembeli bisa cek pesanan (kode + no. WA) walau admin belum membuka dashboard.
   - Form Kemitraan (Reseller / Private Label) dicatat di sheet "Kemitraan".
   - Dashboard mengambil pesanan & pendaftar baru memakai KUNCI rahasia di bawah.
   ========================================================= */

// GANTI dengan kata rahasia kamu sendiri (min. 12 karakter), lalu isi kata yang sama
// di Dashboard -> Pengaturan -> Profil toko -> Pesanan online.
const KUNCI = 'GANTI-DENGAN-KATA-RAHASIA';

const SHEETS = {
  Pesanan: ['Waktu', 'Kode', 'Nama', 'No. WA', 'Alamat', 'Catatan', 'Total', 'Pcs', 'Rincian', 'Data'],
  Kemitraan: ['Waktu', 'Program', 'Nama', 'No. WA', 'Kota', 'Toko / Brand', 'Data']
};

function sheet_(name) {
  name = name || 'Pesanan';
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    const head = SHEETS[name];
    sh = ss.insertSheet(name);
    sh.appendRow(head);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, head.length).setFontWeight('bold');
  }
  return sh;
}

const json_ = (obj) => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
const clean_ = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const normPhone_ = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d[0] === '0') d = '62' + d.slice(1); else if (d[0] === '8') d = '62' + d; return d; };

/* Pesanan baru dari website */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.kind === 'partner') return partner_(b);
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((i) => ({
      productId: clean_(i.productId, 40), name: clean_(i.name, 80), color: clean_(i.color, 40),
      qty: Math.max(1, Math.min(999, parseInt(i.qty, 10) || 1)), price: Math.max(0, Number(i.price) || 0)
    }));
    const name = clean_(b.name, 80), phone = clean_(b.phone, 20), city = clean_(b.city, 200), note = clean_(b.note, 300);
    if (!items.length || !name || normPhone_(phone).length < 9) return json_({ ok: false, error: 'Data pesanan tidak lengkap' });
    const total = items.reduce((s, i) => s + i.qty * i.price, 0);
    const pcs = items.reduce((s, i) => s + i.qty, 0);

    lock.waitLock(10000);
    const props = PropertiesService.getScriptProperties();
    const seq = (parseInt(props.getProperty('seq'), 10) || 0) + 1;
    props.setProperty('seq', String(seq));
    const code = 'WEB-' + String(seq).padStart(4, '0');
    const at = new Date();
    const data = { code, date: Utilities.formatDate(at, 'Asia/Jakarta', 'yyyy-MM-dd'), name, phone, city, note, items, total };
    sheet_().appendRow([at, code, name, "'" + phone, city, note, total, pcs,
      items.map((i) => `${i.name} — ${i.color} x${i.qty}`).join('\n'), JSON.stringify(data)]);
    return json_({ ok: true, code });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) { /* abaikan */ }
  }
}

/* Pendaftaran kemitraan dari website */
function partner_(b) {
  const d = {
    type: b.type === 'Private Label' ? 'Private Label' : 'Reseller',
    name: clean_(b.name, 80), phone: clean_(b.phone, 20), city: clean_(b.city, 100), store: clean_(b.store, 100),
    date: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd')
  };
  if (!d.name || normPhone_(d.phone).length < 9) return json_({ ok: false, error: 'Data pendaftaran tidak lengkap' });
  sheet_('Kemitraan').appendRow([new Date(), d.type, d.name, "'" + d.phone, d.city, d.store, JSON.stringify(d)]);
  return json_({ ok: true });
}

/* action=track : pembeli cek pesanan (kode + no. WA)
   action=list  : dashboard mengambil pesanan baru (butuh kunci) */
function doGet(e) {
  const p = e.parameter || {};
  const rows = sheet_('Pesanan').getDataRange().getValues().slice(1);
  if (p.action === 'track') {
    const code = clean_(p.code, 20).toUpperCase(), phone = normPhone_(p.phone);
    for (const r of rows) {
      if (String(r[1]).toUpperCase() !== code) continue;
      const d = JSON.parse(r[9]);
      if (normPhone_(d.phone) !== phone) break;
      return json_({ ok: true, order: { code: d.code, date: d.date, status: 'Pending', payment: 'Belum Bayar', total: d.total,
        items: d.items.map((i) => ({ name: i.name, color: i.color, qty: i.qty })), history: [{ status: 'Pending', at: d.date }] } });
    }
    return json_({ ok: true, order: null });
  }
  if (p.action === 'list') {
    if (KUNCI.indexOf('GANTI') === 0 || p.key !== KUNCI) return json_({ ok: false, error: 'Kunci salah' });
    const after = parseInt(p.after, 10) || 0; // nomor baris terakhir yang sudah diambil
    const out = [];
    rows.forEach((r, i) => { const row = i + 2; if (row > after && r[9]) out.push(Object.assign({ row }, JSON.parse(r[9]))); });
    const afterP = parseInt(p.afterPartner, 10) || 0;
    const partners = [];
    sheet_('Kemitraan').getDataRange().getValues().slice(1).forEach((r, i) => { const row = i + 2; if (row > afterP && r[6]) partners.push(Object.assign({ row }, JSON.parse(r[6]))); });
    return json_({ ok: true, orders: out, partners });
  }
  return json_({ ok: true, app: 'ALAWA pesanan online' });
}
