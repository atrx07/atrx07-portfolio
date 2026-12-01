import { describe, expect, it } from 'vitest';
import {
  ALL_UNITS,
  ARCHETYPES,
  HERO_FANOUT_DELAY_MS,
  HERO_FANOUT_ORDER,
  HERO_FANOUT_STAGGER_MAX_MS,
  HERO_FANOUT_STAGGER_MIN_MS,
  HERO_JOBS,
  HERO_SETTLE_MS,
  SECTION_BUDGET_MS,
  SECTION_CAP_MS,
  SECTION_UNITS,
  SECTION_WAVE_MAX,
  SECTION_WAVE_MIN,
  STAGED_FADE_MS,
  SWARM_SIZE,
  TERMINAL_DEMO_COMMAND,
  TERMINAL_IDLE_MS,
  WATCHDOG_UNRESOLVABLE_MS,
  WIPE_BUDGET_PER_FRAME,
  WIRE_VISIBLE_FLOOR_MS,
  actorProfile,
  actorStepSchedule,
  allocateWave,
  archetypeForCursor,
  CHAIN_CARRY_VERBS,
  CHAIN_MERGED_JOB_IDS,
  clampPoint,
  createWipeBudget,
  cursorColor,
  cursorSize,
  firstStepThinkDurMs,
  heroBuiltClass,
  heroQuietResumeDue,
  jobAnchor,
  nearestBalancedAssignment,
  nearWorkScatter,
  quietResumeDue,
  restZone,
  stagedCursorIndices,
  stagedFadeFactor,
  stepsForJob,
  terminalDemoHasVisitorText,
  terminalDemoShouldSkip,
  thinkJitterMs,
  verbDurationMs,
} from './choreography';

/** Overlay architecture: the swarm builds ONLY the hero of the real
 *  main portfolio. These tests pin the hero job list (every hero
 *  element, exactly once), the two showpiece button treatments, the
 *  gating helper App uses, and the approved cursor system. */

describe('hero job list (the whole hero, and only the hero)', () => {
  it('covers all nine hero elements, each exactly once', () => {
    expect(HERO_JOBS).toHaveLength(9);
    const ids = HERO_JOBS.map((j) => j.id);
    expect(new Set(ids).size).toBe(9);
    // Debate round 1, item 7: the CTA showpieces follow the title
    // directly (title→CTA dependency), then portrait/support/bottom.
    expect(ids).toEqual([
      'hero-kicker',
      'hero-title',
      'hero-cta-marquee',
      'hero-cta-drag',
      'hero-portrait',
      'hero-support',
      'hero-mode',
      'hero-boot',
      'hero-current',
    ]);
  });

  it('targets the real Hero component selectors (read, never edited)', () => {
    const byId = new Map(HERO_JOBS.map((j) => [j.id, j.to]));
    expect(byId.get('hero-kicker')).toBe('.hero-kicker');
    expect(byId.get('hero-title')).toBe('#hero-title');
    expect(byId.get('hero-portrait')).toBe('.hero-identity');
    expect(byId.get('hero-support')).toBe('.hero-support');
    expect(byId.get('hero-cta-marquee')).toBe('.hero-actions > a:first-child');
    expect(byId.get('hero-cta-drag')).toBe('.hero-actions > a:last-child');
    expect(byId.get('hero-mode')).toBe('.hero-bottom .mode-switch');
    expect(byId.get('hero-boot')).toBe('.boot-copy');
    expect(byId.get('hero-current')).toBe('.current-build');
  });

  it('assigns one to three cursors per job, never a crowd on one element', () => {
    for (const job of HERO_JOBS) {
      expect(job.cursors).toBeGreaterThanOrEqual(1);
      expect(job.cursors).toBeLessThanOrEqual(3);
    }
    // Debate round 4, B2: the support paragraph types per line in
    // parallel — three cursors, one per line. Every other job ≤ 2.
    expect(HERO_JOBS.find((j) => j.id === 'hero-support')!.cursors).toBe(3);
    for (const job of HERO_JOBS.filter((j) => j.id !== 'hero-support')) {
      expect(job.cursors).toBeLessThanOrEqual(2);
    }
  });

  it('builds the hero as one wave, in performance order', () => {
    // Order matters: kicker → title → CTAs → portrait → support →
    // mode switch → boot copy → current build (item 7: CTAs follow
    // the title directly).
    const kinds = HERO_JOBS.map((j) => j.kind);
    expect(kinds).toEqual([
      'fill',
      'fill',
      'marquee',
      'drag',
      'fill',
      'type',
      'reveal',
      'fill',
      'fill',
    ]);
  });
});

