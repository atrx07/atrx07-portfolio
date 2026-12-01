/** Page-wide build choreography for the overlay architecture.
 *
 * The swarm no longer rebuilds the page: the real main components render
 * as-is, and the swarm is an overlay that builds the hero first (Act 1),
 * gives the two hero CTAs showpiece treatments, then builds EVERY other
 * section on arrival as the visitor scrolls (debate round 4, owner
 * mandate: every static element built by the swarm, hero at reference
 * pace), and tours between builds (see roaming.ts).
 *
 * GATING (no main edits): the real components render fully formed, but
 * v4's App wraps each section in a scope (`.hero-build-scope` for the
 * hero, `.section-build-scope.section-<id>` for the rest), whose CSS
 * hides each build unit (visibility: hidden — layout preserved, so
 * rects stay measurable and nothing shifts on reveal) until the swarm's
 * onJobReveal callback adds the unit's revealed class to the scope.
 * Fill/type performances set their initial clip/empty-text
 * synchronously BEFORE firing onJobReveal, so no full-content frame
 * can ever flash. After a section completes, App drops `.building`
 * for that scope and the section is just the normal main section.
 * Untriggered sections are NEVER hidden: a section arms (gates) only
 * when its top comes within 600px below the viewport bottom, so a
 * section the visitor never approaches is never a hidden trap.
 *
 * Unit kinds and their verb performances:
 * - fill:   draw → select → fill (clip wipe) → nudge (hero only)
 * - type:   draw → type (per-line parallel, cursor at each caret) → nudge
 * - reveal: draw → select (reveal + pulse; for interactive controls
 *           whose children must never be clip-manipulated)
 * - marquee: marquee (cursor drags a Figma selection square) → buildin
 *           (button wipes in inside the square, label rises) → nudge
 * - drag:   drag (palette appears, cursor drags a button ghost out of
 *           it and drops it in place) → settle (overshoot + guides)
 * - wipe:   draw (clip tracks the wire, title-style) → fill (instant
 *           complete; the wipe already ran during draw) — section
 *           headlines, no nudge
 * - line:   line (wire grows along the connector, ~500ms) — the
 *           architecture flow connectors, revealed whole at the end
 * - term:   term (types a read-only command into the REAL terminal
 *           input via the real engine, never fake text)
 *
 * Cursor character is unchanged from the approved standard: 16 distinct
 * vivid colors stable per cursor, 5 permanent motion archetypes, and
 * momentum continuity at every handoff (see cursorMath.ts).
 */

export type JobKind =
  | 'fill'
  | 'type'
  | 'reveal'
  | 'marquee'
  | 'drag'
  | 'wipe'
  | 'line'
  | 'term';

export type SectionId =
  | 'hero'
  | 'flagship'
  | 'projects'
  | 'architecture'
  | 'experiments'
  | 'terminal'
  | 'capability'
  | 'about'
  | 'contact'
  | 'footer';

/** Build priority inside a section: the queue drains headline first,
 *  then lead units, then body, then chips — so a section's first
 *  completion is always its headline (or the closest thing to it). */
export type UnitPriority = 'headline' | 'lead' | 'body' | 'chip';

export interface BuildJob {
  id: string;
  section: SectionId;
  /** CSS selector of the element (resolved live; layout is
   *  preserved while gated, so rects are measurable pre-reveal). */
  to: string;
  kind: JobKind;
  /** How many swarm cursors converge on this job. */
  cursors: number;
  /** Queue priority inside the section (hero jobs: 'lead' default). */
  priority: UnitPriority;
}

const job = (
  id: string,
  to: string,
  kind: JobKind,
  cursors: number,
  priority: UnitPriority = 'lead',
): BuildJob => ({ id, section: 'hero', to, kind, cursors, priority });

const sectionJob = (
  section: SectionId,
  id: string,
  to: string,
  kind: JobKind,
  cursors: number,
  priority: UnitPriority,
): BuildJob => ({ id, section, to, kind, cursors, priority });

/** All hero build jobs, in performance order. Debate round 1, item 7:
 *  the CTA showpieces follow the title directly (title→CTA dependency),
 *  then the portrait, support, and bottom row. Debate round 4, B2:
 *  the support paragraph types per-line in parallel (3 cursors, one
 *  per line) instead of one cursor paying the whole ~11.8s pole. */
export const HERO_JOBS: BuildJob[] = [
  job('hero-kicker', '.hero-kicker', 'fill', 1, 'lead'),
  job('hero-title', '#hero-title', 'fill', 2, 'headline'),
  // Act 2 showpieces: the two hero CTAs, immediately after the title.
  job('hero-cta-marquee', '.hero-actions > a:first-child', 'marquee', 2, 'lead'),
  job('hero-cta-drag', '.hero-actions > a:last-child', 'drag', 2, 'lead'),
  job('hero-portrait', '.hero-identity', 'fill', 2, 'body'),
  job('hero-support', '.hero-support', 'type', 3, 'body'),
  job('hero-mode', '.hero-bottom .mode-switch', 'reveal', 1, 'chip'),
  job('hero-boot', '.boot-copy', 'fill', 1, 'chip'),
  job('hero-current', '.current-build', 'fill', 1, 'chip'),
];

/** Section units, in page order (debate round 4, B3; enumeration from
 *  researchers' coverage map, intel-r2-round4.md). Selectors are the
 *  real main components' own classes — never edited, only gated.
 *  Interactive controls are 'reveal' (never clip-manipulated);
 *  headlines are 'wipe' (clip tracks the wire); connectors are
 *  'line'; long copy is 'type' (per-line parallel). */
