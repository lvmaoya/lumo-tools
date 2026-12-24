async function initFilters(stocks) {
  const panel = document.querySelector('#filters');
  const form = panel.querySelector('form');
  const status = form.querySelector('output');
  const toggle = panel.querySelector('#handle');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const spring = {w:82,vw:0,h:23,vh:0,y:0,vy:0,open:false,raf:0,last:0,openH:23};
  const physics = {
    open:{w:[.36,.64],h:[.42,.58],y:[.40,.56]},
    close:{w:[.28,.72],h:[.28,.82],y:[.34,.52]},
  };
  function stepAxis(pos,vel,target,[response,damping],dt) {
    const omega = (2*Math.PI)/response;
    vel += (omega*omega*(target-pos) - 2*damping*omega*vel)*dt;
    return [pos+vel*dt,vel];
  }
  function clearSpringStyles() {
    panel.classList.remove('animating');
    panel.style.width = '';
    panel.style.height = '';
    panel.style.transform = '';
    form.style.transform = '';
  }
  function targetBox(open) {
    if (!open) return {w:82,h:23,y:0};
    return {
      w:Math.min(540,innerWidth-16),
      h:Math.min(23+form.offsetHeight,innerHeight-24),
      y:8,
    };
  }
  function renderSpring() {
    const w = Math.max(56,Math.min(spring.w,innerWidth-4));
    const h = Math.max(18,Math.min(spring.h,innerHeight-8));
    panel.style.width = w.toFixed(2)+'px';
    panel.style.height = h.toFixed(2)+'px';
    panel.style.transform = `translateY(${spring.y.toFixed(2)}px)`;
    const span = Math.max(1,spring.openH-23);
    const p = Math.max(0,(spring.h-23)/span);
    const scale = p < 1 ? .94 + .06*p : 1 + Math.min(.04,(p-1)*.22);
    const ty = p < 1 ? -6*(1-p) : Math.min(10,(spring.h-spring.openH)*.22);
    form.style.transform = `translateY(${ty.toFixed(2)}px) scale(${scale.toFixed(4)})`;
  }
  function tick(now) {
    const dt = Math.min(.05,Math.max(.001,(now-spring.last)/1000));
    spring.last = now;
    const target = targetBox(spring.open);
    if (spring.open) spring.openH = target.h;
    const cfg = spring.open ? physics.open : physics.close;
    const steps = Math.min(12,Math.max(1,Math.ceil(dt*240)));
    const sub = dt/steps;
    for (let i=0;i<steps;i++) {
      [spring.w,spring.vw] = stepAxis(spring.w,spring.vw,target.w,cfg.w,sub);
      [spring.h,spring.vh] = stepAxis(spring.h,spring.vh,target.h,cfg.h,sub);
      [spring.y,spring.vy] = stepAxis(spring.y,spring.vy,target.y,cfg.y,sub);
    }
    const settled =
      Math.abs(spring.w-target.w)<.3 && Math.abs(spring.vw)<2 &&
      Math.abs(spring.h-target.h)<.3 && Math.abs(spring.vh)<2 &&
      Math.abs(spring.y-target.y)<.1 && Math.abs(spring.vy)<1;
    if (settled) {
      spring.raf = 0;
      spring.w = target.w; spring.vw = 0;
      spring.h = target.h; spring.vh = 0;
      spring.y = target.y; spring.vy = 0;
      clearSpringStyles();
      return;
    }
    renderSpring();
    spring.raf = requestAnimationFrame(tick);
  }
  function setOpen(open) {
    if (spring.open === open) return;
    const startW = panel.offsetWidth, startH = panel.offsetHeight;
    spring.open = open;
    panel.classList.toggle('open',open);
    toggle.setAttribute('aria-expanded',String(open));
    toggle.setAttribute('aria-label',open ? '收起行情筛选' : '展开行情筛选');
    form.inert = !open;
    if (!open) toggle.focus({preventScroll:true});
    if (reducedMotion.matches) {
      cancelAnimationFrame(spring.raf);
      spring.raf = 0;
      clearSpringStyles();
      return;
    }
    if (!spring.raf) {
      spring.w = open ? 82 : startW;
      spring.h = open ? 23 : startH;
      spring.y = open ? 0 : 8;
      spring.vw = spring.vh = spring.vy = 0;
      spring.openH = open ? targetBox(true).h : startH;
      panel.classList.add('animating');
      renderSpring();
      spring.last = performance.now();
      spring.raf = requestAnimationFrame(tick);
    }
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
  const boards = {'沪市主板':'sh60','深市主板':'sz00','科创板':'sh68','创业板':'sz30','北交所':'bj'};
  const orders = new Map();
  for (const [field,title] of metrics) {
    for (const [direction,label] of [[-1,'从高到低'],[1,'从低到高']]) {
      const name = title.split('（')[0]+' · '+label;
      orders.set(name,{field,direction});
      document.querySelector('#order-options').append(new Option(name,name));
    }
  }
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
    const industry=data.get('industry').trim(), board=data.get('board').trim();
    const orderName=data.get('order').trim(), order=orders.get(orderName);
    if ((board && !Object.hasOwn(boards,board)) ||
        (industry && industry!=='未分类' && !Object.hasOwn(sectors,industry)) ||
        (orderName && !order)) {
      status.textContent='请从下拉选项中选择，或清空该项。';return;
    }
    const sortValues=new Map();
    const members=new Set(sectors[industry]);
    const query=data.get('query').trim().toLowerCase();
    const candidates=stocks.filter(([id,name])=>id.startsWith(boards[board] || '') &&
      (id.includes(query)||name.toLowerCase().includes(query)) &&
      (!industry || (industry==='未分类' ? !classified.has(id) : members.has(id))));
    const results=[];
    let missing=0;
    if (bounds.length || order) {
      const batches=[];
      for (let i=0;i<candidates.length;i+=80) batches.push(candidates.slice(i,i+80));
      const matched=Array(batches.length);
      let next=0, done=0;
      status.textContent='正在筛选 0 / '+candidates.length;
      async function worker() {
        while (next<batches.length && run===revision) {
          const idx=next++, batch=batches[idx];
          const ids=batch.map(([id])=>id);
          let quotes;
          for (let attempt=0;attempt<2 && !quotes;attempt++) {
            try { quotes=await fetchQuotes(ids); } catch {}
          }
          if (run!==revision) return;
          if (quotes) {
            const hits=[];
            for (const stock of batch) {
              const fields=quotes.get(stock[0]);
              if (!fields || !(Number(fields[3])>0)) {missing++;continue;}
              if (order && fields[order.field]?.trim() && Number.isFinite(Number(fields[order.field])))
                sortValues.set(stock[0],Number(fields[order.field]));
              if (bounds.every(([f,min,max])=>fields[f]?.trim() && Number(fields[f])>=min && Number(fields[f])<=max)) hits.push(stock);
            }
            matched[idx]=hits;
          } else missing+=batch.length;
          done+=batch.length;
          status.textContent='正在筛选 '+done+' / '+candidates.length;
        }
      }
      await Promise.all(Array.from({length:Math.min(6,batches.length)},worker));
      if (run!==revision) return;
      for (const hits of matched) if (hits) results.push(...hits);
    } else results.push(...candidates);
    if (run!==revision) return;
    if (order) results.sort(([a],[b])=>{
      if (!sortValues.has(a)) return sortValues.has(b) ? 1 : 0;
      if (!sortValues.has(b)) return -1;
      return order.direction*(sortValues.get(a)-sortValues.get(b));
    });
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
      document.querySelector('#industry-options').append(new Option(industry,industry));
  } catch {status.textContent='行业目录加载失败，其他条件仍可用。';}
}
