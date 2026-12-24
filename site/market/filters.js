async function initFilters(stocks) {
  const panel = document.querySelector('#filters');
  const form = panel.querySelector('form');
  const status = form.querySelector('output');
  const toggle = panel.querySelector('#handle');
  function setOpen(open) {
    panel.classList.toggle('open',open);
    toggle.setAttribute('aria-expanded',String(open));
    toggle.setAttribute('aria-label',open ? '收起行情筛选' : '展开行情筛选');
    form.inert = !open;
    if (!open) toggle.focus({preventScroll:true});
  }
  toggle.onclick = ()=>setOpen(form.inert);
  panel.querySelector('#dismiss').onclick = ()=>setOpen(false);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape' && !form.inert) setOpen(false);
  });
  document.addEventListener('pointerdown',event=>{
    if(!form.inert && !panel.contains(event.target)) setOpen(false);
  });
  const metrics = [[3,'现价（元）'],[32,'涨跌幅（%）'],[38,'换手率（%）'],[43,'振幅（%）']];
  for (const [field,title] of metrics) {
    const group = document.createElement('fieldset');
    group.append(node('legend',title));
    for (const [limit,label] of [['min','最低'],['max','最高']]) {
      const input = document.createElement('input');
      input.type='number';
      input.step='any';
      input.name=limit+field;
      input.placeholder=label;
      input.setAttribute('aria-label',title+label);
      group.append(input);
    }
    form.querySelector('#ranges').append(group);
  }
  function show(rows) {
    observer.disconnect();
    visible.clear();
    const fragment=document.createDocumentFragment();
    for (const stock of rows) {
      const item=card(stock);
      fragment.append(item);
      observer.observe(item);
    }
    grid.replaceChildren(fragment);
    window.scrollTo(0,0);
  }
  show(stocks);
  let sectors = {}, classified = new Set(), revision=0;
  form.onreset=()=>{
    revision++;
    show(stocks);
    status.textContent='';
    toggle.title='行情筛选';
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    const run=++revision;
    const data=new FormData(form);
    const bounds=[];
    for (const [field,title] of metrics) {
      const min=data.get('min'+field), max=data.get('max'+field);
      if (!min && !max) continue;
      if (min && max && Number(min)>Number(max)) {
        status.textContent=title+'的最低值超过最高值';return;
      }
      bounds.push([field,min ? Number(min) : -Infinity,max ? Number(max) : Infinity]);
    }
    const industry=data.get('industry');
    const members=new Set(sectors[industry]);
    const query=data.get('query').trim().toLowerCase();
    const candidates=stocks.filter(([id,name])=>id.startsWith(data.get('board')) &&
      (id.includes(query)||name.toLowerCase().includes(query)) &&
      (!industry || (industry==='未分类' ? !classified.has(id) : members.has(id))));
    const results=[];
    let missing=0;
    if (bounds.length) {
      for (let i=0;i<candidates.length;i+=80) {
        if (run!==revision) return;
        status.textContent='正在筛选 '+i+' / '+candidates.length;
        const batch=candidates.slice(i,i+80);
        try {
          const quotes=await fetchQuotes(batch.map(([id])=>id));
          for (const stock of batch) {
            const fields=quotes.get(stock[0]);
            if (!fields || !(Number(fields[3])>0)) {missing++;continue;}
            if (bounds.every(([f,min,max])=>fields[f]?.trim() && Number(fields[f])>=min && Number(fields[f])<=max)) results.push(stock);
          }
        } catch { missing+=batch.length; }
      }
    } else results.push(...candidates);
    if (run!==revision) return;
    show(results);
    toggle.title='筛选结果 · '+results.length+' 只';
    status.textContent='匹配 '+results.length+' 只'+(missing?'，'+missing+' 只缺少报价':'')+(bounds.length?'。再次应用可按最新报价重筛。':'');
  };
  try {
    const response=await fetch('sectors.json');
    if (!response.ok) throw Error();
    sectors=await response.json();
    classified=new Set(Object.values(sectors).flat());
    for (const industry of [...Object.keys(sectors).sort((a,b)=>a.localeCompare(b,'zh-CN')),'未分类'])
      form.elements.industry.add(new Option(industry,industry));
  } catch {status.textContent='行业目录加载失败，其他条件仍可用。';}
}
