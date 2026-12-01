import { describe, expect, it } from 'vitest';
import {
  MAX_CONCURRENT_FOCUS,
  ROAM_COOLDOWN_MAX_MS,
  ROAM_COOLDOWN_MIN_MS,
  ROAM_CURSORS_PER_GESTURE,
  ROAM_DWELL_MAX_MS,
  ROAM_DWELL_MIN_MS,
  ROAM_IDLE_RESUME_MS,
  ROAM_REVISIT_COOLDOWN_MS,
  ROAM_SCROLL_QUIET_MS,
  ROAM_SUBSEQUENT_QUIET_MS,
  ROAM_TARGETS,
  allocateGestureCursors,
  isGestureEligible,
  isScrollPaused,
  rankRoamTargets,
  roamCooldownMs,
  roamDwellMs,
  type RoamCandidate,
} from './roaming';

/** Act 3 rules: the tour picks focus-worthy elements actually in the
 *  viewport, never more than two gestures at once, never blocks
 *  pointer events (the layer is pointer-events: none — enforced in
 *  style.css and by the overlay's construction, asserted here via the
 *  ranking contract), never re-picks a just-visited target, and never
 *  chases a target that scrolled out of view. */

const cand = (
  key: string,
  defId: string,
  inView: boolean,
  sinceVisitedMs: number,
  active = false,
): RoamCandidate => ({ key, defId, inView, sinceVisitedMs, active });

