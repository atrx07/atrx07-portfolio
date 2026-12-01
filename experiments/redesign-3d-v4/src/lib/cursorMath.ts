/** Pure math helpers for the swarm cursors. Kept free of React/GSAP so the
 *  behaviour is unit-testable. Job assignment, anchors, clamping and
 *  parking live in choreography.ts; this file holds only the motion math. */

export interface ViewportPoint {
  x: number;
  y: number;
}

/** Frame-rate independent lerp factor: k = 1 - exp(-dt * speed).
 *  dt in seconds, speed ~6-10 for a cursor (lower = lazier trail). */
export function lerpFactor(dtSeconds: number, speed: number): number {
  if (!(dtSeconds > 0) || !(speed > 0)) return 0;
  return 1 - Math.exp(-dtSeconds * speed);
}

/** One lerp step of `current` toward `target` by factor `k`. */
export function lerpPosition(
  current: ViewportPoint,
  target: ViewportPoint,
  k: number,
): ViewportPoint {
  return {
    x: current.x + (target.x - current.x) * k,
    y: current.y + (target.y - current.y) * k,
  };
}

export function distance(a: ViewportPoint, b: ViewportPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
  bottom?: number;
  right?: number;
}

/** Is a rect at least partly inside the viewport? Offscreen jobs wait. */
export function isRectVisible(
  rect: RectLike,
  viewportHeight: number,
  viewportWidth: number,
): boolean {
  const bottom = rect.bottom ?? rect.top + rect.height;
  const right = rect.right ?? rect.left + rect.width;
  return bottom > 0 && rect.top < viewportHeight && right > 0 && rect.left < viewportWidth;
}

/** Is a rect at least half inside the viewport, on both axes? This is the
 *  pacing rule that keeps builds on screen: a job may not start for an
 *  element that is mostly below the fold. Zero-size rects never qualify. */
export function isMostlyVisible(
  rect: RectLike,
  viewportHeight: number,
  viewportWidth: number,
): boolean {
  if (!(rect.width > 0) || !(rect.height > 0)) return false;
  const bottom = rect.bottom ?? rect.top + rect.height;
  const right = rect.right ?? rect.left + rect.width;
  const visibleWidth = Math.min(right, viewportWidth) - Math.max(rect.left, 0);
  const visibleHeight = Math.min(bottom, viewportHeight) - Math.max(rect.top, 0);
  return (
    visibleWidth >= rect.width / 2 && visibleHeight >= rect.height / 2
  );
}

/** Ease-out cubic for timed cursor journeys: fast launch, gentle landing. */
export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

/** Ease that accelerates into the journey and slows into arrival. */
export function easeInOutCubic(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Expo in-out: long, confident ease at both ends with a swift middle.
 *  This is the premium motion curve — journeys launch unhurried, cross
 *  decisively, and settle for a long time instead of snapping to rest. */
export function easeInOutExpo(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5
    ? Math.pow(2, 20 * t - 10) / 2
    : (2 - Math.pow(2, -20 * t + 10)) / 2;
}

/**
 * Overshoot-and-settle envelope for the final approach of a journey.
 * Returns the forward push as a fraction of the travel distance: 0
 * outside (0.8, 1), rising to `overshoot` at t = 0.9 and back to 0 at
 * t = 1 — so the cursor genuinely passes its target, then settles back
 * onto it exactly. Archetypes drive this: dashers push hard (0.14),
 * gliders and precise cursors never push (0).
 */
export function overshootSettle(t: number, overshoot = 0.08): number {
  if (t <= 0.8 || t >= 1 || overshoot <= 0) return 0;
  const u = (t - 0.8) / 0.2;
  return overshoot * Math.sin(u * Math.PI);
}

/**
 * Control point for a curved journey. The control point sits at the midpoint
 * offset perpendicular to the travel direction by a per-journey amount
 * (positive or negative, up to ~40% of the distance). Straight lines only
 * happen when the offset is ~0 (tiny nudges).
 */
export function bezierControl(
  from: ViewportPoint,
  to: ViewportPoint,
  perpendicularOffset: number,
): ViewportPoint {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const px = -dy / len;
  const py = dx / len;
  return {
    x: (from.x + to.x) / 2 + px * perpendicularOffset,
    y: (from.y + to.y) / 2 + py * perpendicularOffset,
  };
}

/** Deterministic per-journey control offset from a seed (cursor + job + step). */
export function bezierOffsetPx(seed: number, distancePx: number): number {
  const s = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
  const signed = s * 2 - 1;
  return signed * distancePx * 0.35;
}

/** Point on a quadratic bezier at t. */
export function bezierPoint(
  from: ViewportPoint,
  ctrl: ViewportPoint,
  to: ViewportPoint,
  t: number,
): ViewportPoint {
  const u = 1 - t;
  return {
    x: u * u * from.x + 2 * u * t * ctrl.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * ctrl.y + t * t * to.y,
  };
}

/**
 * Full journey point: bezier path paced by easeInOutExpo with a genuine
 * overshoot-and-settle on arrival — the cursor pushes past its target
 * along the final approach direction (up to `overshoot` of the travel
 * distance, default 8%) and lands exactly on `to` at t = 1.
 */
export function journeyPoint(
  from: ViewportPoint,
  ctrl: ViewportPoint,
  to: ViewportPoint,
  t: number,
  overshoot = 0.08,
): ViewportPoint {
  const eased = easeInOutExpo(t);
  const p = bezierPoint(from, ctrl, to, eased);
  const push = overshootSettle(t, overshoot);
  if (push === 0) return p;
  // Final approach direction: control point into the target, falling
  // back to the straight from→to direction for degenerate curves.
  let dx = to.x - ctrl.x;
  let dy = to.y - ctrl.y;
  let len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    dx = to.x - from.x;
    dy = to.y - from.y;
    len = Math.hypot(dx, dy) || 1;
  }
  const amt = push * distance(from, to);
  return { x: p.x + (dx / len) * amt, y: p.y + (dy / len) * amt };
}

