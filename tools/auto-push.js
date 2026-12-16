/* =========================================================
   ALAWA — Auto simpan ke GitHub
   Mengawasi folder ini. Setiap ada file yang disimpan, perubahan
   otomatis di-commit lalu di-push ke GitHub (± 5 detik kemudian).
   Jalankan dengan klik 2x "AUTO-SIMPAN-GITHUB.bat", atau:
     node tools/auto-push.js
   Tutup jendelanya untuk berhenti.
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WAIT = 5000; // tunggu 5 detik setelah simpan terakhir
const IGNORE = /(^|[\\/])(\.git|node_modules)([\\/]|$)|~$|\.swp$|\.tmp$/;

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const time = () => new Date().toLocaleTimeString('id-ID');
const log = (msg) => console.log(`[${time()}] ${msg}`);

const bump = require('./bump-version');
let timer = null, busy = false, again = false, ignoreUntil = 0;

function sync() {
  if (busy) { again = true; return; }
  busy = true;
  try {
    git('add', '-A');
    let changed = git('diff', '--cached', '--name-only');
    if (!changed) return;
    // css/js berubah -> perbarui nomor versi di index.html (cegah cache campur versi lama)
    if (/^(css|js)\//m.test(changed)) {
      ignoreUntil = Date.now() + WAIT; // perubahan index.html oleh bump tidak memicu ulang
      bump(); git('add', 'index.html'); changed = git('diff', '--cached', '--name-only');
    }
    const files = changed.split('\n').filter(Boolean);
    const label = files.length <= 3 ? files.join(', ') : `${files.slice(0, 3).join(', ')} +${files.length - 3} file`;
    git('commit', '-m', `Update otomatis: ${label}`);
    log(`Tersimpan: ${label}`);
    // ambil dulu perubahan dari dashboard (data/catalog.json dll) agar push tidak ditolak
    git('pull', '--rebase', '--autostash', 'origin', 'main');
    git('push', 'origin', 'HEAD:main');
    log('✓ Terkirim ke GitHub. Website ter-update ± 1 menit lagi.');
  } catch (e) {
    const msg = String((e.stderr || e.message || e)).trim().split('\n').slice(-3).join(' | ');
    log(`✗ Gagal kirim: ${msg}`);
    log('  Akan dicoba lagi saat ada perubahan berikutnya.');
  } finally {
    busy = false;
    if (again) { again = false; schedule(); }
  }
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(sync, WAIT);
}

try { git('rev-parse', '--is-inside-work-tree'); } catch {
  console.error('Folder ini bukan repository git.'); process.exit(1);
}

console.log('==============================================');
console.log(' ALAWA — Auto simpan ke GitHub (AKTIF)');
console.log(` Folder : ${ROOT}`);
console.log(' Setiap file disimpan -> otomatis dikirim ke GitHub.');
console.log(' Tutup jendela ini untuk berhenti.');
console.log('==============================================');

fs.watch(ROOT, { recursive: true }, (_evt, file) => {
  if (!file || IGNORE.test(file)) return;
  if (Date.now() < ignoreUntil && /index\.html$/.test(file)) return;
  schedule();
});
schedule(); // kirim juga perubahan yang belum tersimpan saat mulai