export const SECTION_JOBS: BuildJob[] = [
  // Flagship #now — the pinned VISUAL (.flagship-visual) builds
  // LAST, after the pin releases (B11: non-pinned parts first,
  // pinned visual after the pin releases; the headline itself builds
  // FIRST — the settled headline-first condition demands the
  // flagship headline complete within ~3s of arrival-pause, which
  // only the visual-wait reading satisfies). The layer gates the
  // visual's start on the title's pinned state; the watchdog cap is
  // the safety net if a visitor pauses mid-section with the pin
  // engaged. Strip node buttons are
  // bare <button> children of .architecture-nodes (no node class);
  // the proof-side articles share .proof-side, so the plain side
  // excludes .proof-side--next. Readout types only its <p> detail
  // (the label/strong are live-region chrome, not typed copy).
  sectionJob('flagship', 'flagship-title', '.flagship-title', 'wipe', 2, 'headline'),
  sectionJob('flagship', 'flagship-node-0', '.architecture-strip .architecture-nodes > button:nth-child(1)', 'reveal', 1, 'lead'),
  sectionJob('flagship', 'flagship-node-1', '.architecture-strip .architecture-nodes > button:nth-child(2)', 'reveal', 1, 'lead'),
  sectionJob('flagship', 'flagship-node-2', '.architecture-strip .architecture-nodes > button:nth-child(3)', 'reveal', 1, 'lead'),
  sectionJob('flagship', 'flagship-node-3', '.architecture-strip .architecture-nodes > button:nth-child(4)', 'reveal', 1, 'lead'),
  sectionJob('flagship', 'flagship-readout', '.architecture-strip .architecture-readout > p', 'type', 2, 'body'),
  sectionJob('flagship', 'flagship-proof-main', '.proof-bento > .proof-main', 'fill', 1, 'body'),
  sectionJob('flagship', 'flagship-proof-side', '.proof-bento > article.proof-side:not(.proof-side--next)', 'fill', 1, 'body'),
  sectionJob('flagship', 'flagship-proof-next', '.proof-bento > .proof-side--next', 'fill', 1, 'body'),
  sectionJob('flagship', 'flagship-visual', '.flagship-visual', 'fill', 2, 'lead'),
  // ProjectLab #projects — slices are ONE job each (R2 condition for
  // the ≤10s budget: sub-parts reveal WITH the wipe, never as jobs).
  // data-project-slug selectors, not nth-child: the filter can reorder
  // or hide slices, but a slug always names the same project.
  sectionJob('projects', 'projects-heading', '#projects .section-heading', 'wipe', 2, 'headline'),
  sectionJob('projects', 'projects-filters', '#projects .project-filters', 'reveal', 1, 'chip'),
  sectionJob('projects', 'projects-slice-traelyx', '#projects .project-slice[data-project-slug="traelyx"]', 'fill', 1, 'lead'),
  sectionJob('projects', 'projects-slice-neuraloc', '#projects .project-slice[data-project-slug="neuraloc"]', 'fill', 1, 'lead'),
  sectionJob('projects', 'projects-slice-voidchat', '#projects .project-slice[data-project-slug="voidchat"]', 'fill', 1, 'lead'),
  sectionJob('projects', 'projects-slice-aveline', '#projects .project-slice[data-project-slug="aveline"]', 'fill', 1, 'lead'),
  sectionJob('projects', 'projects-slice-styleforge', '#projects .project-slice[data-project-slug="styleforge"]', 'fill', 1, 'lead'),
  sectionJob('projects', 'projects-slice-securescope', '#projects .project-slice[data-project-slug="securescope"]', 'fill', 1, 'lead'),
  sectionJob('projects', 'projects-slice-atrxinstadown', '#projects .project-slice[data-project-slug="atrxinstadown"]', 'fill', 1, 'lead'),
  // ArchitecturePlayground #architecture — connectors need the NEW
  // line-draw verb (~500ms); nodes are interactive (reveal). Lines
  // live INSIDE each node wrap (after its button), not as flow
  // children. Default tab is traelyx: 4 nodes, 3 lines.
  sectionJob('architecture', 'architecture-heading', '#architecture .section-heading', 'wipe', 2, 'headline'),
  sectionJob('architecture', 'architecture-tabs', '#architecture .architecture-project-tabs', 'reveal', 1, 'chip'),
  sectionJob('architecture', 'architecture-node-0', '#architecture .architecture-flow .architecture-node-wrap:nth-child(1) .architecture-node', 'reveal', 1, 'lead'),
  sectionJob('architecture', 'architecture-node-1', '#architecture .architecture-flow .architecture-node-wrap:nth-child(2) .architecture-node', 'reveal', 1, 'lead'),
  sectionJob('architecture', 'architecture-node-2', '#architecture .architecture-flow .architecture-node-wrap:nth-child(3) .architecture-node', 'reveal', 1, 'lead'),
  sectionJob('architecture', 'architecture-node-3', '#architecture .architecture-flow .architecture-node-wrap:nth-child(4) .architecture-node', 'reveal', 1, 'lead'),
  sectionJob('architecture', 'architecture-line-0', '#architecture .architecture-flow .architecture-node-wrap:nth-child(1) .flow-line', 'line', 1, 'body'),
  sectionJob('architecture', 'architecture-line-1', '#architecture .architecture-flow .architecture-node-wrap:nth-child(2) .flow-line', 'line', 1, 'body'),
  sectionJob('architecture', 'architecture-line-2', '#architecture .architecture-flow .architecture-node-wrap:nth-child(3) .flow-line', 'line', 1, 'body'),
  sectionJob('architecture', 'architecture-detail', '#architecture .architecture-detail', 'fill', 1, 'body'),
  // ExperimentRack — one parallel wave of 7 rows.
  sectionJob('experiments', 'experiments-heading', '.experiment-rack .rack-heading', 'wipe', 2, 'headline'),
  sectionJob('experiments', 'experiments-row-0', '.experiment-rack .experiment-list > article:nth-child(1)', 'fill', 1, 'lead'),
  sectionJob('experiments', 'experiments-row-1', '.experiment-rack .experiment-list > article:nth-child(2)', 'fill', 1, 'lead'),
  sectionJob('experiments', 'experiments-row-2', '.experiment-rack .experiment-list > article:nth-child(3)', 'fill', 1, 'lead'),
  sectionJob('experiments', 'experiments-row-3', '.experiment-rack .experiment-list > article:nth-child(4)', 'fill', 1, 'lead'),
  sectionJob('experiments', 'experiments-row-4', '.experiment-rack .experiment-list > article:nth-child(5)', 'fill', 1, 'lead'),
  // The rack renders exactly 5 rows (src/data/profile.ts `experiments`
  // has 5 entries). R2's coverage map said 7; rows 5–6 were phantom
  // units whose selectors never resolved, so the per-unit watchdog
  // force-completed them ~5s after load — revealing content in a
  // section that had never triggered (never-a-prebuilt-frame hole).
  // Do NOT re-add rows without verifying the live row count.
  // PortfolioTerminal #terminal — demo runs the REAL engine. The
  // intro's first <p> is the eyebrow; the copy is the second <p>.
  sectionJob('terminal', 'terminal-heading', '#terminal .terminal-intro > h2', 'wipe', 2, 'headline'),
  sectionJob('terminal', 'terminal-copy', '#terminal .terminal-intro > p:nth-of-type(2)', 'type', 2, 'body'),
  sectionJob('terminal', 'terminal-cloud', '#terminal .terminal-command-cloud', 'reveal', 1, 'chip'),
  sectionJob('terminal', 'terminal-window', '#terminal .terminal-window', 'fill', 2, 'lead'),
  sectionJob('terminal', 'terminal-demo', '#terminal .terminal-window input', 'term', 1, 'lead'),
  // CapabilityMap — 5 groups, no logo wall.
  // CapabilityMap's heading is a div.capability-heading, NOT a
  // .section-heading (verified against the live DOM). The old selector
  // never resolved, so the unit was a phantom: never hidden by the
  // gate, never wireframed, watchdog force-completed at ~5s.
  sectionJob('capability', 'capability-heading', '.capability-map .capability-heading', 'wipe', 2, 'headline'),
  sectionJob('capability', 'capability-group-0', '.capability-map .capability-grid > article:nth-child(1)', 'fill', 1, 'lead'),
  sectionJob('capability', 'capability-group-1', '.capability-map .capability-grid > article:nth-child(2)', 'fill', 1, 'lead'),
  sectionJob('capability', 'capability-group-2', '.capability-map .capability-grid > article:nth-child(3)', 'fill', 1, 'lead'),
  sectionJob('capability', 'capability-group-3', '.capability-map .capability-grid > article:nth-child(4)', 'fill', 1, 'lead'),
  sectionJob('capability', 'capability-group-4', '.capability-map .capability-grid > article:nth-child(5)', 'fill', 1, 'lead'),
  // FieldNotes #about — portrait + copy + principle + controls.
  sectionJob('about', 'about-portrait', '#about .field-note-portrait', 'fill', 2, 'lead'),
  sectionJob('about', 'about-heading', '#about .field-note-copy > h2', 'wipe', 2, 'headline'),
  // about-identity carries a <strong> child, so it is NOT type-safe
  // (a type step would destroy the formatting) — it wipes instead.
  sectionJob('about', 'about-identity', '#about .about-identity', 'wipe', 2, 'body'),
  sectionJob('about', 'about-principle', '#about .field-note-copy blockquote', 'type', 1, 'body'),
  // Carousel controls are .carousel-controls (not .field-note-controls).
  sectionJob('about', 'about-controls', '#about .carousel-controls', 'reveal', 1, 'chip'),
  // Contact #contact — CTA row is one unit (row-ring fix, item 16:
  // the unit targets the row and reveals it whole, never clipped).
  // The inner's first <p> is the eyebrow; the copy is the second <p>.
  sectionJob('contact', 'contact-heading', '#contact .contact-inner > h2', 'wipe', 2, 'headline'),
  sectionJob('contact', 'contact-copy', '#contact .contact-inner > p:nth-of-type(2)', 'type', 2, 'body'),
  sectionJob('contact', 'contact-actions', '#contact .contact-actions', 'reveal', 2, 'lead'),
  sectionJob('contact', 'contact-links', '#contact .contact-links', 'reveal', 1, 'chip'),
  sectionJob('contact', 'contact-backdrop', '#contact .contact-backdrop', 'wipe', 1, 'body'),
  // Footer — bench lifts for this build (never dims below the signed
  // 0.117 floor, so the bench moves, not fades). The wordmark is
  // .wordmark, the links are the footer's bare inner <div>, the
  // tagline is the inner <p>.
  sectionJob('footer', 'footer-wordmark', '.site-footer .wordmark', 'fill', 1, 'headline'),
  sectionJob('footer', 'footer-links', '.site-footer .footer-inner > div', 'reveal', 1, 'chip'),
  sectionJob('footer', 'footer-tagline', '.site-footer .footer-inner > p', 'wipe', 1, 'body'),
];