/**
 * Momentum-continuous control point: the next journey's bezier bends so
 * its launch direction carries the previous motion vector, instead of
 * cornering from a dead stop. `prevVel` is px/second from the previous
 * leg; below ~40px/s the cursor is effectively at rest and the control
 * is pure curvature. Otherwise the control point is the midpoint of the
 * curvature control and a point thrown along the incoming direction
 * (up to 30% of the journey distance ahead), so direction changes are
 * curves, not corners.
 */
export function carryoverControl(
  from: ViewportPoint,
  to: ViewportPoint,
  prevVel: ViewportPoint,
  perpendicularOffset: number,
): ViewportPoint {
  const base = bezierControl(from, to, perpendicularOffset);
  const speed = Math.hypot(prevVel.x, prevVel.y);
  if (speed < 40) return base;
  const dist = distance(from, to);
  const carry = Math.min(dist * 0.3, 110) * Math.min(1, speed / 500);
  const dir = { x: prevVel.x / speed, y: prevVel.y / speed };
  const thrown = { x: from.x + dir.x * carry, y: from.y + dir.y * carry };
  return { x: (base.x + thrown.x) / 2, y: (base.y + thrown.y) / 2 };
}

/**
 * Hold drift: slow organic wander around a point while a cursor pauses
 * mid-journey (a hesitator's between-hop settle). Radius ~3px, lissajous
 * so it never retraces the same loop — the cursor creeps, never freezes.
 */
export function holdDriftPoint(
  base: ViewportPoint,
  phase: number,
  elapsedMs: number,
): ViewportPoint {
  const t = elapsedMs / 1000;
  return {
    x: base.x + Math.sin(t * 1.4 + phase) * 3 + Math.sin(t * 2.3 + phase * 2) * 0.8,
    y: base.y + Math.cos(t * 1.1 + phase * 1.3) * 2.6,
  };
}

/**
 * One spring step toward a target: exponential approach, fraction
 * 1 - exp(-dt * stiffness). Used for the draw verb's growing-box corner,
 * which trails the dragging cursor with a tiny lag instead of locking
 * to its pixel — alive, not glued.
 */
export function springStep(
  current: number,
  target: number,
  dtSeconds: number,
  stiffness: number,
): number {
  if (!(dtSeconds > 0) || !(stiffness > 0)) return current;
  return current + (target - current) * (1 - Math.exp(-dtSeconds * stiffness));
}

/**
 * Wanderer's mid-route bulge: a perpendicular sine swell that is zero
 * at both endpoints (so landings stay exact) and peaks mid-journey.
 */
export function wanderOffset(t: number, amplitude: number): number {
  if (t <= 0 || t >= 1 || amplitude <= 0) return 0;
  return amplitude * Math.sin(Math.PI * t);
}

/**
 * Fluid journey duration: distance-driven like journeyDurationMs but with
 * a wider band (1000–3200ms) so long cross-page flights read as deliberate
 * hand movement, not a tween. Premium pacing is ~25% slower than the
 * previous band: nothing hurries, every trip is watchable.
 */
export function fluidJourneyDurationMs(distancePx: number): number {
  const scaled = Math.round((distancePx / 1.1) * 1.25);
  return Math.max(1000, Math.min(3200, scaled));
}

/**
 * Idle wander, REPLACED lissajous drift (2026-11-03 de-Christmas round):
 * the old lissajous wander traced the same periodic shape family with a
 * phase shift per cursor, which the eye reads as fixed duplicate paths
 * with an offset. This is a smoothed random walk instead — heading
 * changes at irregular intervals, no repeating period, per-cursor seed
 * — so two wanderers never trace the same path, and one wanderer never
 * retraces its own path. Stateful: each cursor owns one WanderState.
 * Speed ~26–42 px/s (natural drift, not travel); steers home when it
 * strays more than ~70px from its anchor, so wander stays local.
 */
export interface WanderState {
  heading: number;
  vx: number;
  vy: number;
  nextTurnInMs: number;
  speed: number;
  /** Persistent per-cursor stream: turn choices never repeat a
   *  per-frame re-seed pattern. */
  rng: () => number;
}

export function createWanderState(seed: number): WanderState {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  return {
    heading: rng() * Math.PI * 2,
    vx: 0,
    vy: 0,
    nextTurnInMs: 400 + rng() * 800,
    speed: 26 + (Math.abs(seed) % 5) * 4,
    rng,
  };
}

/** Idle-walk energy multiplier while scrolling (round 3): idle
 *  cursors buzz visibly faster in viewport space while content moves
 *  beneath them, so scroll phases read alive instead of sleepy — with
 *  no content tracking involved, so the detach rule is untouched. */
export const SCROLL_IDLE_ENERGY = 1.6;

