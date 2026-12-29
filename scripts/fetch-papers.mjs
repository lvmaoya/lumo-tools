import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = resolve(ROOT, 'site/papers/feed.json');
const UA = 'lumo-papers-radar/1.0 (+https://github.com/lvmaoya/lumo-tools)';

const cleanText = (s = '') =>
  String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const normTitle = (t = '') => cleanText(t).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
const cleanArxivId = (raw = '') =>
  String(raw)
    .replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//i, '')
    .replace(/\.pdf$/i, '')
    .replace(/v\d+$/i, '')
    .trim();
const cleanDoi = (raw = '') =>
  String(raw)
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .trim()
    .toLowerCase();

const isoDate = (v) => {
  if (!v) return '';
  const m = String(v).match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : '';
};

const reconstructAbstract = (inv) => {
  if (!inv || typeof inv !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(inv)) {
    for (const pos of positions) words[pos] = word;
  }
  return cleanText(words.filter(Boolean).join(' '));
};

const isQuantText = (text = '') =>
  /\b(quant(itative)? finance|alpha factor|limit order book|order book|market microstructure|portfolio optimization|statistical arbitrage|high[- ]frequency trading|asset pricing|volatility forecasting|financial time series|stock return|algorithmic trading|factor investing|option pricing|derivatives pricing|hedging)\b/i.test(text);

async function fetchJson(url, timeout = 12000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, timeout = 35000, retries = 1) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(timeout),
      });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await sleep(4500);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    } catch (err) {
      if (attempt < retries) {
        await sleep(3000);
        continue;
      }
      throw err;
    }
  }
}

function parseArxivRss(xml, sourceId, defaultTopic, limit) {
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  const out = [];
  for (const block of blocks.slice(0, limit)) {
    const pick = (tag) => {
      const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      return m ? cleanText(m[1]) : '';
    };
    const link = pick('link');
    const arxivId = cleanArxivId(link || pick('guid'));
    const title = pick('title');
    if (!title || !arxivId) continue;
    const desc = pick('description').replace(/^arXiv:\S+\s+Announce Type:\s*\S+\s+Abstract:\s*/i, '');
    const pubRaw = pick('pubDate');
    const published = pubRaw ? isoDate(new Date(pubRaw).toISOString()) : '';
    const creator = pick('dc:creator');
    const authors = creator ? creator.split(/,\s*/).map(cleanText).filter(Boolean).slice(0, 8) : [];
    const cats = [...block.matchAll(/<category[^>]*>([^<]+)<\/category>/g)].map((m) => cleanText(m[1]));
    const primaryCat = cats[0] || '';
    const topics = new Set([defaultTopic]);
    if (cats.some((c) => c.startsWith('q-fin.'))) topics.add('quant');
    if (cats.some((c) => /^cs\.(AI|CL|LG|CV|MA)$/.test(c))) topics.add('ai');
    if (defaultTopic === 'ai' && isQuantText(`${title} ${desc}`)) topics.add('quant');
    out.push({
      id: `arxiv:${arxivId}`,
      arxivId,
      doi: '',
      title,
      authors,
      abstract: desc,
      published,
      topics: [...topics],
      sources: [sourceId],
      venue: primaryCat ? `arXiv ${primaryCat}` : 'arXiv',
      upvotes: 0,
      url: `https://arxiv.org/abs/${arxivId}`,
      pdf: `https://arxiv.org/pdf/${arxivId}.pdf`,
      github: '',
    });
  }
  return out;
}

function parseArxivEntries(xml, sourceId, defaultTopic) {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
  const out = [];
  for (const block of entries) {
    const pick = (tag) => {
      const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      return m ? cleanText(m[1]) : '';
    };
    const idUrl = pick('id');
    const arxivId = cleanArxivId(idUrl);
    const title = pick('title');
    if (!title || !arxivId) continue;
    const abstract = pick('summary');
    const published = isoDate(pick('published') || pick('updated'));
    const authors = [...block.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)]
      .map((m) => cleanText(m[1]))
      .filter(Boolean);
    const cats = [...block.matchAll(/<category[^>]*term="([^"]+)"/g)].map((m) => m[1]);
    const primaryCat = cats[0] || '';
    const doiMatch = block.match(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/);
    const doi = doiMatch ? cleanDoi(doiMatch[1]) : '';
    const topics = new Set([defaultTopic]);
    if (cats.some((c) => c.startsWith('q-fin.'))) topics.add('quant');
    if (cats.some((c) => /^cs\.(AI|CL|LG|CV|MA)$/.test(c))) topics.add('ai');
    if (defaultTopic === 'ai' && isQuantText(`${title} ${abstract}`)) topics.add('quant');

    out.push({
      id: `arxiv:${arxivId}`,
      arxivId,
      doi,
      title,
      authors: authors.slice(0, 8),
      abstract,
      published,
      topics: [...topics],
      sources: [sourceId],
      venue: primaryCat ? `arXiv ${primaryCat}` : 'arXiv',
      upvotes: 0,
      url: `https://arxiv.org/abs/${arxivId}`,
      pdf: `https://arxiv.org/pdf/${arxivId}.pdf`,
      github: '',
    });
  }
  return out;
}

