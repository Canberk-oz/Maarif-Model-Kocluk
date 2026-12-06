// Small SVG charts: single-series columns and a calendar heatmap.
// One hue (sequential), thin marks, a tap/hover/focus tooltip and a table view.
(function () {
  'use strict';
  const h = U.h;
  const NS = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, ...kids) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
    kids.forEach((k) => el.append(k));
    return el;
  };
  const nice = (v) => {
    if (v <= 10) return 10;
    const p = 10 ** Math.floor(Math.log10(v));
    return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= v);
  };
  const fmt = (n) => Math.round(n).toLocaleString('tr-TR');

  // wire a mark to the shared tooltip
  const tipOn = (el, tip, text) => {
    const show = () => { tip.hidden = false; tip.textContent = text; };
    const hide = () => { tip.hidden = true; };
    el.addEventListener('pointerenter', show); el.addEventListener('click', show); el.addEventListener('focus', show);
    el.addEventListener('pointerleave', hide); el.addEventListener('blur', hide);
  };

  const table = (head, rows) => h('details', { class: 'more' }, h('summary', {}, 'Tablo'),
    h('table', {}, h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, x)))))));

  // Charts.columns({ label, unit, data: [{ label, full, value, target }], mark: [indices to label] })
  const columns = ({ label, unit = 'soru', data, mark }) => {
    const W = 320, H = 132, pl = 28, pr = 6, pt = 16, pb = 20;
    const hasTarget = data.some((d) => d.target);
    const top = nice(Math.max(1, ...data.map((d) => Math.max(d.value, d.target || 0))));
    const band = (W - pl - pr) / data.length;
    const bw = Math.min(24, band * 0.62);
    const y = (v) => pt + (H - pt - pb) * (1 - v / top);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img',
      'aria-label': `${label}: ` + data.map((d) => `${d.full || d.label} ${fmt(d.value)}${d.target ? ' / hedef ' + fmt(d.target) : ''}`).join(', ') });
    for (const g of [0, top / 2, top]) {
      svg.append(s('line', { x1: pl, x2: W - pr, y1: y(g), y2: y(g), class: g ? 'grid' : 'base' }));
      svg.append(s('text', { x: pl - 5, y: y(g) + 3.5, class: 'axis', 'text-anchor': 'end' }, fmt(g)));
    }
    const tip = h('div', { class: 'chart-tip', hidden: true });
    const labelled = new Set(mark || []);
    data.forEach((d, i) => {
      const cx = pl + band * i + band / 2;
      const x0 = cx - bw / 2, x1 = cx + bw / 2, yb = y(0), yt = y(d.value);
      if (d.value > 0) {
        const r = Math.min(4, yb - yt, bw / 2);
        svg.append(s('path', { class: 'col', d: `M${x0},${yb} V${yt + r} Q${x0},${yt} ${x0 + r},${yt} H${x1 - r} Q${x1},${yt} ${x1},${yt + r} V${yb} Z` }));
      }
      if (d.target) svg.append(s('line', { class: 'target', x1: cx - bw / 2 - 3, x2: cx + bw / 2 + 3, y1: y(d.target), y2: y(d.target) }));
      if (labelled.has(i) && d.value > 0) svg.append(s('text', { x: cx, y: Math.min(yt, d.target ? y(d.target) : yt) - 4, class: 'label', 'text-anchor': 'middle' }, fmt(d.value)));
      svg.append(s('text', { x: cx, y: H - 6, class: 'axis', 'text-anchor': 'middle' }, d.label));
      const hit = s('rect', { x: pl + band * i, y: pt, width: band, height: H - pt - pb, class: 'hit', tabindex: 0 });
      tipOn(hit, tip, `${d.full || d.label}: ${fmt(d.value)} ${unit}${d.target ? ` · hedef ${fmt(d.target)}` : ''}`);
      svg.append(hit);
    });
    return h('div', { class: 'chart-wrap' }, svg, tip,
      hasTarget && h('div', { class: 'chart-key' }, h('span', { class: 'key-col' }), ` Çözülen ${unit}  `, h('span', { class: 'key-target' }), ' Hedef'),
      table([' ', `Çözülen ${unit}`, ...(hasTarget ? ['Hedef'] : [])], data.map((d) => [d.full || d.label, fmt(d.value), ...(hasTarget ? [d.target ? fmt(d.target) : '—'] : [])])));
  };

  // Calendar heatmap: questions per day for the last `weeks` weeks (columns = weeks, rows = Mon..Sun).
  const BINS = [[0, '0'], [1, '1–24'], [25, '25–49'], [50, '50–99'], [100, '100+']];
  const bin = (v) => { let k = 0; BINS.forEach(([min], i) => { if (v >= min) k = i; }); return k; };
  const heatmap = ({ perDay, today, weeks = 12 }) => {
    const first = S.addDays(S.weekStart(today), -7 * (weeks - 1));
    const W = 320, pl = 26, pt = 14, gap = 2;
    const cell = Math.floor((W - pl - (weeks - 1) * gap) / weeks);
    const H = pt + 7 * (cell + gap);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart heat', role: 'img' });
    const tip = h('div', { class: 'chart-tip', hidden: true });
    let lastMonth = null, total = 0, studied = 0;
    const rows = [];
    for (let w = 0; w < weeks; w++) {
      const ws = S.addDays(first, 7 * w);
      const x = pl + w * (cell + gap);
      const m = S.parse(ws).getMonth();
      if (m !== lastMonth) { svg.append(s('text', { x, y: 10, class: 'axis' }, U.fmtDate(ws).split(' ')[1])); lastMonth = m; }
      let wsum = 0, wdays = 0;
      for (let d = 0; d < 7; d++) {
        const date = S.addDays(ws, d);
        if (date > today) continue;
        const v = perDay[date] || 0;
        wsum += v; if (v) wdays++;
        const r = s('rect', { x, y: pt + d * (cell + gap), width: cell, height: cell, rx: 4, class: 'h' + bin(v) + (date === today ? ' today' : '') });
        tipOn(r, tip, `${U.DAYS_SHORT[d]} ${U.fmtDate(date)}: ${fmt(v)} soru`);
        svg.append(r);
      }
      total += wsum; studied += wdays;
      rows.push([`${U.fmtDate(ws)} haftası`, fmt(wsum), `${wdays}/7`]);
    }
    [0, 2, 4, 6].forEach((d) => svg.append(s('text', { x: pl - 5, y: pt + d * (cell + gap) + cell / 2 + 3.5, class: 'axis', 'text-anchor': 'end' }, U.DAYS_SHORT[d])));
    svg.setAttribute('aria-label', `Son ${weeks} hafta: ${studied} gün çalışıldı, toplam ${fmt(total)} soru. Haftalık değerler tabloda.`);
    return h('div', { class: 'chart-wrap' }, svg, tip,
      h('div', { class: 'heat-legend' }, h('span', { class: 'meta' }, 'Günlük soru:'), BINS.map(([, l], i) => h('span', {}, h('i', { class: 'sw h' + i }), l))),
      table(['Hafta', 'Soru', 'Çalışılan gün'], rows.reverse()));
  };

  window.Charts = { columns, heatmap, nice };
})();