export function wanderWalkNext(
  state: WanderState,
  anchor: ViewportPoint,
  pos: ViewportPoint,
  dtMs: number,
  energyMul = 1,
): ViewportPoint {
  const dt = Math.max(0, dtMs) / 1000;
  state.nextTurnInMs -= dtMs;
  if (state.nextTurnInMs <= 0) {
    // Bell-ish turn: sum of three uniforms, centred, ±2.1 rad max.
    const rng = state.rng;
    state.heading += (rng() + rng() + rng() - 1.5) * 1.4;
    state.nextTurnInMs = 400 + rng() * 800;
  }
  const dx = anchor.x - pos.x;
  const dy = anchor.y - pos.y;
  const d = Math.hypot(dx, dy);
  if (d > 70 && d > 0) {
    const desired = Math.atan2(dy, dx);
    let diff = desired - state.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    state.heading += diff * 0.35;
  }
  const tvx = Math.cos(state.heading) * state.speed * energyMul;
  const tvy = Math.sin(state.heading) * state.speed * energyMul;
  const k = 1 - Math.exp(-dt * 3);
  state.vx += (tvx - state.vx) * k;
  state.vy += (tvy - state.vy) * k;
  return { x: pos.x + state.vx * dt, y: pos.y + state.vy * dt };
}

/**
 * Idle hover wobble: tiny drift around a resting point so a parked
 * cursor never reads as frozen. Per-cursor shape (amplitude + frequency
 * per axis) — the old version was one sine loop with only a phase
 * offset per cursor, i.e. the same duplicate-path-with-offset pattern
 * the de-Christmas round removed from wander. Defaults reproduce the
 * original loop exactly.
 */
export interface WobbleVariation {
  ax: number;
  ay: number;
  fx: number;
  fy: number;
}

export const DEFAULT_WOBBLE: WobbleVariation = { ax: 3, ay: 2.5, fx: 1.9, fy: 1.3 };

export function wobblePoint(
  base: ViewportPoint,
  phase: number,
  elapsedMs: number,
  variation: WobbleVariation = DEFAULT_WOBBLE,
): ViewportPoint {
  const t = elapsedMs / 1000;
  return {
    x: base.x + Math.sin(t * variation.fx + phase) * variation.ax,
    y: base.y + Math.cos(t * variation.fy + phase * 1.7) * variation.ay,
  };
}

/**
 * "Thinking" hover: circular drift around a point while a cursor
 * decides what to do next. Radius + period vary per cursor (defaults:
 * ~6px radius, one revolution in ~1.4s) for the same reason as wobble.
 */
export interface ThinkVariation {
  radius: number;
  periodMs: number;
}

export const DEFAULT_THINK: ThinkVariation = { radius: 6, periodMs: 1400 };

export function thinkPoint(
  base: ViewportPoint,
  phase: number,
  elapsedMs: number,
  variation: ThinkVariation = DEFAULT_THINK,
): ViewportPoint {
  const angle = (elapsedMs / variation.periodMs) * Math.PI * 2 + phase;
  return {
    x: base.x + Math.cos(angle) * variation.radius,
    y: base.y + Math.sin(angle) * variation.radius,
  };
}

/** "The Bench": idle cursors park in a single neat row along the
 *  bottom edge of the viewport, centered, like a team lined up
 *  waiting for work. No chrome — just the cursors in formation.
 *  Slots are VIEWPORT-relative (scrollY never enters the math), so
 *  scrolling can never move them: detach-safe by construction.
 *  Slot per cursor index is stable: when a cursor flies out, its
 *  slot stays empty until it glides back. */
export const BENCH_SIDE_MARGIN = 16;
/** Bottom margin: the bench parks ABOVE the bottom HUD band (debate
 *  round 1, item 4) at a fixed offset that never changes when the HUD
 *  fades or hides. HUD band ≈ 33px (hairline + row); 56px clears it
 *  with room, and stays below the Components tray (bottom 96px). */
export const BENCH_BOTTOM_MARGIN = 56;
export const BENCH_GAP_X = 12;
export const BENCH_ROW_GAP = 12;

/** Bench lean (debate round 1, item 14): a pointer, not decoration.
 *  One-shot offset toward the ACTIVE gesture's viewport quadrant,
 *  computed once at gesture start, never tracked. Magnitude ≤ 8px
 *  (6px horizontal, 5px vertical → 7.8px). Pure. */
export function benchLeanForQuadrant(
  targetCenterX: number,
  targetCenterY: number,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  return {
    x: targetCenterX < viewportWidth / 2 ? -6 : 6,
    y: targetCenterY < viewportHeight / 2 ? -5 : 5,
  };
}

/** Bench ghost-dim hysteresis (debate round 1, item 1): two thresholds
 *  so the bench never blinks at a boundary. Dim when scrolling, or
 *  when text overlaps the bench band by ≥ DIM_PX; restore only when
 *  settled AND the worst text overlap is strictly below RESTORE_PX
 *  (restore threshold < dim threshold). Between the thresholds the
 *  previous state holds. Pure. */
export const BENCH_GHOST_DIM_PX = 6;
export const BENCH_GHOST_RESTORE_PX = 3;

export function shouldGhostBench(
  currentlyGhost: boolean,
  scrolling: boolean,
  maxTextOverlapPx: number,
): boolean {
  if (scrolling) return true;
  if (!currentlyGhost && maxTextOverlapPx >= BENCH_GHOST_DIM_PX) return true;
  if (currentlyGhost && maxTextOverlapPx < BENCH_GHOST_RESTORE_PX) return false;
  return currentlyGhost;
}

