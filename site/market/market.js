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
function card([id,name], item = document.createElement("article")) {
  const fields = cache.get(id);
  item.dataset.code = id;
  const valid = fields && Number(fields[3]) > 0;
  const pct = valid ? Number(fields[32]) : NaN;
  const time = fields?.[30] || '';
  item.className = pct > 0 ? 'up' : pct < 0 ? 'down' : '';
  item.replaceChildren(line(node('b',name),node('code',id.toUpperCase())),
    line(node('strong',valid ? fields[3] : '—'),node('em',Number.isFinite(pct) ? (pct>0?'+':'')+pct.toFixed(2)+'%' : '—')),
    line(node('small','高 '+(valid ? fields[33] : '—')),node('small','低 '+(valid ? fields[34] : '—'))),
    node('small',time.length===14 ? time.replace(/^(....)(..)(..)(..)(..)(..)$/, '$1-$2-$3 $4:$5:$6') : '暂无报价'));
  return item;
}
const grid = document.getElementById('grid');
const visible = new Set();
let timer, loading = false;
function schedule(delay) {
  clearTimeout(timer);
  if (!document.hidden) timer = setTimeout(refresh,delay);
}
async function refresh() {
  if (loading || document.hidden) return;
  loading = true;
  const items = [...visible];
  try {
    for (let i = 0; i < items.length; i += 80) {
      const batch = items.slice(i,i+80);
      const ids = batch.map(item => item.dataset.code);
      const response = await fetch('https://qt.gtimg.cn/q='+ids.join(','), {
        signal:AbortSignal.timeout(8000),cache:'no-store',referrerPolicy:'no-referrer'
      });
      if (!response.ok) throw Error();
      const data = new TextDecoder('gbk').decode(await response.arrayBuffer());
      for (const match of data.matchAll(/v_([a-z]{2}\d{6})="([^"]*)"/g)) {
        const fields = match[2].split('~');
        if (fields.length>34) cache.set(match[1],fields);
      }
      for (const item of batch) card([item.dataset.code,item.querySelector('b').textContent],item);
    }
  } catch {
    // Keep the last quote and its original timestamp until the feed recovers.
  } finally {
    loading = false;
    schedule([...visible].some(item=>!items.includes(item)) ? 50 : 5000);
  }
}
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
