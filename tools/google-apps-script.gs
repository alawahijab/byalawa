/* =========================================================
   ALAWA — Penampung pesanan online (Google Apps Script)
   Cara pasang: lihat tools/PANDUAN-PESANAN-ONLINE.md

   - Website (keranjang) mengirim pesanan ke sini -> tab "Pesanan",
     nomor urut WEB-0001, WEB-0002, ...
   - Form Kemitraan (Reseller / Private Label) -> tab "Kemitraan".
   - Tab "Ringkasan": jumlah pesanan per status, omzet & grafik.
   - Status / pembayaran / kurir / resi pakai dropdown & warna otomatis,
     dan sinkron 2 arah dengan dashboard ALAWA.
   ========================================================= */

// GANTI dengan kata rahasia kamu sendiri (min. 12 karakter), lalu isi kata yang sama
// di Dashboard -> Pengaturan -> Profil toko -> Pesanan online.
const KUNCI = 'GANTI-DENGAN-KATA-RAHASIA';

/* ---- WhatsApp otomatis (opsional) ----
   Isi token dari fonnte.com (perangkat = nomor WA admin yang di-scan QR di Fonnte).
   Bila diisi: pembeli otomatis menerima WA berisi nomor pesanan, pendaftar kemitraan
   menerima ucapan terima kasih, dan admin menerima notifikasi pesanan/pendaftar baru.
   Biarkan kosong ('') bila belum dipakai. */
const WA_TOKEN = '';
const ADMIN_WA = '';                                   // nomor admin untuk notifikasi, mis. '6281770921422' (boleh kosong)
const TOKO_URL = 'https://alawahijab.github.io/byalawa/';
const NAMA_TOKO = 'ALAWA Modest Wear';

const STATUS = ['Pending', 'Diproses', 'Dikirim', 'Selesai', 'Batal'];
const BAYAR = ['Belum Bayar', 'DP', 'Lunas', 'Batal'];
const KURIR = ['JNE', 'J&T', 'SiCepat', 'AnterAja', 'Pos Indonesia', 'Ninja Xpress', 'Lion Parcel', 'ID Express', 'GoSend', 'GrabExpress', 'Ambil di toko'];
const PROGRAM = ['Reseller', 'Private Label'];
const STATUS_MITRA = ['Baru', 'Dihubungi', 'Aktif', 'Nonaktif'];

const WARNA = {
  Pending: ['#fff4d6', '#7a5a00'], Diproses: ['#e3eefc', '#1d4f91'], Dikirim: ['#efe6f7', '#5b3a87'],
  Selesai: ['#e3f1e7', '#2f7a4b'], Batal: ['#fbe4e4', '#a23b3b'],
  'Belum Bayar': ['#fff4d6', '#7a5a00'], DP: ['#e3eefc', '#1d4f91'], Lunas: ['#e3f1e7', '#2f7a4b'],
  Baru: ['#fff4d6', '#7a5a00'], Dihubungi: ['#e3eefc', '#1d4f91'], Aktif: ['#e3f1e7', '#2f7a4b'], Nonaktif: ['#eeeeee', '#666666']
};

/* Kolom tiap tab. "Data" (paling kanan) dipakai dashboard, disembunyikan. */
const P = { waktu: 1, kode: 2, nama: 3, wa: 4, alamat: 5, rincian: 6, pcs: 7, total: 8, status: 9, bayar: 10, kurir: 11, resi: 12, catatan: 13, diubah: 14, data: 15 };
const K = { waktu: 1, program: 2, nama: 3, wa: 4, kota: 5, toko: 6, status: 7, catatan: 8, data: 9 };
const HEAD = {
  Pesanan: ['Waktu', 'No. Pesanan', 'Nama', 'No. WA', 'Alamat', 'Rincian', 'Pcs', 'Total', 'Status', 'Pembayaran', 'Kurir', 'No. Resi', 'Catatan', 'Terakhir diubah', 'Data'],
  Kemitraan: ['Waktu', 'Program', 'Nama', 'No. WA', 'Kota', 'Toko / Brand', 'Status', 'Catatan admin', 'Data']
};
const LEBAR = {
  Pesanan: [130, 105, 150, 125, 220, 260, 50, 110, 110, 115, 115, 140, 180, 130, 60],
  Kemitraan: [130, 115, 160, 125, 130, 170, 110, 240, 60]
};