/** Radius around a cursor's own bench slot inside which it counts as
 *  seated (debate round 2, B3). Covers the bench bob (±~1px), the
 *  think drift radius (≤7.5px) and the one-shot lean (≤8px), with
 *  margin — a genuinely seated cursor never reads as unseated, and
 *  a working cursor only ghosts while it happens to stand within
 *  20px of its own slot, which its own motion ends at once. Pure. */
export const SEATED_BENCH_RADIUS_PX = 20;

/** Position-based seating test (debate round 2, B3): is this cursor
 *  physically sitting at its own bench slot? Mode-based ghosting
 *  leaked vivid cursors onto paragraph text — think/travel cursors
 *  staged at their bench slots rendered full-opacity while parked
 *  cursors ghosted — so the render now ghosts by position, not by
 *  mode. A frozen orphan at a content anchor is far from its slot
 *  and still renders vivid, so this never masks a stuck cursor. */
export function isSeatedAtBench(
  x: number,
  y: number,
  slotX: number,
  slotY: number,
  radiusPx: number = SEATED_BENCH_RADIUS_PX,
): boolean {
  return Math.hypot(x - slotX, y - slotY) <= radiusPx;
}

export function benchSlots(
  viewportWidth: number,
  viewportHeight: number,
  sizes: number[],
  /** Footer lift (debate round 4): while the footer builds, the whole
   *  formation rises by this many px so it never covers the footer
   *  work — the bench moves, never dims below the signed floor. */
  liftPx = 0,
): Array<{ x: number; y: number }> {
  const count = sizes.length;
  if (count === 0) return [];
  const maxSize = Math.max(...sizes);
  const pitchX = maxSize + BENCH_GAP_X;
  const capacity = Math.max(
    1,
    Math.floor((viewportWidth - 2 * BENCH_SIDE_MARGIN + BENCH_GAP_X) / pitchX),
  );
  const rows = Math.ceil(count / capacity);
  const perRow = Math.ceil(count / rows);
  const pitchY = maxSize + BENCH_ROW_GAP;
  return sizes.map((size, i) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const rowCount = Math.min(perRow, count - row * perRow);
    const rowWidth = rowCount * pitchX - BENCH_GAP_X;
    const x =
      (viewportWidth - rowWidth) / 2 + col * pitchX + (maxSize - size) / 2;
    // Row 0 is the bottom row; higher rows stack above it. Bottoms
    // align: each cursor's bottom edge sits on the same baseline.
    const y = Math.max(
      0,
      viewportHeight - BENCH_BOTTOM_MARGIN - size - row * pitchY - liftPx,
    );
    return { x, y };
  });
}

/** Regroup cloud (debate round 4, B6): between sections the swarm
 *  gathers mid-screen for ~0.5–1s before fanning to the next build —
 *  a visible regroup beat, not a scatter. Golden-angle spiral around
 *  the viewport centre, so the formation reads as one cloud with
 *  sixteen distinct positions, never a stack. Pure. */
export function regroupSlots(
  viewportWidth: number,
  viewportHeight: number,
  count: number,
): Array<{ x: number; y: number }> {
  const cx = viewportWidth / 2;
  const cy = viewportHeight * 0.45;
  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i * 2.39996) % (Math.PI * 2);
    const radius = 40 + Math.sqrt(i) * 38;
    out.push({
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius * 0.7,
    });
  }
  return out;
}

/** Bench bob: a whisper of life for a parked cursor — ~1px, very
 *  slow. Effectively still: the bench reads as waiting, not asleep,
 *  and never as jitter. */
export function benchBob(phase: number, nowMs: number): { x: number; y: number } {
  const t = nowMs / 1000;
  return {
    x: Math.sin(t * 0.6 + phase) * 0.5,
    y: Math.sin(t * 0.45 + phase * 1.3) * 1,
  };
}

/**
 * Live-translated journey point: the journey's SHAPE is preserved, but
 * the whole path shifts by (liveFinal − plannedFinal) × t, so the
 * cursor lands exactly on the target's live position at t = 1 even if
 * the target scrolled mid-journey. At t = 0 the shift is zero (the
 * launch point never jumps); without scrolling, liveFinal equals
 * plannedFinal and the point is unchanged.
 */
export function liveTravelPoint(
  pathPoint: ViewportPoint,
  plannedFinal: ViewportPoint,
  liveFinal: ViewportPoint,
  t: number,
): ViewportPoint {
  const k = Math.max(0, Math.min(1, t));
  return {
    x: pathPoint.x + (liveFinal.x - plannedFinal.x) * k,
    y: pathPoint.y + (liveFinal.y - plannedFinal.y) * k,
  };
}

/**
 * Map scrub progress (element travel from viewport-entry to focus) to the
 * number of verb stages the swarm is allowed to have started on that
 * element. Progress 0 allows nothing; any progress > 0 allows the first
 * stage (the build begins on entry); progress 1 allows everything.
 * Monotonic: scrolling back never unbuilds.
 */
export function stageIndexForProgress(
  progress: number,
  stepCount: number,
): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return stepCount;
  return Math.min(stepCount, Math.floor(progress * stepCount) + 1);
}

