const cache = new Map();
function node(tag, value) {
  const item = document.createElement(tag);
  item.textContent = value;
  return item;
}
function line(...items) {
  const row = document.createElement('div');
  row.append(...items);
  return row;
}
const trends = new Map();
const svgNS = 'http://www.w3.org/2000/svg';
function drawTrend(item) {
  const trend = trends.get(item.dataset.code);
  const date = cache.get(item.dataset.code)?.[30]?.slice(0,8);
  const history = trend?.minutes && (!date || trend.date === date);
  const samples = recentQuotes.get(item.dataset.code);
  const minutes = new Map(history ? trend.minutes : []);
  if (samples && samples.date === date) {
    for (const [minute,price] of samples.minutes) minutes.set(minute,price);
  }
  if (!minutes.size) return;
  const svg = document.createElementNS(svgNS,'svg');
  svg.setAttribute('viewBox','0 0 180 30');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-label',history ? '当日分时价格走势' : '本页已接收的报价走势');
  svg.setAttribute('role','img');
  for (const points of plotDay(minutes,history ? trend.step || 1 : 1)) {
    const curve = document.createElementNS(svgNS,'polyline');
    curve.setAttribute('points',points);
    svg.append(curve);
  }
  item.querySelector('svg')?.remove();
  item.querySelector('small').before(svg);
}
let running = 0, jsonpSeq = 0;
function jsonp(buildUrl,timeout=6500) {
  return new Promise((resolve,reject)=>{
    const name = '__lumo_cb_'+(++jsonpSeq);
    const script = document.createElement('script');
    let done = false;
    const finish = (fn,val)=>{
      if (done) return;
      done = true;
      clearTimeout(timer);
      delete window[name];
      script.remove();
      fn(val);
    };
    const timer = setTimeout(()=>finish(reject,Error('timeout')),timeout);
    window[name] = data=>finish(resolve,data);
    script.referrerPolicy = 'no-referrer';
    script.onerror = ()=>finish(reject,Error('jsonp'));
    script.src = buildUrl('window.'+name);
    document.head.append(script);
  });
}
function fetchTrends() {
  if (document.hidden) return;
  for (const item of visible) {
    if (running >= 6) break;
    const id = item.dataset.code;
    const trend = trends.get(id) || {};
    if (trend.next > Date.now()) continue;
    trend.next = Infinity;
    trends.set(id,trend);
    running++;
    loadTrend(id,trend).then(()=>drawTrend(item)).catch(()=>{}).finally(()=>{
      trend.next = Date.now()+60000;
      running--;
      fetchTrends();
    });
  }
}
async function loadTrend(id,trend) {
  try {
    const response = await fetch('https://proxy.finance.qq.com/ifzqgtimg/appstock/app/minute/query?code='+id,{signal:AbortSignal.timeout(6500),referrerPolicy:'no-referrer'});
    if (!response.ok) throw Error();
    const data = (await response.json()).data?.[id]?.data;
    const minutes = new Map();
    for (const row of data?.data || []) {
      const [hhmm,price] = row.split(' ');
      recordMinute(minutes,hhmm,Number(price));
    }
    if (minutes.size) {
      trend.minutes = minutes;
      trend.date = data.date;
      trend.step = 1;
      return;
    }
  } catch {}
  const rows = await jsonp(cb=>`https://quotes.sina.cn/cn/api/jsonp_v2.php/${cb}/CN_MarketDataService.getKLineData?symbol=${id}&scale=5&ma=no&datalen=48`);
  if (!Array.isArray(rows) || !rows.length) return;
  const date = rows.at(-1)?.day?.slice(0,10).replace(/-/g,'');
  const minutes = new Map();
  for (const row of rows) {
    if (row.day?.slice(0,10).replace(/-/g,'') !== date) continue;
    recordMinute(minutes,row.day.slice(11,16).replace(':',''),Number(row.close));
  }
  if (minutes.size) {
    trend.minutes = minutes;
    trend.date = date;
    trend.step = 5;
  }
}
function recordMinute(minutes,hhmm,price) {
  if (!/^\d{4}$/.test(hhmm) || !Number.isFinite(price) || price<=0) return;
  const clock = Number(hhmm.slice(0,2))*60 + Number(hhmm.slice(2));
  if (clock>=570 && clock<=690) minutes.set(clock-570,price);
  if (clock>=780 && clock<=900) minutes.set(clock-660,price);
}
const recentQuotes = new Map();
function remember(id,fields) {
  const stamp = fields[30];
  if (!/^\d{14}$/.test(stamp)) return;
  const date = stamp.slice(0,8);
  if (recentQuotes.get(id)?.date !== date) recentQuotes.set(id,{date,minutes:new Map()});
  recordMinute(recentQuotes.get(id).minutes,stamp.slice(8,12),Number(fields[3]));
}
function plotDay(minutes,maxGap=1) {
  const sorted = [...minutes].sort(([a],[b])=>a-b);
  const values = sorted.map(([,price])=>price);
  const low = Math.min(...values), span = Math.max(...values)-low;
  const segments = [];
  let previous = -maxGap-1;
  for (const [minute,price] of sorted) {
    if (minute>previous+maxGap) segments.push([]);
    const x = 1+178*minute/240;
    const y = span ? 27-24*(price-low)/span : 15;
    segments.at(-1).push(x.toFixed(1)+','+y.toFixed(1));
    previous = minute;
  }
  return segments.map(points=>points.length===1 ? points[0]+' '+points[0] : points.join(' '));
}
function card([id,name], item = document.createElement("article")) {
  const fields = cache.get(id);
  item.dataset.code = id;
  const valid = fields && Number(fields[3]) > 0;
  const pct = valid ? Number(fields[32]) : NaN;
  const time = fields?.[30] || '';
  item.className = pct > 0 ? 'up' : pct < 0 ? 'down' : '';
  item.replaceChildren(node('b',name),
    line(node('strong',valid ? fields[3] : '—'),node('em',Number.isFinite(pct) ? (pct>0?'+':'')+pct.toFixed(2)+'%' : '—')),
    node('small',time.length===14 ? time.replace(/^(....)(..)(..)(..)(..)(..)$/, '$1-$2-$3 $4:$5:$6') : '—'));
  drawTrend(item);
  return item;
}
const grid = document.getElementById('grid');
const indexEls = [...document.querySelectorAll('#indices .idx')];
const indexIds = indexEls.map(el=>el.dataset.code);
for (const el of indexEls) {
  el.onclick = ()=>{
    const fields = cache.get(el.dataset.code);
    const pct = fields && Number(fields[3]) > 0 ? Number(fields[32]) : NaN;
    window.openMarketChart?.({kind:'index',code:el.dataset.code,name:el.dataset.name,pct});
  };
}
function renderIndices() {
  for (const el of indexEls) {
    const fields = cache.get(el.dataset.code);
    const valid = fields && Number(fields[3]) > 0;
    const pct = valid ? Number(fields[32]) : NaN;
    const delta = valid ? Number(fields[31]) : NaN;
    el.className = 'idx' + (pct > 0 ? ' up' : pct < 0 ? ' down' : '');
    el.querySelector('strong').textContent = valid ? fields[3] : '—';
    el.querySelector('em').textContent = Number.isFinite(pct) ? (pct>0?'+':'')+pct.toFixed(2)+'%' : '—';
    if (valid) {
      const time = fields[30]?.length===14 ? fields[30].replace(/^(....)(..)(..)(..)(..)(..)$/, '$1-$2-$3 $4:$5:$6') : '';
      const pts = Number.isFinite(delta) ? (delta>0?'+':'')+delta.toFixed(2) : '';
      el.title = `${fields[1] || el.querySelector('span').textContent} ${fields[3]} (${pts}) ${time}`.trim();
    }
  }
}
const visible = new Set();
let timer, loading = false;
function schedule(delay) {
  clearTimeout(timer);
  if (!document.hidden) timer = setTimeout(refresh,delay);
}
async function fetchQuotes(ids) {
  const response = await fetch('https://qt.gtimg.cn/q='+ids.join(','), {
    signal:AbortSignal.timeout(8000),cache:'no-store',referrerPolicy:'no-referrer'
  });
  if (!response.ok) throw Error();
  const data = new TextDecoder('gbk').decode(await response.arrayBuffer());
  const received = new Map();
  for (const match of data.matchAll(/v_([a-z]{2}\d{6})="([^"]*)"/g)) {
    const fields = match[2].split('~');
    if (fields.length>34) {
      received.set(match[1],fields);
      if (cache.get(match[1])?.[30] > fields[30]) continue;
      cache.set(match[1],fields);
      remember(match[1],fields);
    }
  }
  if (!received.size) throw Error();
  return received;
}
async function updateQuotes(batch) {
  await fetchQuotes(batch.map(item=>item.dataset.code));
  for (const item of batch) card([item.dataset.code,item.querySelector('b').textContent],item);

}
async function refresh() {
  if (loading || document.hidden) return;
  loading = true;
  fetchTrends();
  const items = [...visible];
  try {
    if (!items.length && indexIds.length) {
      await fetchQuotes(indexIds);
      renderIndices();
    } else {
      for (let i = 0; i < items.length; i += 80) {
        const batch = items.slice(i,i+80);
        const ids = i === 0 ? [...indexIds,...batch.map(item=>item.dataset.code)] : batch.map(item=>item.dataset.code);
        await fetchQuotes(ids);
        if (i === 0) renderIndices();
        for (const item of batch) card([item.dataset.code,item.querySelector('b').textContent],item);
      }
    }
  } catch {
    // Keep the last quote and its original timestamp until the feed recovers.
  } finally {
    loading = false;
    schedule([...visible].some(item=>!items.includes(item)) ? 50 : 5000);
  }
}
const menu = document.createElement('div');
menu.className = 'quote-menu';
menu.hidden = true;
const menuChartBtn = node('button','查看分时 / K线');
menuChartBtn.type = 'button';
const menuRefreshBtn = node('button','刷新此股票');
menuRefreshBtn.type = 'button';
menu.append(menuChartBtn,menuRefreshBtn);
document.body.append(menu);
let selected;
function openMenu(item,x,y) {
  selected = item;
  menu.hidden = false;
  menuRefreshBtn.textContent = item.dataset.busy ? '刷新中…' : '刷新此股票';
  menuRefreshBtn.disabled = Boolean(item.dataset.busy);
  menu.style.left = Math.max(0,Math.min(x,innerWidth-menu.offsetWidth))+'px';
  menu.style.top = Math.max(0,Math.min(y,innerHeight-menu.offsetHeight))+'px';
  menuChartBtn.focus({preventScroll:true});
}
function closeMenu() {
  menu.hidden = true;
  selected = null;
}
grid.addEventListener('contextmenu',event=>{
  const item = event.target.closest('article');
  if (!item) return;
  event.preventDefault();
  openMenu(item,event.clientX,event.clientY);
});
let hold;
grid.addEventListener('pointerdown',event=>{
  clearTimeout(hold);
  const item = event.target.closest('article');
  if (event.pointerType==='touch' && item)
    hold = setTimeout(()=>openMenu(item,event.clientX,event.clientY),550);
});
for (const type of ['pointerup','pointercancel','pointermove'])
  grid.addEventListener(type,()=>clearTimeout(hold));