/* ---------------- Tampilan ---------------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('ALAWA')
    .addItem('Rapikan tampilan semua tab', 'rapikanSemua')
    .addToUi();
}

function rapikanSemua() {
  ['Pesanan', 'Kemitraan'].forEach((n) => format_(sheet_(n), n));
  ringkasan_();
  SpreadsheetApp.getActive().toast('Tampilan sudah dirapikan', 'ALAWA');
}

function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, HEAD[name].length).setValues([HEAD[name]]);
    format_(sh, name);
    if (!ss.getSheetByName('Ringkasan')) ringkasan_();
    const def = ss.getSheetByName('Sheet1') || ss.getSheetByName('Lembar1');
    if (def && def.getLastRow() === 0) ss.deleteSheet(def);
  }
  return sh;
}

function dropdown_(list) {
  return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build();
}

function format_(sh, name) {
  const cols = HEAD[name].length, rows = Math.max(sh.getMaxRows(), 500);
  if (sh.getMaxRows() < rows) sh.insertRowsAfter(sh.getMaxRows(), rows - sh.getMaxRows());
  // header
  sh.setFrozenRows(1);
  sh.setRowHeight(1, 36);
  sh.getRange(1, 1, 1, cols).setValues([HEAD[name]])
    .setBackground('#3b2f2a').setFontColor('#ffffff').setFontWeight('bold')
    .setVerticalAlignment('middle').setHorizontalAlignment('center').setWrap(true);
  LEBAR[name].forEach((w, i) => sh.setColumnWidth(i + 1, w));
  const body = sh.getRange(2, 1, rows - 1, cols);
  body.setVerticalAlignment('middle').setFontFamily('Arial').setFontSize(10);
  // baris berselang warna
  sh.getBandings().forEach((b) => b.remove());
  sh.getRange(1, 1, rows, cols).applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false)
    .setHeaderRowColor('#3b2f2a').setFirstRowColor('#ffffff').setSecondRowColor('#faf6f2');
  sh.hideColumns(cols); // kolom Data

  const rules = [];
  const warnai = (col, list) => {
    const rg = sh.getRange(2, col, rows - 1, 1);
    rg.setDataValidation(dropdown_(list)).setHorizontalAlignment('center').setFontWeight('bold');
    list.forEach((v) => { const w = WARNA[v]; if (w) rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(v).setBackground(w[0]).setFontColor(w[1]).setRanges([rg]).build()); });
  };
  if (name === 'Pesanan') {
    sh.getRange(2, P.waktu, rows - 1, 1).setNumberFormat('dd mmm yyyy, hh:mm');
    sh.getRange(2, P.diubah, rows - 1, 1).setNumberFormat('dd mmm yyyy, hh:mm').setFontColor('#888888');
    sh.getRange(2, P.total, rows - 1, 1).setNumberFormat('"Rp" #,##0');
    sh.getRange(2, P.pcs, rows - 1, 1).setHorizontalAlignment('center');
    sh.getRange(2, P.kode, rows - 1, 1).setFontWeight('bold');
    sh.getRange(2, P.rincian, rows - 1, 1).setWrap(true);
    sh.getRange(2, P.wa, rows - 1, 1).setNumberFormat('@');
    warnai(P.status, STATUS);
    warnai(P.bayar, BAYAR);
    sh.getRange(2, P.kurir, rows - 1, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(KURIR, true).setAllowInvalid(true).build());
    // "Dikirim" tapi resi kosong -> kolom resi merah muda
    rules.push(SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(rumus_('=AND($I2="Dikirim",$L2="")'))
      .setBackground('#fde2e2').setRanges([sh.getRange(2, P.resi, rows - 1, 1)]).build());
  } else {
    sh.getRange(2, K.waktu, rows - 1, 1).setNumberFormat('dd mmm yyyy, hh:mm');
    sh.getRange(2, K.wa, rows - 1, 1).setNumberFormat('@');
    warnai(K.program, PROGRAM);
    warnai(K.status, STATUS_MITRA);
    sh.getRange(2, K.catatan, rows - 1, 1).setWrap(true);
  }
  sh.setConditionalFormatRules(rules);
  if (!sh.getFilter()) sh.getRange(1, 1, rows, cols - 1).createFilter();
}

/* Pemisah argumen rumus mengikuti lokal Sheet: "," (Inggris) atau ";" (Indonesia, dll.) */
let SEP_ = null;
function sep_() {
  if (SEP_) return SEP_;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.insertSheet('_tes_' + Date.now());
  try {
    const c = sh.getRange('A1');
    c.setFormula('=SUM(1,2)'); SpreadsheetApp.flush();
    SEP_ = c.getDisplayValue() === '3' ? ',' : ';';
  } finally { ss.deleteSheet(sh); }
  return SEP_;
}
const rumus_ = (f) => f.replace(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/g, sep_()); // ganti koma di luar tanda kutip