async function fetchHuggingFace() {
  const rows = await fetchJson('https://huggingface.co/api/daily_papers?limit=40', 10000);
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const row of rows) {
    const paper = row.paper || {};
    const arxivId = cleanArxivId(paper.id || '');
    const title = cleanText(row.title || paper.title || '');
    if (!title || !arxivId) continue;
    const abstract = cleanText(row.summary || paper.summary || '');
    const published = isoDate(row.publishedAt || paper.publishedAt);
    const authors = (paper.authors || [])
      .map((a) => cleanText(a.name || a.user?.fullname || ''))
      .filter(Boolean)
      .slice(0, 8);
    const topics = ['ai'];
    if (isQuantText(`${title} ${abstract}`)) topics.push('quant');
    out.push({
      id: `arxiv:${arxivId}`,
      arxivId,
      doi: '',
      title,
      authors,
      abstract,
      published,
      topics,
      sources: ['hf'],
      venue: 'HF Daily Papers',
      upvotes: Number(paper.upvotes || 0),
      url: `https://huggingface.co/papers/${arxivId}`,
      pdf: `https://arxiv.org/pdf/${arxivId}.pdf`,
      github: paper.githubRepo || '',
    });
  }
  return out;
}

async function fetchArxivViaOpenAlex(subfieldId, sourceId, topic, venueLabel, limit) {
  const select = 'id,title,publication_date,doi,primary_location,open_access,authorships,abstract_inverted_index';
  const url = `https://api.openalex.org/works?filter=primary_location.source.id:S4306400194,topics.subfield.id:subfields/${subfieldId}&sort=publication_date:desc&per-page=${limit}&select=${select}`;
  const data = await fetchJson(url, 15000);
  const out = [];
  for (const w of data.results || []) {
    const title = cleanText(w.title || '');
    const landing = w.primary_location?.landing_page_url || '';
    const arxivId = cleanArxivId(landing.includes('arxiv.org') ? landing : (w.doi || '').replace(/^10\.48550\/arXiv\./i, ''));
    if (!title || !arxivId) continue;
    const abstract = reconstructAbstract(w.abstract_inverted_index);
    const authors = (w.authorships || []).map((a) => cleanText(a.author?.display_name || '')).filter(Boolean).slice(0, 8);
    const topics = [topic];
    if (topic === 'ai' && isQuantText(`${title} ${abstract}`)) topics.push('quant');
    out.push({
      id: `arxiv:${arxivId}`,
      arxivId,
      doi: cleanDoi(w.doi || ''),
      title,
      authors,
      abstract,
      published: isoDate(w.publication_date),
      topics,
      sources: [sourceId],
      venue: venueLabel,
      upvotes: 0,
      url: `https://arxiv.org/abs/${arxivId}`,
      pdf: `https://arxiv.org/pdf/${arxivId}.pdf`,
      github: '',
    });
  }
  return out;
}

async function fetchArxivAI() {
  try {
    const rss = await fetchText('https://rss.arxiv.org/rss/cs.CL+cs.AI+cs.LG', 12000, 0);
    const items = parseArxivRss(rss, 'arxiv-ai', 'ai', 60);
    if (items.length >= 10) return items;
  } catch {}
  try {
    const q = 'cat:cs.CL+OR+cat:cs.AI+OR+cat:cs.LG';
    const xml = await fetchText(
      `https://export.arxiv.org/api/query?search_query=${q}&sortBy=submittedDate&sortOrder=descending&max_results=60`,
      25000,
      0,
    );
    const items = parseArxivEntries(xml, 'arxiv-ai', 'ai');
    if (items.length) return items;
  } catch {}
  return fetchArxivViaOpenAlex('1702', 'arxiv-ai', 'ai', 'arXiv AI', 50);
}