describe('roam target definitions', () => {
  it('covers the tour: flagship, projects, architecture, terminal, capability, about, contact — no header chrome (item 2)', () => {
    expect(ROAM_TARGETS.map((t) => t.id)).toEqual([
      'flagship-nodes',
      'flagship-visual',
      'project-slice',
      'arch-node',
      'terminal',
      'capability-group',
      'about',
      'contact-cta',
    ]);
  });

  it('points contact at the single CTA button, not the actions row (item 16)', () => {
    const contact = ROAM_TARGETS.find((t) => t.id === 'contact-cta')!;
    expect(contact.selector).toBe('#contact .contact-actions > a:first-child');
  });

  it('uses main selectors (read, never edited) and never targets the hero', () => {
    for (const t of ROAM_TARGETS) {
      expect(t.selector.length).toBeGreaterThan(0);
      expect(t.label.length).toBeGreaterThan(0);
      expect(t.selector).not.toMatch(/hero/);
    }
    const ids = ROAM_TARGETS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('caps concurrent gestures at two so the tour never gets noisy', () => {
    expect(MAX_CONCURRENT_FOCUS).toBe(2);
  });

  it('assigns exactly one cursor per gesture (no commander + wingman)', () => {
    expect(ROAM_CURSORS_PER_GESTURE).toBe(1);
  });

  it('keeps visited targets out of rotation for 12s and resumes 3s after interaction', () => {
    expect(ROAM_REVISIT_COOLDOWN_MS).toBe(12000);
    expect(ROAM_IDLE_RESUME_MS).toBe(3000);
  });

  it('pauses moving-target roam activity for a 600ms quiet window after scrolling (stationary targets exempt)', () => {
    expect(ROAM_SCROLL_QUIET_MS).toBe(600);
    expect(isScrollPaused(5000, 0)).toBe(false);
    expect(isScrollPaused(5000, 4500)).toBe(true);
    expect(isScrollPaused(5099, 4500)).toBe(true);
    expect(isScrollPaused(5100, 4500)).toBe(false);
  });

  it('holds subsequent gestures in a stationary stretch to a ≥6s quiet floor (round 3, R10)', () => {
    // The floor is ten times the scroll-quiet threshold: the first
    // gesture after a pause is prompt, the next ones are not.
    expect(ROAM_SUBSEQUENT_QUIET_MS).toBe(6000);
    expect(ROAM_SUBSEQUENT_QUIET_MS).toBeGreaterThanOrEqual(10 * ROAM_SCROLL_QUIET_MS);
  });
});

describe('allocateGestureCursors (one cursor, never shared)', () => {
  it('returns at most one cursor, the first idle one not already taken', () => {
    expect(allocateGestureCursors([3, 5, 7], new Set())).toEqual([3]);
    expect(allocateGestureCursors([3, 5, 7], new Set([3]))).toEqual([5]);
    expect(allocateGestureCursors([3, 5], new Set([3, 5]))).toEqual([]);
    expect(allocateGestureCursors([], new Set())).toEqual([]);
  });

  it('never gives two concurrent gestures the same cursor', () => {
    const taken = new Set<number>();
    const first = allocateGestureCursors([0, 1, 2], taken);
    first.forEach((ci) => taken.add(ci));
    const second = allocateGestureCursors([0, 1, 2], taken);
    expect(second).toEqual([1]);
    expect(new Set([...first, ...second]).size).toBe(2);
  });
});

describe('rankRoamTargets (in-viewport first, page order tiebreak)', () => {
  it('prefers in-view candidates over merely-near ones', () => {
    const ranked = rankRoamTargets(
      [
        cand('near:0', 'arch-node', false, Infinity),
        cand('view:0', 'project-slice', true, Infinity),
      ],
      2,
    );
    expect(ranked.map((c) => c.key)).toEqual(['view:0', 'near:0']);
  });

  it('keeps definition (page) order within each visibility band', () => {
    const ranked = rankRoamTargets(
      [
        cand('project-slice:2', 'project-slice', true, Infinity),
        cand('project-slice:0', 'project-slice', true, Infinity),
        cand('project-slice:1', 'project-slice', true, Infinity),
      ],
      3,
    );
    expect(ranked.map((c) => c.key)).toEqual([
      'project-slice:2',
      'project-slice:0',
      'project-slice:1',
    ]);
  });

  it('never picks an already-active target', () => {
    const ranked = rankRoamTargets(
      [
        cand('terminal:0', 'terminal', true, Infinity, true),
        cand('project-slice:0', 'project-slice', true, Infinity),
      ],
      2,
    );
    expect(ranked.map((c) => c.key)).toEqual(['project-slice:0']);
  });

  it('never re-picks a target inside the revisit cooldown', () => {
    const ranked = rankRoamTargets(
      [
        cand('terminal:0', 'terminal', true, 5000),
        cand('terminal:1', 'terminal', true, ROAM_REVISIT_COOLDOWN_MS),
        cand('project-slice:0', 'project-slice', true, Infinity),
      ],
      3,
    );
    expect(ranked.map((c) => c.key)).toEqual(['terminal:1', 'project-slice:0']);
  });

  it('caps the pick at the requested limit', () => {
    const ranked = rankRoamTargets(
      [
        cand('a:0', 'terminal', true, Infinity),
        cand('a:1', 'terminal', true, Infinity),
        cand('a:2', 'terminal', true, Infinity),
      ],
      MAX_CONCURRENT_FOCUS,
    );
    expect(ranked).toHaveLength(2);
  });

  it('returns nothing for a zero limit or an empty list', () => {
    expect(rankRoamTargets([cand('a:0', 'terminal', true, Infinity)], 0)).toEqual([]);
    expect(rankRoamTargets([], 2)).toEqual([]);
  });
});

describe('roamDwellMs', () => {
  it('stays inside the 1400–2600ms dwell band and is deterministic', () => {
    expect(ROAM_DWELL_MIN_MS).toBe(1400);
    expect(ROAM_DWELL_MAX_MS).toBe(2600);
    for (const seed of [0, 1, 42, 123456, 987654321]) {
      const d = roamDwellMs(seed);
      expect(d).toBeGreaterThanOrEqual(ROAM_DWELL_MIN_MS);
      expect(d).toBeLessThanOrEqual(ROAM_DWELL_MAX_MS);
      expect(roamDwellMs(seed)).toBe(d);
    }
  });

  it('varies dwell across targets (no lockstep tour)', () => {
    const dwells = new Set(
      ['terminal:0', 'project-slice:0', 'arch-node:0', 'capability-group:0'].map((k) =>
        roamDwellMs(k.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0)),
      ),
    );
    expect(dwells.size).toBeGreaterThan(1);
  });

  it('varies dwell across visits to the same target (no metronome)', () => {
    const seed = 'arch-node:0'.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0);
    const dwells = [1, 2, 3, 4, 5, 6].map((v) => roamDwellMs(seed, v));
    // Spread, not just distinctness: the old polynomial hash landed
    // consecutive visits 1ms apart (live-measured: same target dwelled
    // 2582/2581/2583ms across visits). A real de-metronome needs a
    // spread well above frame-timing noise (~30ms).
    expect(Math.max(...dwells) - Math.min(...dwells)).toBeGreaterThanOrEqual(200);
    for (const d of dwells) {
      expect(d).toBeGreaterThanOrEqual(ROAM_DWELL_MIN_MS);
      expect(d).toBeLessThanOrEqual(ROAM_DWELL_MAX_MS);
    }
  });
});