/** Intra-job hop duration (debate round 3, R2): distance-based with
 *  NO 1000ms floor — a 50px same-rect hop taking 1000ms is a floor
 *  bug, not pacing. Floor ~250ms so the hop still reads as movement,
 *  not a teleport; the rate matches the fluid journey rate, and the
 *  call site still divides by the cursor's speedMul, so archetype
 *  character survives. Long journeys keep fluidJourneyDurationMs
 *  unchanged (C2) — this applies only to same-job hops. Pure. */
export function hopDurationMs(distancePx: number): number {
  if (!(distancePx > 0)) return 250;
  return Math.max(250, Math.round((distancePx / 1.1) * 1.25));
}

/** Timed cursor journey length for a trip of `distancePx`: paced so a
 *  journey is always watchable — never a near-teleport, never a slog.
 *  distance / 720 px-per-second (premium pacing, ~25% slower than the old
 *  /900), clamped to [1000ms, 1875ms]. */
export function journeyDurationMs(distancePx: number): number {
  if (!(distancePx > 0)) return 1000;
  return Math.max(1000, Math.min(1875, Math.round((distancePx / 720) * 1000)));
}

/** Variable typing speed: base ms/char scaled by 0.6x-1.5x, never constant. */
export function imperfectDelay(baseMs: number, rng: () => number): number {
  return baseMs * (0.6 + rng() * 0.9);
}

/** Occasional backspace correction (~12%) so typing reads as work. */
export function shouldCorrect(rng: () => number): boolean {
  return rng() < 0.12;
}

/* =====================================================================
 * Journey paths with genuinely different SHAPES (2026-11-03
 * de-Christmas round). The old model was one quadratic bezier per
 * journey with a per-cursor curvature scalar: same shape family, only
 * the bend amount differed — the eye reads that as fixed duplicate
 * paths with an offset. Now each journey picks a shape strategy at
 * random (seeded per cursor + trip, so shapes vary trip-to-trip, not
 * just cursor-to-cursor): a single arc, an S-curve, or a two-segment
 * waypoint path. Momentum carryover still bends the first control
 * point along the incoming velocity; overshoot still lands exactly.
 * ===================================================================== */

/** Deterministic PRNG (mulberry32): reproducible shapes in tests,
 *  varying shapes at runtime via per-trip seeds. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type JourneyShape = 'arc' | 'scurve' | 'waypoint';

export interface JourneySegment {
  c1: ViewportPoint;
  c2: ViewportPoint;
  to: ViewportPoint;
}

export interface JourneyPath {
  from: ViewportPoint;
  segments: JourneySegment[];
  /** Straight-line from→to distance, for overshoot scaling. */
  dist: number;
}

function unitPerp(from: ViewportPoint, to: ViewportPoint): ViewportPoint {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: 0, y: 1 };
  return { x: -dy / len, y: dx / len };
}

/** Plan one journey's path. `rng` drives shape + bend choices; `prevVel`
 *  (px/s) bends the launch along the incoming direction (carryover);
 *  `curvature` scales bend magnitudes (archetype character). */
export function planJourney(
  from: ViewportPoint,
  to: ViewportPoint,
  opts: { rng: () => number; prevVel?: ViewportPoint; curvature?: number },
): JourneyPath {
  const { rng, prevVel, curvature = 1 } = opts;
  const dist = distance(from, to);
  if (dist < 1) {
    return { from, segments: [{ c1: from, c2: from, to }], dist };
  }
  const perp = unitPerp(from, to);
  const sign = () => (rng() < 0.5 ? -1 : 1);
  const mag = (lo: number, hi: number) => (lo + rng() * (hi - lo)) * dist * curvature;
  const shapeIdx = Math.floor(rng() * 3);
  const shape: JourneyShape = shapeIdx === 0 ? 'arc' : shapeIdx === 1 ? 'scurve' : 'waypoint';
  let segments: JourneySegment[];
  if (shape === 'arc') {
    // One shared sideways offset so the arc bends cleanly (two
    // independent x/y offsets would skew it diagonally).
    const off = (0.15 + rng() * 0.45) * dist * curvature * sign();
    const clean: ViewportPoint = {
      x: (from.x + to.x) / 2 + perp.x * off,
      y: (from.y + to.y) / 2 + perp.y * off,
    };
    segments = [{ c1: clean, c2: clean, to }];
  } else if (shape === 'scurve') {
    const off1 = (0.15 + rng() * 0.35) * dist * curvature * sign();
    const off2 = (0.15 + rng() * 0.35) * dist * curvature * sign();
    const c1 = {
      x: from.x + (to.x - from.x) / 3 + perp.x * off1,
      y: from.y + (to.y - from.y) / 3 + perp.y * off1,
    };
    const c2 = {
      x: from.x + (2 * (to.x - from.x)) / 3 + perp.x * off2,
      y: from.y + (2 * (to.y - from.y)) / 3 + perp.y * off2,
    };
    segments = [{ c1, c2, to }];
  } else {
    const mid: ViewportPoint = {
      x: (from.x + to.x) / 2 + perp.x * (0.2 + rng() * 0.3) * dist * sign() + (to.x - from.x) * (rng() - 0.5) * 0.3,
      y: (from.y + to.y) / 2 + perp.y * (0.2 + rng() * 0.3) * dist * sign() + (to.y - from.y) * (rng() - 0.5) * 0.3,
    };
    const w1 = bezierControl(from, mid, (rng() * 2 - 1) * dist * 0.2 * curvature);
    const w2 = bezierControl(mid, to, (rng() * 2 - 1) * dist * 0.2 * curvature);
    segments = [
      { c1: w1, c2: w1, to: mid },
      { c1: w2, c2: w2, to },
    ];
  }
  // Carryover: bend the first control point along the incoming velocity
  // so a direction change is a curve, not a corner (same rule as the old
  // carryoverControl: below ~40px/s the cursor is effectively at rest).
  if (prevVel) {
    const speed = Math.hypot(prevVel.x, prevVel.y);
    if (speed >= 40) {
      const carry = Math.min(dist * 0.3, 110) * Math.min(1, speed / 500);
      const dir = { x: prevVel.x / speed, y: prevVel.y / speed };
      const thrown = { x: from.x + dir.x * carry, y: from.y + dir.y * carry };
      const first = segments[0];
      segments = [
        {
          ...first,
          c1: { x: (first.c1.x + thrown.x) / 2, y: (first.c1.y + thrown.y) / 2 },
        },
        ...segments.slice(1),
      ];
    }
  }
  return { from, segments, dist };
}