/* Tab Ringkasan: angka & grafik otomatis (rumus) */
function ringkasan_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('Ringkasan');
  if (sh) ss.deleteSheet(sh);
  sh = ss.insertSheet('Ringkasan', 0);
  ss.getSheetByName('Pesanan') || sheet_('Pesanan');
  ss.getSheetByName('Kemitraan') || sheet_('Kemitraan');
  sh.setHiddenGridlines(true);
  sh.setColumnWidth(1, 30); sh.setColumnWidth(2, 220); sh.setColumnWidth(3, 160); sh.setColumnWidth(4, 30);
  sh.getRange('B2').setValue('ALAWA — Ringkasan Pesanan Online').setFontSize(18).setFontWeight('bold').setFontColor('#3b2f2a');
  sh.getRange('B3').setFormula(rumus_('="Diperbarui otomatis · "&TEXT(NOW(),"dd mmm yyyy hh:mm")')).setFontColor('#888888');

  const kartu = [
    ['Total pesanan', '=COUNTA(Pesanan!B2:B)', '0'],
    ['Perlu diproses (Pending)', '=COUNTIF(Pesanan!I2:I,"Pending")', '0'],
    ['Sedang diproses', '=COUNTIF(Pesanan!I2:I,"Diproses")', '0'],
    ['Dikirim', '=COUNTIF(Pesanan!I2:I,"Dikirim")', '0'],
    ['Selesai', '=COUNTIF(Pesanan!I2:I,"Selesai")', '0'],
    ['Batal', '=COUNTIF(Pesanan!I2:I,"Batal")', '0'],
    ['Omzet lunas', '=SUMIFS(Pesanan!H2:H,Pesanan!J2:J,"Lunas",Pesanan!I2:I,"<>Batal")', '"Rp" #,##0'],
    ['Belum dibayar', '=SUMIFS(Pesanan!H2:H,Pesanan!J2:J,"Belum Bayar",Pesanan!I2:I,"<>Batal")', '"Rp" #,##0'],
    ['Pendaftar kemitraan baru', '=COUNTIF(Kemitraan!G2:G,"Baru")', '0'],
    ['Mitra aktif', '=COUNTIF(Kemitraan!G2:G,"Aktif")', '0']
  ];
  kartu.forEach(([label, f, fmt], i) => {
    const r = 5 + i;
    sh.getRange(r, 2).setValue(label).setFontColor('#555555');
    sh.getRange(r, 3).setFormula(rumus_(f)).setNumberFormat(fmt).setFontWeight('bold').setFontSize(12).setHorizontalAlignment('right');
    sh.getRange(r, 2, 1, 2).setBackground(i % 2 ? '#faf6f2' : '#ffffff');
  });
  sh.getRange(5, 2, kartu.length, 2).setBorder(true, true, true, true, false, false, '#e6dcd3', SpreadsheetApp.BorderStyle.SOLID);
  sh.setRowHeights(5, kartu.length, 30);
  sh.getRange(5, 2, kartu.length, 2).setVerticalAlignment('middle');

  // data grafik status (kolom tersembunyi)
  sh.getRange('F4:G4').setValues([['Status', 'Jumlah']]);
  STATUS.forEach((s, i) => { sh.getRange(5 + i, 6).setValue(s); sh.getRange(5 + i, 7).setFormula(rumus_(`=COUNTIF(Pesanan!I2:I,"${s}")`)); });
  const chart = sh.newChart().setChartType(Charts.ChartType.PIE).addRange(sh.getRange('F4:G9'))
    .setPosition(4, 5, 10, 0).setOption('title', 'Pesanan per status').setOption('pieHole', 0.45)
    .setOption('colors', STATUS.map((s) => WARNA[s][1])).setOption('legend', { position: 'right' })
    .setOption('width', 460).setOption('height', 300).build();
  sh.insertChart(chart);
  sh.hideColumns(6, 2);
}

/* "Terakhir diubah" terisi otomatis saat status/pembayaran/kurir/resi diedit di Sheet */
function onEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() !== 'Pesanan' || e.range.getRow() < 2) return;
  const c1 = e.range.getColumn(), c2 = c1 + e.range.getNumColumns() - 1;
  if (c2 < P.status || c1 > P.resi) return;
  sh.getRange(e.range.getRow(), P.diubah, e.range.getNumRows(), 1).setValue(new Date());
  if (sh.getRange(e.range.getRow(), P.status).getValue() === 'Dikirim' && !sh.getRange(e.range.getRow(), P.resi).getValue())
    SpreadsheetApp.getActive().toast('Jangan lupa isi No. Resi supaya pembeli bisa melacak paket.', 'ALAWA');
}