/** Every build unit, page order: hero first, then sections. The HUD
 *  denominator is this list's length — a REAL count of real units,
 *  never a rounded or invented number. */
export const ALL_UNITS: BuildJob[] = [...HERO_JOBS, ...SECTION_JOBS];

/** Units per section, in queue order (headline → lead → body → chip
 *  within each section, stable by declaration order inside a tier). */
export const SECTION_UNITS: Record<SectionId, BuildJob[]> = (() => {
  const out = {} as Record<SectionId, BuildJob[]>;
  const sections: SectionId[] = [
    'hero', 'flagship', 'projects', 'architecture', 'experiments',
    'terminal', 'capability', 'about', 'contact', 'footer',
  ];
  const tier: Record<UnitPriority, number> = { headline: 0, lead: 1, body: 2, chip: 3 };
  for (const s of sections) {
    const units = ALL_UNITS.filter((u) => u.section === s);
    out[s] = units
      .map((u, i) => ({ u, i }))
      .sort((a, b) => tier[a.u.priority] - tier[b.u.priority] || a.i - b.i)
      .map(({ u }) => u);
  }
  return out;
})();

/** Page order of sections (hero first). */
export const SECTION_ORDER: SectionId[] = [
  'hero', 'flagship', 'projects', 'architecture', 'experiments',
  'terminal', 'capability', 'about', 'contact', 'footer',
];

/** Human label per section, for the HUD (overlay-side only — main
 *  copy is never edited). */
export const SECTION_LABEL: Record<SectionId, string> = {
  hero: 'the hero',
  flagship: 'Now building',
  projects: 'Projects',
  architecture: 'Architecture',
  experiments: 'Experiments',
  terminal: 'Terminal',
  capability: 'Capabilities',
  about: 'About',
  contact: 'Contact',
  footer: 'Footer',
};

/** Per-section build budgets (debate round 4, settled): the time a
 *  section's build may take on an ordinary run, measured from its
 *  trigger (arrival-pause) to its last unit's reveal. */
export const SECTION_BUDGET_MS: Record<SectionId, number> = {
  hero: 8000,
  flagship: 12000,
  projects: 10000,
  architecture: 6000,
  experiments: 6000,
  terminal: 6000,
  capability: 6000,
  about: 6000,
  contact: 6000,
  footer: 5000,
};

/** Per-section watchdog caps (debate round 4, B10 — settled values):
 *  cap = budget + 50% for every section. The budgets here are the
 *  RE-SIGNED bars (debate round 4 / round 4d): contact ≤10s, terminal
 *  ≤10s, about ≤8s, footer ≤5s — A2's round-4e ruling restored the
 *  rule for the four sections whose caps had fallen to ≤ their
 *  re-signed budgets (contact 8s, terminal 9s, about 8s at the line,
 *  footer 5s at the line), which would have force-completed a section
 *  before its legitimate build time and truncated the budget
 *  re-measure. NOTE: SECTION_BUDGET_MS still holds the pre-re-sign
 *  code values for those sections — the cap = re-signed budget + 50%
 *  relationship is pinned in choreography.test.ts against the
 *  re-signed table, not against SECTION_BUDGET_MS. A cap-fire
 *  force-completes THAT section only — never the page — and clocks
 *  pause while the section is suspended. There is NO global
 *  wall-clock cap anymore (round-3b's 60s cap is superseded: a
 *  visitor reading section 3 for 30s must not return to a
 *  force-completed section). */
export const SECTION_CAP_MS: Record<SectionId, number> = {
  hero: 12000,
  flagship: 18000,
  projects: 15000,
  architecture: 9000,
  experiments: 9000,
  terminal: 15000,
  capability: 9000,
  about: 12000,
  contact: 15000,
  footer: 7500,
};

/** Wire visibility floor (debate round 4): a wire must be visible
 *  for at least this long before its element reveals — a wire that
 *  flashes for one frame is a pop, not a build. */
export const WIRE_VISIBLE_FLOOR_MS = 300;

/** Section-arm distance (debate round 4): a section gates (arms) when
 *  its top comes within this many px below the viewport bottom, so
 *  it is hidden before the visitor can see it — but never before
 *  it is approached. Untriggered sections are never hidden. */
export const SECTION_ARM_PX = 600;

/** Back-compat alias: the swarm engine iterates JOBS. */
export const JOBS: BuildJob[] = HERO_JOBS;

