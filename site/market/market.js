const el = id => document.getElementById(id);
const size = 20;
let stocks = [], filtered = [], page = 0, timer, rotationTimer, active;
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
function card([id,name]) {
  const fields = cache.get(id);
  const item = document.createElement('article');
  const valid = fields && Number(fields[3]) > 0;
  const pct = valid ? Number(fields[32]) : NaN;
  const time = fields?.[30] || '';
  item.className = pct > 0 ? 'up' : pct < 0 ? 'down' : '';
  item.append(line(node('b',name),node('code',id.toUpperCase())),
    line(node('strong',valid ? fields[3] : '—'),node('em',Number.isFinite(pct) ? (pct>0?'+':'')+pct.toFixed(2)+'%' : '—')),
    line(node('small','高 '+(valid ? fields[33] : '—')),node('small','低 '+(valid ? fields[34] : '—'))),
    node('small',time.length===14 ? time.replace(/^(....)(..)(..)(..)(..)(..)$/, '$1-$2-$3 $4:$5:$6') : '暂无报价'));
  return item;
}
async function refresh() {
  clearTimeout(timer);
  active?.abort();
  const controller = active = new AbortController();
  const visible = filtered.slice(page*size,(page+1)*size);
  const render = () => el('grid').replaceChildren(...visible.map(card));
  render();
  el('range').textContent = filtered.length ? (page*size+1)+'–'+(page*size+visible.length)+' / '+filtered.length+' 只' : '0 只';
  el('prev').disabled = !page;
  el('next').disabled = (page+1)*size >= filtered.length;
  if (!visible.length) { el('status').textContent='未找到匹配证券';return; }
  const timeout = setTimeout(()=>controller.abort(),8000);
  try {
    const response = await fetch('https://qt.gtimg.cn/q='+visible.map(([id])=>id).join(','),{signal:controller.signal,cache:'no-store',referrerPolicy:'no-referrer'});
    if (!response.ok) throw Error();
    const data = new TextDecoder('gbk').decode(await response.arrayBuffer());
    if (controller !== active) return;
    const quotes = new Map();
    for (const match of data.matchAll(/v_([a-z]{2}\d{6})="([^"]*)"/g)) {
      const fields = match[2].split('~');
      if (fields.length>34) quotes.set(match[1],fields);
    }
    if (!quotes.size) throw Error();
    for (const [id] of visible) cache.set(id,quotes.get(id));
    render();
    el('status').textContent='已获取 '+quotes.size+' / '+visible.length+' 只报价';
  } catch {
    if (controller === active) el('status').textContent='行情连接中断 · 已有价格保留原时间，稍后重试';
  } finally {
    clearTimeout(timeout);
    if (controller === active && !document.hidden) timer=setTimeout(refresh,5000);
  }
}
function filter() {
  const query=el('search').value.trim().toLowerCase();
  filtered=stocks.filter(([id,name])=>id.startsWith(el('exchange').value) && (id.includes(query)||name.toLowerCase().includes(query)));
  page=0;
  refresh();
}
el('search').oninput=el('exchange').onchange=filter;
el('prev').onclick=()=>{page--;refresh();};
el('next').onclick=()=>{page++;refresh();};
el('rotate').onchange=()=>{
  clearInterval(rotationTimer);
  if(el('rotate').checked) rotationTimer=setInterval(()=>{
    if(filtered.length>size && !document.hidden){page=(page+1)%Math.ceil(filtered.length/size);refresh();}
  },15000);
};
el('full').onclick=async()=>{
  try {if(document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen();}
  catch {alert('当前浏览器不支持网页全屏，请使用浏览器的全屏模式。');}
};
document.onfullscreenchange=()=>el('full').textContent=document.fullscreenElement?'退出全屏':'进入全屏';
document.onvisibilitychange=()=>{if(document.hidden)clearTimeout(timer);else if(stocks.length)refresh();};
async function start(){
  try{
    const response=await fetch('stocks.json');
    if(!response.ok)throw Error();
    stocks=await response.json();
    const front=['sh600519','sz300750','sh601318','sz000858','sh688981','sz002594','bj920001'];
    const rank=id=>front.includes(id)?front.indexOf(id):front.length;
    stocks.sort(([a],[b])=>rank(a)-rank(b)||a.slice(2).localeCompare(b.slice(2)));
    filter();
  }catch{el('status').textContent='证券目录加载失败，请刷新页面';}
}
start();