describe('verb steps (Figma performances, not click-reveals)', () => {
  it('fills draw → select → fill → nudge', () => {
    const job = HERO_JOBS.find((j) => j.id === 'hero-title')!;
    expect(stepsForJob(job).map((s) => s.verb)).toEqual(['draw', 'select', 'fill', 'nudge']);
  });

  it('types draw → type → nudge (no select step on plain text)', () => {
    const job = HERO_JOBS.find((j) => j.id === 'hero-support')!;
    expect(stepsForJob(job).map((s) => s.verb)).toEqual(['draw', 'type', 'nudge']);
  });

  it('reveals interactive controls whole: draw → select, never clipped', () => {
    const job = HERO_JOBS.find((j) => j.id === 'hero-mode')!;
    expect(stepsForJob(job).map((s) => s.verb)).toEqual(['draw', 'select']);
  });

  it('marquee treatment exists and completes: marquee → buildin → nudge', () => {
    const job = HERO_JOBS.find((j) => j.id === 'hero-cta-marquee')!;
    const steps = stepsForJob(job);
    expect(steps.map((s) => s.verb)).toEqual(['marquee', 'buildin', 'nudge']);
    expect(steps[0].durMs).toBe(1200); // visible dragged rectangle (B5: 2000 → 1200)
    expect(steps[1].durMs).toBe(700); // button wipes in inside it (B5: 1800 → 700)
    expect(steps[0].cursors).toBe(2);
    expect(steps[1].cursors).toBe(2);
  });

  it('palette-drag treatment exists and completes: drag → settle', () => {
    const job = HERO_JOBS.find((j) => j.id === 'hero-cta-drag')!;
    const steps = stepsForJob(job);
    expect(steps.map((s) => s.verb)).toEqual(['drag', 'settle']);
    expect(steps[0].durMs).toBe(1500); // ghost drag, tray → button spot (B5: 2600 → 1500)
    expect(steps[1].durMs).toBe(300); // overshoot settle + guides (B5: 900 → 300)
    expect(steps[0].cursors).toBe(2);
  });

  it('never reuses a showpiece treatment outside the hero CTAs', () => {
    for (const job of HERO_JOBS) {
      if (job.id === 'hero-cta-marquee' || job.id === 'hero-cta-drag') continue;
      const verbs = stepsForJob(job).map((s) => s.verb);
      expect(verbs).not.toContain('marquee');
      expect(verbs).not.toContain('buildin');
      expect(verbs).not.toContain('drag');
      expect(verbs).not.toContain('settle');
    }
  });
});

describe('hero gating helper', () => {
  it('maps each job to a distinct scope class App can toggle', () => {
    const classes = HERO_JOBS.map((j) => heroBuiltClass(j.id));
    expect(new Set(classes).size).toBe(9);
    expect(heroBuiltClass('hero-title')).toBe('hero-revealed-hero-title');
    expect(heroBuiltClass('hero-cta-drag')).toBe('hero-revealed-hero-cta-drag');
  });
});

describe('swarm crew (approved character standard, unchanged)', () => {
  it('is a deliberate crew of 16, not a 32-cursor crowd', () => {
    expect(SWARM_SIZE).toBe(16);
  });
});

describe('cursor colors (persistent vivid identity, no lead)', () => {
  const parseHsl = (c: string) => {
    const m = c.match(/hsl\((\d+),\s*(\d+)%,\s*(\d+)%\)/);
    expect(m).not.toBeNull();
    return { h: Number(m![1]), s: Number(m![2]), l: Number(m![3]) };
  };

  it('gives all 16 cursors distinct, stable colors', () => {
    const colors = Array.from({ length: SWARM_SIZE }, (_, i) => cursorColor(i));
    expect(new Set(colors).size).toBe(16);
    for (let i = 0; i < SWARM_SIZE; i += 1) {
      expect(cursorColor(i)).toBe(colors[i]);
    }
  });

  it('keeps every color vivid and mid-light (user-authorized: no more grey)', () => {
    for (let i = 0; i < SWARM_SIZE; i += 1) {
      const { s, l } = parseHsl(cursorColor(i));
      expect(s).toBeGreaterThanOrEqual(65);
      expect(s).toBeLessThanOrEqual(85);
      expect(l).toBeGreaterThanOrEqual(45);
      expect(l).toBeLessThanOrEqual(75);
    }
  });

  it('spreads hues around the wheel so neighbors stay distinguishable', () => {
    const hues = Array.from({ length: SWARM_SIZE }, (_, i) => parseHsl(cursorColor(i)).h);
    const sorted = [...hues].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i += 1) {
      const next = sorted[(i + 1) % sorted.length];
      const gap = (next - sorted[i] + 360) % 360;
      expect(gap).toBeGreaterThanOrEqual(12);
    }
  });
});

describe('cursor size (big and emphasized, not small and grey)', () => {
  it('scales arrows to 24–28px, ~1.5× the old 15–18px', () => {
    for (let i = 0; i < SWARM_SIZE; i += 1) {
      expect(cursorSize(i)).toBeGreaterThanOrEqual(24);
      expect(cursorSize(i)).toBeLessThanOrEqual(28);
    }
    expect(new Set(Array.from({ length: SWARM_SIZE }, (_, i) => cursorSize(i))).size).toBeGreaterThan(1);
  });
});

describe('motion archetypes (permanent character, not per-trip random)', () => {
  it('covers all five archetypes across the 16 cursors', () => {
    const names = new Set(Array.from({ length: SWARM_SIZE }, (_, i) => archetypeForCursor(i)));
    expect(names).toEqual(new Set(['dasher', 'glider', 'hesitator', 'precise', 'wanderer']));
  });

  it('keeps the same cursor on the same archetype every time', () => {
    for (let i = 0; i < SWARM_SIZE; i += 1) {
      expect(archetypeForCursor(i)).toBe(archetypeForCursor(i));
      expect(actorProfile(i).archetype).toBe(archetypeForCursor(i));
    }
  });

  it('gives every archetype pair a distinct motion signature', () => {
    const keys = Object.keys(ARCHETYPES) as Array<keyof typeof ARCHETYPES>;
    for (let a = 0; a < keys.length; a += 1) {
      for (let b = a + 1; b < keys.length; b += 1) {
        const x = ARCHETYPES[keys[a]];
        const y = ARCHETYPES[keys[b]];
        const differs =
          x.speedMul !== y.speedMul ||
          x.curvature !== y.curvature ||
          x.overshoot !== y.overshoot ||
          x.thinkMul !== y.thinkMul ||
          x.twoHop !== y.twoHop ||
          x.wanderAmp !== y.wanderAmp;
        expect(differs).toBe(true);
      }
    }
  });

  it('matches the spec: dasher overshoots, glider never does, precise is near-straight, wanderer bulges, hesitator two-hops', () => {
    expect(ARCHETYPES.dasher.overshoot).toBe(0.14);
    expect(ARCHETYPES.dasher.thinkMul).toBeLessThan(1);
    expect(ARCHETYPES.glider.overshoot).toBe(0);
    expect(ARCHETYPES.glider.curvature).toBeGreaterThan(1);
    expect(ARCHETYPES.precise.curvature).toBeLessThan(0.2);
    expect(ARCHETYPES.precise.overshoot).toBe(0);
    expect(ARCHETYPES.wanderer.wanderAmp).toBe(14);
    expect(ARCHETYPES.hesitator.twoHop).toBe(true);
    expect(ARCHETYPES.hesitator.thinkMul).toBeGreaterThan(1);
  });
});