/** Merged-chain jobs (debate round 3, R4): the fill-kind jobs in the
 *  TAIL (after the showpieces) run draw→select→fill as one continuous
 *  performance with one think beat, not three step boundaries. The
 *  head jobs are untouched: kicker keeps separate steps, title gets
 *  the R3 concurrent wipe instead. Wire-first grammar intact — the
 *  wire appears, then the fill; merging wire-into-fill so the wire
 *  never reads is vetoed and never happens here. Pure data. */
export const CHAIN_MERGED_JOB_IDS: ReadonlySet<string> = new Set([
  'hero-portrait',
  'hero-boot',
  'hero-current',
  // Debate round 4 (pace fix, probed): the two showpiece jobs join
  // the chain — the same crew carries through marquee→buildin→nudge
  // and drag→settle, so the settled verb durations stand (marquee
  // 1200, drag 1500 — auditors vetoed shortening them) but the
  // redundant re-think/re-travel between steps is removed. That
  // re-think/re-travel is what the starved fan-out pipeline cannot
  // overlap (15 of 16 cursors are committed to the 9 hero jobs, so
  // the idle pool is ~1 cursor): every showpiece boundary was paying
  // a full serial think + travel. The crew is already at the
  // element; only a short hop separates the steps. Pure data.
  'hero-cta-marquee',
  'hero-cta-drag',
]);

/** Verbs whose step boundary carries the crew in a merged chain
 *  (one continuous performance, one think beat). 'fill' is NOT here:
 *  the tail chain is draw→select→fill as one performance and the
 *  nudge stays a separate beat (round 4, R4 as settled). 'type',
 *  'nudge', 'settle', 'line', 'term' never carry a boundary (they
 *  are last steps, or belong to jobs outside the chain set). */
export const CHAIN_CARRY_VERBS: ReadonlySet<Verb> = new Set([
  'draw',
  'select',
  'marquee',
  'buildin',
  'drag',
]);

/** Round 3's max-2 + showpiece-solo gates are DELETED here (debate
 *  round 4): the owner mandate VOIDS them — hero builds at reference
 *  pace via the fan-out (title solo-first ~2.5s, then all 8 jobs in
 *  staggered launches). The constants and canStartHeroJob are gone,
 *  not deprecated: no caller may re-impose them. */

/** Settle beat (ms): after a job's final step, its cursors linger at
 *  the element's edge wobbling instead of dispersing instantly — the
 *  eye gets a beat to register the finished piece before the swarm
 *  moves on. Debate round 1, item 7 (dead-beat removal): 700 → 400.
 *  Debate round 4, B4: 400 → 150. */
export const HERO_SETTLE_MS = 150;

/** Watchdog bound (debate round 1, item 13): a unit whose selector
 *  stays unresolvable longer than this is force-completed. There is
 *  NO global wall-clock cap anymore (debate round 4, B10): round-3b's
 *  60s cap is superseded — a visitor reading section 3 for 30s must
 *  not return to a force-completed section. Per-section caps
 *  (SECTION_CAP_MS) replace it; they fire per section, never page-wide. */
export const WATCHDOG_UNRESOLVABLE_MS = 5000;

/** First-step think cap (debate round 2, B1(c) + round 4, B5): a job's
 *  opening think beat never exceeds this, however hesitant the
 *  archetype. Round 2 capped it at 1000ms; round 4 compresses to
 *  ~400ms — the beat stays visible, the dead air goes. Continuation
 *  steps already run a shorter cadence and are unaffected. Pure. */
export const FIRST_STEP_THINK_CAP_MS = 400;

/** Capped first-step think duration: base think + per-cursor jitter,
 *  clamped to the cap. Pure. */
export function firstStepThinkDurMs(thinkMs: number, jitterMs: number): number {
  return Math.min(thinkMs + jitterMs, FIRST_STEP_THINK_CAP_MS);
}

/** Nearest-slot assignment (debate round 3, R6): fresh job starts
 *  assign the nearest available cursors by distance to the job's
 *  center — at unchanged px/s, shorter distances mean shorter
 *  durations with no multiplier (C2-clean). Archetype balance:
 *  greedy by distance, but a second pick of an already-picked
 *  archetype is deferred while any unpicked archetype remains
 *  available, so variety never collapses into whoever sits closest.
 *  Ties break by index, so the result is deterministic. Pure. */
export interface NearestCandidate {
  index: number;
  archetype: MotionArchetype;
  x: number;
  y: number;
}

export function nearestBalancedAssignment(
  idle: NearestCandidate[],
  target: { x: number; y: number },
  count: number,
): number[] {
  if (count <= 0 || idle.length === 0) return [];
  const byDist = [...idle].sort((a, b) => {
    const da = Math.hypot(a.x - target.x, a.y - target.y);
    const db = Math.hypot(b.x - target.x, b.y - target.y);
    return da - db || a.index - b.index;
  });
  const picked: number[] = [];
  const pickedArch = new Set<MotionArchetype>();
  for (const c of byDist) {
    if (picked.length >= count) break;
    const freshArchLeft = byDist.some(
      (d) => !picked.includes(d.index) && !pickedArch.has(d.archetype),
    );
    if (pickedArch.has(c.archetype) && freshArchLeft) continue;
    picked.push(c.index);
    pickedArch.add(c.archetype);
  }
  // Fewer distinct archetypes than seats: fill the rest by distance.
  for (const c of byDist) {
    if (picked.length >= count) break;
    if (!picked.includes(c.index)) picked.push(c.index);
  }
  return picked;
}

/** Seeded verb-duration jitter (debate round 1, item 7): each step's
 *  nominal duration varies deterministically by job + step, so the
 *  build never ticks on a fixed metronome. Multiplier in [0.85, 1.15],
 *  mean 1.00 — pacing variety, never a global speed-up. Pure. */
export function verbDurationMs(jobId: string, stepIndex: number, baseMs: number): number {
  let h = 0;
  const s = `${jobId}:${stepIndex}`;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489917) >>> 0;
  h ^= h >>> 16;
  const mul = 0.85 + ((h >>> 0) % 31) / 100;
  return Math.round(baseMs * mul);
}

/** CSS class App adds to the hero scope when a job's reveal fires. */
export function heroBuiltClass(jobId: string): string {
  return `hero-revealed-${jobId}`;
}

/** A Figma-style verb performance: one stage of a job's build. */
export type Verb =
  | 'draw'
  | 'select'
  | 'fill'
  | 'type'
  | 'nudge'
  | 'marquee'
  | 'buildin'
  | 'drag'
  | 'settle'
  | 'line'
  | 'term';

export interface VerbStep {
  verb: Verb;
  /** Cursors performing this step (lead + supports). */
  cursors: number;
  /** Nominal performance duration in ms (typing scales with text length). */
  durMs: number;
}