/* ---------------- API untuk website & dashboard ---------------- */
const json_ = (obj) => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
const clean_ = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const normPhone_ = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d[0] === '0') d = '62' + d.slice(1); else if (d[0] === '8') d = '62' + d; return d; };
const tgl_ = (d) => Utilities.formatDate(d instanceof Date ? d : new Date(d), 'Asia/Jakarta', 'yyyy-MM-dd');
const kunciOk_ = (k) => KUNCI.indexOf('GANTI') !== 0 && k === KUNCI;

const rp_ = (n) => 'Rp ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/* Kirim WA lewat Fonnte (dari nomor admin). true = terkirim, false = tidak (token kosong / gagal). */
function kirimWA_(nomor, pesan) {
  if (!WA_TOKEN) return false;
  try {
    const res = UrlFetchApp.fetch('https://api.fonnte.com/send', {
      method: 'post', headers: { Authorization: WA_TOKEN }, muteHttpExceptions: true,
      payload: { target: normPhone_(nomor), message: pesan, countryCode: '62' }
    });
    const j = JSON.parse(res.getContentText() || '{}');
    if (!j.status) console.warn('WA gagal: ' + res.getContentText());
    return !!j.status;
  } catch (err) { console.warn('WA gagal: ' + err); return false; }
}

/* Jalankan sekali dari editor (pilih fungsi ini lalu klik Jalankan) untuk memberi izin & mengetes WA */
function tesWA() {
  const ok = kirimWA_(ADMIN_WA, `Tes WA otomatis ${NAMA_TOKO} berhasil ✅`);
  SpreadsheetApp.getActive().toast(ok ? 'WA tes terkirim ke ' + ADMIN_WA : 'Gagal. Cek WA_TOKEN & ADMIN_WA, dan perangkat di Fonnte harus "connected".', 'ALAWA');
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.kind === 'partner') return partner_(b);
    if (b.kind === 'update') return update_(b);
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((i) => ({
      productId: clean_(i.productId, 40), name: clean_(i.name, 80), color: clean_(i.color, 40),
      qty: Math.max(1, Math.min(999, parseInt(i.qty, 10) || 1)), price: Math.max(0, Number(i.price) || 0)
    }));
    const name = clean_(b.name, 80), phone = clean_(b.phone, 20), city = clean_(b.city, 200), note = clean_(b.note, 300);
    if (!items.length || !name || normPhone_(phone).length < 9) return json_({ ok: false, error: 'Data pesanan tidak lengkap' });
    const total = items.reduce((s, i) => s + i.qty * i.price, 0);
    const pcs = items.reduce((s, i) => s + i.qty, 0);

    lock.waitLock(10000);
    const sh = sheet_('Pesanan');
    const props = PropertiesService.getScriptProperties();
    const seq = (parseInt(props.getProperty('seq'), 10) || 0) + 1;
    props.setProperty('seq', String(seq));
    const code = 'WEB-' + String(seq).padStart(4, '0');
    const at = new Date();
    const data = { code, date: tgl_(at), name, phone, city, note, items, total };
    sh.appendRow([at, code, name, phone, city, items.map((i) => `${i.name} — ${i.color} x${i.qty}`).join('\n'), pcs, total,
      'Pending', 'Belum Bayar', '', '', note, at, JSON.stringify(data)]);
    SpreadsheetApp.flush();
    lock.releaseLock();
    const rincian = items.map((i, n) => `${n + 1}. ${i.name} — ${i.color} x${i.qty} = ${rp_(i.qty * i.price)}`).join('\n');
    const wa = kirimWA_(phone, [
      `Halo ${name}, terima kasih sudah berbelanja di ${NAMA_TOKO} 🤍`, '',
      'Pesanan kamu sudah kami terima:',
      `*No. pesanan: ${code}*`, '', rincian, '',
      `Total: ${rp_(total)} (${pcs} pcs)`, '',
      'Admin akan segera menghubungi kamu untuk konfirmasi ongkir & pembayaran.',
      `Cek status pesanan kapan saja di ${TOKO_URL}#lacak dengan nomor pesanan di atas + nomor WhatsApp ini.`
    ].join('\n'));
    if (ADMIN_WA) kirimWA_(ADMIN_WA, `🛍️ Pesanan baru ${code}\n${name} · ${phone}\n${city}\n\n${rincian}\n\nTotal: ${rp_(total)}${note ? '\nCatatan: ' + note : ''}`);
    return json_({ ok: true, code, wa });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) { /* abaikan */ }
  }
}

