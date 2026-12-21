/* =========================================================
   ALAWA — Kamus warna
   Ketik nama warna (Indonesia / Inggris / istilah hijab) atau kode #hex,
   hasilnya kode warna untuk kotak swatch.
   ========================================================= */
(function (global) {
  'use strict';

  const DICT = {
    // dasar (Indonesia)
    'hitam': '#1f1d1d', 'putih': '#f7f5f2', 'abu': '#9b9a99', 'abu-abu': '#9b9a99', 'abu abu': '#9b9a99', 'abu muda': '#c9c7c4', 'abu tua': '#5f5d5b',
    'merah': '#c0392b', 'merah muda': '#f2b8c6', 'merah bata': '#a6503a', 'bata': '#a6503a', 'merah marun': '#6e2f36', 'marun': '#6e2f36',
    'biru': '#3d6fb6', 'biru muda': '#a9c8e8', 'biru tua': '#24365e', 'biru dongker': '#1f2a44', 'dongker': '#1f2a44', 'biru langit': '#9fc5e8', 'biru telur asin': '#a8d8d0',
    'hijau': '#4f8a4b', 'hijau muda': '#b5d6a7', 'hijau tua': '#2f4f34', 'hijau botol': '#1f4d3a', 'hijau army': '#5b5e45', 'hijau sage': '#a7b39a', 'hijau mint': '#b8e0d2',
    'kuning': '#f2c94c', 'kuning muda': '#f7e3a1', 'kuning kunyit': '#d9a21b', 'kunyit': '#d9a21b',
    'ungu': '#7b5ea7', 'ungu muda': '#c7b5dd', 'ungu tua': '#4b2f6b', 'jingga': '#e67e22', 'oranye': '#e67e22', 'oren': '#e67e22',
    'coklat': '#6b4a3a', 'cokelat': '#6b4a3a', 'coklat muda': '#a58672', 'cokelat muda': '#a58672', 'coklat tua': '#4a3128', 'cokelat tua': '#4a3128',
    'coklat susu': '#a07e66', 'cokelat susu': '#a07e66', 'coksu': '#a07e66', 'krem': '#e8dcc6', 'kream': '#e8dcc6', 'emas': '#c9a45c', 'perak': '#c0c0c0',
    'salem': '#f0a58f', 'tosca': '#2aa198', 'toska': '#2aa198', 'pink': '#f4a6b8', 'pink muda': '#f9d3dc', 'pink tua': '#d9668b', 'pink salem': '#f0a58f',
    // istilah fashion / hijab
    'dusty pink': '#d4a5a5', 'dusty rose': '#c99a96', 'dusty blue': '#8fa1b3', 'dusty purple': '#9a8aa5', 'dusty green': '#9aab95', 'dusty peach': '#e0b3a0',
    'soft pink': '#e4c1bf', 'baby pink': '#f6cfd6', 'baby blue': '#bcd6ec', 'rose': '#c98b8b', 'rose gold': '#c9988a', 'blush': '#e8b9b0',
    'mauve': '#a7808a', 'lilac': '#b9a6c4', 'lavender': '#c3b1e1', 'plum': '#6e3b5a', 'wine': '#6b2737', 'burgundy': '#6d2134', 'maroon': '#6e2f36',
    'sage': '#a7b39a', 'mint': '#b8e0d2', 'olive': '#7d7e5a', 'army': '#5b5e45', 'emerald': '#2e7d5b', 'forest': '#3e5444', 'botol': '#1f4d3a', 'matcha': '#a4b07a',
    'navy': '#2f3a55', 'denim': '#4a6283', 'sky': '#a9bfd4', 'teal': '#2f7f7a', 'petrol': '#25566a', 'turquoise': '#40b5ad', 'misty': '#b6c2c9',
    'mocca': '#a58672', 'mocha': '#a58672', 'moka': '#a58672', 'milo': '#8c6a56', 'latte': '#c2a184', 'cappuccino': '#a1866f', 'caramel': '#b07b4f', 'karamel': '#b07b4f',
    'espresso': '#5b4136', 'chocolate': '#5e4334', 'coffee': '#6f4e37', 'hazel': '#8e6c4e', 'cinnamon': '#9c5b3a', 'camel': '#c19a6b', 'khaki': '#bfae84', 'tan': '#c8a27c',
    'taupe': '#9d8b7c', 'stone': '#a59d92', 'ash': '#b2aea8', 'smoke': '#8f8b88', 'charcoal': '#3a3a3c', 'grey': '#9b9a99', 'gray': '#9b9a99', 'silver': '#c0c0c0',
    'nude': '#d6b9a3', 'beige': '#dcc9b0', 'sand': '#cdb99c', 'almond': '#e0cdb5', 'champagne': '#d9c2a0', 'cream': '#e8dcc6', 'ivory': '#f2ead8', 'vanilla': '#f3e6c4',
    'milk': '#efe6da', 'susu': '#efe6da', 'off white': '#f2eee6', 'broken white': '#efe9df', 'pearl': '#e9e3da', 'white': '#f7f5f2', 'black': '#1f1d1d',
    'peach': '#f1c0a3', 'coral': '#ee8a73', 'terracotta': '#b0674d', 'terakota': '#b0674d', 'rust': '#a4502f', 'mustard': '#c9a227', 'butter': '#f1e2a4', 'lemon': '#f3e27a',
    'fuchsia': '#c2378b', 'fanta': '#d9468b', 'magenta': '#b83280', 'tangerine': '#f08a3c', 'gold': '#c9a45c'
  };
  /* Palet warna supplier (diambil dari foto kartu warna), urut sesuai foto.
     Nama-nama ini juga mengalahkan arti umum di kamus atas. */
  const PALETTE = [
    ['Hitam', '#2b2b29'], ['Navy', '#323a51'], ['Dark Choco', '#4e3938'], ['Mocca', '#7c5f53'], ['Stone', '#4e4e50'], ['Dark Blue', '#5d7388'],
    ['Khaky', '#c7b599'], ['Milo', '#b08e6f'], ['Abu Ash', '#95908d'], ['Denim', '#709bc8'], ['Skin', '#d7c9b9'], ['Fosil', '#c7ada6'],
    ['Biscuit', '#c0b9bc'], ['Olive', '#6e6852'], ['Cream', '#f3f2d9'], ['Vanilla', '#e7dfd4'], ['Silver', '#c9cacf'], ['Artichole', '#988f7c'],
    ['Soft Latte', '#d4cfcc'], ['Soft Cream', '#e1c1bd'], ['Blue Grey', '#a7b4bf'], ['Sage Green', '#ced1c5'], ['Maroon', '#732b36'], ['Mauve', '#99797e'],
    ['Sky Blue', '#bedeea'], ['Pastel', '#dadacf'], ['Burgundy', '#6e314a'], ['Dark Grey', '#b8a5ac'], ['Salmon', '#e69c9f'], ['Brownie', '#917573'],
    ['Davy Grey', '#8b7872'], ['Frapucino', '#7f6c59'], ['Coksu', '#d6b5ab'], ['Cappucino', '#ce9c90'], ['Peanut', '#c7a493'], ['Bronzo', '#7c573d'],
    ['Dusty', '#e1c1c5'], ['Lavender', '#a99ba5'], ['Moccacino', '#c7aca1'], ['Shitake', '#9e685f'], ['DW', '#d0a1ac'], ['Perwingkle', '#b4a5b0'],
    ['Sand Beige', '#c7bfbc'], ['Almond', '#cebbad'], ['Peach', '#f1dfd5'], ['Purple', '#dac0cb'], ['Abalone', '#cbc5c6'], ['Cerry Salmon', '#e6ccb3'],
    ['Dusty Pink', '#cebbbd'], ['Dusty Rose', '#bbabaa'], ['Soft Beige', '#d7cfc6'], ['Navajo', '#ede3c7'], ['Creole Pink', '#dbc7c2'], ['Anchor', '#a7a8ad'],
    ['Soft Sage', '#89958b'], ['Peach Pearl', '#e1b19b'], ['Pink Salt', '#d2aab3'], ['Putih', '#f4f5f8'], ['Ivory', '#e9ecdf'], ['BW', '#f8f9ef']
  ];
  PALETTE.forEach(([n, h]) => { DICT[n.toLowerCase()] = h; });
  DICT['khaki'] = DICT['khaky']; DICT['artichoke'] = DICT['artichole']; DICT['periwinkle'] = DICT['perwingkle']; DICT['cappuccino'] = DICT['cappucino'];
  DICT['frappucino'] = DICT['frappuccino'] = DICT['frapucino']; DICT['cherry salmon'] = DICT['cerry salmon']; DICT['broken white'] = DICT['bw']; DICT['shiitake'] = DICT['shitake'];
  const LIGHTER = ['muda', 'soft', 'light', 'pastel', 'pale'];
  const DARKER = ['tua', 'dark', 'deep', 'gelap'];

  const isHex = (t) => /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t);
  function normHex(t) {
    let h = t.replace('#', '').toLowerCase();
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return '#' + h;
  }
  function mix(hex, target, amt) {
    const a = parseInt(hex.slice(1), 16), b = parseInt(target.slice(1), 16);
    const ch = (v, s) => (v >> s) & 255;
    const m = (s) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * amt);
    return '#' + [16, 8, 0].map((s) => m(s).toString(16).padStart(2, '0')).join('');
  }
  // Nama warna CSS standar (pink, salmon, teal, …) lewat canvas
  let ctx;
  function cssColor(t) {
    if (typeof document === 'undefined') return null;
    ctx = ctx || document.createElement('canvas').getContext('2d');
    ctx.fillStyle = '#010203'; ctx.fillStyle = t.replace(/\s+/g, '');
    const v = ctx.fillStyle;
    return v !== '#010203' && v.startsWith('#') ? v : null;
  }

  /** Kembalikan kode #hex dari teks, atau null jika tidak dikenali. */
  function resolve(text) {
    const t = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!t) return null;
    if (isHex(t)) return normHex(t);
    if (DICT[t]) return DICT[t];
    // pengubah: "... muda" / "soft ..." dst.
    const words = t.split(' ');
    const light = words.some((w) => LIGHTER.includes(w));
    const dark = words.some((w) => DARKER.includes(w));
    const core = words.filter((w) => !LIGHTER.includes(w) && !DARKER.includes(w)).join(' ');
    let base = DICT[core] || cssColor(core);
    if (!base) {
      // cari frasa terpanjang yang dikenal di dalam teks (mis. "dusty pink premium")
      const key = Object.keys(DICT).filter((k) => t.includes(k)).sort((a, b) => b.length - a.length)[0];
      base = key ? DICT[key] : cssColor(t);
    }
    if (!base) return null;
    if (light) return mix(base, '#ffffff', 0.4);
    if (dark) return mix(base, '#000000', 0.35);
    return base;
  }

  global.AlawaColors = { resolve, isHex, normHex, DICT, PALETTE };
})(window);
