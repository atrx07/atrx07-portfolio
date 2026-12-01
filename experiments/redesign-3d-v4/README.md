# redesign-3d-v4 — Swarm overlay on the real portfolio (experiment)

A simulated swarm of cursors that **builds the real portfolio's hero, then tours
the finished page pointing things out** — mounted as an overlay on the actual
main components, not a rebuild of them. An experiment only: it never touches
the main portfolio, and nothing here is committed or pushed by the experiment
itself; local run first, push only on the user's explicit approval.

## The architecture (2026-11-03 overlay redirect)

Rebuilding the full TypeScript-heavy portfolio was a bad idea — the main
components already carry the heavy elements and their own animations. So v4
mounts them as-is and the swarm becomes an overlay:

- **Real components, live imports** — `src/App.tsx` renders Header, Hero,
  Flagship, ProjectLab, ArchitecturePlayground, ExperimentRack,
  PortfolioTerminal, CapabilityMap, FieldNotes, Contact, Footer, and
  CommandPalette imported live from `src/` (data too — never copied), with
  main's own hooks (`useVisitorMode`, `useDiscovery`, `useSignalMode`,
  `useSignalAudio`). Main's styles render the page: `src/style.css` imports
  `src/styles/globals.css` + `src/styles/portfolio.css` live, and v4's own
  Tailwind v3 setup (config mirrors main's theme) generates the utilities
  main's components use. The one deliberate omission: PortfolioPage's
  page-level GSAP reveal pass (`[data-reveal]` fade-ins + `.motion-visual`
  scrubs) is not wired, because it would animate the same elements the
  swarm builds. Section components' own internal animations (Flagship's GSAP
  pin/scrub, Hero's reveal classes, the terminal engine) stay intact.
- **Swarm (locked, approved 2026-11-03)** — 16 cursors, distinct muted colors
  stable per cursor, 5 permanent motion archetypes (dasher, glider,
  hesitator, precise, wanderer), momentum continuity at verb handoffs, Figma
  verbs (draw → select → fill/type → nudge), minimal HUD (top hairline +
  `n / 9` counter + fading text buttons), no debug tags, honest quiet
  "simulated swarm" note.
- **Act 1 — the swarm builds ONLY the hero** — 9 jobs: kicker, title,
  portrait, support line (typed), the two CTAs (showpieces, below), mode
  switch, boot copy, current-build module. Everything below the hero renders
  normally from the first paint.
- **Act 2 — the two CTA showpieces** — "Explore systems" gets a MARQUEE
  SELECT: a cursor drags a Figma-style selection rectangle around the
  button's future spot, then builds the button inside it (outline → fill →
  label types in). "GitHub" gets a DRAG FROM A COMPONENT CONTAINER: a small
  components tray appears at the bottom-center, a cursor drags the button
  out with a visible ghost, drops it into place, and it settles with a tiny
  overshoot + alignment-guide flash. Other buttons on the page are NOT
  swarm-built; they render normally.
- **Act 3 — roaming attention directors** — after the hero completes, the
  cursors stop building and tour the page: they pick focus-worthy elements
  actually in (or near) the viewport (flagship nodes/visual, project slices,
  architecture nodes, terminal window, capability groups, about copy,
  contact actions, header actions), glide to them with archetype motion,
  dwell 1.4–2.6s behind a soft highlight ring + underline sweep, then move
  on. Max 2 concurrent gestures, loop gently and indefinitely.

## Hero gating (no main file touched)

The Hero mounts inside a `.hero-build-scope` wrapper. While `.building` is
present, v4-side CSS hides each hero element with `visibility: hidden` —
layout preserved (so the swarm can measure every target rect), no hero-owned
animation suppressed or fought. As the swarm finishes a job it fires
`onJobReveal` and App adds `.hero-revealed-<jobId>`, lifting that element's
hiding rule. Fills and types set their initial clip/empty-text synchronously
BEFORE the callback, so no full-content frame can flash. Interactive controls
(mode switch) are never clip-manipulated — they reveal whole on select.
After the last job, `.building` drops and the hero is exactly main's hero.
If the user scrolls past the hero mid-build, unfinished jobs complete
invisibly so the hero is always whole on scroll-back.

## Roaming rules

- Targets recompute from elements in/near the viewport (200px margin) as the
  user scrolls; offscreen targets are never picked.
- Max 2 concurrent focus gestures; a visited target stays out of rotation
  for 20s.
- The overlay is `pointer-events: none` throughout — gestures are purely
  visual and never intercept clicks, hovers, or scrolling.
- On pointerdown/keydown, roaming yields (cursors drift aside, rings hide)
  and resumes after 3s idle. An open `<dialog>` (command palette, project
  detail) pauses roaming the same way.
- Reduced-motion and coarse-pointer devices get no swarm at all: the hero
  renders finished, no layer mounts.

## Honesty

Content exists in the initial DOM in reading order; animation only presents
it. A quiet "simulated swarm" note, Skip build, Replay, and Pause controls
are always available. No fake metrics, no invented claims — they come free
by reusing main's copy: SecureScope is an AI-assisted prototype (not a
scanner), Traelyx M6.8 is partial (never "M6 complete"). No college name,
age/DOB, phone, or address anywhere.

## Run

```bash
npm install   # v4's own node_modules (react-router-dom, framer-motion,
              # lucide-react, gsap, Tailwind v3 for main's utilities)
npm run dev   # http://127.0.0.1:4183
npm test      # vitest: hero jobs, button treatments, roaming ranking
npm run build # tsc --noEmit + vite build
```

Main runs on 4173 for side-by-side comparison (`pnpm install` first if
needed, globally-installed pnpm, lockfile untouched). Never edit `src/`,
`index.html`, `public/`, or root configs from this experiment; never commit
or push from here.
