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
      h:Math.min(21+form.offsetHeight,innerHeight-24),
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
    toggle.setAttribute('aria-label',open ? '收起筛选与排序' : '展开筛选与排序');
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
    const chartModal = document.getElementById('chart-modal');
    if(!form.inert && !panel.contains(event.target) && !chartModal?.contains(event.target)) setOpen(false);
  });
  const sortDirBox = form.querySelector('.sort-dir');
  function syncSortDir() {
    sortDirBox.classList.toggle('muted',!form.elements.sortField.value);
  }
  syncSortDir();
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
  let sectors = {}, classified = new Set(), revision=0, queryTimer=0;
  const hotList = form.querySelector('#hot-list');
  const hotMeta = form.querySelector('#hot-meta');
  const thsAlias = {
    '银行':'金融行业','证券':'金融行业','保险':'金融行业','多元金融':'金融行业',
    '半导体':'电子器件','元件':'电子器件','光学光电子':'电子器件','消费电子':'电子器件','其他电子':'电子器件',
    '软件开发':'电子信息','IT服务':'电子信息','通信设备':'电子信息','通信服务':'电子信息','计算机设备':'电子信息','互联网电商':'电子信息','自动化设备':'电子信息',
    '白酒':'酿酒行业','饮料制造':'酿酒行业',
    '旅游及酒店':'酒店旅游','景点及旅游':'酒店旅游','酒店及餐饮':'酒店旅游',
    '影视院线':'传媒娱乐','游戏':'传媒娱乐','广告营销':'传媒娱乐','出版':'传媒娱乐','文化传媒':'传媒娱乐',
    '房地产':'房地产','房地产开发':'房地产','房地产服务':'房地产',
    '零售':'商业百货','一般零售':'商业百货','贸易':'商业百货',
    '电池':'电器行业','电网设备':'电器行业','电机':'电器行业','电源设备':'电器行业','其他电源设备':'电器行业',
    '光伏设备':'发电设备','风电设备':'发电设备',
    '金属新材料':'有色金属','贵金属':'有色金属','工业金属':'有色金属','小金属':'有色金属','能源金属':'有色金属',
    '食品加工制造':'食品行业','休闲食品':'食品行业','调味发酵品':'食品行业','农产品加工':'食品行业',
    '电力':'电力行业',
    '汽车零部件':'汽车制造','汽车整车':'汽车制造','汽车服务':'汽车制造','商用车':'汽车制造','乘用车':'汽车制造',
    '化学制药':'生物制药','中药':'生物制药','生物制品':'生物制药','医药商业':'生物制药','医疗服务':'生物制药',
    '医疗器械':'医疗器械',
    '化学原料':'化工行业','化学制品':'化工行业','化学纤维':'化纤行业','非金属材料':'化工行业','农化制品':'农药化肥',
    '煤炭开采加工':'煤炭行业','油气开采及服务':'石油行业','炼化及贸易':'石油行业',
    '钢铁':'钢铁行业','普钢':'钢铁行业','特钢':'钢铁行业',
    '国防军工':'飞机制造','军工装备':'飞机制造','军工电子':'飞机制造','航天装备':'飞机制造','航空装备':'飞机制造',
    '航海装备':'船舶制造','船舶制造':'船舶制造',
    '白色家电':'家电行业','黑色家电':'家电行业','小家电':'家电行业','厨卫电器':'家电行业','照明设备':'家电行业',
    '建筑装饰':'建筑建材','建筑材料':'建筑建材','基础建设':'建筑建材','工程建设':'建筑建材','装修建材':'建筑建材',
    '物流':'交通运输','航运港口':'交通运输','铁路公路':'交通运输','机场航运':'交通运输',
    '专用设备':'机械行业','通用设备':'机械行业','工程机械':'机械行业','轨交设备':'机械行业',
    '纺织制造':'纺织行业','服装家纺':'服装鞋类','燃气':'供水供气','水务':'供水供气','环保':'环保行业','环境治理':'环保行业',
    '种植业与林业':'农林牧渔','养殖业':'农林牧渔','渔业':'农林牧渔','饲料':'农林牧渔',
    '造纸':'造纸行业','包装印刷':'印刷包装','家居用品':'家具行业','塑料':'塑料制品','水泥':'水泥行业','玻璃玻纤':'玻璃行业',
  };
  function mapThsSector(name) {
    if (Object.hasOwn(sectors,name)) return name;
    if (thsAlias[name] && Object.hasOwn(sectors,thsAlias[name])) return thsAlias[name];
    return Object.keys(sectors).find(s=>s.includes(name) || name.includes(s.replace(/行业|制造/g,''))) || '';
  }
  function formatHeat(rate) {
    const n = Number(rate);
    if (!Number.isFinite(n) || n<=0) return '';
    return n >= 10000 ? (n/10000).toFixed(1)+'万' : String(Math.round(n));
  }
  function syncHotActive() {
    const cur = form.elements.industry.value.trim();
    for (const row of hotList.querySelectorAll('.hot-row')) {
      row.classList.toggle('active',Boolean(cur) && row.dataset.sector === cur);
    }
  }
  async function apply(note='') {
    const run=++revision;
    const data=new FormData(form);
    const industry=data.get('industry').trim();
    const sortField=data.get('sortField') ? Number(data.get('sortField')) : 0;
    const sortDir=Number(data.get('sortDir') || -1);
    if (industry && industry!=='未分类' && !Object.hasOwn(sectors,industry)) return;
    const members=new Set(sectors[industry]);
    const query=data.get('query').trim().toLowerCase();
    const candidates=stocks.filter(([id,name])=>
      (id.includes(query)||name.toLowerCase().includes(query)) &&
      (!industry || (industry==='未分类' ? !classified.has(id) : members.has(id))));
    const results=[...candidates];
    const sortValues=new Map();
    let missing=0;
    if (sortField) {
      const batches=[];
      for (let i=0;i<candidates.length;i+=80) batches.push(candidates.slice(i,i+80));
      let next=0, done=0;
      status.textContent='正在获取报价排序 0 / '+candidates.length;
      async function worker() {
        while (next<batches.length && run===revision) {
          const batch=batches[next++];
          const ids=batch.map(([id])=>id);
          let quotes;
          for (let attempt=0;attempt<2 && !quotes;attempt++) {
            try { quotes=await fetchQuotes(ids); } catch {}
          }
          if (run!==revision) return;
          if (quotes) {
            for (const [id] of batch) {
              const fields=quotes.get(id);
              if (!fields || !(Number(fields[3])>0)) {missing++;continue;}
              if (fields[sortField]?.trim() && Number.isFinite(Number(fields[sortField])))
                sortValues.set(id,Number(fields[sortField]));
            }
          } else missing+=batch.length;
          done+=batch.length;
          status.textContent='正在获取报价排序 '+done+' / '+candidates.length;
        }
      }
      await Promise.all(Array.from({length:Math.min(6,batches.length)},worker));
      if (run!==revision) return;
      results.sort(([a],[b])=>{
        if (!sortValues.has(a)) return sortValues.has(b) ? 1 : 0;
        if (!sortValues.has(b)) return -1;
        return sortDir*(sortValues.get(a)-sortValues.get(b));
      });
    }
    show(results);
    const active = Boolean(query || industry || sortField);
    toggle.title = active ? '筛选结果 · '+results.length+' 只' : '筛选与排序';
    if (!active) status.textContent = '';
    else status.textContent = (note ? note+' · ' : '')+'共 '+results.length+' 只'+(missing?'，'+missing+' 只缺少报价':'');
  }
  form.onsubmit = event=>{ event.preventDefault(); apply(); };
  form.elements.query.addEventListener('input',()=>{
    clearTimeout(queryTimer);
    queryTimer = setTimeout(()=>apply(),120);
  });
  form.elements.industry.addEventListener('input',()=>{
    syncHotActive();
    apply();
  });
  for (const radio of form.querySelectorAll('input[name="sortField"],input[name="sortDir"]')) {
    radio.addEventListener('change',()=>{
      syncSortDir();
      apply();
    });
  }
  const hotSwitch = form.querySelector('.hot-switch');
  let hotType = 'industry';
  const hotCache = { industry: { at: 0, plates: [] }, concept: { at: 0, plates: [] } };
  function renderHotPlates(plates, type) {
    const frag = document.createDocumentFragment();
    for (const p of plates) {
      const pct = Number(p.rise_and_fall);
      const mapped = type === 'industry' ? mapThsSector(p.name) : '';
      const row = document.createElement('div');
      row.className = 'hot-row';
      row.dataset.sector = mapped;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hot-item' + (pct > 0 ? ' up' : pct < 0 ? ' down' : '');
      const heat = formatHeat(p.rate);
      const meta = [heat ? '热度 '+heat : '', p.tag, p.hot_tag].filter(Boolean).join(' · ');
      btn.title = [p.name, Number.isFinite(pct) ? (pct>0?'+':'')+pct.toFixed(2)+'%' : '', meta, '点击查看分时/K线'].filter(Boolean).join(' · ');
      const rank = node('span',String(p.order)); rank.className='hot-rank';
      const name = node('span',p.name); name.className='hot-name';
      const val = node('span',p.tag || heat); val.className='hot-val';
      const change = node('span',Number.isFinite(pct) ? (pct>0?'+':'')+pct.toFixed(2)+'%' : '—'); change.className='hot-pct';
      btn.append(rank,name,val,change);
      btn.onclick = ()=>{
        window.openMarketChart?.({
          kind:'plate',
          code:String(p.code || ''),
          name:p.name,
          etfCode:p.etf_product_id || '',
          etfName:p.etf_name || '',
          pct,
          meta,
        });
      };
      row.append(btn);
      if (mapped) {
        const fbtn = document.createElement('button');
        fbtn.type = 'button';
        fbtn.className = 'hot-filter';
        fbtn.textContent = '筛';
        fbtn.title = `筛选「${mapped}」成分股`;
        fbtn.onclick = ()=>{
          const same = form.elements.industry.value.trim() === mapped;
          form.elements.industry.value = same ? '' : mapped;
          syncHotActive();
          apply(same ? '' : (mapped === p.name ? `热门行业「${p.name}」` : `${mapped}（${p.name}）`));
        };
        row.append(fbtn);
      }
      frag.append(row);
    }
    hotList.replaceChildren(frag);
    const now = new Date();
    hotMeta.textContent = `同花顺实时 Top ${plates.length} · ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    syncHotActive();
  }
  async function loadHotIndustries(force=false, type=hotType) {
    const slot = hotCache[type];
    if (!force && slot.plates.length && Date.now()-slot.at < 60000) {
      renderHotPlates(slot.plates,type);
      return;
    }
    try {
      const res = await fetch(`https://dq.10jqka.com.cn/fuyao/hot_list_data/out/hot_list/v1/plate?type=${type}`,{
        signal:AbortSignal.timeout(7000),referrerPolicy:'no-referrer'
      });
      if (!res.ok) throw Error();
      const plates = (await res.json())?.data?.plate_list || [];
      if (!plates.length) throw Error();
      slot.plates = plates;
      slot.at = Date.now();
      if (type === hotType) renderHotPlates(plates,type);
    } catch {
      if (type === hotType && !hotList.children.length) {
        const empty = node('div','板块热度暂不可用');
        empty.className = 'hot-empty';
        hotList.replaceChildren(empty);
      }
    }
  }
  hotSwitch.addEventListener('click',e=>{
    const btn = e.target.closest('button[data-hot]');
    if (!btn || btn.dataset.hot === hotType) return;
    hotType = btn.dataset.hot;
    for (const b of hotSwitch.querySelectorAll('button[data-hot]'))
      b.setAttribute('aria-selected',String(b === btn));
    loadHotIndustries(false,hotType);
  });
  try {
    const response=await fetch('sectors.json');
    if (!response.ok) throw Error();
    sectors=await response.json();
    classified=new Set(Object.values(sectors).flat());
    for (const industry of [...Object.keys(sectors).sort((a,b)=>a.localeCompare(b,'zh-CN')),'未分类'])
      document.querySelector('#industry-options').append(new Option(industry,industry));
  } catch {status.textContent='行业目录加载失败，其他条件仍可用。';}
  loadHotIndustries(true);
  toggle.addEventListener('click',()=>{ if (spring.open) loadHotIndustries(); });
}