function partner_(b) {
  const d = {
    type: b.type === 'Private Label' ? 'Private Label' : 'Reseller',
    name: clean_(b.name, 80), phone: clean_(b.phone, 20), city: clean_(b.city, 100), store: clean_(b.store, 100), date: tgl_(new Date())
  };
  if (!d.name || normPhone_(d.phone).length < 9) return json_({ ok: false, error: 'Data pendaftaran tidak lengkap' });
  sheet_('Kemitraan').appendRow([new Date(), d.type, d.name, d.phone, d.city, d.store, 'Baru', '', JSON.stringify(d)]);
  const wa = kirimWA_(d.phone, `Halo ${d.name}, terima kasih sudah mendaftar program *${d.type}* ${NAMA_TOKO} 🤍\n\nData kamu sudah kami terima. Admin akan segera menghubungi kamu lewat WhatsApp ini untuk info harga & langkah selanjutnya.`);
  if (ADMIN_WA) kirimWA_(ADMIN_WA, `🤝 Pendaftar ${d.type} baru\n${d.name} · ${d.phone}\n${d.city}${d.store ? ' · ' + d.store : ''}`);
  return json_({ ok: true, wa });
}

/* Dashboard -> Sheet: status/pembayaran/kurir/resi terbaru */
function update_(b) {
  if (!kunciOk_(b.key)) return json_({ ok: false, error: 'Kunci salah' });
  const sh = sheet_('Pesanan');
  const codes = sh.getRange(2, P.kode, Math.max(sh.getLastRow() - 1, 1), 1).getValues().map((r) => String(r[0]));
  let n = 0;
  (b.updates || []).forEach((u) => {
    const i = codes.indexOf(String(u.code));
    if (i < 0) return;
    const row = i + 2;
    sh.getRange(row, P.status, 1, 4).setValues([[
      STATUS.indexOf(u.status) >= 0 ? u.status : 'Pending', BAYAR.indexOf(u.payment) >= 0 ? u.payment : 'Belum Bayar',
      clean_(u.courier, 40), clean_(u.resi, 60)]]);
    sh.getRange(row, P.diubah).setValue(new Date());
    n++;
  });
  return json_({ ok: true, updated: n });
}

/* action=track : pembeli cek pesanan (kode + no. WA)
   action=list  : dashboard mengambil pesanan/pendaftar baru + status terbaru (butuh kunci) */
function doGet(e) {
  const p = e.parameter || {};
  const sh = sheet_('Pesanan');
  const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.Pesanan.length).getValues() : [];
  const state = (r) => ({ code: String(r[P.kode - 1]), status: String(r[P.status - 1] || 'Pending'), payment: String(r[P.bayar - 1] || 'Belum Bayar'),
    courier: String(r[P.kurir - 1] || ''), resi: String(r[P.resi - 1] || '') });

  if (p.action === 'track') {
    const code = clean_(p.code, 20).toUpperCase(), phone = normPhone_(p.phone);
    for (const r of rows) {
      if (String(r[P.kode - 1]).toUpperCase() !== code) continue;
      const d = JSON.parse(r[P.data - 1]);
      if (normPhone_(d.phone) !== phone) break;
      const s = state(r);
      const history = [{ status: 'Pending', at: d.date }];
      if (s.status !== 'Pending') history.push({ status: s.status, at: tgl_(r[P.diubah - 1] || new Date()) });
      return json_({ ok: true, order: Object.assign(s, { date: d.date, total: d.total, history,
        items: d.items.map((i) => ({ name: i.name, color: i.color, qty: i.qty })) }) });
    }
    return json_({ ok: true, order: null });
  }

  if (p.action === 'list') {
    if (!kunciOk_(p.key)) return json_({ ok: false, error: 'Kunci salah' });
    const after = parseInt(p.after, 10) || 0;
    const orders = [];
    rows.forEach((r, i) => { const row = i + 2; if (row > after && r[P.data - 1]) orders.push(Object.assign({ row }, JSON.parse(r[P.data - 1]))); });
    const states = rows.filter((r) => r[P.kode - 1]).map(state);
    const ks = sheet_('Kemitraan');
    const afterP = parseInt(p.afterPartner, 10) || 0;
    const partners = [];
    if (ks.getLastRow() > 1) ks.getRange(2, 1, ks.getLastRow() - 1, HEAD.Kemitraan.length).getValues()
      .forEach((r, i) => { const row = i + 2; if (row > afterP && r[K.data - 1]) partners.push(Object.assign({ row }, JSON.parse(r[K.data - 1]))); });
    return json_({ ok: true, orders, states, partners });
  }
  return json_({ ok: true, app: 'ALAWA pesanan online' });
}
