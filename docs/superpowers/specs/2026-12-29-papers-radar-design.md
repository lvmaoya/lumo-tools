# Frontier Papers Radar (`site/papers/`) Design Spec

**Date:** 2026-12-29  
**Focus:** AI / LLMs & Quantitative Finance  
**Theme:** Isolated Archival Paper / Academic Journal Print Theme (distinct from workbench, growth-notes, and A-share terminal)

## 1. Architecture

Zero-dependency static web tool integrated into `lumo-tools`:

- **Ingestion (`scripts/fetch-papers.mjs`)**: Native Node.js (20+) script using built-in `fetch`, pulling recent papers from four free, no-key sources:
  1. **Hugging Face Daily Papers** (`https://huggingface.co/api/daily_papers?limit=40`) — trending AI/LLM papers with community `upvotes` and GitHub/project URLs.
  2. **arXiv AI / LLMs** (`https://export.arxiv.org/api/query` for `cs.CL`, `cs.AI`, `cs.LG`) — latest preprints.
  3. **arXiv Quantitative Finance** (`https://export.arxiv.org/api/query` for `q-fin.TR`, `q-fin.PM`, `q-fin.ST`, `q-fin.CP`, `q-fin.MF`) — market microstructure, portfolio management, statistical finance, computational & mathematical finance.
  4. **OpenAlex Top Journals** (`https://api.openalex.org/works`) — recent peer-reviewed AI & quantitative finance articles from flagship venues (*Nature*, *Science*, *Nature Machine Intelligence*, *Journal of Finance*, *Journal of Financial Economics*, *Review of Financial Studies*, *Quantitative Finance*, *Management Science*).
- **Deduplication & Resilience**:
  - Normalize keys by `arxiv:<id>`, `doi:<doi>`, or normalized lowercase title.
  - Merge duplicate hits across sources (e.g. HF Daily Papers + arXiv) while preserving all source badges, `upvotes`, and links.
  - Each source runs independently with timeout + error capture; individual failures do not abort the run. If all sources fail, existing `site/papers/feed.json` is preserved untouched.
  - Cap retained feed at ~200 newest/highest-signal items to keep `feed.json` compact (~150–250 KB) for instant loading.
- **Automation (`.github/workflows/papers.yml`)**:
  - Daily cron at `00:00 UTC` (08:00 Asia/Shanghai) plus `workflow_dispatch`.
  - Runs `node scripts/fetch-papers.mjs`, commits `site/papers/feed.json` when changed, and pushes to `main` (which triggers existing `Publish Lumo` deployment).

## 2. Data Schema (`site/papers/feed.json`)

```json
{
  "generatedAt": "2026-12-29T02:00:00.000Z",
  "sources": [
    { "id": "hf", "label": "HF Daily", "ok": true, "count": 30 }
  ],
  "items": [
    {
      "id": "arxiv:2512.12345",
      "arxivId": "2512.12345",
      "doi": "",
      "title": "Paper Title",
      "authors": ["Author A", "Author B"],
      "abstract": "Clean single-paragraph abstract...",
      "published": "2026-12-24",
      "topic": "ai",
      "topics": ["ai"],
      "sources": ["hf", "arxiv-ai"],
      "venue": "arXiv cs.CL",
      "upvotes": 42,
      "url": "https://arxiv.org/abs/2512.12345",
      "pdf": "https://arxiv.org/pdf/2512.12345.pdf",
      "github": ""
    }
  ]
}
```

## 3. Isolated Academic Paper UI (`site/papers/`)

- **Visual Identity** (`site/papers/papers.css`, completely isolated):
  - Warm archival cotton paper canvas (`#f7f4ec`), subtle rule dividers (`#ded7c8`), deep charcoal ink (`#1d1b18`), graphite secondary text (`#5e584e`).
  - Editorial serif masthead and paper titles (`Georgia, "Songti SC", "Noto Serif SC", serif`), crisp sans controls, monospace IDs/dates.
  - Print-ink semantic accents: Prussian blue (`#23477c`) for AI/LLMs, terracotta vermilion (`#8f3822`) for Quantitative Finance, pine ink (`#1f5c4a`) for Peer-Reviewed Journals, and warm highlighter yellow (`#f7e8a8`) for matched subscription keywords.
- **Interactions** (`site/papers/papers.js`):
  - **Tabs**: 全部 / AI·大模型 / 量化金融 / 我的订阅 / 收藏夹.
  - **Filters**: Live keyword search (title/authors/abstract), source filter, sort (最新 / 热度), toggle "隐藏已读".
  - **Custom Keyword Subscriptions**: Pre-populated editable tags (`LLM`, `Agent`, `Reasoning`, `Alpha`, `Order Book`, `Portfolio`) persisted in `localStorage`; users can add/remove any keyword; matched terms are highlighted directly in paper titles/tags with pale yellow highlighter marks.
  - **Reading Actions**: Expand/collapse full abstract, favorite (`★`), mark read (`✓`), and 1-click links to original page, PDF, AlphaXiv (`https://www.alphaxiv.org/abs/<arxivId>`), and Connected Papers (`https://www.connectedpapers.com/main/<arxivId|doi>` / search URL).
- **Workbench Entry** (`site/index.html`, `site/studio.css`):
  - Add a 3rd card ("前沿论文雷达") with a dedicated printed academic journal cover thumbnail, preserving the workbench's existing light studio theme.

## 4. Verification Plan

1. Run `node scripts/fetch-papers.mjs` locally and verify generated `site/papers/feed.json` schema, item count, deduplication, and topic coverage (`ai` + `quant`).
2. Serve `site/` locally and verify in browser (desktop & mobile): paper print visual quality, tab/source/sort filtering, custom subscription add/remove + persistence + yellow highlight, favorite/read toggles, abstract expand/collapse, external link URLs, and zero console errors.
