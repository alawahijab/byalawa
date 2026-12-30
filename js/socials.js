/* Daftar sosial media / marketplace yang bisa ditambahkan sendiri di Pengaturan.
   user: isi nama akun (tanpa @) -> link dibuat otomatis. url: isi link lengkap. */
(function () {
  'use strict';
  const L = (d) => `<svg viewBox="0 0 24 24" class="ico-line">${d}</svg>`;
  const BAG = L('<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>');
  const LIST = [
    { k: 'instagram', name: 'Instagram', kind: 'user', url: (v) => `https://instagram.com/${v}`, icon: L('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6" fill="currentColor"/>') },
    { k: 'tiktok', name: 'TikTok', kind: 'user', url: (v) => `https://www.tiktok.com/@${v}`, icon: L('<path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3c.5 2.6 2.4 4.4 5 4.6"/>') },
    { k: 'pinterest', name: 'Pinterest', kind: 'user', url: (v) => `https://pinterest.com/${v}`, icon: L('<circle cx="12" cy="12" r="9"/><path d="M10.5 20l2-8.5"/><path d="M9.2 13.6C8.5 12.9 8.4 11.9 8.7 11c.6-1.9 2.4-2.8 4.2-2.5 1.8.3 2.9 1.7 2.7 3.5-.2 1.9-1.4 3.4-2.9 3.3-.8 0-1.4-.6-1.3-1.4"/>') },
    { k: 'facebook', name: 'Facebook', kind: 'user', url: (v) => `https://facebook.com/${v}`, icon: L('<path d="M14 21v-8h3l.5-3.5H14V7.8c0-1 .3-1.7 1.8-1.7h1.8V3.1A24 24 0 0 0 15 3c-2.6 0-4.4 1.6-4.4 4.5v2H7.7V13h2.9v8"/>') },
    { k: 'youtube', name: 'YouTube', kind: 'user', url: (v) => `https://youtube.com/@${v}`, icon: L('<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="M10 9.3v5.4l4.7-2.7z" fill="currentColor"/>') },
    { k: 'x', name: 'X (Twitter)', kind: 'user', url: (v) => `https://x.com/${v}`, icon: L('<path d="M4 4l16 16M20 4L4 20"/>') },
    { k: 'threads', name: 'Threads', kind: 'user', url: (v) => `https://www.threads.net/@${v}`, icon: L('<path d="M16.5 11.2c-.4-2.6-2.1-3.9-4.4-3.9-2.6 0-4.3 1.9-4.3 4.7s1.7 4.8 4.5 4.8c2.1 0 3.6-1.1 3.6-2.9 0-1.6-1.3-2.6-3.2-2.6-1.6 0-2.7.8-2.7 2 0 1 .8 1.7 2 1.7 2 0 3-1.6 3-4.6"/><path d="M19.5 7.5C18 4.6 15.4 3 12 3 6.9 3 4 6.6 4 12s2.9 9 8 9c3.6 0 6.2-1.7 7.5-4.6"/>') },
    { k: 'linkedin', name: 'LinkedIn', kind: 'url', url: (v) => v, icon: L('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7"/>') },
    { k: 'telegram', name: 'Telegram', kind: 'user', url: (v) => `https://t.me/${v}`, icon: L('<path d="M21 4L3 11l6 2 2 6 3-4 5 4z"/><path d="M9 13l12-9"/>') },
    { k: 'email', name: 'Email', kind: 'email', url: (v) => `mailto:${v}`, icon: L('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>') },
    { k: 'website', name: 'Website', kind: 'url', url: (v) => v, icon: L('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>') },
    { k: 'shopee', name: 'Shopee', kind: 'url', url: (v) => v, icon: BAG, sub: 'Belanja di Shopee' },
    { k: 'tokopedia', name: 'Tokopedia', kind: 'url', url: (v) => v, icon: BAG, sub: 'Belanja di Tokopedia' },
    { k: 'lazada', name: 'Lazada', kind: 'url', url: (v) => v, icon: BAG, sub: 'Belanja di Lazada' },
    { k: 'tiktokshop', name: 'TikTok Shop', kind: 'url', url: (v) => v, icon: BAG, sub: 'Belanja di TikTok Shop' }
  ];
  const BY = Object.fromEntries(LIST.map((p) => [p.k, p]));
  const clean = (p, v) => { v = String(v || '').trim(); return p && p.kind === 'user' ? v.replace(/^@/, '').replace(/^https?:\/\/[^/]+\/@?/, '').replace(/\/+$/, '') : v; };
  // daftar sosial media toko: settings.socials, atau dari kolom lama (instagram / tiktok / shopee / tokopedia)
  const of = (s) => {
    if (Array.isArray(s.socials)) return s.socials.filter((x) => x && BY[x.k] && String(x.v || '').trim());
    return ['instagram', 'tiktok', 'shopee', 'tokopedia'].filter((k) => String(s[k] || '').trim()).map((k) => ({ k, v: String(s[k]).trim() }));
  };
  const link = (x) => { const p = BY[x.k]; const v = clean(p, x.v); if (!p || !v) return ''; if (p.kind === 'url' && !/^https?:\/\//i.test(v)) return ''; return p.url(v); };
  const label = (x) => { const p = BY[x.k]; return p.sub || (p.kind === 'user' ? '@' + clean(p, x.v) : clean(p, x.v).replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')); };
  window.AlawaSocials = { LIST, BY, of, link, label, clean };
})();