async function fetchArxivQuant() {
  try {
    const rss = await fetchText('https://rss.arxiv.org/rss/q-fin.TR+q-fin.PM+q-fin.ST+q-fin.CP+q-fin.MF', 12000, 0);
    const items = parseArxivRss(rss, 'arxiv-quant', 'quant', 50);
    if (items.length >= 5) return items;
  } catch {}
  try {
    const q = 'cat:q-fin.TR+OR+cat:q-fin.PM+OR+cat:q-fin.ST+OR+cat:q-fin.CP+OR+cat:q-fin.MF';
    const xml = await fetchText(
      `https://export.arxiv.org/api/query?search_query=${q}&sortBy=submittedDate&sortOrder=descending&max_results=50`,
      25000,
      0,
    );
    const items = parseArxivEntries(xml, 'arxiv-quant', 'quant');
    if (items.length) return items;
  } catch {}
  return fetchArxivViaOpenAlex('2003', 'arxiv-quant', 'quant', 'arXiv q-fin', 40);
}

function mapOpenAlexWork(work, topic) {
  const title = cleanText(work.title || '');
  if (!title) return null;
  const doi = cleanDoi(work.doi || '');
  const venue = cleanText(work.primary_location?.source?.display_name || 'Journal');
  const url = work.primary_location?.landing_page_url || (doi ? `https://doi.org/${doi}` : work.id);
  const pdf = work.open_access?.oa_url || work.primary_location?.pdf_url || '';
  const authors = (work.authorships || [])
    .map((a) => cleanText(a.author?.display_name || ''))
    .filter(Boolean)
    .slice(0, 8);
  const abstract = reconstructAbstract(work.abstract_inverted_index);
  const published = isoDate(work.publication_date);
  const topics = [topic];
  if (topic === 'ai' && isQuantText(`${title} ${abstract}`)) topics.push('quant');
  return {
    id: doi ? `doi:${doi}` : `oa:${work.id.split('/').pop()}`,
    arxivId: '',
    doi,
    title,
    authors,
    abstract,
    published,
    topics,
    sources: ['journal'],
    venue,
    upvotes: 0,
    url,
    pdf: pdf && /\.pdf($|\?)/i.test(pdf) ? pdf : '',
    github: '',
  };
}

async function fetchJournals() {
  const select = 'id,title,publication_date,doi,primary_location,open_access,authorships,abstract_inverted_index';
  const urls = [
    // Flagship AI/ML journals: Nature Machine Intelligence, JMLR
    [
      'ai',
      `https://api.openalex.org/works?filter=type:article,primary_location.source.issn:2522-5839|1532-4435&sort=publication_date:desc&per-page=20&select=${select}`,
    ],
    // Nature & Science specifically on AI / LLMs / Foundation Models
    [
      'ai',
      `https://api.openalex.org/works?filter=type:article,primary_location.source.issn:1476-4687|1095-9203,title_and_abstract.search:%22large%20language%20model%22%20OR%20%22foundation%20model%22%20OR%20%22artificial%20intelligence%22&sort=publication_date:desc&per-page=12&select=${select}`,
    ],
    // Flagship Finance & Quant journals: JF, JFE, RFS, Quantitative Finance, J. Financial Markets
    [
      'quant',
      `https://api.openalex.org/works?filter=type:article,primary_location.source.issn:1540-6261|0304-405X|0893-9454|1469-7688|1386-4181&sort=publication_date:desc&per-page=25&select=${select}`,
    ],
  ];
  const results = await Promise.allSettled(
    urls.map(async ([topic, url]) => {
      const data = await fetchJson(url, 15000);
      return (data.results || []).map((w) => mapOpenAlexWork(w, topic)).filter(Boolean);
    }),
  );
  const items = [];
  let okCount = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      okCount++;
      items.push(...r.value);
    }
  }
  if (!okCount) throw new Error('All OpenAlex journal queries failed');
  return items;
}

