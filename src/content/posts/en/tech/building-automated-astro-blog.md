---
title: Building an Automated Static Blog with Astro and Lightweight ESM Scripts
date: 2026-12-07
summary: "Behind the architecture of DK Notes: combining pure static Astro, native Node.js ESM data pipelines, and GitHub Actions for zero-maintenance daily publishing."
tags: [Astro, Static Site, Automation, Software Engineering]
---

A common pitfall when starting a technical or market-research blog is over-engineering: setting up databases, CMS backends, image hosts, and paid servers before publishing consistently—leaving maintenance overhead heavier than the writing itself.

**DK Notes** takes a **pure static + automated pipeline** approach where every article lives as a version-controlled Markdown file in Git.

## Why Astro + GitHub Pages

1. **Zero runtime overhead**: Every route compiles to static HTML with inlined CSS, avoiding extra stylesheet requests or heavy client-side framework hydration.
2. **Typed Content Collections**: Zod schemas validate the frontmatter of daily recaps, weekly reviews, and articles during `npm run build`, catching missing or malformed fields before deployment.
3. **Custom Remark plugin**: Markdown bodies contain only semantic placeholders like `<!-- market -->` and `<!-- movers -->`. Ten-day index sparklines, S&P 500 weight-proportioned treemaps, and interactive mover charts are rendered directly from structured frontmatter at build time—keeping data and presentation cleanly separated without heavy charting libraries.

## Engineering Principles of the Automated Pipeline

The daily and weekly report generators are written in native Node.js (ESM) around four practical constraints:

- **Decoupled data and prose**: Index levels, sector returns, and stock moves are fetched from market APIs and forcefully overwritten into frontmatter before saving. LLMs handle catalyst selection and narrative analysis only, eliminating numerical hallucinations.
- **Per-host rate limiting and local caching**: Each API domain has an independent request queue and minimum interval (for example, keeping Finnhub safely under 52 requests/minute), with daily JSON caching so retries never burn extra quota.
- **Intraday and holiday guards**: Market timestamps are converted to US Eastern Time; market holidays are skipped cleanly and intraday runs before the 16:05 ET close automatically fall back to the latest completed trading day.
- **Observability and low-cost delivery**: Local scheduled tasks verify a full `astro build` before pushing and send SMTP email alerts with log tails on any failure. Pushing to `main` triggers GitHub Actions to deploy statically.

The pipeline runs locally on Windows Task Scheduler today and can be moved to a Linux `cron` job without changing a single line of application code.