describe('actor profiles (each cursor has its own brain)', () => {
  it('varies speed and think dwell across the swarm', () => {
    const profiles = Array.from({ length: SWARM_SIZE }, (_, i) => actorProfile(i));
    const speeds = new Set(profiles.map((p) => p.speedMul));
    const thinks = new Set(profiles.map((p) => p.thinkMs));
    expect(speeds.size).toBeGreaterThan(5);
    expect(thinks.size).toBeGreaterThan(5);
    for (const p of profiles) {
      expect(p.speedMul).toBeGreaterThanOrEqual(0.7);
      expect(p.speedMul).toBeLessThanOrEqual(1.45);
      expect(p.thinkMs).toBeGreaterThanOrEqual(150);
      expect(p.thinkMs).toBeLessThanOrEqual(2000);
    }
  });

  it('is deterministic: the same cursor always gets the same profile', () => {
    expect(actorProfile(7)).toEqual(actorProfile(7));
    expect(actorProfile(7)).not.toEqual(actorProfile(8));
  });

  it('gives every cursor its own wobble/think shape, not just its own phase', () => {
    const profiles = Array.from({ length: SWARM_SIZE }, (_, i) => actorProfile(i));
    const wobbles = new Set(profiles.map((p) => JSON.stringify(p.wobble)));
    const thinks = new Set(profiles.map((p) => JSON.stringify(p.think)));
    expect(wobbles.size).toBeGreaterThan(5);
    expect(thinks.size).toBeGreaterThan(5);
    for (const p of profiles) {
      expect(p.wobble.ax).toBeGreaterThanOrEqual(2.2);
      expect(p.wobble.ax).toBeLessThanOrEqual(4.2);
      expect(p.think.radius).toBeGreaterThanOrEqual(4.5);
      expect(p.think.radius).toBeLessThanOrEqual(7.5);
      expect(p.think.periodMs).toBeGreaterThanOrEqual(1100);
      expect(p.think.periodMs).toBeLessThanOrEqual(1640);
    }
  });

  it('marks hesitators (index % 5 === 2) as overshoot-and-correct actors', () => {
    expect(actorProfile(2).corrector).toBe(true);
    expect(actorProfile(7).corrector).toBe(true);
    expect(actorProfile(12).corrector).toBe(true);
    expect(actorProfile(0).corrector).toBe(false);
    expect(actorProfile(1).corrector).toBe(false);
  });
});

describe('actorStepSchedule (timing independence, no lockstep)', () => {
  const steps = stepsForJob(HERO_JOBS.find((j) => j.id === 'hero-title')!);

  it('gives different actors different timelines for the same steps', () => {
    const fast = actorStepSchedule(actorProfile(3), steps, 1000);
    const slow = actorStepSchedule(actorProfile(4), steps, 1000);
    expect(fast.map((s) => s.startMs)).not.toEqual(slow.map((s) => s.startMs));
  });

  it('never overlaps one actor’s own steps (in-job dependency)', () => {
    const schedule = actorStepSchedule(actorProfile(2), steps, 1000);
    for (let i = 1; i < schedule.length; i += 1) {
      expect(schedule[i].startMs).toBeGreaterThanOrEqual(schedule[i - 1].endMs);
    }
  });

  it('lets two actors overlap (parallel brains on different elements)', () => {
    const a = actorStepSchedule(actorProfile(1), steps, 1000);
    const b = actorStepSchedule(actorProfile(2), steps, 1000);
    const overlap = a.some(
      (sa) => b.some((sb) => sa.startMs < sb.endMs && sb.startMs < sa.endMs),
    );
    expect(overlap).toBe(true);
  });

  it('applies the first-step jitter only before the first step', () => {
    const noJitter = actorStepSchedule(actorProfile(2), steps, 1000, 0);
    const jittered = actorStepSchedule(actorProfile(2), steps, 1000, 500);
    expect(jittered[0].startMs - noJitter[0].startMs).toBe(500);
    expect(jittered[1].startMs - noJitter[1].startMs).toBe(500);
  });
});

describe('thinkJitterMs (no lockstep departures)', () => {
  it('is deterministic and bounded 0–450ms', () => {
    expect(thinkJitterMs(3, 'hero-title')).toBe(thinkJitterMs(3, 'hero-title'));
    expect(thinkJitterMs(3, 'hero-title')).toBeGreaterThanOrEqual(0);
    expect(thinkJitterMs(3, 'hero-title')).toBeLessThan(450);
  });

  it('differs per cursor on the same job (arrivals stagger widely)', () => {
    const jitters = new Set(
      Array.from({ length: SWARM_SIZE }, (_, i) => thinkJitterMs(i, 'hero-title')),
    );
    expect(jitters.size).toBeGreaterThan(5);
    expect(thinkJitterMs(0, 'hero-title')).not.toBe(thinkJitterMs(1, 'hero-title'));
  });
});