/** Verb sequence for a job, in dependency order. The sequence IS the
 *  dependency rule: a step may not start until the previous step of the
 *  same job finished. Durations are debate round 4, B5 (bounded
 *  shortening, never below ~300ms): draw 1100 → 600, fill 1250 → 700,
 *  marquee 2000 → 1200, buildin 1800 → 700, drag 2600 → 1500, nudge
 *  750 → 200, settle 900 → 300, select 500 → 300 (hero) / 300 (sections).
 *  Section fills skip the select + nudge beats (draw → fill): the
 *  wire's 600ms draw already satisfies the 300ms visibility floor,
 *  and the nudge is a hero-showpiece beat, not a section beat. */
export function stepsForJob(job: BuildJob): VerbStep[] {
  const isHero = job.section === 'hero';
  switch (job.kind) {
    case 'fill':
      return isHero
        ? [
            { verb: 'draw', cursors: 1, durMs: 600 },
            { verb: 'select', cursors: 1, durMs: 300 },
            { verb: 'fill', cursors: job.cursors, durMs: 700 },
            { verb: 'nudge', cursors: 1, durMs: 200 },
          ]
        : [
            { verb: 'draw', cursors: 1, durMs: 600 },
            { verb: 'fill', cursors: job.cursors, durMs: 700 },
          ];
    case 'type':
      return isHero
        ? [
            { verb: 'draw', cursors: 1, durMs: 600 },
            { verb: 'type', cursors: job.cursors, durMs: 0 },
            { verb: 'nudge', cursors: 1, durMs: 200 },
          ]
        : [
            { verb: 'draw', cursors: 1, durMs: 600 },
            { verb: 'type', cursors: job.cursors, durMs: 0 },
          ];
    case 'reveal':
      return [
        { verb: 'draw', cursors: 1, durMs: 600 },
        { verb: 'select', cursors: job.cursors, durMs: 300 },
      ];
    case 'marquee':
      return [
        { verb: 'marquee', cursors: 2, durMs: 1200 },
        { verb: 'buildin', cursors: 2, durMs: 700 },
        { verb: 'nudge', cursors: 1, durMs: 200 },
      ];
    case 'drag':
      return [
        { verb: 'drag', cursors: 2, durMs: 1500 },
        { verb: 'settle', cursors: 1, durMs: 300 },
      ];
    case 'wipe':
      // Headline wipe: draw carries the R3-style clip tracking, then
      // fill completes at once (the wipe already ran during draw).
      return [
        { verb: 'draw', cursors: 1, durMs: 600 },
        { verb: 'fill', cursors: job.cursors, durMs: 0 },
      ];
    case 'line':
      // Connector line-draw: the wire grows along the connector.
      return [{ verb: 'line', cursors: 1, durMs: 500 }];
    case 'term':
      // Terminal demo: types one read-only command into the real
      // input, then submits it through the real engine.
      return [{ verb: 'term', cursors: 1, durMs: 0 }];
  }
}

/** Alias: the engine iterates units, not just hero jobs. */
export const stepsForUnit = stepsForJob;

/** Hero fan-out (debate round 4, B1): the title runs solo first;
 *  the remaining 8 jobs fan out in staggered launches once the title
 *  completes (or 2500ms after title start, whichever first). Stagger
 *  between launches, seeded per job — never a lockstep wave. */
export const HERO_FANOUT_DELAY_MS = 2500;
export const HERO_FANOUT_STAGGER_MIN_MS = 150;
export const HERO_FANOUT_STAGGER_MAX_MS = 300;

/** Fan-out launch order (debate round 4, pace fix): the CTAs launch
 *  FIRST — usable (both CTAs live) is the acceptance target, so the
 *  usable path gets the earliest stagger slots. The reading-order
 *  fan-out (kicker first) put the drag at stagger slot 2 (~0.5s),
 *  landing usable at ~5.25s against a ≤~5s target; CTA-first lands
 *  it at ~4.97s with the settled verb durations untouched (no
 *  shortening, no lock broken — the spec pins the stagger range,
 *  not the launch order). The kicker (eyebrow) follows the CTAs;
 *  the tail keeps reading order after it. */
export const HERO_FANOUT_ORDER: string[] = [
  'hero-cta-marquee',
  'hero-cta-drag',
  'hero-kicker',
  'hero-portrait',
  'hero-support',
  'hero-mode',
  'hero-boot',
  'hero-current',
];

/** Section wave size (debate round 4, B1): crews of 3–5 units build
 *  at once per section; the queue drains headline → lead → body →
 *  chip, and the next wave starts as seats free. */
export const SECTION_WAVE_MIN = 3;
export const SECTION_WAVE_MAX = 5;

/** Terminal demo command (debate round 4, B10): read-only `help`
 *  only — never a command with side effects (no `sudo hire atrx`,
 *  no `play signal`, no `mode …`). */
export const TERMINAL_DEMO_COMMAND = 'help';

/** Terminal idle window (debate round 4, B10): the demo runs only if
 *  the visitor has not touched the terminal in this long, and the
 *  input is not focused. Otherwise the demo unit is SKIPPED, not
 *  queued — a queued demo would fire the moment the visitor leaves. */
export const TERMINAL_IDLE_MS = 3000;

/** Wave allocator (debate round 4, B1 + A2 starvation rule): a PURE
 *  function the layer calls when a section (or the hero fan-out)
 *  needs crews. Given idle cursors, queued units (already in queue
 *  order), and the wave cap, it returns assignments in queue order
 *  until seats or cursors run out — never starving a queued unit
 *  while bench cursors sit idle. Starvation is defined, testably,
 *  as: a queued unit waits while ≥ its cursor count of bench cursors
 *  sit idle — this function never returns that state when the wave
 *  cap allows the unit. Pure + tested. */
export interface WaveUnitRequest {
  id: string;
  cursors: number;
}

export interface WaveAssignment {
  unitId: string;
  cursorIndices: number[];
}

export function allocateWave(
  idleCursorIndices: number[],
  queue: WaveUnitRequest[],
  waveCap: number,
): WaveAssignment[] {
  const out: WaveAssignment[] = [];
  let pool = [...idleCursorIndices];
  let started = 0;
  for (const req of queue) {
    if (started >= waveCap) break;
    if (pool.length < req.cursors) break;
    out.push({ unitId: req.id, cursorIndices: pool.slice(0, req.cursors) });
    pool = pool.slice(req.cursors);
    started += 1;
  }
  return out;
}

/** Per-cursor actor profile: speed, dwell cadence, hesitation AND motion
 *  character. Deterministic from the cursor index so behaviour is
 *  reproducible and testable. Each cursor keeps ONE archetype for the
 *  whole session — a viewer can learn "the dasher" vs "the glider" by
 *  how they move, not just by color. */
export type MotionArchetype =
  | 'dasher'
  | 'glider'
  | 'hesitator'
  | 'precise'
  | 'wanderer';

export interface ArchetypeProfile {
  /** Center of the journey-duration speed band (multiplier). */
  speedMul: number;
  /** Bezier curvature factor on the base 0.35 offset: 0.15 ≈ straight,
   *  1.5 = wide sweeping arc. */
  curvature: number;
  /** Arrival overshoot as a fraction of travel distance (0 = exact). */
  overshoot: number;
  /** Multiplier on the base think dwell. */
  thinkMul: number;
  /** Two-hop approach: move → settle → adjust → act. */
  twoHop: boolean;
  /** Mid-route perpendicular swell amplitude in px (0 = none). */
  wanderAmp: number;
}

