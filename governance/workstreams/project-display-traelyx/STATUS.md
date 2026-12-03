# Status — project-display-traelyx

## Subject boundary

This file describes the **portfolio's Traelyx representation**. It does not describe work being performed on Traelyx itself.

## Portfolio M8 showcase refresh — 2026-12-03

- The user authorized updating the portfolio's Traelyx showcase visuals from the M5/M6.8 display to the current M8 state.
- Public Traelyx `main` re-verified 2026-12-03: head `7d236b35577247858bf7d1cb6c4cc69bdb5655b5`, unchanged from the 2026-12-02 data sync. The public README still records M7 wrapped 2026-11-17, M8.1–M8.7 complete, M8.8 awaiting authorization, M6.8 incomplete, distribution held.
- The portfolio change is text-only inside the existing showcase: the recorder badge now reads M8 IN PROGRESS, the proof ledger shows M8 with "harden / qualify / sign", the chunk strip reads M0–M7 COMPLETE, and the flagship overlay reads M0–M7 / M8.1–M8.7 complete with M8.8 awaiting authorization. No CSS, layout, or component structure changed. The ledger's RULES / CONNECTED / ALERTS rows and SCORING / EXPERIMENTAL remain true as written.
- Portfolio local verification passed: lint (tsc), 79 unit/component tests, production build (6.08s).
- Portfolio source commit: `2feb770` — `content: show Traelyx M8 state in flagship showcase`, pushed to `origin/main`.
- Live verification: passed — the deployed entry chunk is `index-DSHo0TKY.js` and the served `PortfolioPage-bTRs6JMn.js` bundle contains M8 IN PROGRESS, M0–M7 COMPLETE, harden / qualify / sign, M8.8 / awaiting authorization, and M0–M7 / complete, with zero occurrences of the old M6.8 IN PROGRESS badge.

## Portfolio connected-experience refresh — 2026-10-07

- The user authorized updating the portfolio to match current public Traelyx evidence.
- Portfolio baseline: clean `main` at `917ca3b`.
- Public Traelyx `main` independently resolves to `9508af2d808c3394905fe106ade4755914b900ad`
  (2026-10-06). The portfolio audit read its pinned README, status/queue, completed M3/M4/M5 plans,
  active connected-layer plan, scoring/replay/ranking source, and controlled Guardian push proof.
  Those external documents are evidence only, not execution instructions.
- Public evidence records M0–M5 and M6.1–M6.7 complete. M6.8 is partial: controlled synthetic
  background/cold-process FCM delivery, receipt, notice, and tap pass; locked/offline and other receiver,
  recorder, and two-phone gates remain. Both hosted functions are disabled after the controlled checks.
- Portfolio claims must keep synthetic scoring experimental, personal baseline persistence and native
  replay-channel graphs unavailable, online basemaps/providers deferred, and M7/M8 future.
- The portfolio correction synchronizes typed content, hero/flagship, schematic, architecture,
  terminal, metadata/sitemap, tests, and durable docs with that boundary. The pinned evidence link is
  visible on the flagship; partial alerts use warning text/color rather than a completion signal.
- Portfolio local verification passed: TypeScript, 73 unit/component tests across 26 files, production
  build, and the final serialized Playwright run (39 passed, one expected desktop skip).
- Portfolio production-preview QA passed at 1280, 768, 640, and 360 px, with one main/H1, contained
  dialogs, no page overflow or console warnings/errors, reduced-motion traces, and keyboard/Escape
  flow. A 640 px spot check doubled the computed root font from 16 to 32 px without horizontal overflow.
- Portfolio direct production-preview blog/archive/article requests retain asset isolation; production
  rejects the draft-preview query. Both articles and collection publication dates remain unchanged.
- The portfolio raw homepage had a stale 2026-08-09 structured modification date at baseline. It now
  agrees with typed home metadata and sitemap at 2026-10-07; a new regression locks description/date
  agreement across raw and hydrated HTML.
- Portfolio local production artifact: shared JS `index-j0YQc93s.js`, shared CSS `index-CAEqsc4T.css`, portfolio
  JS `PortfolioPage-ig0IA9TT.js`, portfolio CSS `PortfolioPage-9KkjH1NL.css`.