/** Point on a cubic bezier at t. */
export function cubicPoint(
  p0: ViewportPoint,
  c1: ViewportPoint,
  c2: ViewportPoint,
  p1: ViewportPoint,
  t: number,
): ViewportPoint {
  const u = 1 - t;
  return {
    x:
      u * u * u * p0.x +
      3 * u * u * t * c1.x +
      3 * u * t * t * c2.x +
      t * t * t * p1.x,
    y:
      u * u * u * p0.y +
      3 * u * u * t * c1.y +
      3 * u * t * t * c2.y +
      t * t * t * p1.y,
  };
}

/** Point on a journey path at t (chord-length-weighted across segments,
 *  so pacing stays even when a waypoint path has uneven legs). */
export function journeyPathPoint(path: JourneyPath, t: number): ViewportPoint {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0) return path.from;
  const last = path.segments[path.segments.length - 1];
  if (!last) return path.from;
  if (clamped >= 1) return last.to;
  let prev = path.from;
  const lens: number[] = [];
  let total = 0;
  for (const s of path.segments) {
    const l = Math.max(distance(prev, s.to), 1e-6);
    lens.push(l);
    total += l;
    prev = s.to;
  }
  let acc = clamped * total;
  prev = path.from;
  for (let i = 0; i < path.segments.length; i += 1) {
    const s = path.segments[i];
    if (acc <= lens[i] || i === path.segments.length - 1) {
      const lt = Math.max(0, Math.min(1, acc / lens[i]));
      return cubicPoint(prev, s.c1, s.c2, s.to, lt);
    }
    acc -= lens[i];
    prev = s.to;
  }
  return last.to;
}

/** Journey path point with the overshoot-and-settle envelope: the
 *  cursor pushes past its target along the final approach direction
 *  (last control point into the target) and lands exactly on `to`
 *  at t = 1. */
export function journeyPathPointWithOvershoot(
  path: JourneyPath,
  t: number,
  overshoot = 0.08,
): ViewportPoint {
  const p = journeyPathPoint(path, t);
  const push = overshootSettle(t, overshoot);
  const last = path.segments[path.segments.length - 1];
  if (push === 0 || !last) return p;
  let dx = last.to.x - last.c2.x;
  let dy = last.to.y - last.c2.y;
  let len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    dx = last.to.x - path.from.x;
    dy = last.to.y - path.from.y;
    len = Math.hypot(dx, dy) || 1;
  }
  const amt = push * path.dist;
  return { x: p.x + (dx / len) * amt, y: p.y + (dy / len) * amt };
}

/* =====================================================================
 * Non-occlusion helpers (2026-11-03 de-Christmas round). A big cursor
 * must never dwell, rest, or point from inside a content box: it points
 * AT content from outside it. The hero build is exempt only for the
 * element actively being drawn/typed — the acting cursor must touch
 * its box, and that contact is transient per verb.
 * ===================================================================== */

/** Dwell/point anchor OUTSIDE a target rect: the nearest edge midpoint
 *  (top / bottom / left / right), offset outward by `margin` (caller
 *  passes cursor size + 10), clamped into the viewport. The ring still
 *  frames the element; the cursor sits beside it, never on it. */
