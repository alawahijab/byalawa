/* =========================================================
   ALAWA — Grafik SVG ringan (tanpa library)
   barChart: batang berkelompok, 1 sumbu, tooltip hover.
   ========================================================= */
(function (global) {
  'use strict';

  const short = (v) => {
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(1).replace('.0', '') + ' M';
    if (a >= 1e6) return (v / 1e6).toFixed(1).replace('.0', '') + ' jt';
    if (a >= 1e3) return Math.round(v / 1e3) + ' rb';
    return String(Math.round(v));
  };

  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return step * p;
  }

  // Path batang dengan ujung atas membulat 4px, menempel ke baseline
  function barPath(x, y, w, h, r = 4) {
    if (h <= 0) return '';
    r = Math.min(r, w / 2, h);
    return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
  }

  function tooltip() { return document.getElementById('tooltip'); }
  function showTip(html, ev) {
    const t = tooltip(); if (!t) return;
    t.innerHTML = html; t.hidden = false;
    const pad = 14, r = t.getBoundingClientRect();
    let x = ev.clientX + pad, y = ev.clientY - r.height - pad;
    if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
    if (y < 8) y = ev.clientY + pad;
    t.style.left = x + 'px'; t.style.top = y + 'px';
  }
  function hideTip() { const t = tooltip(); if (t) t.hidden = true; }

  /**
   * barChart(el, { labels: [], series: [{ name, color, values: [] }], format: fn, height })
   */
  function barChart(el, opt) {
    const { labels, series } = opt;
    const fmt = opt.format || short;
    const W = 640, H = opt.height || 260;
    const m = { t: 12, r: 8, b: 28, l: 56 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const ticks = 4;
    // minimal = jumlah tick, agar grafik kosong tidak menampilkan label "1, 1, 1"
    let max = niceMax(Math.max(ticks, ...series.flatMap((s) => s.values)));
    if (max < 100 && max % ticks) max = Math.ceil(max / ticks) * ticks; // angka kecil: garis bantu tetap bilangan bulat (0,1,2,3,4)
    const n = labels.length, k = series.length;
    const band = iw / n;
    const groupW = Math.min(band * 0.7, k * 34);
    const gap = 2; // jarak 2px antar batang
    const bw = (groupW - gap * (k - 1)) / k;

    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${opt.title || 'Grafik'}">`;
    for (let i = 0; i <= ticks; i++) {
      const v = (max / ticks) * i;
      const y = m.t + ih - (v / max) * ih;
      svg += `<line class="grid-line" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" ${i === 0 ? 'style="stroke:#cfc4ba"' : ''}/>`;
      svg += `<text class="axis-text" x="${m.l - 8}" y="${y + 4}" text-anchor="end">${short(v)}</text>`;
    }
    labels.forEach((lab, i) => {
      const gx = m.l + band * i + (band - groupW) / 2;
      series.forEach((s, j) => {
        const v = s.values[i] || 0;
        const h = (v / max) * ih;
        svg += `<path class="bar" data-i="${i}" d="${barPath(gx + j * (bw + gap), m.t + ih - h, bw, h)}" fill="${s.color}"/>`;
      });
      svg += `<text class="axis-text" x="${m.l + band * i + band / 2}" y="${H - 8}" text-anchor="middle">${lab}</text>`;
      svg += `<rect class="hit" data-i="${i}" x="${m.l + band * i}" y="${m.t}" width="${band}" height="${ih}"/>`;
    });
    svg += '</svg>';

    const legend = k > 1
      ? `<div class="chart-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>`
      : '';
    el.classList.add('chart');
    el.innerHTML = legend + svg;

    el.querySelectorAll('.hit').forEach((r) => {
      const i = +r.dataset.i;
      const bars = el.querySelectorAll(`.bar[data-i="${i}"]`);
      const show = (ev) => {
        el.querySelectorAll('.bar.hover').forEach((b) => b.classList.remove('hover'));
        bars.forEach((b) => b.classList.add('hover'));
        const rows = series.map((s) => `<div><i style="background:${s.color}"></i>${s.name}: <b>${fmt(s.values[i] || 0)}</b></div>`).join('');
        showTip(`<div style="margin-bottom:2px;opacity:.75">${opt.fullLabels ? opt.fullLabels[i] : labels[i]}</div>${rows}`, ev);
      };
      // mouse: ikuti kursor · HP/tablet: ketuk batang untuk melihat angka
      r.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse') show(ev); });
      r.addEventListener('pointerup', (ev) => { if (ev.pointerType !== 'mouse') show(ev); });
      r.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') { bars.forEach((b) => b.classList.remove('hover')); hideTip(); } });
    });
  }
  // HP: ketuk di luar grafik atau geser layar -> tutup tooltip
  const clearTip = () => { document.querySelectorAll('.chart .bar.hover').forEach((b) => b.classList.remove('hover')); hideTip(); };
  document.addEventListener('pointerdown', (ev) => { if (ev.pointerType !== 'mouse' && !ev.target.closest('.chart .hit')) clearTip(); });
  addEventListener('scroll', () => { const t = tooltip(); if (t && !t.hidden) clearTip(); }, { passive: true });

  global.Charts = { barChart, short };
})(window);