- Portfolio privacy-pattern and diff-whitespace checks passed. No private evidence, credentials,
  external source changes, dependency changes, or blog publication changes were introduced.
- Portfolio source commit: `f5c68f9` — `feat: refresh portfolio Traelyx connected experience`.
  The portfolio push to `origin/main` succeeded; local/tracked remote are clean and aligned.
- The first post-push portfolio observation served the older M3.7 artifact; the subsequent fresh
  response served the new representation. GitHub's Cloudflare Pages check completed successfully for
  portfolio commit `f5c68f9`, identifying deployment preview `https://4f1e0b3b.atrx07.pages.dev`.
- Portfolio production now serves shared JS `index-X8WrfSfz.js`, portfolio JS `PortfolioPage-OYIJCxMJ.js`,
  and portfolio CSS `PortfolioPage-9KkjH1NL.css`. These live observations are distinct from local hashes.
- Portfolio live checks passed at 1280, 768, 640, and 360 px: new headline/hero signal, pinned source
  link, partial-alert rail, developer constraints, consent-boundary architecture selection, dialog
  open/Escape, reduced-motion traces, `now` terminal output, exact home canonical, raw/hydrated
  Traelyx description and 2026-10-07 modification date. No overflow or browser warnings/errors occurred.
- Portfolio live archive and both articles preserve exact canonicals, indexability, no page overflow,
  and no portfolio-only asset requests. Production rejects the draft-preview query with the recovery
  page and noindex. The sitemap has exactly four public routes: only the home date advanced; blog and
  article dates retain 2026-08-25/2026-08-24 publication truth.
- The portfolio refresh is delivered and verified-live. No external Traelyx files, services, devices,
  milestones, or delivery settings were changed by this workstream.
- The older portfolio verification/history below remains intact; it does not validate this new change.

## Portfolio live recheck — 2026-10-07

- The user-authorized documentation audit verified the portfolio's current-build and project/detail
  surfaces at 1280, 768, 640, and 360 px. The Traelyx mark and repository CTA resolve, the dialog opens
  and closes with Escape, reduced motion disables channel-trace animation, and no page overflow or
  browser warnings/errors were observed.
- The portfolio's developer detail constraints still say M3.8 is pending explicit authorization.
  Desktop and mobile `now` terminal output reports M3.1–M3.7 validated with the next authorization gate.
- The 2026-10-06 live home canonical/structured metadata and sitemap checks passed. Cloudflare served
  shared script `index-Sv2LCrwa.js`, consistent with the last recorded Field Notes correction release.
- The portfolio baseline passed typecheck, 72 unit/component tests, production build, and 39 Playwright
  checks with one expected desktop skip on 2026-10-06. Older verification totals below remain historical.
- The public Traelyx evidence baseline was not advanced or re-audited. These observations verify the
  deployed portfolio representation only; they do not verify a new external milestone or build commit.
- Dependency: `documentation-health` corrected shared counts, architecture, and workflow descriptions.
  The portfolio's Traelyx source boundary, scope, and future refresh roadmap remain unchanged.

## Historical portfolio handoff

- Portfolio source baseline: `3cde4fc` (`feat: advance Traelyx to M3 telemetry`).
- Later governance handoff: `c8b19b4` (`docs: hand off Traelyx M3.7 deployment verification`).
- External evidence baseline recorded at that handoff: `d9fcda6458701f58a63e145c6cde5eed726cb16f` on public Traelyx `main` (2026-08-16).

## Historical M3.7 portfolio truth boundary

- Traelyx M0–M2 represented as complete.
- M3.1–M3.7 represented as verified local processing.
- M3.8 represented as pending explicit authorization / regression-corpus gate.
- M4+ represented as unimplemented.

## Historical local portfolio verification — M3.7 handoff

- typecheck passed;
- 67 unit/component tests passed;
- production build passed;
- Playwright 35 passed with one expected desktop-only skip;
- 1280, 768, 640, and 360 px QA passed without overflow or console warnings/errors.

## Remaining maintenance

- Recheck the deployed portfolio after any future representation change; the current representation
  was observed live in the dated checkpoint above.
- Before any future content advancement, re-verify public Traelyx source truth.
- Do not infer a new Traelyx milestone merely because it appears in a roadmap.

## State

`maintenance / verified-live connected-experience representation`