document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target)) closeMenu();});
document.addEventListener('keydown',event=>{if(event.key==='Escape') closeMenu();});
window.addEventListener('scroll',closeMenu,{passive:true});
window.addEventListener('resize',closeMenu);
menuChartBtn.onclick = ()=>{
  const item = selected;
  if (!item) return;
  const id = item.dataset.code;
  const name = item.querySelector('b')?.textContent || id;
  const fields = cache.get(id);
  const pct = fields && Number(fields[3]) > 0 ? Number(fields[32]) : NaN;
  closeMenu();
  window.openMarketChart?.({kind:'stock',code:id,name,pct});
};
menuRefreshBtn.onclick = async ()=>{
  const item = selected;
  if (!item || item.dataset.busy) return;
  const id = item.dataset.code;
  const trend = trends.get(id) || {};
  trends.set(id,trend);
  item.dataset.busy = '1';
  menuRefreshBtn.disabled = true;
  menuRefreshBtn.textContent = '刷新中…';
  try {
    const [quote] = await Promise.allSettled([updateQuotes([item]),loadTrend(id,trend)]);
    drawTrend(item);
    if (selected===item) {
      if (quote.status==='fulfilled') closeMenu();
      else menuRefreshBtn.textContent = '刷新失败，重试';
    }
  } finally {
    delete item.dataset.busy;
    if (selected===item) menuRefreshBtn.disabled = false;
  }
};
const observer = new IntersectionObserver(entries=>{
  for(const entry of entries) {
    if(entry.isIntersecting) visible.add(entry.target);
    else visible.delete(entry.target);
  }
  schedule(80);
},{rootMargin:'120px'});
document.addEventListener('visibilitychange',()=>schedule(0));
async function start(){
  try {
    const response = await fetch('stocks.json');
    if (!response.ok) throw Error();
    const stocks = (await response.json()).filter(([id])=>/^(sh60|sz00)/.test(id));
    const priority = new Map(['sh600519','sh601318','sz000858','sz002594'].map((id,i)=>[id,i]));
    stocks.sort(([a],[b])=>(priority.get(a)??99)-(priority.get(b)??99)||a.slice(2).localeCompare(b.slice(2)));
    initFilters(stocks);
  } catch { setTimeout(start,5000); }
}
start();