describe('roamCooldownMs', () => {
  it('stays inside the 9–16s band and varies across visits', () => {
    const seed = 424242;
    const cooldowns = [0, 1, 2, 3, 4, 5].map((v) => roamCooldownMs(seed, v));
    expect(Math.max(...cooldowns) - Math.min(...cooldowns)).toBeGreaterThanOrEqual(1000);
    for (const c of cooldowns) {
      expect(c).toBeGreaterThanOrEqual(ROAM_COOLDOWN_MIN_MS);
      expect(c).toBeLessThanOrEqual(ROAM_COOLDOWN_MAX_MS);
    }
  });

  it('rankRoamTargets honors a per-candidate cooldown', () => {
    const base = (key: string, since: number, cooldownMs: number): RoamCandidate => ({
      key,
      defId: 'terminal',
      inView: true,
      sinceVisitedMs: since,
      cooldownMs,
      active: false,
    });
    const ranked = rankRoamTargets(
      [
        base('a:0', 10000, 15000),
        base('a:1', 10000, 9000),
      ],
      2,
    );
    expect(ranked.map((c) => c.key)).toEqual(['a:1']);
  });
});

describe('isGestureEligible (items 9 + 13: substantially visible only)', () => {
  const vw = 1440;
  const vh = 900;
  it('accepts a fully visible target', () => {
    expect(isGestureEligible({ left: 100, top: 100, width: 300, height: 60 }, vw, vh)).toBe(true);
  });
  it('accepts ≥50% of height visible', () => {
    // 200px tall, 100px in view at the bottom edge.
    expect(isGestureEligible({ left: 100, top: 800, width: 300, height: 200 }, vw, vh)).toBe(true);
  });
  it('accepts ≥120px visible even when that is under 50% of height', () => {
    // 400px tall, 130px in view — under 50% but over the px floor.
    expect(isGestureEligible({ left: 100, top: 770, width: 300, height: 400 }, vw, vh)).toBe(true);
  });
  it('rejects a sliver under both bars', () => {
    // 400px tall, 100px in view — under 50% and under 120px.
    expect(isGestureEligible({ left: 100, top: 800, width: 300, height: 400 }, vw, vh)).toBe(false);
  });
  it('rejects offscreen and zero-size rects', () => {
    expect(isGestureEligible({ left: 100, top: 950, width: 300, height: 60 }, vw, vh)).toBe(false);
    expect(isGestureEligible({ left: 100, top: 100, width: 0, height: 60 }, vw, vh)).toBe(false);
    expect(isGestureEligible({ left: 1500, top: 100, width: 300, height: 60 }, vw, vh)).toBe(false);
  });
});
