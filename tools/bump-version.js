/* Perbarui nomor versi css/js di index.html (mis. style.css?v=20261217093000)
   agar browser pembeli selalu memuat HTML & kode dari versi yang sama.
   Dipanggil otomatis oleh auto-push.js; bisa juga manual: node tools/bump-version.js */
'use strict';
const fs = require('fs');
const path = require('path');

function bump() {
  const file = path.resolve(__dirname, '..', 'index.html');
  const v = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const html = fs.readFileSync(file, 'utf8');
  const out = html.replace(/((?:href|src)="(?:css|js)\/[\w-]+\.(?:css|js))(\?v=\w+)?"/g, `$1?v=${v}"`);
  if (out !== html) fs.writeFileSync(file, out);
  return v;
}

module.exports = bump;
if (require.main === module) console.log('Versi:', bump());