export const ARCHETYPES: Record<MotionArchetype, ArchetypeProfile> = {
  // Fast, tight arcs, big overshoot + quick settle, short dwells.
  dasher: { speedMul: 1.35, curvature: 0.4, overshoot: 0.14, thinkMul: 0.5, twoHop: false, wanderAmp: 0 },
  // Slow, wide sweeping arcs, long smooth ease, never overshoots.
  glider: { speedMul: 0.75, curvature: 1.5, overshoot: 0, thinkMul: 1.2, twoHop: false, wanderAmp: 0 },
  // Visible think-drift, approaches in two hops (move → pause → adjust).
  hesitator: { speedMul: 0.9, curvature: 0.85, overshoot: 0.04, thinkMul: 2, twoHop: true, wanderAmp: 0 },
  // Slow, near-straight paths, zero overshoot, exact landings.
  precise: { speedMul: 0.9, curvature: 0.15, overshoot: 0, thinkMul: 1, twoHop: false, wanderAmp: 0 },
  // Exploratory path with a mid-route bulge, medium speed.
  wanderer: { speedMul: 1.05, curvature: 1.3, overshoot: 0.06, thinkMul: 1.1, twoHop: false, wanderAmp: 14 },
};

/** Archetype assignment: index % 5, so all five characters appear across
 *  the 16 cursors (dashers 4, every other archetype 3). */
export function archetypeForCursor(cursorIndex: number): MotionArchetype {
  const names: MotionArchetype[] = ['dasher', 'glider', 'hesitator', 'precise', 'wanderer'];
  return names[((cursorIndex % 5) + 5) % 5];
}

export interface ActorProfile {
  /** Multiplier on journey durations: <1 slow, >1 fast. */
  speedMul: number;
  /** Think dwell before acting, ms (archetype-scaled base 375–1000ms). */
  thinkMs: number;
  /** Phase for idle wobble / think drift. */
  phase: number;
  /** Overshoot-and-correct actor: pauses mid-journey to re-aim. This is
   *  the hesitator archetype (two-hop approach). */
  corrector: boolean;
  /** Permanent motion character for this cursor. */
  archetype: MotionArchetype;
  /** Bezier curvature factor (see ARCHETYPES). */
  curvature: number;
  /** Arrival overshoot fraction (see ARCHETYPES). */
  overshoot: number;
  /** Mid-route perpendicular swell amplitude in px. */
  wanderAmp: number;
  /** Two-hop approach flag (hesitators only). */
  twoHop: boolean;
  /** Idle-wobble shape: amplitude + frequency per axis. Same-phase sine
   *  loops read as duplicate paths with an offset, so every cursor gets
   *  its own wobble shape, not just its own phase. */
  wobble: { ax: number; ay: number; fx: number; fy: number };
  /** Think-drift shape: circle radius + revolution period, per cursor. */
  think: { radius: number; periodMs: number };
}

export function actorProfile(cursorIndex: number): ActorProfile {
  const i = cursorIndex;
  const archetype = archetypeForCursor(i);
  const arch = ARCHETYPES[archetype];
  // Per-index jitter inside the archetype's band so same-archetype
  // cursors still differ slightly (dashers 1.25–1.45, gliders 0.70–0.85,
  // hesitators/precise 0.85–0.95, wanderers 1.00–1.10).
  const jitter = ((i * 53) % 11) / 100;
  const speedMul = arch.speedMul - 0.05 + jitter;
  const baseThink = 375 + ((i * 89) % 625);
  // Wobble/think shapes: coprime multipliers mod 10 so the tuples vary
  // across cursors instead of repeating every few indices.
  const wobble = {
    ax: 2.2 + (((i * 37) % 10) / 10) * 2.0,
    ay: 1.8 + (((i * 53) % 10) / 10) * 2.0,
    fx: 1.5 + (((i * 29) % 10) / 10) * 0.9,
    fy: 1.0 + (((i * 41) % 10) / 10) * 0.8,
  };
  const think = {
    radius: 4.5 + (((i * 61) % 10) / 10) * 3.0,
    periodMs: 1100 + ((i * 47) % 10) * 60,
  };
  return {
    speedMul,
    thinkMs: baseThink * arch.thinkMul,
    phase: i * 1.7,
    corrector: archetype === 'hesitator',
    archetype,
    curvature: arch.curvature,
    overshoot: arch.overshoot,
    wanderAmp: arch.wanderAmp,
    twoHop: arch.twoHop,
    wobble,
    think,
  };
}

/** Per-cursor think jitter: the SAME job must never make its cursors
 *  depart in lockstep (that reads as a commander + army). Each cursor
 *  gets its own 0–450ms offset from its index + the job id, so arrivals
 *  stagger widely even when cursors share a job. */
export function thinkJitterMs(cursorIndex: number, jobId: string): number {
  let h = 0;
  for (let i = 0; i < jobId.length; i += 1) {
    h = (h * 31 + jobId.charCodeAt(i)) >>> 0;
  }
  h = (h * 31 + cursorIndex * 97) >>> 0;
  return h % 450;
}

/** A scheduled actor timeline: one entry per step, with the think + travel
 *  lead-in before each performance. Used by tests to prove actor timing
 *  independence: different profiles produce different timelines, a single
 *  actor's steps never overlap, and two actors' steps do overlap. */
export interface ScheduledStep {
  step: VerbStep;
  startMs: number;
  endMs: number;
}

export function actorStepSchedule(
  profile: ActorProfile,
  steps: VerbStep[],
  travelMsPerStep: number,
  firstStepJitterMs = 0,
): ScheduledStep[] {
  let t = firstStepJitterMs;
  return steps.map((step) => {
    t += profile.thinkMs + travelMsPerStep / profile.speedMul;
    const startMs = t;
    t += step.durMs;
    return { step, startMs, endMs: t };
  });
}

/** Swarm size: a small, deliberate crew — not a crowd. Sixteen cursors
 *  read as confident agents; thirty-two read as a frantic starfield. */
export const SWARM_SIZE = 16;

/** Cursor arrow size in px: 24–28px by index (~1.5× the old 15–18px).
 *  Small grey cursors read as lame on video; these are big enough to
 *  follow on a phone screen, small enough not to cover the work. */
export function cursorSize(cursorIndex: number): number {
  return 24 + (((cursorIndex % 5) + 5) % 5);
}

/** Persistent VIVID colors, one per cursor, stable for the whole session
 *  — Figma-multiplayer identity. The old muted palette (26–42%
 *  saturation) read as grey on video, so the user explicitly lifted
 *  premium restraint on color: saturation is now 65–85%, lightness
 *  55–62%, hues spread ≥22° apart so all sixteen read as clearly
 *  different at a glance, even on a phone screen. Dark outline + soft
 *  shadow (SVG/CSS) keep them legible on the black page. No "lead"
 *  cursor: sixteen equals. */
