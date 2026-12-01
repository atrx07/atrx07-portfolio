/** Act 3 — roaming attention directors.
 *
 * After the hero completes, the swarm stops building and starts TOURING:
 * it picks focus-worthy elements across the real page, glides to them
 * with full archetype motion, dwells, and performs a soft attention
 * gesture (highlight ring + underline sweep) — like a guide pointing
 * things out. Then it moves on, gently and indefinitely.
 *
 * Roaming rules (all enforced in the layer, all unit-tested here):
 * - Targets are eligible only while at least partly in the viewport, and
 *   a gesture dies the moment its target fully leaves it. The old rule
 *   kept gestures alive until 200px past the edge, which is exactly how
 *   cursors ended up pointing up at frames that had already passed.
 * - Scrolling detaches cursors from ALL content (debate round 1, item
 *   14): scroll activity dissolves in-flight gestures outright, and
 *   new picks wait for the quiet window. The round-3 stationary
 *   exception for fixed/sticky targets is REMOVED — no gesture
 *   survives scroll on any surface, and its baseline code is gone.
 * - One purposeful gesture per scroll pause (debate round 1, item 9):
 *   the tour launches at most one gesture per quiet period, then
 *   clears; the swarm dims between gestures and brightens at launch.
 * - At most MAX_CONCURRENT_FOCUS gestures run at once — never a noisy
 *   swarm of rings.
 * - Gestures are purely visual: the overlay is pointer-events: none, so
 *   roaming can never intercept clicks, hovers, or scrolling.
 * - On user interaction (pointerdown / keydown) roaming yields: gesture
 *   cursors drift aside and gestures pause until ROAM_IDLE_RESUME_MS
 *   of quiet have passed.
 * - A modal dialog open anywhere pauses roaming (a ring under a modal
 *   would read as a bug).
 * - Reduced-motion and coarse pointers never roam at all (the layer
 *   isn't rendered for them — see motion.ts).
 */

export interface RoamTargetDef {
  id: string;
  /** CSS selector; every matching element is an individual candidate. */
  selector: string;
  /** Human label for reports / debugging. */
  label: string;
}

/** Focus-worthy elements, in page order. Hero elements are deliberately
 *  excluded: the hero was just built, the tour moves on to the rest of
 *  the page. Selectors use main's own classes/ids (read, never edited).
 *  Debate round 1, item 2: header chrome is out of the tour entirely —
 *  the tour points at the work, not the furniture. Item 16: the contact
 *  target is the single primary CTA button, not the actions row. */
export const ROAM_TARGETS: RoamTargetDef[] = [
  { id: 'flagship-nodes', selector: '#now .architecture-nodes > *', label: 'flagship architecture node' },
  { id: 'flagship-visual', selector: '#now .flagship-visual', label: 'flagship visual' },
  { id: 'project-slice', selector: '#projects .project-slice', label: 'project slice' },
  { id: 'arch-node', selector: '#architecture .architecture-node', label: 'architecture node' },
  { id: 'terminal', selector: '#terminal .terminal-window', label: 'terminal window' },
  { id: 'capability-group', selector: '.capability-grid > article', label: 'capability group' },
  { id: 'about', selector: '#about .field-note-copy', label: 'about copy' },
  { id: 'contact-cta', selector: '#contact .contact-actions > a:first-child', label: 'contact CTA button' },
];

/** Max simultaneous focus gestures. */
export const MAX_CONCURRENT_FOCUS = 2;

/** Cursors per roaming gesture: EXACTLY ONE. The old two-cursors-per-
 *  gesture read as a commander + wingman (the "army" effect): two
 *  arrows travelling to the same ring. One gesture, one cursor; other
 *  cursors do their own thing elsewhere (other gestures, or wander). */
export const ROAM_CURSORS_PER_GESTURE = 1;

/** Allocate cursors for one new gesture: the first idle cursor not
 *  already taken by another live gesture. Pure + testable: two
 *  concurrent gestures can never share a cursor. */
export function allocateGestureCursors(
  idle: number[],
  taken: ReadonlySet<number>,
): number[] {
  const pick = idle.find((ci) => !taken.has(ci));
  return pick === undefined ? [] : [pick];
}

/** How long a visited target stays out of rotation (ms). Shortened from
 *  20s: with one cursor per gesture the tour visits more targets per
 *  minute at the same natural travel/dwell speeds — more active, never
 *  faster. */
export const ROAM_REVISIT_COOLDOWN_MS = 12000;

/** Per-visit cooldown band (ms): the actual cooldown for one visit is
 *  drawn from here by roamCooldownMs, so the tour never ticks on a
 *  fixed 12s clock — some targets return after 9s, others after 16s. */
export const ROAM_COOLDOWN_MIN_MS = 9000;
export const ROAM_COOLDOWN_MAX_MS = 16000;

/** Quiet time after user interaction before roaming resumes (ms). */
export const ROAM_IDLE_RESUME_MS = 3000;

/** Dwell range for one focus gesture (ms); the layer jitters inside it. */
export const ROAM_DWELL_MIN_MS = 1400;
export const ROAM_DWELL_MAX_MS = 2600;