describe('nearWorkScatter (idle spread around work, never a flank line)', () => {
  const rect = { left: 300, top: 200, width: 500, height: 300 };

  it('places every cursor outside the box, inside the viewport, distinctly', () => {
    const pts = Array.from({ length: SWARM_SIZE }, (_, i) =>
      nearWorkScatter(rect, i, 1440, 900, 26),
    );
    const keys = new Set(pts.map((p) => `${p.x},${p.y}`));
    expect(keys.size).toBe(SWARM_SIZE);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(2);
      expect(p.x + 26).toBeLessThanOrEqual(1440);
      expect(p.y).toBeGreaterThanOrEqual(2);
      expect(p.y + 26).toBeLessThanOrEqual(900);
      const inside =
        p.x >= rect.left && p.x <= rect.left + rect.width &&
        p.y >= rect.top && p.y <= rect.top + rect.height;
      expect(inside).toBe(false);
    }
    // Spread on both sides of the box (golden-angle ring), not one flank.
    expect(pts.some((p) => p.x < rect.left)).toBe(true);
    expect(pts.some((p) => p.x > rect.left + rect.width)).toBe(true);
  });
});

describe('clampPoint', () => {
  it('keeps an arrow fully inside the viewport at every edge', () => {
    expect(clampPoint(1430, 890, 1440, 900, 18)).toEqual({ x: 1420, y: 880 });
    expect(clampPoint(-50, -20, 1440, 900, 18)).toEqual({ x: 2, y: 2 });
    expect(clampPoint(700, 400, 1440, 900, 18)).toEqual({ x: 700, y: 400 });
  });
});

describe('restZone (scattered rest, never an army line)', () => {
  it('spreads all 16 zones across the viewport, distinctly, not collinear', () => {
    const pts = Array.from({ length: SWARM_SIZE }, (_, i) =>
      restZone(i, 16, 1440, 900, 26),
    );
    const keys = new Set(pts.map((p) => `${p.x},${p.y}`));
    expect(keys.size).toBe(16);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(2);
      expect(p.x + 26).toBeLessThanOrEqual(1440);
      expect(p.y).toBeGreaterThanOrEqual(2);
      expect(p.y + 26).toBeLessThanOrEqual(900);
    }
    const ys = pts.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(300);
    // Not collinear: the middle point sits far off the line through the
    // first and last points (a line formation would sit ~on it).
    const [a, m, b] = [pts[0], pts[8], pts[15]];
    const lineLen = Math.hypot(b.x - a.x, b.y - a.y);
    const area2 = Math.abs((b.x - a.x) * (m.y - a.y) - (b.y - a.y) * (m.x - a.x));
    expect(area2 / Math.max(1, lineLen)).toBeGreaterThan(40);
    // Not a bottom line: zones span the full height, not the last 140px.
    expect(pts.some((p) => p.y < 500)).toBe(true);
  });
});

describe('jobAnchor', () => {
  it('spreads cursors across the box without stacking', () => {
    const rect = { left: 100, top: 200, width: 400, height: 120 };
    const pts = [0, 1, 2].map((s) => jobAnchor(rect, s, 3));
    expect(pts[0].x).toBeLessThan(pts[1].x);
    expect(pts[1].x).toBeLessThan(pts[2].x);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(100);
      expect(p.x).toBeLessThanOrEqual(500);
    }
    expect(jobAnchor(rect, 0, 1)).toEqual({ x: 300, y: 250 });
  });
});

describe('hero sequencing (debate round 4: fan-out, not ordered)', () => {
  // Round 3's max-2 + showpiece-solo gates are DELETED (owner mandate
  // VOIDS them): no test may re-impose them. The hero fans out — title
  // solo-first ~2.5s, then the other 8 jobs in staggered launches.
  it('holds a 150ms settle beat after each job (B4: 400 → 150)', () => {
    expect(HERO_SETTLE_MS).toBe(150);
  });

  it('opens the fan-out ~2.5s after title start, staggered 150–300ms', () => {
    expect(HERO_FANOUT_DELAY_MS).toBe(2500);
    expect(HERO_FANOUT_STAGGER_MIN_MS).toBe(150);
    expect(HERO_FANOUT_STAGGER_MAX_MS).toBe(300);
  });

  it('launches the CTAs first in the fan-out (usable path gets the earliest slots)', () => {
    expect(HERO_FANOUT_ORDER.slice(0, 2)).toEqual(['hero-cta-marquee', 'hero-cta-drag']);
    expect([...HERO_FANOUT_ORDER].sort()).toEqual(
      HERO_JOBS.filter((j) => j.id !== 'hero-title').map((j) => j.id).sort(),
    );
  });

  it('pins the watchdog bounds (item 13 + B10: per-section caps, NO global cap)', () => {
    expect(WATCHDOG_UNRESOLVABLE_MS).toBe(5000);
    // Round-3b's 60s global cap is REMOVED (B10): a visitor reading
    // section 3 for 30s must not return to a force-completed section.
    // The per-section caps below replace it; this test pins that the
    // global cap constant is gone by asserting the section table.
    expect(SECTION_CAP_MS).toEqual({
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
    });
  });

  it('jitters verb durations deterministically in [0.85, 1.15] (item 7)', () => {
    for (const [jobId, stepIdx, base] of [
      ['hero-title', 0, 600],
      ['hero-title', 1, 300],
      ['hero-cta-drag', 0, 1500],
      ['hero-support', 1, 0],
    ] as const) {
      const v = verbDurationMs(jobId, stepIdx, base);
      expect(v).toBe(verbDurationMs(jobId, stepIdx, base));
      if (base > 0) {
        expect(v).toBeGreaterThanOrEqual(Math.round(base * 0.85));
        expect(v).toBeLessThanOrEqual(Math.round(base * 1.15));
      } else {
        expect(v).toBe(0);
      }
    }
    // Different steps differ (not a constant scale).
    const vals = new Set(
      HERO_JOBS.flatMap((j) => stepsForJob(j).map((s, i) => verbDurationMs(j.id, i, s.durMs))),
    );
    expect(vals.size).toBeGreaterThan(10);
  });
});