export const CURSOR_PALETTE: string[] = [
  'hsl(0, 80%, 60%)', // vivid red
  'hsl(23, 85%, 58%)', // orange
  'hsl(45, 85%, 55%)', // gold
  'hsl(68, 75%, 52%)', // chartreuse
  'hsl(90, 70%, 55%)', // lime
  'hsl(113, 70%, 55%)', // green
  'hsl(135, 70%, 55%)', // emerald
  'hsl(158, 75%, 50%)', // mint
  'hsl(180, 75%, 50%)', // cyan
  'hsl(203, 85%, 58%)', // sky
  'hsl(225, 85%, 62%)', // blue
  'hsl(248, 80%, 65%)', // violet
  'hsl(270, 75%, 62%)', // purple
  'hsl(293, 75%, 62%)', // magenta
  'hsl(315, 80%, 60%)', // pink
  'hsl(338, 80%, 60%)', // rose
];

/** Cursor arrow outline: main's canvas black (the premium-pass
 *  near-black was an invention; main's canvas is #000000). */
export const CURSOR_OUTLINE = '#000000';

export function cursorColor(cursorIndex: number): string {
  return CURSOR_PALETTE[((cursorIndex % SWARM_SIZE) + SWARM_SIZE) % SWARM_SIZE];
}

/** Clamp a cursor point so the whole arrow stays inside the viewport.
 *  `size` is the arrow's pixel size; margin keeps it off the exact edge. */
export function clampPoint(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
  size: number,
): { x: number; y: number } {
  const m = 2;
  return {
    x: Math.max(m, Math.min(viewportWidth - size - m, x)),
    y: Math.max(m, Math.min(viewportHeight - size - m, y)),
  };
}

/** Rest zone for an idle swarm cursor: SCATTERED, never a formation.
 *  The old bottom-center line read as an army lineup under a commander.
 *  Each cursor owns one cell of a jittered 4×4 grid (cells permuted by
 *  index so neighbors in index are far apart on screen), so resting
 *  cursors read as sixteen individuals parked in their own zones. */
export function restZone(
  slot: number,
  slots: number,
  viewportWidth: number,
  viewportHeight: number,
  size: number,
): { x: number; y: number } {
  const cells = 16;
  const idx = ((slot % cells) + cells) % cells;
  // Bit-reversal-ish permutation: spreads consecutive indices apart.
  const perm = ((idx * 5) % cells + cells) % cells;
  const col = perm % 4;
  const row = Math.floor(perm / 4);
  const jx = (((slot * 37) % 53) - 26) / 26; // deterministic jitter -1..1
  const jy = (((slot * 71) % 47) - 23) / 23;
  const cellW = viewportWidth / 4;
  const cellH = viewportHeight / 4;
  const x = col * cellW + cellW / 2 + jx * cellW * 0.28;
  const y = row * cellH + cellH / 2 + jy * cellH * 0.28;
  return clampPoint(x, y, viewportWidth, viewportHeight, size);
}

/** Scatter point for an idle cursor while work happens elsewhere: a
 *  ring around the active box, one angle + radius per cursor, so idle
 *  cursors spread around the work instead of flanking it in formation
 *  or trailing the cursor doing the job. */
export function nearWorkScatter(
  rect: { left: number; top: number; width: number; height: number },
  index: number,
  viewportWidth: number,
  viewportHeight: number,
  size: number,
): { x: number; y: number } {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const angle = ((index * 2.39996) % (Math.PI * 2)); // golden angle
  const radius = 130 + (index % 5) * 42;
  let x = cx + Math.cos(angle) * radius;
  let y = cy + Math.sin(angle) * radius * 0.7;
  // A small ring can fall inside a big box: push out past the nearest
  // edge so an idle cursor never sits on the work itself.
  if (
    x > rect.left && x < rect.left + rect.width &&
    y > rect.top && y < rect.top + rect.height
  ) {
    const dl = x - rect.left;
    const dr = rect.left + rect.width - x;
    const dt = y - rect.top;
    const db = rect.top + rect.height - y;
    const m = Math.min(dl, dr, dt, db);
    if (m === dl) x = rect.left - 24;
    else if (m === dr) x = rect.left + rect.width + 24;
    else if (m === dt) y = rect.top - 24;
    else y = rect.top + rect.height + 24;
  }
  return clampPoint(x, y, viewportWidth, viewportHeight, size);
}

/** Anchor points for a job's cursors spread across its box: slot j of k
 *  sits at a horizontal fraction of the box, vertically centred with a
 *  small alternating offset so cursors never stack exactly. */
export function jobAnchor(
  rect: { left: number; top: number; width: number; height: number },
  slot: number,
  slots: number,
): { x: number; y: number } {
  const fx = slots <= 1 ? 0.5 : (slot + 1) / (slots + 1);
  return {
    x: rect.left + fx * rect.width,
    y: rect.top + rect.height / 2 + (slot % 2 === 0 ? -10 : 10),
  };
}

/* ------------------------------------------------------------------ */
/* Debate round 4b — pure decision helpers (layer calls them; tests  */
/* pin the decisions so a refactor cannot silently change them).      */
/* ------------------------------------------------------------------ */

/** Quiet auto-resume, generalized (R4d-1): ANY section suspended by
 *  a scroll resumes on ≥600ms scroll quiet through the existing
 *  onResume, with no in-view gate. The R4b-1 hero fix covered only
 *  mode 'build'; a section suspended while the visitor scrolls away
 *  (e.g. contact, triggered at the footer) could never satisfy the
 *  trigger loop's 80%-viewport gate from the visitor's new position
 *  while buildSuspended blocked every other section — a deadlock
 *  (probed 4× by A2). Resuming off-screen is safe: its cursors work
 *  on off-screen rects, invisible, and the build-engine
 *  scrolled-past net completes a fully-above section invisibly on
 *  the next frame. A modal dialog holds the resume while it is open.
 *  Quiet is measured from the last scroll, not from dialog close —
 *  once the dialog closes, the resume fires on the next frame if
 *  600ms have already passed since the last scroll. */
export const QUIET_RESUME_MS = 600;

export function quietResumeDue(args: {
  suspended: boolean;
  nowMs: number;
  lastScrollAtMs: number;
  dialogOpen: boolean;
}): boolean {
  if (!args.suspended) return false;
  if (args.dialogOpen) return false;
  return args.nowMs - args.lastScrollAtMs >= QUIET_RESUME_MS;
}

/** Hero quiet auto-resume (R4b-1): a hero suspended by a scroll
 *  resumes on ≥600ms scroll quiet through the existing onResume,
 *  with no in-view gate — mirroring the section suspended-branch
 *  in the roam trigger loop. The hero's completion is what unblocks
 *  the page; resuming off-screen is safe (its cursors work on
 *  off-screen rects, invisible). A modal dialog holds the resume
 *  while it is open: the visitor is mid-interaction. Quiet is
 *  measured from the last scroll, not from dialog close — once the
 *  dialog closes, the resume fires on the next frame if 600ms have
 *  already passed since the last scroll. */
