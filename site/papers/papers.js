(() => {
  const STORAGE = {
    keywords: 'lumo.papers.keywords.v1',
    saved: 'lumo.papers.saved.v1',
    read: 'lumo.papers.read.v1',
  };
  const DEFAULT_KEYWORDS = ['LLM', 'Agent', 'Reasoning', 'Alpha', 'Order Book', 'Portfolio'];

  const $ = (sel) => document.querySelector(sel);
  const els = {
    editionMeta: $('#edition-meta'),
    sourceStrip: $('#source-strip'),
    tabs: $('#tabs'),
    search: $('#search'),
    sourceFilter: $('#source-filter'),
    sortBy: $('#sort-by'),
    hideRead: $('#hide-read'),
    kwList: $('#kw-list'),
    kwForm: $('#kw-form'),
    kwInput: $('#kw-input'),
    status: $('#status'),
    clearFilters: $('#clear-filters'),
    paperList: $('#paper-list'),
    empty: $('#empty'),
    emptyReset: $('#empty-reset'),
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }

  const state = {
    items: [],
    sources: [],
    generatedAt: '',
    tab: 'all',
    query: '',
    source: 'all',
    sort: 'date',
    hideRead: false,
    keywords: loadJson(STORAGE.keywords, DEFAULT_KEYWORDS),
    saved: new Set(loadJson(STORAGE.saved, [])),
    read: new Set(loadJson(STORAGE.read, [])),
    expanded: new Set(),
  };

  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function matchedKeywords(paper) {
    if (!state.keywords.length) return [];
    const hay = `${paper.title} ${paper.abstract} ${paper.venue}`.toLowerCase();
    return state.keywords.filter((kw) => hay.includes(kw.toLowerCase()));
  }

  function highlightNode(text, terms) {
    const frag = document.createDocumentFragment();
    const active = terms.map((t) => t.trim()).filter((t) => t.length >= 2);
    if (!active.length || !text) {
      frag.append(document.createTextNode(text || ''));
      return frag;
    }
    const pattern = new RegExp(`(${[...new Set(active)].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|')})`, 'gi');
    let last = 0;
    for (const m of text.matchAll(pattern)) {
      if (m.index > last) frag.append(document.createTextNode(text.slice(last, m.index)));
      const mark = document.createElement('mark');
      mark.textContent = m[0];
      frag.append(mark);
      last = m.index + m[0].length;
    }
    if (last < text.length) frag.append(document.createTextNode(text.slice(last)));
    return frag;
  }

  function formatAuthors(authors) {
    if (!authors?.length) return '';
    return authors.length > 4 ? `${authors.slice(0, 4).join(', ')} et al.` : authors.join(', ');
  }

  function formatUpdated(iso) {
    if (!iso) return 'DAILY RESEARCH BRIEF';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'DAILY RESEARCH BRIEF';
    const pad = (n) => String(n).padStart(2, '0');
    return `UPDATED ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function connectedPapersUrl(paper) {
    if (paper.arxivId) return `https://www.connectedpapers.com/main/${encodeURIComponent(paper.arxivId)}`;
    if (paper.doi) return `https://www.connectedpapers.com/main/${encodeURIComponent(paper.doi)}`;
    return `https://www.connectedpapers.com/search?q=${encodeURIComponent(paper.title)}`;
  }

  function renderKeywords() {
    els.kwList.replaceChildren();
    for (const kw of state.keywords) {
      const chip = document.createElement('span');
      chip.className = 'kw-chip';

      const term = document.createElement('span');
      term.className = 'kw-term';
      term.textContent = kw;
      term.title = `按 “${kw}” 检索`;
      term.onclick = () => {
        els.search.value = kw;
        state.query = kw;
        renderList();
      };

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.textContent = '×';
      rm.setAttribute('aria-label', `删除关键词 ${kw}`);
      rm.onclick = () => {
        state.keywords = state.keywords.filter((k) => k !== kw);
        saveJson(STORAGE.keywords, state.keywords);
        renderKeywords();
        renderList();
      };

      chip.append(term, rm);
      els.kwList.append(chip);
    }
  }

  function renderSourceStrip() {
    els.sourceStrip.replaceChildren();
    for (const s of state.sources) {
      const pill = document.createElement('span');
      pill.className = 'src-pill' + (s.ok ? '' : ' off');
      pill.textContent = s.ok ? `${s.label} ${s.count}` : `${s.label} —`;
      pill.title = s.ok ? `${s.label}：已收录 ${s.count} 篇` : `${s.label}：本次抓取未返回`;
      els.sourceStrip.append(pill);
    }
  }

  function updateTabCounts() {
    const counts = {
      all: state.items.length,
      ai: 0,
      quant: 0,
      subscribed: 0,
      saved: 0,
    };
    for (const p of state.items) {
      if (p.topics.includes('ai')) counts.ai++;
      if (p.topics.includes('quant')) counts.quant++;
      if (matchedKeywords(p).length) counts.subscribed++;
      if (state.saved.has(p.id)) counts.saved++;
    }
    for (const [k, v] of Object.entries(counts)) {
      const el = els.tabs.querySelector(`[data-count="${k}"]`);
      if (el) el.textContent = String(v);
    }
  }

  function filteredItems() {
    const q = state.query.trim().toLowerCase();
    const list = state.items.filter((p) => {
      if (state.tab === 'ai' && !p.topics.includes('ai')) return false;
      if (state.tab === 'quant' && !p.topics.includes('quant')) return false;
      if (state.tab === 'subscribed' && !matchedKeywords(p).length) return false;
      if (state.tab === 'saved' && !state.saved.has(p.id)) return false;
      if (state.source !== 'all' && !p.sources.includes(state.source)) return false;
      if (state.hideRead && state.read.has(p.id)) return false;
      if (q) {
        const hay = `${p.title} ${p.abstract} ${p.authors.join(' ')} ${p.venue} ${p.arxivId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (state.sort === 'upvotes' && b.upvotes !== a.upvotes) return b.upvotes - a.upvotes;
      if (b.published !== a.published) return b.published.localeCompare(a.published);
      return (b.upvotes || 0) - (a.upvotes || 0);
    });
    return list;
  }

  function renderPaper(paper) {
    const li = document.createElement('li');
    const isRead = state.read.has(paper.id);
    const isSaved = state.saved.has(paper.id);
    const isExpanded = state.expanded.has(paper.id);
    const kwHits = matchedKeywords(paper);
    const highlightTerms = [...kwHits, ...(state.query.trim() ? [state.query.trim()] : [])];

    li.className = 'paper' + (isRead ? ' is-read' : '') + (isExpanded ? ' expanded' : '');

    // Top metadata row
    const head = document.createElement('div');
    head.className = 'paper-head';
    if (paper.topics.includes('ai')) {
      const b = document.createElement('span');
      b.className = 'badge ai';
      b.textContent = 'AI · 大模型';
      head.append(b);
    }
    if (paper.topics.includes('quant')) {
      const b = document.createElement('span');
      b.className = 'badge quant';
      b.textContent = '量化金融';
      head.append(b);
    }
    if (paper.sources.includes('journal')) {
      const b = document.createElement('span');
      b.className = 'badge journal';
      b.textContent = paper.venue;
      head.append(b);
    } else if (paper.venue) {
      const b = document.createElement('span');
      b.className = 'badge';
      b.textContent = paper.venue;
      head.append(b);
    }
    if (paper.upvotes > 0) {
      const b = document.createElement('span');
      b.className = 'badge hf';
      b.textContent = `▲ ${paper.upvotes}`;
      b.title = 'Hugging Face Daily Papers 热度';
      head.append(b);
    }
    if (paper.arxivId) {
      const idEl = document.createElement('span');
      idEl.textContent = `arXiv:${paper.arxivId}`;
      head.append(idEl);
    }
    const dateEl = document.createElement('span');
    dateEl.className = 'paper-date';
    dateEl.textContent = paper.published || '—';
    head.append(dateEl);

    // Title
    const h2 = document.createElement('h2');
    h2.className = 'paper-title';
    const titleLink = document.createElement('a');
    titleLink.href = paper.url;
    titleLink.target = '_blank';
    titleLink.rel = 'noopener noreferrer';
    titleLink.append(highlightNode(paper.title, highlightTerms));
    h2.append(titleLink);

    // Authors
    const authors = document.createElement('p');
    authors.className = 'authors';
    authors.textContent = formatAuthors(paper.authors);

    // Abstract
    const abs = document.createElement('p');
    abs.className = 'abstract' + (paper.abstract ? '' : ' missing');
    if (paper.abstract) {
      abs.append(highlightNode(paper.abstract, highlightTerms));
      abs.title = isExpanded ? '点击收起摘要' : '点击展开完整摘要';
      abs.onclick = () => {
        if (state.expanded.has(paper.id)) state.expanded.delete(paper.id);
        else state.expanded.add(paper.id);
        li.classList.toggle('expanded');
        expandBtn.textContent = state.expanded.has(paper.id) ? '收起摘要' : '展开摘要';
      };
    } else {
      abs.textContent = '期刊接口未返回公开摘要，可点击右侧原文链接阅读。';
    }

    // Footer actions + external links
    const foot = document.createElement('div');
    foot.className = 'paper-foot';

    const actions = document.createElement('div');
    actions.className = 'paper-actions';

    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = 'paper-btn' + (isSaved ? ' active-star' : '');
    starBtn.textContent = isSaved ? '★ 已收藏' : '☆ 收藏';
    starBtn.onclick = () => {
      if (state.saved.has(paper.id)) state.saved.delete(paper.id);
      else state.saved.add(paper.id);
      saveJson(STORAGE.saved, [...state.saved]);
      renderList();
    };

    const readBtn = document.createElement('button');
    readBtn.type = 'button';
    readBtn.className = 'paper-btn' + (isRead ? ' active-read' : '');
    readBtn.textContent = isRead ? '✓ 已读' : '标为已读';
    readBtn.onclick = () => {
      if (state.read.has(paper.id)) state.read.delete(paper.id);
      else state.read.add(paper.id);
      saveJson(STORAGE.read, [...state.read]);
      renderList();
    };

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'paper-btn';
    expandBtn.textContent = isExpanded ? '收起摘要' : '展开摘要';
    if (paper.abstract && paper.abstract.length > 220) {
      expandBtn.onclick = () => abs.click();
      actions.append(starBtn, readBtn, expandBtn);
    } else {
      actions.append(starBtn, readBtn);
    }

    const links = document.createElement('div');
    links.className = 'paper-links';
    const addLink = (label, href) => {
      if (!href) return;
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = `${label} ↗`;
      links.append(a);
    };
    addLink('原文', paper.url);
    addLink('PDF', paper.pdf);
    if (paper.arxivId) addLink('AlphaXiv', `https://www.alphaxiv.org/abs/${paper.arxivId}`);
    addLink('图谱', connectedPapersUrl(paper));
    addLink('GitHub', paper.github);

    foot.append(actions, links);
    li.append(head, h2);
    if (paper.authors?.length) li.append(authors);
    li.append(abs, foot);
    return li;
  }

  function renderList() {
    updateTabCounts();
    const list = filteredItems();
    const hasFilter = state.tab !== 'all' || state.source !== 'all' || state.hideRead || Boolean(state.query.trim());
    els.clearFilters.hidden = !hasFilter;
    els.status.textContent = `共显示 ${list.length} / ${state.items.length} 篇论文`;

    els.paperList.replaceChildren();
    if (!list.length) {
      els.empty.hidden = false;
      return;
    }
    els.empty.hidden = true;
    const frag = document.createDocumentFragment();
    for (const p of list) frag.append(renderPaper(p));
    els.paperList.append(frag);
  }

  function resetFilters() {
    state.tab = 'all';
    state.query = '';
    state.source = 'all';
    state.hideRead = false;
    els.search.value = '';
    els.sourceFilter.value = 'all';
    els.hideRead.checked = false;
    for (const btn of els.tabs.querySelectorAll('button')) {
      btn.setAttribute('aria-selected', String(btn.dataset.tab === 'all'));
    }
    renderList();
  }

  els.tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    state.tab = btn.dataset.tab;
    for (const b of els.tabs.querySelectorAll('button')) {
      b.setAttribute('aria-selected', String(b === btn));
    }
    renderList();
  });

  els.search.addEventListener('input', () => {
    state.query = els.search.value;
    renderList();
  });
  els.sourceFilter.addEventListener('change', () => {
    state.source = els.sourceFilter.value;
    renderList();
  });
  els.sortBy.addEventListener('change', () => {
    state.sort = els.sortBy.value;
    renderList();
  });
  els.hideRead.addEventListener('change', () => {
    state.hideRead = els.hideRead.checked;
    renderList();
  });
  els.clearFilters.addEventListener('click', resetFilters);
  els.emptyReset.addEventListener('click', resetFilters);

  els.kwForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const kw = els.kwInput.value.trim();
    if (!kw) return;
    if (!state.keywords.some((k) => k.toLowerCase() === kw.toLowerCase())) {
      state.keywords.push(kw);
      saveJson(STORAGE.keywords, state.keywords);
    }
    els.kwInput.value = '';
    renderKeywords();
    renderList();
  });

  async function init() {
    renderKeywords();
    try {
      const res = await fetch('feed.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.items = Array.isArray(data.items) ? data.items : [];
      state.sources = Array.isArray(data.sources) ? data.sources : [];
      state.generatedAt = data.generatedAt || '';
      els.editionMeta.textContent = formatUpdated(state.generatedAt);
      renderSourceStrip();
      renderList();
    } catch {
      els.editionMeta.textContent = 'FEED UNAVAILABLE';
      els.status.textContent = '论文数据加载失败，请稍后刷新重试。';
      els.empty.hidden = false;
    }
  }

  init();
})();