describe('firstStepThinkDurMs (debate round 2, B1(c) + round 4, B5: think cap)', () => {
  it('passes through totals at or below the cap', () => {
    expect(firstStepThinkDurMs(200, 50)).toBe(250);
    expect(firstStepThinkDurMs(300, 100)).toBe(400);
  });

  it('clamps hesitant totals to exactly 400ms (round 4: 1000 → 400)', () => {
    expect(firstStepThinkDurMs(375, 100)).toBe(400);
    expect(firstStepThinkDurMs(2000, 400)).toBe(400);
    expect(firstStepThinkDurMs(1000, 1)).toBe(400);
  });
});

describe('CHAIN_MERGED_JOB_IDS (debate round 3, R4 + round 4: merged chains)', () => {
  it('covers the tail fill jobs AND the two showpiece jobs (round-4 pace fix)', () => {
    expect([...CHAIN_MERGED_JOB_IDS].sort()).toEqual([
      'hero-boot',
      'hero-cta-drag',
      'hero-cta-marquee',
      'hero-current',
      'hero-portrait',
    ]);
    for (const id of ['hero-kicker', 'hero-title', 'hero-support', 'hero-mode']) {
      expect(CHAIN_MERGED_JOB_IDS.has(id)).toBe(false);
    }
  });

  it('carries only the settled boundary verbs (draw/select + showpiece steps)', () => {
    // Tail chain: draw→select→fill is one performance; the nudge
    // stays a separate beat (round 4, R4 as settled).
    for (const v of ['draw', 'select', 'marquee', 'buildin', 'drag'] as const) {
      expect(CHAIN_CARRY_VERBS.has(v)).toBe(true);
    }
    for (const v of ['fill', 'type', 'nudge', 'settle', 'line', 'term'] as const) {
      expect(CHAIN_CARRY_VERBS.has(v)).toBe(false);
    }
  });
});

describe('nearestBalancedAssignment (debate round 3, R6: nearest fresh starts)', () => {
  const mk = (index: number, archetype: 'dasher' | 'glider' | 'hesitator', x: number, y: number) => ({
    index, archetype, x, y,
  });

  it('picks the nearest cursor for a single seat', () => {
    const idle = [mk(3, 'glider', 0, 0), mk(7, 'dasher', 100, 0), mk(1, 'hesitator', 50, 0)];
    expect(nearestBalancedAssignment(idle, { x: 60, y: 0 }, 1)).toEqual([1]);
  });

  it('defers a same-archetype second pick while a fresh archetype remains', () => {
    const idle = [mk(0, 'dasher', 10, 0), mk(1, 'dasher', 20, 0), mk(2, 'glider', 100, 0)];
    expect(nearestBalancedAssignment(idle, { x: 0, y: 0 }, 2)).toEqual([0, 2]);
  });

  it('fills by distance once archetypes are exhausted', () => {
    const idle = [mk(0, 'dasher', 10, 0), mk(1, 'dasher', 20, 0)];
    expect(nearestBalancedAssignment(idle, { x: 0, y: 0 }, 2)).toEqual([0, 1]);
  });

  it('returns [] for zero seats or no idle cursors', () => {
    expect(nearestBalancedAssignment([mk(0, 'dasher', 0, 0)], { x: 0, y: 0 }, 0)).toEqual([]);
    expect(nearestBalancedAssignment([], { x: 0, y: 0 }, 2)).toEqual([]);
  });
});

describe('allocateWave (debate round 4, B1: wave allocator + starvation rule)', () => {
  it('assigns in queue order until the wave cap on CONCURRENT units', () => {
    const out = allocateWave([0, 1, 2, 3, 4, 5], [
      { id: 'a', cursors: 2 },
      { id: 'b', cursors: 1 },
      { id: 'c', cursors: 2 },
      { id: 'd', cursors: 1 },
    ], 3);
    expect(out).toEqual([
      { unitId: 'a', cursorIndices: [0, 1] },
      { unitId: 'b', cursorIndices: [2] },
      { unitId: 'c', cursorIndices: [3, 4] },
    ]);
  });

  it('never starves a queued unit while its cursors sit idle (A2 rule)', () => {
    // 5 idle cursors, wave cap 5: every queued unit that fits gets a crew.
    const out = allocateWave([0, 1, 2, 3, 4], [
      { id: 'a', cursors: 2 },
      { id: 'b', cursors: 2 },
      { id: 'c', cursors: 1 },
    ], 5);
    expect(out.map((a) => a.unitId)).toEqual(['a', 'b', 'c']);
  });

  it('stops at cursor exhaustion, never over-assigning', () => {
    const out = allocateWave([0, 1], [
      { id: 'a', cursors: 2 },
      { id: 'b', cursors: 1 },
    ], 5);
    expect(out).toEqual([{ unitId: 'a', cursorIndices: [0, 1] }]);
  });

  it('returns [] for zero wave cap or no idle cursors', () => {
    expect(allocateWave([0, 1], [{ id: 'a', cursors: 1 }], 0)).toEqual([]);
    expect(allocateWave([], [{ id: 'a', cursors: 1 }], 5)).toEqual([]);
  });

  it('bounds section waves to 3–5 concurrent units', () => {
    expect(SECTION_WAVE_MIN).toBe(3);
    expect(SECTION_WAVE_MAX).toBe(5);
  });
});