export const HERO_QUIET_RESUME_MS = QUIET_RESUME_MS;

export function heroQuietResumeDue(args: {
  suspended: boolean;
  mode: string;
  nowMs: number;
  lastScrollAtMs: number;
  dialogOpen: boolean;
}): boolean {
  if (args.mode !== 'build') return false;
  return quietResumeDue({
    suspended: args.suspended,
    nowMs: args.nowMs,
    lastScrollAtMs: args.lastScrollAtMs,
    dialogOpen: args.dialogOpen,
  });
}

/** Terminal demo skip (R4b-2): the CONTINUOUS idle check. The demo
 *  must skip when ANY of these holds on any frame before its first
 *  keystroke — not just on a single sample at step start:
 *  the input is focused; the input already holds text; the visitor
 *  interacted with the terminal at/after the window revealed
 *  (windowRevealedAtMs > 0 gates that clause — 0 means "not yet
 *  revealed", never "interacted at time 0"); or the last interaction
 *  is inside the idle window — that clause needs a real
 *  interaction stamp too (`lastUserAtMs > 0`; 0 means "never
 *  interacted" and never counts, even on a page younger than the
 *  idle window). `nowMs` and the stamps share the
 *  performance.now() clock. */
export function terminalDemoShouldSkip(args: {
  focused: boolean;
  inputValue: string;
  lastUserAtMs: number;
  windowRevealedAtMs: number;
  nowMs: number;
  idleMs: number;
}): boolean {
  if (args.focused) return true;
  if (args.inputValue !== '') return true;
  if (args.windowRevealedAtMs > 0 && args.lastUserAtMs >= args.windowRevealedAtMs) return true;
  if (args.lastUserAtMs > 0 && args.nowMs - args.lastUserAtMs < args.idleMs) return true;
  return false;
}

/** Terminal mid-demo protection (R4b-2, builder judgment call — the
 *  spec's continuous check covers the pre-first-keystroke window;
 *  this covers a visitor who focuses/types AFTER the first keystroke,
 *  where the old code fast-forwarded and clobbered their text):
 *  the input holds visitor text when it is non-empty AND not a
 *  prefix of the demo command (demo-typed text is always a prefix).
 *  Visitor text aborts the demo silently; demo text keeps the
 *  settled fast-forward (case C). */
export function terminalDemoHasVisitorText(value: string, demoCommand: string): boolean {
  if (value === '') return false;
  return value !== demoCommand.slice(0, value.length);
}

/** Staged crews (R4b-3): a unit's nextAssigned cursors are STAGED —
 *  invisible until their wire appears — only while the unit is a
 *  FRESH job (no active step, stepIndex 0, not done). A mid-flight
 *  job's next-step crew (step active) stages at the CURRENT job's
 *  visible wire, so it stays visible; a between-steps crew
 *  (stepIndex > 0) is likewise already at a visible wire. */
export interface StagedUnitView {
  nextAssigned: number[] | null;
  stepIndex: number;
  hasStep: boolean;
  done: boolean;
}

export function stagedCursorIndices(units: StagedUnitView[]): Set<number> {
  const out = new Set<number>();
  for (const u of units) {
    if (u.done || u.hasStep || u.stepIndex !== 0 || !u.nextAssigned) continue;
    for (const ci of u.nextAssigned) out.add(ci);
  }
  return out;
}

/** Staged fade-in (R4b-3): staged crews fade in over ≤300ms once
 *  their wire appears (startStep consumes them). The layer tracks
 *  per-cursor fade state; this is the pure factor: 0 while staged,
 *  ramping 0→1 across STAGED_FADE_MS from the consumption frame. */
export const STAGED_FADE_MS = 300;

export function stagedFadeFactor(args: {
  staged: boolean;
  fadeStartMs: number | null;
  nowMs: number;
}): number {
  if (args.staged) return 0;
  if (args.fadeStartMs == null) return 1;
  return Math.min(1, Math.max(0, (args.nowMs - args.fadeStartMs) / STAGED_FADE_MS));
}

/** Wipe throttle (R4b-4, fairness R4c): at most WIPE_BUDGET_PER_FRAME
 *  progressive clip-path writes per frame, across all concurrent
 *  wipes — shared ROUND-ROBIN, so no wipe starves. Each write is
 *  keyed by its job id; per frame a rotating window of at most
 *  `maxPerFrame` keys is served, and the window advances by
 *  `maxPerFrame` each frame, so every live wipe writes at least
 *  once every ceil(N / maxPerFrame) frames. Without the rotation a
 *  fixed jobs-array order let the same tail wipes lose the budget
 *  every frame until a competitor finished (~700ms), then jump to
 *  current progress in one frame — a pop, and a break of the "wipe
 *  tracks the wire" grammar (wire geometry writes are NOT
 *  throttled, so the wire kept growing while the text reveal
 *  stalled). A write is free when the value is unchanged (no style
 *  write happens) and never consumes budget; terminal clears
 *  (p >= 1) bypass the budget — they run once per job. Deferral
 *  is lossless: the wipe value is recomputed from elapsed time
 *  next frame. A wipe's first write waits one frame for the
 *  rotation window (a key registers on its first attempt and
 *  joins the served window from the next reset) — ~16ms,
 *  invisible, and the price of the budget holding at the fan-out,
 *  where 8 wipes arrive on the same frame. */
export const WIPE_BUDGET_PER_FRAME = 4;

export function createWipeBudget(maxPerFrame: number): {
  reset: () => void;
  remaining: () => number;
  tryWrite: (key: string, current: string, next: string) => boolean;
} {
  let left = maxPerFrame;
  let frame = 0;
  // Keys in first-seen order; the served window rotates through them.
  let order: string[] = [];
  // Last frame each key attempted a write; a key unseen for a full
  // frame is pruned so finished jobs stop occupying rotation slots.
  const lastSeen = new Map<string, number>();
  let start = 0;
  let served = new Set<string>();
  const computeServed = () => {
    served = new Set<string>();
    const n = order.length;
    if (n === 0) return;
    const count = Math.min(maxPerFrame, n);
    for (let i = 0; i < count; i += 1) served.add(order[(start + i) % n]);
  };
  return {
    reset: () => {
      frame += 1;
      left = maxPerFrame;
      order = order.filter((k) => lastSeen.get(k) === frame - 1);
      start = order.length > 0 ? (start + maxPerFrame) % order.length : 0;
      computeServed();
    },
    remaining: () => left,
    tryWrite: (key: string, current: string, next: string) => {
      if (current === next) return false;
      // Membership is the ORDER, not lastSeen: a pruned key is
      // still in lastSeen, so re-registration must re-add it.
      if (!order.includes(key)) order.push(key);
      lastSeen.set(key, frame);
      if (!served.has(key)) return false;
      if (left <= 0) return false;
      left -= 1;
      return true;
    },
  };
}
