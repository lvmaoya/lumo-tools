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
  for (const points of plotDay(minutes)) {
    const curve = document.createElementNS(svgNS,'polyline');
    curve.setAttribute('points',points);
    svg.append(curve);
  }
  item.querySelector('svg')?.remove();
  item.querySelector('small').before(svg);
}
let running = 0;
function fetchTrends() {
  if (document.hidden) return;
  for (const item of visible) {
    if (running >= 4) break;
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
  const response = await fetch('https://web.ifzq.gtimg.cn/appstock/app/minute/query?code='+id,{signal:AbortSignal.timeout(6500),referrerPolicy:'no-referrer'});
  if (!response.ok) return;
  const data = (await response.json()).data?.[id]?.data;
  const minutes = new Map();
  for (const row of data?.data || []) {
    const [hhmm,price] = row.split(' ');
    recordMinute(minutes,hhmm,Number(price));
  }
  if (minutes.size) {
    trend.minutes = minutes;
    trend.date = data.date;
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
function plotDay(minutes) {
  const sorted = [...minutes].sort(([a],[b])=>a-b);
  const values = sorted.map(([,price])=>price);
  const low = Math.min(...values), span = Math.max(...values)-low;
  const segments = [];
  let previous = -2;
  for (const [minute,price] of sorted) {
    if (minute>previous+1) segments.push([]);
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
const visible = new Set();
let timer, loading = false;
function schedule(delay) {
  clearTimeout(timer);
  if (!document.hidden) timer = setTimeout(refresh,delay);
}
async function updateQuotes(batch) {
  const ids = batch.map(item => item.dataset.code);
  const response = await fetch('https://qt.gtimg.cn/q='+ids.join(','), {
    signal:AbortSignal.timeout(8000),cache:'no-store',referrerPolicy:'no-referrer'
  });
  if (!response.ok) throw Error();
  const data = new TextDecoder('gbk').decode(await response.arrayBuffer());
  let received = false;
  for (const match of data.matchAll(/v_([a-z]{2}\d{6})="([^"]*)"/g)) {
    const fields = match[2].split('~');
    if (fields.length>34) {
      received = true;
      if (cache.get(match[1])?.[30] > fields[30]) continue;
      cache.set(match[1],fields);
      remember(match[1],fields);
    }
  }
  for (const item of batch) card([item.dataset.code,item.querySelector('b').textContent],item);
  if (!received) throw Error();
}
async function refresh() {
  if (loading || document.hidden) return;
  loading = true;
  fetchTrends();
  const items = [...visible];
  try {
    for (let i = 0; i < items.length; i += 80) {
      const batch = items.slice(i,i+80);
      await updateQuotes(batch);
    }
  } catch {
    // Keep the last quote and its original timestamp until the feed recovers.
  } finally {
    loading = false;
    schedule([...visible].some(item=>!items.includes(item)) ? 50 : 5000);
  }
}
const menu = node('button','刷新此股票');
menu.className = 'quote-menu';
menu.hidden = true;
document.body.append(menu);
let selected;
function openMenu(item,x,y) {
  selected = item;
  menu.hidden = false;
  menu.textContent = item.dataset.busy ? '刷新中…' : '刷新此股票';
  menu.disabled = Boolean(item.dataset.busy);
  menu.style.left = Math.max(0,Math.min(x,innerWidth-menu.offsetWidth))+'px';
  menu.style.top = Math.max(0,Math.min(y,innerHeight-menu.offsetHeight))+'px';
  menu.focus({preventScroll:true});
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
document.addEventListener('pointerdown',event=>{if(event.target!==menu) closeMenu();});
document.addEventListener('keydown',event=>{if(event.key==='Escape') closeMenu();});
window.addEventListener('scroll',closeMenu,{passive:true});
window.addEventListener('resize',closeMenu);
menu.onclick = async ()=>{
  const item = selected;
  if (!item || item.dataset.busy) return;
  const id = item.dataset.code;
  const trend = trends.get(id) || {};
  trends.set(id,trend);
  item.dataset.busy = '1';
  menu.disabled = true;
  menu.textContent = '刷新中…';
  try {
    const [quote] = await Promise.allSettled([updateQuotes([item]),loadTrend(id,trend)]);
    drawTrend(item);
    if (selected===item) {
      if (quote.status==='fulfilled') closeMenu();
      else menu.textContent = '刷新失败，重试';
    }
  } finally {
    delete item.dataset.busy;
    if (selected===item) menu.disabled = false;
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
    const stocks = await response.json();
    const priority = new Map(['sh600519','sz300750','sh601318','sz000858','sh688981','sz002594','bj920001'].map((id,i)=>[id,i]));
    stocks.sort(([a],[b])=>(priority.get(a)??99)-(priority.get(b)??99)||a.slice(2).localeCompare(b.slice(2)));
    const fragment = document.createDocumentFragment();
    for(const stock of stocks){
      const item = card(stock);
      fragment.append(item);
      observer.observe(item);
    }
    grid.append(fragment);
  } catch { setTimeout(start,5000); }
}
start();