describe('section budgets + caps (debate round 4, B10)', () => {
  it('pins the settled per-section budgets', () => {
    expect(SECTION_BUDGET_MS).toEqual({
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
    });
  });

  it('caps the big sections at budget + 50%', () => {
    // 'terminal' is NOT here: its cap is governed by its RE-SIGNED
    // budget (≤10s → 15000), not the pre-re-sign code budget (6000) —
    // see the round-4e test below.
    for (const s of ['hero', 'flagship', 'projects', 'architecture', 'experiments', 'capability'] as const) {
      expect(SECTION_CAP_MS[s]).toBe(Math.round(SECTION_BUDGET_MS[s] * 1.5));
    }
  });

  it('caps contact/terminal/about/footer at RE-SIGNED budget + 50% (A2 round 4e)', () => {
    // A2's round-4e ruling (signoff4d-a2.md §3): the caps had fallen
    // to ≤ their re-signed budgets (contact 8000 < 10000, terminal
    // 9000 < 10000, about 8000 == 8000, footer 5000 == 5000), so a
    // cap-fire would force-complete a section before its legitimate
    // build time and truncate the budget re-measure. The re-signed
    // bars (debate round 4 / round 4d: contact ≤10s per A3's
    // adjudication, terminal ≤10s, about ≤8s, footer ≤5s) are bars
    // recorded in the debate, NOT SECTION_BUDGET_MS — which still
    // holds the pre-re-sign code values (6000/6000/6000/5000) — so
    // this test pins the relationship against the re-signed table
    // itself. If either side moves again without the other, this
    // test fails loudly instead of silently truncating a measurement.
    const RESIGNED_BUDGET_MS = {
      contact: 10000,
      terminal: 10000,
      about: 8000,
      footer: 5000,
    } as const;
    for (const s of Object.keys(RESIGNED_BUDGET_MS) as (keyof typeof RESIGNED_BUDGET_MS)[]) {
      expect(SECTION_CAP_MS[s]).toBe(Math.round(RESIGNED_BUDGET_MS[s] * 1.5));
      expect(SECTION_CAP_MS[s]).toBeGreaterThan(RESIGNED_BUDGET_MS[s]);
    }
  });

  it('no section cap is ever ≤ its re-signed budget (round 4e invariant)', () => {
    // Page-wide guard: the round-4e inconsistency was four sections
    // whose caps sat at or below their re-signed budgets. This test
    // checks the invariant itself across all ten sections, so a
    // future re-sign that moves a budget past its cap fails here
    // instead of silently truncating a measurement. Re-signed bars
    // (debate round 4 / round 4d): hero ≤8s, flagship ≤14s, projects
    // ≤10s, architecture ≤8s, experiments ≤7s, terminal ≤10s,
    // capability ≤7s, about ≤8s, contact ≤10s, footer ≤5s.
    const RESIGNED_BUDGET_MS = {
      hero: 8000,
      flagship: 14000,
      projects: 10000,
      architecture: 8000,
      experiments: 7000,
      terminal: 10000,
      capability: 7000,
      about: 8000,
      contact: 10000,
      footer: 5000,
    } as const;
    for (const s of Object.keys(RESIGNED_BUDGET_MS) as (keyof typeof RESIGNED_BUDGET_MS)[]) {
      expect(SECTION_CAP_MS[s]).toBeGreaterThan(RESIGNED_BUDGET_MS[s]);
    }
  });
});

describe('SECTION_UNITS (debate round 4, B3: queue order)', () => {
  it('orders each section headline → lead → body → chips, stable within a tier', () => {
    const tier = { headline: 0, lead: 1, body: 2, chip: 3 } as const;
    for (const units of Object.values(SECTION_UNITS)) {
      const tiers = units.map((u) => tier[u.priority]);
      expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
    }
    // Spot-check: flagship headline first, terminal demo after window.
    expect(SECTION_UNITS.flagship[0].id).toBe('flagship-title');
    expect(SECTION_UNITS.terminal.map((u) => u.id)).toEqual([
      'terminal-heading',
      'terminal-window',
      'terminal-demo',
      'terminal-copy',
      'terminal-cloud',
    ]);
  });

  it('covers every unit exactly once across all sections', () => {
    const ids = Object.values(SECTION_UNITS).flat().map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(ALL_UNITS.length);
    // 9 hero + 59 section units (flagship 10, projects 9,
    // architecture 10, experiments 6, terminal 5, capability 6,
    // about 5, contact 5, footer 3). Experiments is 6, not 8: the
    // rack renders exactly 5 rows (src/data/profile.ts), so rows 5–6
    // were phantom units whose selectors never resolved.
    expect(ALL_UNITS.length).toBe(68);
  });
});

describe('phantom-selector regression (builder round 4)', () => {
  it('experiments has exactly heading + 5 rows — no phantom row-5/row-6', () => {
    const ids = SECTION_UNITS.experiments.map((u) => u.id);
    expect(ids).toEqual([
      'experiments-heading',
      'experiments-row-0',
      'experiments-row-1',
      'experiments-row-2',
      'experiments-row-3',
      'experiments-row-4',
    ]);
    expect(ALL_UNITS.some((u) => u.id === 'experiments-row-5')).toBe(false);
    expect(ALL_UNITS.some((u) => u.id === 'experiments-row-6')).toBe(false);
  });

  it('capability-heading targets the real div.capability-heading, not .section-heading', () => {
    const heading = ALL_UNITS.find((u) => u.id === 'capability-heading');
    expect(heading?.to).toBe('.capability-map .capability-heading');
  });

  it('every section unit has a non-empty selector (a phantom unit hides until the watchdog reveals it early)', () => {
    for (const u of ALL_UNITS) {
      expect(typeof u.to).toBe('string');
      expect(u.to.length).toBeGreaterThan(0);
    }
  });
});