/** Quiet window (ms) after the last scroll event during which NO roam
 *  activity happens on moving targets: scrolling fully detaches
 *  cursors from content — in-flight gestures dissolve and new ones
 *  wait out the window. Debate round 1, item 9: a pause IS this
 *  quiet window (≥600 ms); the pick happens after quiet, never
 *  during a scroll tail. Item 14 removed the stationary exception:
 *  no gesture survives scroll on any surface. */
export const ROAM_SCROLL_QUIET_MS = 600;

/** Subsequent-gesture quiet floor (debate round 3, R10): in one
 *  stationary stretch, the FIRST gesture after a scroll pause fires
 *  promptly (≤~1s after the ≥600ms quiet threshold), but SUBSEQUENT
 *  gestures need ≥6s of true quiet (no ring, no bubble) since the
 *  previous gesture cleared — one gesture per paragraph read, not
 *  per breath. Pure data; the layer enforces first-vs-subsequent. */
export const ROAM_SUBSEQUENT_QUIET_MS = 6000;

/** Gesture eligibility (debate round 1, items 9 + 13): a target may be
 *  gestured only when it is substantially visible — at least 50% of
 *  its height, or at least 120 px of it, inside the viewport (and at
 *  least partly inside horizontally). Zero-size rects never qualify.
 *  Pure + testable. */
export function isGestureEligible(
  rect: { left: number; top: number; width: number; height: number; bottom?: number; right?: number },
  viewportWidth: number,
  viewportHeight: number,
): boolean {
  if (!(rect.width > 0 && rect.height > 0)) return false;
  const bottom = rect.bottom ?? rect.top + rect.height;
  const right = rect.right ?? rect.left + rect.width;
  if (right <= 0 || rect.left >= viewportWidth) return false;
  const visibleH = Math.min(bottom, viewportHeight) - Math.max(rect.top, 0);
  if (visibleH <= 0) return false;
  return visibleH >= rect.height * 0.5 || visibleH >= 120;
}

/** Is roam activity paused by recent scrolling? `lastWheelMs` is 0
 *  when no scroll activity has been seen yet. */
export function isScrollPaused(
  nowMs: number,
  lastWheelMs: number,
  quietMs: number = ROAM_SCROLL_QUIET_MS,
): boolean {
  if (lastWheelMs <= 0) return false;
  return nowMs < lastWheelMs + quietMs;
}

export interface RoamCandidate {
  /** Stable key: def id + element index within its selector matches. */
  key: string;
  defId: string;
  inView: boolean;
  /** ms since this candidate was last gestured (Infinity = never). */
  sinceVisitedMs: number;
  /** Per-visit cooldown for this candidate; defaults to
   *  ROAM_REVISIT_COOLDOWN_MS when absent. */
  cooldownMs?: number;
  /** Currently gestured by another cursor set. */
  active: boolean;
}

/** Pick up to `limit` roaming targets from candidates.
 *  Rules, in order: drop active ones, drop ones inside the revisit
 *  cooldown, prefer in-view over merely-near, keep definition order
 *  (page order) as the tiebreak so the tour flows down the page. */
export function rankRoamTargets(
  candidates: RoamCandidate[],
  limit: number,
): RoamCandidate[] {
  if (limit <= 0) return [];
  return candidates
    .filter(
      (c) => !c.active && c.sinceVisitedMs >= (c.cooldownMs ?? ROAM_REVISIT_COOLDOWN_MS),
    )
    .sort((a, b) => {
      if (a.inView !== b.inView) return a.inView ? -1 : 1;
      return 0; // stable sort keeps page order within each band
    })
    .slice(0, limit);
}

/** Deterministic dwell inside the range, from a seed (target key hash)
 *  AND the visit number: the same target dwells differently on
 *  different visits, so repeat tours never tick identically. */
/** Murmur-style avalanche: consecutive inputs (visit 1, 2, 3…)
 *  differ only in the last hashed character, so a raw polynomial
 *  hash lands them 1ms apart — no variation at all. The mix scatters
 *  them across the whole band. */
function mix32(h: number): number {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 3266489917) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

function roamHash(seed: number, visitCount: number): number {
  let h = 0;
  const s = `${seed}:${visitCount}`;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return mix32(h);
}

export function roamDwellMs(seed: number, visitCount = 0): number {
  const h = roamHash(seed, visitCount);
  const span = ROAM_DWELL_MAX_MS - ROAM_DWELL_MIN_MS;
  return ROAM_DWELL_MIN_MS + (h % (span + 1));
}

/** Per-visit revisit cooldown inside the 9–16s band, from the same
 *  seed + visit number scheme as roamDwellMs. */
export function roamCooldownMs(seed: number, visitCount = 0): number {
  const h = roamHash(seed, visitCount);
  const span = ROAM_COOLDOWN_MAX_MS - ROAM_COOLDOWN_MIN_MS;
  return ROAM_COOLDOWN_MIN_MS + (h % (span + 1));
}