function mergePapers(allItems) {
  const byKey = new Map();
  const titleIndex = new Map();

  for (const item of allItems) {
    const tKey = normTitle(item.title);
    const primaryKey = item.arxivId ? `arxiv:${item.arxivId}` : item.doi ? `doi:${item.doi}` : `t:${tKey}`;
    const existing = byKey.get(primaryKey) || (tKey ? titleIndex.get(tKey) : null);

    if (!existing) {
      const copy = { ...item, topics: [...new Set(item.topics)], sources: [...new Set(item.sources)] };
      byKey.set(primaryKey, copy);
      if (tKey) titleIndex.set(tKey, copy);
      continue;
    }

    existing.topics = [...new Set([...existing.topics, ...item.topics])];
    existing.sources = [...new Set([...existing.sources, ...item.sources])];
    if (item.upvotes > existing.upvotes) existing.upvotes = item.upvotes;
    if (!existing.arxivId && item.arxivId) existing.arxivId = item.arxivId;
    if (!existing.doi && item.doi) existing.doi = item.doi;
    if ((!existing.abstract || item.abstract.length > existing.abstract.length) && item.abstract) {
      existing.abstract = item.abstract;
    }
    if (!existing.authors.length && item.authors.length) existing.authors = item.authors;
    if (!existing.pdf && item.pdf) existing.pdf = item.pdf;
    if (!existing.github && item.github) existing.github = item.github;
    if (item.published && (!existing.published || item.published > existing.published)) {
      existing.published = item.published;
    }
    if (item.sources.includes('journal') && existing.venue.startsWith('arXiv')) {
      existing.venue = item.venue;
    }
  }

  return [...byKey.values()]
    .map((p) => ({
      ...p,
      topic: p.topics.includes('quant') && !p.topics.includes('ai') ? 'quant' : p.topics[0] || 'ai',
    }))
    .sort((a, b) => {
      if (b.published !== a.published) return b.published.localeCompare(a.published);
      if (b.upvotes !== a.upvotes) return b.upvotes - a.upvotes;
      return a.title.localeCompare(b.title);
    })
    .slice(0, 200);
}

async function main() {
  let previousItems = [];
  if (existsSync(OUTPUT)) {
    try {
      const prev = JSON.parse(readFileSync(OUTPUT, 'utf8'));
      if (Array.isArray(prev.items)) previousItems = prev.items;
    } catch {}
  }

  // Run arXiv queries sequentially with a polite 3.5s gap to respect arXiv's rate limit,
  // while Hugging Face and OpenAlex run concurrently.
  const runJob = async (id, label, fn) => {
    try {
      const items = await fn();
      if (!items.length) throw new Error('0 items returned');
      console.log(`[ok] ${id}: ${items.length} items`);
      return { meta: { id, label, ok: true, count: items.length }, items };
    } catch (err) {
      const carried = previousItems.filter((p) => Array.isArray(p.sources) && p.sources.includes(id));
      console.warn(`[warn] ${id} failed (${err?.message || err}); carried over ${carried.length} previous items`);
      return {
        meta: { id, label, ok: carried.length > 0, count: carried.length, cached: carried.length > 0 },
        items: carried,
      };
    }
  };

  const arxivChain = (async () => {
    const ai = await runJob('arxiv-ai', 'arXiv AI', fetchArxivAI);
    await sleep(3500);
    const quant = await runJob('arxiv-quant', 'arXiv 量化', fetchArxivQuant);
    return [ai, quant];
  })();

  const [hfRes, journalRes, [arxivAiRes, arxivQuantRes]] = await Promise.all([
    runJob('hf', 'HF Daily', fetchHuggingFace),
    runJob('journal', '顶刊精选', fetchJournals),
    arxivChain,
  ]);

  const ordered = [hfRes, arxivAiRes, arxivQuantRes, journalRes];
  const sources = ordered.map((r) => r.meta);
  const allItems = ordered.flatMap((r) => r.items);

  if (!allItems.length) {
    if (existsSync(OUTPUT)) {
      console.warn('All sources failed; keeping existing feed.json');
      return;
    }
    throw new Error('All paper sources failed and no existing feed.json found');
  }

  const items = mergePapers(allItems);
  const payload = {
    generatedAt: new Date().toISOString(),
    sources,
    items,
  };

  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, JSON.stringify(payload));
  const aiCount = items.filter((p) => p.topics.includes('ai')).length;
  const quantCount = items.filter((p) => p.topics.includes('quant')).length;
  console.log(`Wrote ${items.length} unique papers (AI: ${aiCount}, Quant: ${quantCount}) -> ${OUTPUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