describe('round-4 constants (wire floor, terminal demo)', () => {
  it('holds wires visible ≥300ms before any reveal (no pops)', () => {
    expect(WIRE_VISIBLE_FLOOR_MS).toBe(300);
  });

  it('demos only the read-only help command, gated on 3s of terminal idle', () => {
    expect(TERMINAL_DEMO_COMMAND).toBe('help');
    expect(TERMINAL_IDLE_MS).toBe(3000);
  });
});

describe('round-4b: hero quiet auto-resume (R4b-1 strand fix)', () => {
  const base = { suspended: true, mode: 'build', nowMs: 10000, lastScrollAtMs: 9000, dialogOpen: false };
  it('resumes on ≥600ms quiet while suspended in build mode', () => {
    expect(heroQuietResumeDue(base)).toBe(true);
    expect(heroQuietResumeDue({ ...base, nowMs: 9599 })).toBe(false);
    expect(heroQuietResumeDue({ ...base, nowMs: 9600 })).toBe(true);
  });
  it('does not resume when not suspended, not building, or a dialog is open', () => {
    expect(heroQuietResumeDue({ ...base, suspended: false })).toBe(false);
    expect(heroQuietResumeDue({ ...base, mode: 'roam' })).toBe(false);
    expect(heroQuietResumeDue({ ...base, dialogOpen: true })).toBe(false);
  });
});

describe('round-4d: quiet auto-resume for any suspended section (R4d-1)', () => {
  const base = { suspended: true, nowMs: 10000, lastScrollAtMs: 9000, dialogOpen: false };
  it('resumes a suspended section on ≥600ms quiet, with no in-view gate', () => {
    expect(quietResumeDue(base)).toBe(true);
    expect(quietResumeDue({ ...base, nowMs: 9599 })).toBe(false);
    expect(quietResumeDue({ ...base, nowMs: 9600 })).toBe(true);
  });
  it('does not resume when not suspended or a dialog is open', () => {
    expect(quietResumeDue({ ...base, suspended: false })).toBe(false);
    expect(quietResumeDue({ ...base, dialogOpen: true })).toBe(false);
  });
  it('heroQuietResumeDue still gates on build mode (delegation preserves R4b-1)', () => {
    // The hero helper is the generic rule plus the mode gate: a
    // suspended section in roam mode must go through quietResumeDue
    // (the roam-branch call site), never through the hero helper.
    expect(heroQuietResumeDue({ ...base, mode: 'build' })).toBe(true);
    expect(heroQuietResumeDue({ ...base, mode: 'roam' })).toBe(false);
    expect(heroQuietResumeDue({ ...base, mode: 'build', dialogOpen: true })).toBe(false);
  });
});

describe('round-4b: terminal demo continuous idle check (R4b-2)', () => {
  const base = {
    focused: false,
    inputValue: '',
    lastUserAtMs: 0,
    windowRevealedAtMs: 5000,
    nowMs: 9000,
    idleMs: TERMINAL_IDLE_MS,
  };
  it('skips on focus, pre-existing text, or any interaction since the window revealed', () => {
    expect(terminalDemoShouldSkip({ ...base, focused: true })).toBe(true);
    expect(terminalDemoShouldSkip({ ...base, inputValue: 'projects' })).toBe(true);
    // Typed 1.4s after reveal, demo step 1.4s later still: interaction
    // since reveal skips even though the 3s idle window would also catch it.
    expect(terminalDemoShouldSkip({ ...base, lastUserAtMs: 6400, nowMs: 7800 })).toBe(true);
    // Interaction long before the reveal does NOT skip (0 = never stamped).
    expect(terminalDemoShouldSkip({ ...base, lastUserAtMs: 0, windowRevealedAtMs: 5000 })).toBe(false);
  });
  it('does not skip a truly idle terminal (no interaction since reveal, idle > 3s)', () => {
    expect(terminalDemoShouldSkip(base)).toBe(false);
  });
  it('never interacted (lastUserAtMs 0) never counts as an interaction, even on a young page', () => {
    // The old title claimed this only at nowMs 9000, where the
    // idle clause passed by arithmetic (9000 - 0 > 3000). At
    // nowMs < idleMs the ungated clause returned true — a
    // spurious skip. The clause is now gated on lastUserAtMs > 0.
    expect(
      terminalDemoShouldSkip({ ...base, lastUserAtMs: 0, windowRevealedAtMs: 0, nowMs: 2000 }),
    ).toBe(false);
    expect(
      terminalDemoShouldSkip({ ...base, lastUserAtMs: 0, windowRevealedAtMs: 5000, nowMs: 2000 }),
    ).toBe(false);
  });
  it('visitor text is any non-empty value that is not a demo prefix', () => {
    expect(terminalDemoHasVisitorText('', 'help')).toBe(false);
    expect(terminalDemoHasVisitorText('h', 'help')).toBe(false);
    expect(terminalDemoHasVisitorText('he', 'help')).toBe(false);
    expect(terminalDemoHasVisitorText('help', 'help')).toBe(false);
    expect(terminalDemoHasVisitorText('projects', 'help')).toBe(true);
    expect(terminalDemoHasVisitorText('hello', 'help')).toBe(true);
  });
});