export function edgeAnchor(
  rect: RectLike,
  from: ViewportPoint,
  margin: number,
  viewportWidth: number,
  viewportHeight: number,
): ViewportPoint {
  const right = rect.right ?? rect.left + rect.width;
  const bottom = rect.bottom ?? rect.top + rect.height;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const cands = [
    { x: cx, y: rect.top - margin },
    { x: cx, y: bottom + margin },
    { x: rect.left - margin, y: cy },
    { x: right + margin, y: cy },
  ];
  const inside = cands.filter(
    (p) => p.x >= 0 && p.x <= viewportWidth && p.y >= 0 && p.y <= viewportHeight,
  );
  const pool =
    inside.length > 0
      ? inside
      : [
          {
            x: Math.max(0, Math.min(viewportWidth, cx)),
            y: Math.max(0, Math.min(viewportHeight, cy)),
          },
        ];
  let best = pool[0];
  let bd = Infinity;
  for (const p of pool) {
    const d = distance(p, from);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

export type EdgeSide = 'top' | 'bottom' | 'left' | 'right';

/** Dwell/point anchor OUTSIDE a target rect that ALSO avoids parking
 *  the cursor's box on a neighboring interactive element (debate
 *  round 2, B4): the four edge midpoints are tried nearest-first,
 *  and a side is skipped when the cursor box placed there (plus a
 *  4px wobble margin) would intersect any avoid rect. Falls back to
 *  the plain nearest edge when every side is blocked or offscreen —
 *  never strands the cursor at the rect center. Pure. */
export function edgeAnchorAvoiding(
  rect: RectLike,
  from: ViewportPoint,
  margin: number,
  viewportWidth: number,
  viewportHeight: number,
  avoidRects: ReadonlyArray<RectLike> = [],
  cursorSizePx: number = 0,
): ViewportPoint {
  const right = rect.right ?? rect.left + rect.width;
  const bottom = rect.bottom ?? rect.top + rect.height;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const cands = [
    { x: cx, y: rect.top - margin },
    { x: cx, y: bottom + margin },
    { x: rect.left - margin, y: cy },
    { x: right + margin, y: cy },
  ];
  const INFLATE = 4;
  const boxHitsAvoid = (p: ViewportPoint) =>
    avoidRects.some((r) => {
      const rr = r.right ?? r.left + r.width;
      const bb = r.bottom ?? r.top + r.height;
      return (
        p.x - INFLATE < rr + INFLATE &&
        p.x + cursorSizePx + INFLATE > r.left - INFLATE &&
        p.y - INFLATE < bb + INFLATE &&
        p.y + cursorSizePx + INFLATE > r.top - INFLATE
      );
    });
  const inside = cands.filter(
    (p) =>
      p.x >= 0 &&
      p.x <= viewportWidth &&
      p.y >= 0 &&
      p.y <= viewportHeight &&
      !boxHitsAvoid(p),
  );
  if (inside.length > 0) {
    let best = inside[0];
    let bd = Infinity;
    for (const p of inside) {
      const d = distance(p, from);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }
  return edgeAnchor(rect, from, margin, viewportWidth, viewportHeight);
}

/** Offset midpoint of one side of a rect — the dwell cursor's perch
 *  for that side. Unlike edgeAnchor, this does not filter to the
 *  viewport: callers decide what to do when the side leaves it. */
export function edgePointForSide(
  rect: RectLike,
  side: EdgeSide,
  margin: number,
): ViewportPoint {
  const right = rect.right ?? rect.left + rect.width;
  const bottom = rect.bottom ?? rect.top + rect.height;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  switch (side) {
    case 'top':
      return { x: cx, y: rect.top - margin };
    case 'bottom':
      return { x: cx, y: bottom + margin };
    case 'left':
      return { x: rect.left - margin, y: cy };
    case 'right':
      return { x: right + margin, y: cy };
  }
}

/** Which side's midpoint is nearest to a point (used to remember a
 *  dwell cursor's side, so it can track the live rect from it). */
export function edgeSideFor(rect: RectLike, from: ViewportPoint): EdgeSide {
  const sides: EdgeSide[] = ['top', 'bottom', 'left', 'right'];
  let best: EdgeSide = 'top';
  let bd = Infinity;
  for (const s of sides) {
    const p = edgePointForSide(rect, s, 0);
    const d = distance(p, from);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

/** Is a remembered dwell edge side still on-screen? The detach rule
 *  ends a gesture when its side leaves the viewport instead of
 *  re-anchoring to a boundary point — boundary parking is what read
 *  as chasing a passed frame. */
export function edgeSideInView(
  rect: RectLike,
  side: EdgeSide,
  margin: number,
  viewportWidth: number,
  viewportHeight: number,
): boolean {
  const p = edgePointForSide(rect, side, margin);
  return p.x >= 0 && p.x <= viewportWidth && p.y >= 0 && p.y <= viewportHeight;
}

/** Push a point out of any rect it sits inside (inflated by 4px),
 *  to the nearest edge plus `margin`. Points already outside pass
 *  through unchanged. Used for think centers and idle anchors so a
 *  cursor never settles on readable content. */
export function nudgeOutOfRects(
  point: ViewportPoint,
  rects: ReadonlyArray<RectLike>,
  margin: number,
): ViewportPoint {
  let p = { ...point };
  for (let pass = 0; pass < 2; pass += 1) {
    let moved = false;
    for (const r of rects) {
      const right = r.right ?? r.left + r.width;
      const bottom = r.bottom ?? r.top + r.height;
      if (p.x >= r.left - 4 && p.x <= right + 4 && p.y >= r.top - 4 && p.y <= bottom + 4) {
        const dl = p.x - (r.left - margin);
        const dr = right + margin - p.x;
        const dt = p.y - (r.top - margin);
        const db = bottom + margin - p.y;
        const m = Math.min(dl, dr, dt, db);
        if (m === dl) p = { x: r.left - margin, y: p.y };
        else if (m === dr) p = { x: right + margin, y: p.y };
        else if (m === dt) p = { x: p.x, y: r.top - margin };
        else p = { x: p.x, y: bottom + margin };
        moved = true;
      }
    }
    if (!moved) break;
  }
  return p;
}

/** Where a bubble ends up: beside its cursor (the normal chat read),
 *  or — when no cursor-side spot clears the target and its neighbors
 *  (small cards with an edge-hugging cursor leave no such spot) —
 *  anchored to the target itself, as a label above or below it. */
export type BubbleSide = 'right' | 'left' | 'above' | 'below';

export type BubblePlacement =
  | { kind: 'cursor'; side: BubbleSide }
  | { kind: 'target'; side: 'above' | 'below' };

function bubbleCandidates(
  cursor: ViewportPoint,
  bubbleW: number,
  bubbleH: number,
): Array<{ side: BubbleSide; x: number; y: number }> {
  return [
    { side: 'right', x: cursor.x + 32, y: cursor.y - 14 },
    { side: 'left', x: cursor.x - 32 - bubbleW, y: cursor.y - 14 },
    { side: 'above', x: cursor.x - bubbleW / 2, y: cursor.y - 14 - bubbleH - 10 },
    { side: 'below', x: cursor.x - bubbleW / 2, y: cursor.y + 34 },
  ];
}

function makeBubbleFilters(
  bubbleW: number,
  bubbleH: number,
  viewportWidth: number,
  viewportHeight: number,
  target: RectLike | null,
  extraAvoid: ReadonlyArray<RectLike>,
) {
  const gap = 8;
  const inView = (c: { x: number; y: number }) =>
    c.x >= gap &&
    c.y >= gap &&
    c.x + bubbleW <= viewportWidth - gap &&
    c.y + bubbleH <= viewportHeight - gap;
  const hitsRect = (c: { x: number; y: number }, r: RectLike) => {
    const right = r.right ?? r.left + r.width;
    const bottom = r.bottom ?? r.top + r.height;
    return (
      c.x < right && c.x + bubbleW > r.left && c.y < bottom && c.y + bubbleH > r.top
    );
  };
  const overlaps = (c: { x: number; y: number }) => {
    if (target && hitsRect(c, target)) return true;
    return extraAvoid.some((r) => hitsRect(c, r));
  };
  return { inView, overlaps, hitsRect };
}

/** First cursor side whose bubble stays in view and covers nothing, or
 *  null when every side would cover the target or a neighbor. */
function pickClearCursorSide(
  cursor: ViewportPoint,
  bubbleW: number,
  bubbleH: number,
  viewportWidth: number,
  viewportHeight: number,
  target: RectLike | null,
  extraAvoid: ReadonlyArray<RectLike>,
): BubbleSide | null {
  const cands = bubbleCandidates(cursor, bubbleW, bubbleH);
  const { inView, overlaps } = makeBubbleFilters(
    bubbleW,
    bubbleH,
    viewportWidth,
    viewportHeight,
    target,
    extraAvoid,
  );
  for (const c of cands) {
    if (inView(c) && !overlaps(c)) return c.side;
  }
  return null;
}

export function chooseBubbleSide(
  cursor: ViewportPoint,
  bubbleW: number,
  bubbleH: number,
  viewportWidth: number,
  viewportHeight: number,
  target: RectLike | null,
  extraAvoid: ReadonlyArray<RectLike> = [],
): BubbleSide {
  const clear = pickClearCursorSide(
    cursor,
    bubbleW,
    bubbleH,
    viewportWidth,
    viewportHeight,
    target,
    extraAvoid,
  );
  if (clear) return clear;
  const cands = bubbleCandidates(cursor, bubbleW, bubbleH);
  const { inView } = makeBubbleFilters(
    bubbleW,
    bubbleH,
    viewportWidth,
    viewportHeight,
    target,
    extraAvoid,
  );
  for (const c of cands) {
    if (inView(c)) return c.side;
  }
  return 'right';
}

/** Full placement: a clear cursor side when one exists; otherwise a
 *  label above the target (below it when above is out of view or
 *  would cover a neighbor); the old first-in-view fallback only when
 *  nothing clears. The target-anchored spot must not cover the
 *  speaking cursor either — for a top-edge cursor, above would hide
 *  it, so below wins instead. */
export function chooseBubblePlacement(
  cursor: ViewportPoint,
  bubbleW: number,
  bubbleH: number,
  viewportWidth: number,
  viewportHeight: number,
  target: RectLike | null,
  extraAvoid: ReadonlyArray<RectLike> = [],
): BubblePlacement {
  const clear = pickClearCursorSide(
    cursor,
    bubbleW,
    bubbleH,
    viewportWidth,
    viewportHeight,
    target,
    extraAvoid,
  );
  if (clear) return { kind: 'cursor', side: clear };
  if (target) {
    const centerX = target.left + target.width / 2;
    const top = target.top ?? 0;
    const bottom = target.bottom ?? target.top + target.height;
    const { inView, hitsRect } = makeBubbleFilters(
      bubbleW,
      bubbleH,
      viewportWidth,
      viewportHeight,
      target,
      extraAvoid,
    );
    const coversCursor = (c: { x: number; y: number }) =>
      cursor.x >= c.x - 4 &&
      cursor.x <= c.x + bubbleW + 4 &&
      cursor.y >= c.y - 4 &&
      cursor.y <= c.y + bubbleH + 4;
    const above = { x: centerX - bubbleW / 2, y: top - bubbleH - 14 };
    const below = { x: centerX - bubbleW / 2, y: bottom + 14 };
    const neighborsClear = (c: { x: number; y: number }) =>
      !extraAvoid.some((r) => hitsRect(c, r));
    if (inView(above) && neighborsClear(above) && !coversCursor(above)) {
      return { kind: 'target', side: 'above' };
    }
    if (inView(below) && neighborsClear(below) && !coversCursor(below)) {
      return { kind: 'target', side: 'below' };
    }
  }
  return { kind: 'cursor', side: chooseBubbleSide(cursor, bubbleW, bubbleH, viewportWidth, viewportHeight, target, extraAvoid) };
}
