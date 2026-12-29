(() => {
  const MAJOR_INDICES = [
    { id: 'sh000001', name: '上证指数' },
    { id: 'sz399001', name: '深证成指' },
    { id: 'sh000300', name: '沪深300' },
    { id: 'sh000905', name: '中证500' },
    { id: 'sz399006', name: '创业板指' },
    { id: 'sh000688', name: '科创50' },
  ];

  const svgNS = 'http://www.w3.org/2000/svg';
  const modal = document.getElementById('chart-modal');
  const cardEl = modal.querySelector('.chart-card');
  const titleEl = modal.querySelector('.chart-title');
  const codeEl = modal.querySelector('.chart-code');
  const priceEl = modal.querySelector('.chart-price');
  const pctEl = modal.querySelector('.chart-pct');
  const tagEl = modal.querySelector('.chart-tag');
  const quickEl = modal.querySelector('.chart-quick');
  const tabsEl = modal.querySelector('.chart-tabs');
  const readoutEl = modal.querySelector('.chart-readout');
  const stageEl = modal.querySelector('.chart-stage');
  const closeBtn = modal.querySelector('.chart-close');

  let platesMap = {};
  fetch('plates.json')
    .then((r) => (r.ok ? r.json() : {}))
    .then((d) => { platesMap = d || {}; })
    .catch(() => {});

  const state = {
    open: false,
    target: null, // { kind: 'index'|'plate'|'stock', code, name, bk?, etfCode?, etfName?, meta?, pct? }
    period: 'min', // 'min' | 'day' | 'week' | 'month'
    reqId: 0,
    series: null,
  };

  function elSvg(tag, attrs = {}) {
    const el = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function etfToCode(raw) {
    const s = String(raw || '').trim();
    if (!/^\d{6}$/.test(s)) return '';
    return /^(5|6)/.test(s) ? 'sh' + s : 'sz' + s;
  }

  function resolveBkCode(name) {
    if (!name) return '';
    if (platesMap[name]) return platesMap[name];
    const clean = name.replace(/概念|板块|行业|Ⅱ|Ⅰ/g, '');
    for (const [k, v] of Object.entries(platesMap)) {
      if (k === clean || k.replace(/概念|板块|行业/g, '') === clean) return v;
    }
    for (const [k, v] of Object.entries(platesMap)) {
      if (k.includes(clean) || clean.includes(k)) return v;
    }
    return '';
  }

  function fmtVol(v) {
    if (!Number.isFinite(v) || v <= 0) return '—';
    if (v >= 1e8) return (v / 1e8).toFixed(2) + '亿';
    if (v >= 1e4) return (v / 1e4).toFixed(1) + '万';
    return String(Math.round(v));
  }

  function fmtNum(n, digits = 2) {
    return Number.isFinite(n) ? n.toFixed(digits) : '—';
  }

  async function fetchQQMinute(code) {
    const res = await fetch('https://proxy.finance.qq.com/ifzqgtimg/appstock/app/minute/query?code=' + code, {
      signal: AbortSignal.timeout(7000),
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) throw Error('qq-min');
    const json = await res.json();
    const entry = json?.data?.[code];
    const qt = entry?.qt?.[code];
    const preClose = Number(qt?.[4]) || 0;
    const rows = entry?.data?.data || [];
    const points = [];
    let prevVol = 0;
    let cumVal = 0;
    for (const row of rows) {
      const parts = row.split(' ');
      const hhmm = parts[0];
      const price = Number(parts[1]);
      const cumVol = Number(parts[2] || 0);
      const cumAmt = Number(parts[3] || 0);
      if (!/^\d{4}$/.test(hhmm) || !Number.isFinite(price) || price <= 0) continue;
      const clock = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2));
      let idx = -1;
      if (clock >= 570 && clock <= 690) idx = clock - 570;
      else if (clock >= 780 && clock <= 900) idx = clock - 660;
      if (idx < 0) continue;
      const vol = Math.max(0, cumVol - prevVol);
      prevVol = cumVol;
      const avg = cumAmt > 0 && cumVol > 0 ? cumAmt / (cumVol * (code.startsWith('sh000') || code.startsWith('sz399') ? 1 : 100)) : 0;
      cumVal += price;
      points.push({
        t: `${hhmm.slice(0, 2)}:${hhmm.slice(2)}`,
        idx,
        price,
        avg: avg > price * 0.5 && avg < price * 1.5 ? avg : cumVal / (points.length + 1),
        vol,
      });
    }
    if (!points.length) throw Error('qq-min-empty');
    const latest = points.at(-1).price;
    const base = preClose || points[0].price;
    const pct = base > 0 ? ((latest - base) / base) * 100 : NaN;
    return { kind: 'min', preClose: base, latest, pct, points, date: entry?.data?.date || '' };
  }

  async function fetchQQKline(code, period) {
    const res = await fetch(`https://proxy.finance.qq.com/ifzqgtimg/appstock/app/fqkline/get?param=${code},${period},,,90,qfq`, {
      signal: AbortSignal.timeout(7000),
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) throw Error('qq-kline');
    const json = await res.json();
    const entry = json?.data?.[code];
    const raw = entry?.['qfq' + period] || entry?.[period] || [];
    const bars = [];
    for (const r of raw) {
      const open = Number(r[1]), close = Number(r[2]), high = Number(r[3]), low = Number(r[4]), vol = Number(r[5] || 0);
      if (!Number.isFinite(close) || close <= 0) continue;
      const prev = bars.length ? bars.at(-1).close : open;
      const pct = prev > 0 ? ((close - prev) / prev) * 100 : 0;
      bars.push({ t: r[0], open, close, high, low, vol, pct });
    }
    if (!bars.length) throw Error('qq-kline-empty');
    const last = bars.at(-1);
    return { kind: 'kline', latest: last.close, pct: last.pct, bars };
  }

  async function fetchEMJson(url) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(6500), referrerPolicy: 'no-referrer' });
      if (!res.ok) throw Error();
      return await res.json();
    } catch {
      return await jsonp((cb) => `${url}&cb=${cb}`, 6500);
    }
  }

  async function fetchEMMinute(bkCode) {
    const url = `https://push2his.eastmoney.com/api/qt/stock/trends2/get?fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f53,f56,f58&ndays=1&iscr=0&secid=90.${bkCode}`;
    const json = await fetchEMJson(url);
    const data = json?.data;
    const preClose = Number(data?.preClose || data?.prePrice || 0);
    const points = [];
    for (const row of data?.trends || []) {
      const [dt, pStr, vStr, avgStr] = row.split(',');
      const time = dt?.slice(11, 16) || '';
      const price = Number(pStr), vol = Number(vStr || 0), avg = Number(avgStr || 0);
      if (!/^\d{2}:\d{2}$/.test(time) || !Number.isFinite(price) || price <= 0) continue;
      const clock = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
      let idx = -1;
      if (clock >= 570 && clock <= 690) idx = clock - 570;
      else if (clock >= 780 && clock <= 900) idx = clock - 660;
      if (idx < 0) continue;
      points.push({ t: time, idx, price, avg: Number.isFinite(avg) && avg > 0 ? avg : price, vol });
    }
    if (!points.length) throw Error('em-min-empty');
    const latest = points.at(-1).price;
    const base = preClose || points[0].price;
    const pct = base > 0 ? ((latest - base) / base) * 100 : NaN;
    return { kind: 'min', preClose: base, latest, pct, points, sourceName: data?.name || '' };
  }

  async function fetchEMKline(bkCode, period) {
    const klt = period === 'week' ? 102 : period === 'month' ? 103 : 101;
    const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=90.${bkCode}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58&klt=${klt}&fqt=1&end=20500101&lmt=90`;
    const json = await fetchEMJson(url);
    const data = json?.data;
    const bars = [];
    for (const row of data?.klines || []) {
      const parts = row.split(',');
      const open = Number(parts[1]), close = Number(parts[2]), high = Number(parts[3]), low = Number(parts[4]), vol = Number(parts[5] || 0);
      if (!Number.isFinite(close) || close <= 0) continue;
      const prev = bars.length ? bars.at(-1).close : open;
      const pct = prev > 0 ? ((close - prev) / prev) * 100 : 0;
      bars.push({ t: parts[0], open, close, high, low, vol, pct });
    }
    if (!bars.length) throw Error('em-kline-empty');
    const last = bars.at(-1);
    return { kind: 'kline', latest: last.close, pct: last.pct, bars, sourceName: data?.name || '' };
  }

  function renderQuickIndices() {
    if (state.target?.kind !== 'index') {
      quickEl.hidden = true;
      quickEl.replaceChildren();
      return;
    }
    quickEl.hidden = false;
    const frag = document.createDocumentFragment();
    for (const idx of MAJOR_INDICES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-pill' + (state.target.code === idx.id ? ' active' : '');
      btn.textContent = idx.name;
      btn.onclick = () => openChart({ kind: 'index', code: idx.id, name: idx.name }, state.period);
      frag.append(btn);
    }
    quickEl.replaceChildren(frag);
  }

  function renderHeader(series, fallbackLabel = '') {
    const t = state.target;
    titleEl.textContent = t.name;
    codeEl.textContent = fallbackLabel || t.bk || t.code || '';
    const latest = series?.latest;
    const pct = Number.isFinite(series?.pct) ? series.pct : t.pct;
    const dir = pct > 0 ? 'up' : pct < 0 ? 'down' : '';
    priceEl.className = 'chart-price ' + dir;
    pctEl.className = 'chart-pct ' + dir;
    priceEl.textContent = Number.isFinite(latest) ? fmtNum(latest, latest < 10 ? 3 : 2) : '—';
    pctEl.textContent = Number.isFinite(pct) ? (pct > 0 ? '+' : '') + pct.toFixed(2) + '%' : '';
    tagEl.textContent = t.meta || '';
    tagEl.hidden = !t.meta;
  }

  function drawMinuteChart(series) {
    const W = 640, H = 276, padL = 8, padR = 54, padT = 14, priceH = 178, volTop = 208, volH = 44;
    const plotW = W - padL - padR;
    const { points, preClose } = series;
    const vals = points.flatMap((p) => [p.price, p.avg]).concat(preClose ? [preClose] : []);
    let hi = Math.max(...vals), lo = Math.min(...vals);
    if (preClose > 0) {
      const span = Math.max(Math.abs(hi - preClose), Math.abs(preClose - lo), preClose * 0.005);
      hi = preClose + span * 1.08;
      lo = preClose - span * 1.08;
    } else if (hi === lo) {
      hi += 1; lo -= 1;
    }
    const maxVol = Math.max(...points.map((p) => p.vol), 1);
    const xOf = (idx) => padL + (plotW * idx) / 240;
    const yOf = (v) => padT + priceH - ((v - lo) / (hi - lo)) * priceH;
    const up = series.latest >= preClose;
    const stroke = up ? '#ff6b6b' : '#3dd68c';
    const digits = series.latest < 10 ? 3 : 2;

    const svg = elSvg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': `${state.target.name} 分时走势` });
    const defs = elSvg('defs');
    const grad = elSvg('linearGradient', { id: 'minFill', x1: '0', y1: '0', x2: '0', y2: '1' });
    grad.append(
      elSvg('stop', { offset: '0%', 'stop-color': stroke, 'stop-opacity': '0.24' }),
      elSvg('stop', { offset: '100%', 'stop-color': stroke, 'stop-opacity': '0.0' }),
    );
    defs.append(grad);
    svg.append(defs);

    // Grid + price labels
    for (const frac of [0, 0.5, 1]) {
      const y = padT + priceH * frac;
      const val = hi - (hi - lo) * frac;
      svg.append(elSvg('line', {
        x1: padL, y1: y.toFixed(1), x2: W - padR, y2: y.toFixed(1),
        stroke: frac === 0.5 ? 'rgba(255,255,255,.18)' : 'rgba(255,255,255,.07)',
        'stroke-dasharray': frac === 0.5 ? '3 3' : '',
      }));
      const lbl = elSvg('text', { x: W - padR + 5, y: (y + 3.5).toFixed(1), class: 'axis-lbl' });
      lbl.textContent = fmtNum(val, digits);
      svg.append(lbl);
    }

    // Time grid labels
    for (const [idx, label] of [[0, '09:30'], [120, '11:30/13:00'], [240, '15:00']]) {
      const x = xOf(idx);
      const t = elSvg('text', {
        x: x.toFixed(1), y: H - 5, class: 'axis-lbl',
        'text-anchor': idx === 0 ? 'start' : idx === 240 ? 'end' : 'middle',
      });
      t.textContent = label;
      svg.append(t);
    }

    // Area + price + avg polylines
    const pricePts = points.map((p) => `${xOf(p.idx).toFixed(1)},${yOf(p.price).toFixed(1)}`);
    const avgPts = points.map((p) => `${xOf(p.idx).toFixed(1)},${yOf(p.avg).toFixed(1)}`);
    const firstX = xOf(points[0].idx).toFixed(1);
    const lastX = xOf(points.at(-1).idx).toFixed(1);
    const baseY = (padT + priceH).toFixed(1);
    svg.append(elSvg('polygon', { points: `${firstX},${baseY} ${pricePts.join(' ')} ${lastX},${baseY}`, fill: 'url(#minFill)' }));
    svg.append(elSvg('polyline', { points: avgPts.join(' '), fill: 'none', stroke: '#e6b85c', 'stroke-width': '1.2', opacity: '0.85' }));
    svg.append(elSvg('polyline', { points: pricePts.join(' '), fill: 'none', stroke, 'stroke-width': '1.75', 'stroke-linejoin': 'round' }));

    // Volume bars
    const barW = Math.max(1.2, plotW / 260);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const prev = i > 0 ? points[i - 1].price : preClose;
      const h = (p.vol / maxVol) * volH;
      if (h <= 0.3) continue;
      svg.append(elSvg('rect', {
        x: (xOf(p.idx) - barW / 2).toFixed(1),
        y: (volTop + volH - h).toFixed(1),
        width: barW.toFixed(1),
        height: h.toFixed(1),
        fill: p.price >= prev ? 'rgba(255,107,107,.55)' : 'rgba(61,214,140,.55)',
      }));
    }

    // Crosshair group
    const cross = elSvg('g', { class: 'crosshair', visibility: 'hidden' });
    const vLine = elSvg('line', { y1: padT, y2: volTop + volH, stroke: 'rgba(255,255,255,.32)', 'stroke-dasharray': '3 3' });
    const hLine = elSvg('line', { x1: padL, x2: W - padR, stroke: 'rgba(255,255,255,.26)', 'stroke-dasharray': '3 3' });
    const dot = elSvg('circle', { r: '3.5', fill: stroke, stroke: '#111317', 'stroke-width': '1.5' });
    cross.append(vLine, hLine, dot);
    svg.append(cross);

    const showReadout = (p) => {
      const pct = preClose > 0 ? ((p.price - preClose) / preClose) * 100 : NaN;
      const pTxt = Number.isFinite(pct) ? ` (${pct > 0 ? '+' : ''}${pct.toFixed(2)}%)` : '';
      readoutEl.textContent = `${p.t}  价 ${fmtNum(p.price, digits)}${pTxt}  均 ${fmtNum(p.avg, digits)}  量 ${fmtVol(p.vol)}`;
    };
    showReadout(points.at(-1));

    svg.addEventListener('pointermove', (e) => {
      const rect = svg.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / rect.width) * W;
      const targetIdx = Math.max(0, Math.min(240, ((sx - padL) / plotW) * 240));
      let best = points[0], bestDist = Infinity;
      for (const p of points) {
        const d = Math.abs(p.idx - targetIdx);
        if (d < bestDist) { bestDist = d; best = p; }
      }
      const cx = xOf(best.idx).toFixed(1), cy = yOf(best.price).toFixed(1);
      vLine.setAttribute('x1', cx); vLine.setAttribute('x2', cx);
      hLine.setAttribute('y1', cy); hLine.setAttribute('y2', cy);
      dot.setAttribute('cx', cx); dot.setAttribute('cy', cy);
      cross.setAttribute('visibility', 'visible');
      showReadout(best);
    });
    svg.addEventListener('pointerleave', () => {
      cross.setAttribute('visibility', 'hidden');
      showReadout(points.at(-1));
    });

    stageEl.replaceChildren(svg);
  }

  function drawKlineChart(series) {
    const W = 640, H = 276, padL = 8, padR = 54, padT = 14, priceH = 178, volTop = 208, volH = 44;
    const plotW = W - padL - padR;
    const { bars } = series;
    const n = bars.length;
    const hi0 = Math.max(...bars.map((b) => b.high));
    const lo0 = Math.min(...bars.map((b) => b.low));
    const pad = (hi0 - lo0) * 0.06 || hi0 * 0.02 || 1;
    const hi = hi0 + pad, lo = lo0 - pad;
    const maxVol = Math.max(...bars.map((b) => b.vol), 1);
    const step = plotW / Math.max(n, 1);
    const bodyW = Math.max(2, Math.min(10, step * 0.66));
    const xOf = (i) => padL + step * (i + 0.5);
    const yOf = (v) => padT + priceH - ((v - lo) / (hi - lo)) * priceH;
    const digits = series.latest < 10 ? 3 : 2;

    const svg = elSvg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': `${state.target.name} K线走势` });

    // Grid + price axis
    for (const frac of [0, 0.5, 1]) {
      const y = padT + priceH * frac;
      const val = hi - (hi - lo) * frac;
      svg.append(elSvg('line', {
        x1: padL, y1: y.toFixed(1), x2: W - padR, y2: y.toFixed(1),
        stroke: 'rgba(255,255,255,.07)',
      }));
      const lbl = elSvg('text', { x: W - padR + 5, y: (y + 3.5).toFixed(1), class: 'axis-lbl' });
      lbl.textContent = fmtNum(val, digits);
      svg.append(lbl);
    }

    // Date axis
    const dateMarks = n >= 3 ? [0, Math.floor((n - 1) / 2), n - 1] : [0, n - 1];
    for (const idx of [...new Set(dateMarks)]) {
      const lbl = elSvg('text', {
        x: xOf(idx).toFixed(1), y: H - 5, class: 'axis-lbl',
        'text-anchor': idx === 0 ? 'start' : idx === n - 1 ? 'end' : 'middle',
      });
      lbl.textContent = bars[idx].t;
      svg.append(lbl);
    }

    // Candles + volume
    for (let i = 0; i < n; i++) {
      const b = bars[i];
      const cx = xOf(i);
      const up = b.close >= b.open;
      const color = up ? '#ff6b6b' : '#3dd68c';
      svg.append(elSvg('line', {
        x1: cx.toFixed(1), y1: yOf(b.high).toFixed(1),
        x2: cx.toFixed(1), y2: yOf(b.low).toFixed(1),
        stroke: color, 'stroke-width': '1.1',
      }));
      const top = yOf(Math.max(b.open, b.close));
      const bot = yOf(Math.min(b.open, b.close));
      svg.append(elSvg('rect', {
        x: (cx - bodyW / 2).toFixed(1),
        y: top.toFixed(1),
        width: bodyW.toFixed(1),
        height: Math.max(1.2, bot - top).toFixed(1),
        fill: color,
      }));
      const vh = (b.vol / maxVol) * volH;
      if (vh > 0.3) {
        svg.append(elSvg('rect', {
          x: (cx - bodyW / 2).toFixed(1),
          y: (volTop + volH - vh).toFixed(1),
          width: bodyW.toFixed(1),
          height: vh.toFixed(1),
          fill: up ? 'rgba(255,107,107,.5)' : 'rgba(61,214,140,.5)',
        }));
      }
    }

    // MA5 and MA20
    const addMA = (win, color) => {
      const pts = [];
      let sum = 0;
      for (let i = 0; i < n; i++) {
        sum += bars[i].close;
        if (i >= win) sum -= bars[i - win].close;
        if (i >= win - 1) pts.push(`${xOf(i).toFixed(1)},${yOf(sum / win).toFixed(1)}`);
      }
      if (pts.length > 1) {
        svg.append(elSvg('polyline', { points: pts.join(' '), fill: 'none', stroke: color, 'stroke-width': '1.2', opacity: '0.88' }));
      }
    };
    addMA(5, '#f2c96b');
    addMA(20, '#7cb3ff');

    // Crosshair
    const cross = elSvg('g', { class: 'crosshair', visibility: 'hidden' });
    const vLine = elSvg('line', { y1: padT, y2: volTop + volH, stroke: 'rgba(255,255,255,.32)', 'stroke-dasharray': '3 3' });
    const hLine = elSvg('line', { x1: padL, x2: W - padR, stroke: 'rgba(255,255,255,.26)', 'stroke-dasharray': '3 3' });
    cross.append(vLine, hLine);
    svg.append(cross);

    const showReadout = (b) => {
      const pct = Number.isFinite(b.pct) ? `${b.pct > 0 ? '+' : ''}${b.pct.toFixed(2)}%` : '';
      readoutEl.textContent = `${b.t}  开 ${fmtNum(b.open, digits)}  高 ${fmtNum(b.high, digits)}  低 ${fmtNum(b.low, digits)}  收 ${fmtNum(b.close, digits)}  ${pct}  量 ${fmtVol(b.vol)}`;
    };
    showReadout(bars.at(-1));

    svg.addEventListener('pointermove', (e) => {
      const rect = svg.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / rect.width) * W;
      const idx = Math.max(0, Math.min(n - 1, Math.floor((sx - padL) / step)));
      const b = bars[idx];
      const cx = xOf(idx).toFixed(1), cy = yOf(b.close).toFixed(1);
      vLine.setAttribute('x1', cx); vLine.setAttribute('x2', cx);
      hLine.setAttribute('y1', cy); hLine.setAttribute('y2', cy);
      cross.setAttribute('visibility', 'visible');
      showReadout(b);
    });
    svg.addEventListener('pointerleave', () => {
      cross.setAttribute('visibility', 'hidden');
      showReadout(bars.at(-1));
    });

    stageEl.replaceChildren(svg);
  }

  async function loadChart() {
    const req = ++state.reqId;
    const t = state.target;
    const p = state.period;
    renderQuickIndices();
    for (const btn of tabsEl.querySelectorAll('button[data-period]')) {
      btn.classList.toggle('active', btn.dataset.period === p);
    }
    renderHeader(null);
    readoutEl.textContent = '正在加载走势数据…';
    stageEl.innerHTML = '<div class="chart-msg">加载中…</div>';

    try {
      let series = null;
      let fallbackLabel = '';
      if (t.kind === 'plate') {
        const bk = t.bk || resolveBkCode(t.name);
        if (bk) {
          try {
            series = p === 'min' ? await fetchEMMinute(bk) : await fetchEMKline(bk, p);
            fallbackLabel = bk;
          } catch {}
        }
        if (!series) {
          const etf = etfToCode(t.etfCode);
          if (!etf) throw Error('no-plate-source');
          series = p === 'min' ? await fetchQQMinute(etf) : await fetchQQKline(etf, p);
          fallbackLabel = `参考 ${t.etfName || 'ETF'} ${t.etfCode}`;
        }
      } else {
        series = p === 'min' ? await fetchQQMinute(t.code) : await fetchQQKline(t.code, p);
        fallbackLabel = t.code;
      }

      if (req !== state.reqId) return;
      state.series = series;
      renderHeader(series, fallbackLabel);
      if (series.kind === 'min') drawMinuteChart(series);
      else drawKlineChart(series);
    } catch {
      if (req !== state.reqId) return;
      readoutEl.textContent = '暂未获取到该周期的走势数据';
      stageEl.innerHTML = '<div class="chart-msg">行情接口暂时不可用，可切换周期或稍后重试</div>';
    }
  }

  function openChart(target, period = 'min') {
    state.target = target;
    state.period = period;
    state.open = true;
    modal.hidden = false;
    requestAnimationFrame(() => modal.classList.add('open'));
    loadChart();
  }

  function closeChart() {
    if (!state.open) return;
    state.open = false;
    state.reqId++;
    modal.classList.remove('open');
    setTimeout(() => { if (!state.open) modal.hidden = true; }, 180);
  }

  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-period]');
    if (!btn || btn.dataset.period === state.period) return;
    state.period = btn.dataset.period;
    loadChart();
  });

  closeBtn.onclick = closeChart;
  modal.addEventListener('pointerdown', (e) => {
    if (!cardEl.contains(e.target)) closeChart();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.open) {
      e.stopImmediatePropagation();
      closeChart();
    }
  }, true);

  window.openMarketChart = openChart;
})();