describe('round-4b: staged crews invisible until wire (R4b-3)', () => {
  it('stages only fresh jobs (no step, stepIndex 0, not done)', () => {
    const units = [
      { nextAssigned: [0, 1], stepIndex: 0, hasStep: false, done: false },
      { nextAssigned: [2], stepIndex: 0, hasStep: true, done: false },
      { nextAssigned: [3], stepIndex: 1, hasStep: false, done: false },
      { nextAssigned: [4], stepIndex: 0, hasStep: false, done: true },
      { nextAssigned: null, stepIndex: 0, hasStep: false, done: false },
    ];
    expect([...stagedCursorIndices(units)].sort()).toEqual([0, 1]);
  });
  it('fade is 0 while staged, ramps 0→1 over 300ms from consumption', () => {
    expect(STAGED_FADE_MS).toBe(300);
    expect(stagedFadeFactor({ staged: true, fadeStartMs: null, nowMs: 1000 })).toBe(0);
    expect(stagedFadeFactor({ staged: false, fadeStartMs: null, nowMs: 1000 })).toBe(1);
    expect(stagedFadeFactor({ staged: false, fadeStartMs: 1000, nowMs: 1000 })).toBe(0);
    expect(stagedFadeFactor({ staged: false, fadeStartMs: 1000, nowMs: 1150 })).toBe(0.5);
    expect(stagedFadeFactor({ staged: false, fadeStartMs: 1000, nowMs: 1300 })).toBe(1);
    expect(stagedFadeFactor({ staged: false, fadeStartMs: 1000, nowMs: 2000 })).toBe(1);
  });
});

describe('round-4b: wipe throttle (R4b-4)', () => {
  it('allows at most 4 progressive wipe writes per frame; unchanged writes are free', () => {
    expect(WIPE_BUDGET_PER_FRAME).toBe(4);
    const b = createWipeBudget(WIPE_BUDGET_PER_FRAME);
    // Unchanged values never consume budget and never register.
    expect(b.tryWrite('w', 'inset(0 100% 0 0)', 'inset(0 100% 0 0)')).toBe(false);
    expect(b.remaining()).toBe(4);
    // A wipe's first write waits one frame for the rotation
    // window: no keys are known yet, so the attempt registers
    // the key and is denied; from the next reset it is served.
    expect(b.tryWrite('w', 'inset(0 100% 0 0)', 'inset(0 90% 0 0)')).toBe(false);
    b.reset();
    expect(b.tryWrite('w', 'inset(0 100% 0 0)', 'inset(0 90% 0 0)')).toBe(true);
    expect(b.tryWrite('w', 'inset(0 90% 0 0)', 'inset(0 80% 0 0)')).toBe(true);
    expect(b.tryWrite('w', 'inset(0 80% 0 0)', 'inset(0 70% 0 0)')).toBe(true);
    expect(b.tryWrite('w', 'inset(0 70% 0 0)', 'inset(0 60% 0 0)')).toBe(true);
    expect(b.remaining()).toBe(0);
    expect(b.tryWrite('w', 'inset(0 60% 0 0)', 'inset(0 50% 0 0)')).toBe(false);
    b.reset();
    expect(b.remaining()).toBe(4);
    expect(b.tryWrite('w', 'inset(0 60% 0 0)', 'inset(0 50% 0 0)')).toBe(true);
  });
});

describe('round-4c: wipe throttle fairness (R4c-1)', () => {
  it('rotates the budget so a 5th concurrent wipe still advances (no starvation)', () => {
    const b = createWipeBudget(WIPE_BUDGET_PER_FRAME);
    const keys = ['a', 'b', 'c', 'd', 'e'];
    const granted: Record<string, number> = { a: 0, b: 0, c: 0, d: 0, e: 0 };
    // Frame 1 only registers the keys (served window empty);
    // from frame 2 the rotating window serves 4 of 5 keys.
    for (let f = 0; f < 6; f += 1) {
      b.reset();
      let frameGrants = 0;
      for (const k of keys) {
        if (b.tryWrite(k, 'inset(0 100% 0 0)', `inset(0 ${90 - f}% 0 0)`)) {
          granted[k] += 1;
          frameGrants += 1;
        }
      }
      expect(frameGrants).toBeLessThanOrEqual(WIPE_BUDGET_PER_FRAME);
    }
    // Every key — including the 5th — advanced repeatedly. With
    // the old fixed-order budget the tail key would have waited
    // until a competitor finished (~700ms) and then jumped.
    for (const k of keys) expect(granted[k]).toBeGreaterThanOrEqual(2);
  });

  it('serves every wipe at fan-out scale (8 concurrent) at least every other frame', () => {
    const b = createWipeBudget(WIPE_BUDGET_PER_FRAME);
    const keys = ['j1', 'j2', 'j3', 'j4', 'j5', 'j6', 'j7', 'j8'];
    const granted: Record<string, number> = {};
    for (const k of keys) granted[k] = 0;
    for (let f = 0; f < 6; f += 1) {
      b.reset();
      for (const k of keys) {
        if (b.tryWrite(k, 'inset(0 100% 0 0)', `inset(0 ${90 - f}% 0 0)`)) granted[k] += 1;
      }
    }
    // Window alternates {0-3} / {4-7}: each wipe writes every
    // other frame, never stalls-then-jumps.
    for (const k of keys) expect(granted[k]).toBeGreaterThanOrEqual(2);
  });

  it('prunes finished wipes so they stop occupying rotation slots', () => {
    const b = createWipeBudget(2);
    // Frame 1 registers both keys (window empty, both denied).
    expect(b.tryWrite('a', 'x', 'y')).toBe(false);
    expect(b.tryWrite('b', 'x', 'y')).toBe(false);
    b.reset();
    // Frame 2 serves both.
    expect(b.tryWrite('a', 'x', 'y1')).toBe(true);
    expect(b.tryWrite('b', 'x', 'y1')).toBe(true);
    b.reset();
    // Frame 3: only 'a' attempts; 'b' goes quiet.
    expect(b.tryWrite('a', 'x', 'y2')).toBe(true);
    b.reset();
    // Frame 4: 'b' was not seen in frame 3, so it is pruned and
    // 'a' alone owns the window.
    expect(b.tryWrite('a', 'x', 'y3')).toBe(true);
    // 'b' re-registers on its next attempt and waits one frame.
    expect(b.tryWrite('b', 'x', 'y3')).toBe(false);
    b.reset();
    expect(b.tryWrite('b', 'x', 'y4')).toBe(true);
  });
});
