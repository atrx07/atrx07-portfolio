import { describe, expect, it, vi } from 'vitest';
import {
  BENCH_BOTTOM_MARGIN,
  BENCH_GHOST_DIM_PX,
  BENCH_GHOST_RESTORE_PX,
  benchBob,
  benchLeanForQuadrant,
  benchSlots,
  bezierControl,
  bezierOffsetPx,
  bezierPoint,
  carryoverControl,
  chooseBubblePlacement,
  chooseBubbleSide,
  createWanderState,
  distance,
  easeInOutCubic,
  easeInOutExpo,
  easeOutCubic,
  edgeAnchor,
  edgeAnchorAvoiding,
  edgePointForSide,
  edgeSideFor,
  edgeSideInView,
  fluidJourneyDurationMs,
  holdDriftPoint,
  hopDurationMs,
  imperfectDelay,
  isMostlyVisible,
  isRectVisible,
  isSeatedAtBench,
  journeyDurationMs,
  journeyPathPoint,
  journeyPathPointWithOvershoot,
  journeyPoint,
  lerpFactor,
  lerpPosition,
  liveTravelPoint,
  mulberry32,
  nudgeOutOfRects,
  overshootSettle,
  planJourney,
  regroupSlots,
  SEATED_BENCH_RADIUS_PX,
  shouldGhostBench,
  shouldCorrect,
  springStep,
  stageIndexForProgress,
  thinkPoint,
  wanderOffset,
  wanderWalkNext,
  wobblePoint,
} from './cursorMath';

describe('lerpFactor (k = 1 - exp(-dt * speed))', () => {
  it('returns 0 for zero dt or zero speed', () => {
    expect(lerpFactor(0, 8)).toBe(0);
    expect(lerpFactor(0.016, 0)).toBe(0);
    expect(lerpFactor(-1, 8)).toBe(0);
  });

  it('grows with dt and speed, and approaches but never exceeds 1', () => {
    const slow = lerpFactor(0.016, 2);
    const fast = lerpFactor(0.016, 10);
    expect(fast).toBeGreaterThan(slow);
    // 1 - exp(-10) is ~0.99995: effectively complete, still strictly below 1.
    expect(lerpFactor(1, 10)).toBeLessThan(1);
    expect(lerpFactor(1, 10)).toBeGreaterThan(0.99);
    expect(lerpFactor(0.5, 10)).toBeGreaterThan(0.99);
  });

  it('is frame-rate independent in effect: two half-steps ≈ one full step', () => {
    const k16 = lerpFactor(0.016, 8);
    const afterTwo = lerpPosition(
      lerpPosition({ x: 0, y: 0 }, { x: 100, y: 0 }, k16),
      { x: 100, y: 0 },
      k16,
    );
    const afterOne32 = lerpPosition({ x: 0, y: 0 }, { x: 100, y: 0 }, lerpFactor(0.032, 8));
    expect(Math.abs(afterTwo.x - afterOne32.x)).toBeLessThan(1.5);
  });
});

describe('lerpPosition / distance', () => {
  it('moves a fraction k toward the target', () => {
    expect(lerpPosition({ x: 0, y: 0 }, { x: 100, y: 50 }, 0.5)).toEqual({ x: 50, y: 25 });
  });

  it('measures euclidean distance', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});

describe('isRectVisible', () => {
  it('detects onscreen vs offscreen rects', () => {
    expect(isRectVisible({ left: 0, top: 10, width: 100, height: 50 }, 800, 1200)).toBe(true);
    expect(isRectVisible({ left: 0, top: 900, width: 100, height: 50 }, 800, 1200)).toBe(false);
    expect(isRectVisible({ left: 0, top: -60, width: 100, height: 50 }, 800, 1200)).toBe(false);
  });

  it('is the roam liveness rule: a sliver still counts, fully-out does not', () => {
    // Bottom edge exactly at 0 = fully above the viewport: dead.
    expect(isRectVisible({ left: 0, top: -50, width: 100, height: 50 }, 800, 1200)).toBe(false);
    // One pixel of the target still visible: live, the cursor may
    // point at its visible edge.
    expect(isRectVisible({ left: 0, top: -49, width: 100, height: 50 }, 800, 1200)).toBe(true);
    // Top edge exactly at the viewport height = fully below: dead.
    expect(isRectVisible({ left: 0, top: 800, width: 100, height: 50 }, 800, 1200)).toBe(false);
    expect(isRectVisible({ left: 0, top: 799, width: 100, height: 50 }, 800, 1200)).toBe(true);
  });
});

describe('isMostlyVisible (>= 50% on both axes)', () => {
  it('accepts fully and mostly visible rects', () => {
    expect(isMostlyVisible({ left: 0, top: 10, width: 100, height: 50 }, 800, 1200)).toBe(true);
    // Top half cut off exactly at 50%: still qualifies.
    expect(isMostlyVisible({ left: 0, top: -25, width: 100, height: 50 }, 800, 1200)).toBe(true);
  });

  it('rejects rects mostly below the fold or off to the side', () => {
    expect(isMostlyVisible({ left: 0, top: 780, width: 100, height: 50 }, 800, 1200)).toBe(false);
    expect(isMostlyVisible({ left: 1160, top: 10, width: 100, height: 50 }, 800, 1200)).toBe(false);
    expect(isMostlyVisible({ left: 0, top: 900, width: 100, height: 50 }, 800, 1200)).toBe(false);
  });

  it('rejects zero-size rects', () => {
    expect(isMostlyVisible({ left: 0, top: 10, width: 0, height: 50 }, 800, 1200)).toBe(false);
    expect(isMostlyVisible({ left: 0, top: 10, width: 100, height: 0 }, 800, 1200)).toBe(false);
  });
});

describe('easeOutCubic', () => {
  it('starts at 0, ends at 1, and eases out through the middle', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 3);
    expect(easeOutCubic(0.25)).toBeGreaterThan(0.25);
  });

  it('clamps outside inputs', () => {
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
  });
});

describe('journeyDurationMs (distance/720 px-per-second, clamped 1000-1875ms)', () => {
  it('floors short trips at 1000ms so no journey teleports', () => {
    expect(journeyDurationMs(0)).toBe(1000);
    expect(journeyDurationMs(100)).toBe(1000);
    expect(journeyDurationMs(450)).toBe(1000);
  });

  it('scales with distance in the middle band', () => {
    expect(journeyDurationMs(900)).toBe(1250);
    expect(journeyDurationMs(1080)).toBe(1500);
  });

  it('caps long trips at 1875ms so no journey slogs', () => {
    expect(journeyDurationMs(1350)).toBe(1875);
    expect(journeyDurationMs(5000)).toBe(1875);
  });
});

describe('imperfection helpers', () => {
  it('imperfectDelay varies but stays in a sane band', () => {
    const rng = vi.fn(() => 0.5);
    expect(imperfectDelay(100, rng)).toBe(105);
    expect(imperfectDelay(100, () => 0)).toBe(60);
    expect(imperfectDelay(100, () => 1)).toBe(150);
  });

  it('shouldCorrect fires only on low rolls', () => {
    expect(shouldCorrect(() => 0.05)).toBe(true);
    expect(shouldCorrect(() => 0.5)).toBe(false);
  });
});

describe('easeInOutCubic (fluid pacing: slow launch, slow arrival)', () => {
  it('starts at 0, ends at 1, passes through 0.5 at the midpoint', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 6);
  });

  it('is slower than linear at both ends and faster in the middle', () => {
    expect(easeInOutCubic(0.25)).toBeLessThan(0.25);
    expect(easeInOutCubic(0.75)).toBeGreaterThan(0.75);
    expect(easeInOutCubic(0.25)).toBeCloseTo(0.0625, 4);
  });

  it('clamps outside inputs', () => {
    expect(easeInOutCubic(-1)).toBe(0);
    expect(easeInOutCubic(2)).toBe(1);
  });
});

describe('easeInOutExpo (premium curve: long settles, swift middle)', () => {
  it('starts at 0, ends at 1, passes through 0.5 at the midpoint', () => {
    expect(easeInOutExpo(0)).toBe(0);
    expect(easeInOutExpo(1)).toBe(1);
    expect(easeInOutExpo(0.5)).toBeCloseTo(0.5, 6);
  });

  it('is far slower than linear at both ends and faster in the middle', () => {
    expect(easeInOutExpo(0.25)).toBeLessThan(0.1);
    expect(easeInOutExpo(0.75)).toBeGreaterThan(0.9);
  });

  it('clamps outside inputs', () => {
    expect(easeInOutExpo(-1)).toBe(0);
    expect(easeInOutExpo(2)).toBe(1);
  });
});
describe('bezier journeys (curved, hand-like — never straight lines)', () => {
  const from = { x: 0, y: 0 };
  const to = { x: 400, y: 0 };

  it('bezierPoint hits both endpoints and the quadratic midpoint', () => {
    const ctrl = { x: 200, y: 200 };
    expect(bezierPoint(from, ctrl, to, 0)).toEqual(from);
    expect(bezierPoint(from, ctrl, to, 1)).toEqual(to);
    expect(bezierPoint(from, ctrl, to, 0.5)).toEqual({ x: 200, y: 100 });
  });

  it('bezierControl offsets perpendicular to travel, never along it', () => {
    const ctrl = bezierControl(from, to, 120);
    expect(ctrl).toEqual({ x: 200, y: 120 });
    // Direction (400, 0); offset direction must be perpendicular: dot = 0.
    const dx = ctrl.x - 200;
    const dy = ctrl.y - 0;
    expect(dx * 400 + dy * 0).toBe(0);
    expect(bezierControl(from, to, -80)).toEqual({ x: 200, y: -80 });
  });

  it('bezierOffsetPx is deterministic and bounded by 35% of distance', () => {
    expect(bezierOffsetPx(7, 400)).toBe(bezierOffsetPx(7, 400));
    expect(Math.abs(bezierOffsetPx(7, 400))).toBeLessThanOrEqual(140);
    expect(Math.abs(bezierOffsetPx(3, 400))).toBeLessThanOrEqual(140);
    expect(bezierOffsetPx(7, 400)).not.toBe(bezierOffsetPx(8, 400));
  });

  it('journeyPoint lands exactly on the target at t = 1', () => {
    const ctrl = bezierControl(from, to, 100);
    expect(journeyPoint(from, ctrl, to, 1)).toEqual(to);
    expect(journeyPoint(from, ctrl, to, 0)).toEqual(from);
  });

  it('journeyPoint bows off the straight line mid-journey', () => {
    const ctrl = bezierControl(from, to, 100);
    const mid = journeyPoint(from, ctrl, to, 0.5);
    expect(mid.y).toBeGreaterThan(0);
    expect(mid.x).toBeGreaterThan(100);
    expect(mid.x).toBeLessThan(300);
  });
});

describe('overshootSettle (genuine pass-and-settle on arrival)', () => {
  it('is 0 outside the final approach, so only arrivals overshoot', () => {
    expect(overshootSettle(0)).toBe(0);
    expect(overshootSettle(0.5)).toBe(0);
    expect(overshootSettle(0.8)).toBe(0);
    expect(overshootSettle(1)).toBe(0);
  });

  it('peaks at the overshoot fraction mid-settle and returns to 0', () => {
    expect(overshootSettle(0.9)).toBeCloseTo(0.08, 3);
    expect(overshootSettle(0.9, 0.14)).toBeCloseTo(0.14, 3);
    expect(overshootSettle(0.95)).toBeGreaterThan(0);
    expect(overshootSettle(0.95)).toBeLessThan(0.08);
  });
});

describe('fluidJourneyDurationMs (wider band than the old timed journeys)', () => {
  it('floors short trips at 1000ms and caps long trips at 3200ms', () => {
    expect(fluidJourneyDurationMs(0)).toBe(1000);
    expect(fluidJourneyDurationMs(100)).toBe(1000);
    expect(fluidJourneyDurationMs(10000)).toBe(3200);
  });

  it('scales with distance in the middle band', () => {
    expect(fluidJourneyDurationMs(1100)).toBe(1250);
    expect(fluidJourneyDurationMs(2200)).toBe(2500);
  });
});

describe('hopDurationMs (debate round 3, R2: intra-job hops, no 1000ms floor)', () => {
  it('floors tiny hops at ~250ms instead of the journey 1000ms floor', () => {
    expect(hopDurationMs(0)).toBe(250);
    expect(hopDurationMs(50)).toBe(250);
    expect(hopDurationMs(100)).toBe(250);
  });

  it('scales with distance at the fluid rate past the floor', () => {
    // 400px at (1/1.1)*1.25 ms/px ≈ 454ms — well under the old 1000ms floor.
    expect(hopDurationMs(400)).toBe(455);
    expect(hopDurationMs(880)).toBe(1000);
  });
});

describe('micro-motion (wobble + think drift)', () => {
  it('wobblePoint stays within a few px of its base', () => {
    const base = { x: 500, y: 300 };
    for (const t of [0, 500, 1000, 2500, 10000]) {
      const p = wobblePoint(base, 1.7, t);
      expect(Math.abs(p.x - base.x)).toBeLessThanOrEqual(3.01);
      expect(Math.abs(p.y - base.y)).toBeLessThanOrEqual(2.51);
    }
  });

  it('thinkPoint circles its base at a ~6px radius', () => {
    const base = { x: 500, y: 300 };
    for (const t of [0, 350, 700, 1050, 1400]) {
      const p = thinkPoint(base, 0, t);
      expect(Math.hypot(p.x - base.x, p.y - base.y)).toBeCloseTo(6, 3);
    }
    // One full revolution returns to the start.
    const a = thinkPoint(base, 0, 0);
    const b = thinkPoint(base, 0, 1400);
    expect(b.x).toBeCloseTo(a.x, 3);
    expect(b.y).toBeCloseTo(a.y, 3);
  });

  it('wobble/think variation changes the loop shape, not just its phase', () => {
    const base = { x: 500, y: 300 };
    // Same phase, different variation: the paths must diverge, or the
    // variation is decorative and cursors still trace copies.
    const a = wobblePoint(base, 1.7, 600, { ax: 2.2, ay: 1.8, fx: 1.5, fy: 1.0 });
    const b = wobblePoint(base, 1.7, 600, { ax: 4.2, ay: 3.8, fx: 2.4, fy: 1.8 });
    expect(a).not.toEqual(b);
    const c = thinkPoint(base, 1.7, 600, { radius: 4.5, periodMs: 1100 });
    const d = thinkPoint(base, 1.7, 600, { radius: 7.5, periodMs: 1640 });
    expect(c).not.toEqual(d);
    // And the variation still circles at its own radius.
    expect(Math.hypot(c.x - base.x, c.y - base.y)).toBeCloseTo(4.5, 3);
  });
});

describe('liveTravelPoint (path translation for resize-driven moves)', () => {
  it('does not shift the launch point and lands exactly on the live anchor', () => {
    const path = { x: 100, y: 100 };
    const planned = { x: 500, y: 300 };
    const live = { x: 500, y: 100 };
    expect(liveTravelPoint(path, planned, live, 0)).toEqual(path);
    // At t=1 the path point equals the planned destination, so the
    // translated point must equal the live destination exactly.
    expect(liveTravelPoint(planned, planned, live, 1)).toEqual(live);
    // Halfway through, half the shift.
    expect(liveTravelPoint({ x: 300, y: 200 }, planned, live, 0.5)).toEqual({ x: 300, y: 100 });
  });

  it('is a no-op when the target did not move', () => {
    const p = { x: 300, y: 200 };
    expect(liveTravelPoint(p, { x: 500, y: 300 }, { x: 500, y: 300 }, 0.7)).toEqual(p);
  });

  it('clamps t outside [0, 1]', () => {
    const p = { x: 100, y: 100 };
    expect(liveTravelPoint(p, { x: 500, y: 300 }, { x: 500, y: 100 }, -1)).toEqual(p);
    expect(liveTravelPoint({ x: 500, y: 300 }, { x: 500, y: 300 }, { x: 500, y: 100 }, 2)).toEqual({
      x: 500,
      y: 100,
    });
  });
});

describe('stageIndexForProgress (scrub progress → allowed build stages)', () => {
  it('allows nothing at 0 and everything at 1', () => {
    expect(stageIndexForProgress(0, 4)).toBe(0);
    expect(stageIndexForProgress(1, 4)).toBe(4);
    expect(stageIndexForProgress(1.5, 4)).toBe(4);
    expect(stageIndexForProgress(-0.2, 4)).toBe(0);
  });

  it('begins the build on any entry progress and spreads stages across travel', () => {
    expect(stageIndexForProgress(0.01, 4)).toBe(1);
    expect(stageIndexForProgress(0.24, 4)).toBe(1);
    expect(stageIndexForProgress(0.25, 4)).toBe(2);
    expect(stageIndexForProgress(0.5, 4)).toBe(3);
    expect(stageIndexForProgress(0.99, 4)).toBe(4);
  });

  it('is monotonic: scrolling back never unbuilds', () => {
    let prev = 0;
    for (let p = 0; p <= 1.001; p += 0.05) {
      const next = stageIndexForProgress(p, 4);
      expect(next).toBeGreaterThanOrEqual(prev);
      prev = next;
    }
  });
});

describe('carryoverControl (momentum continuity, no dead-stop corners)', () => {
  it('bends the next journey along the incoming velocity', () => {
    const from = { x: 0, y: 0 };
    const to = { x: 0, y: 100 };
    const still = carryoverControl(from, to, { x: 0, y: 0 }, 0);
    expect(still).toEqual({ x: 0, y: 50 });
    const moving = carryoverControl(from, to, { x: 500, y: 0 }, 0);
    // Incoming +x motion pulls the control point toward +x: the launch
    // curves right instead of cornering straight down.
    expect(moving.x).toBeGreaterThan(0);
    expect(moving.x).toBeLessThanOrEqual(35);
    expect(moving.y).toBeGreaterThan(0);
  });

  it('ignores negligible velocity (an at-rest cursor launches clean)', () => {
    const from = { x: 0, y: 0 };
    const to = { x: 0, y: 100 };
    expect(carryoverControl(from, to, { x: 20, y: 0 }, 10)).toEqual(
      bezierControl(from, to, 10),
    );
  });

  it('scales the carry with speed, capped so long trips stay sane', () => {
    const from = { x: 0, y: 0 };
    const to = { x: 0, y: 1000 };
    const fast = carryoverControl(from, to, { x: 2000, y: 0 }, 0);
    // Carry distance caps at 110px, blended 50% with the midpoint.
    expect(fast.x).toBeLessThanOrEqual(55);
    expect(fast.x).toBeGreaterThan(40);
  });
});

describe('journeyPoint overshoot parameter (archetype landings)', () => {
  it('never overshoots when overshoot is 0 (glider / precise)', () => {
    const from = { x: 0, y: 0 };
    const ctrl = { x: 50, y: 50 };
    const to = { x: 100, y: 0 };
    for (let t = 0; t <= 1.001; t += 0.05) {
      const p = journeyPoint(from, ctrl, to, t, 0);
      // On a 0-overshoot journey the point stays on the bezier segment.
      expect(p.x).toBeGreaterThanOrEqual(-0.01);
      expect(p.x).toBeLessThanOrEqual(100.01);
    }
    expect(journeyPoint(from, ctrl, to, 1, 0)).toEqual(to);
  });

  it('overshoots past the target mid-settle for dashers, then lands exactly', () => {
    const from = { x: 0, y: 0 };
    const ctrl = { x: 0, y: 0 };
    const to = { x: 100, y: 0 };
    const mid = journeyPoint(from, ctrl, to, 0.9, 0.14);
    expect(mid.x).toBeGreaterThan(100);
    expect(journeyPoint(from, ctrl, to, 1, 0.14)).toEqual(to);
  });
});

describe('holdDriftPoint (creeping settle, never frozen)', () => {
  it('moves continuously over time but stays within a few px of its anchor', () => {
    const base = { x: 100, y: 100 };
    const seen = new Set<string>();
    for (let t = 0; t <= 3000; t += 100) {
      const p = holdDriftPoint(base, 0.7, t);
      seen.add(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      expect(Math.abs(p.x - base.x)).toBeLessThanOrEqual(4.5);
      expect(Math.abs(p.y - base.y)).toBeLessThanOrEqual(4.5);
    }
    // Not a frozen point: many distinct positions over 3s.
    expect(seen.size).toBeGreaterThan(10);
  });
});

describe('springStep (draw-corner lag: alive, not glued)', () => {
  it('moves a fraction toward the target every step, never overshooting', () => {
    let v = 0;
    for (let i = 0; i < 60; i += 1) {
      const next = springStep(v, 100, 0.016, 9);
      expect(next).toBeGreaterThan(v);
      expect(next).toBeLessThanOrEqual(100);
      v = next;
    }
    expect(v).toBeGreaterThan(95);
  });

  it('returns the current value for zero dt or stiffness', () => {
    expect(springStep(10, 100, 0, 9)).toBe(10);
    expect(springStep(10, 100, 0.016, 0)).toBe(10);
  });
});

describe('wanderOffset (mid-route bulge, exact endpoints)', () => {
  it('is zero at both ends and peaks mid-journey', () => {
    expect(wanderOffset(0, 14)).toBe(0);
    expect(wanderOffset(1, 14)).toBe(0);
    expect(wanderOffset(0.5, 14)).toBe(14);
    expect(wanderOffset(0.25, 14)).toBeGreaterThan(0);
    expect(wanderOffset(0.25, 14)).toBeLessThan(14);
  });
});

describe('assigned-cursor motion never sits at zero velocity (proxy)', () => {
  it('think drift, wobble and journey points all vary with time', () => {
    const base = { x: 50, y: 50 };
    expect(thinkPoint(base, 0, 0)).not.toEqual(thinkPoint(base, 0, 700));
    expect(wobblePoint(base, 0, 0)).not.toEqual(wobblePoint(base, 0, 500));
    const from = { x: 0, y: 0 };
    const ctrl = { x: 50, y: 50 };
    const to = { x: 100, y: 0 };
    expect(journeyPoint(from, ctrl, to, 0.2)).not.toEqual(journeyPoint(from, ctrl, to, 0.3));
  });
});

describe('wanderWalkNext (smoothed random walk, replaces periodic lissajous)', () => {
  const anchor = { x: 500, y: 400 };
  /** Simulate `seconds` of 50ms frames, return sampled positions. */
  const simulate = (seed: number, seconds: number) => {
    const state = createWanderState(seed);
    let pos = { ...anchor };
    const samples: Array<{ x: number; y: number }> = [pos];
    const steps = Math.floor(seconds / 0.05);
    for (let i = 0; i < steps; i += 1) {
      pos = wanderWalkNext(state, anchor, pos, 50);
      samples.push({ ...pos });
    }
    return samples;
  };

  it('stays local: never strays far past its ~70px steer radius', () => {
    for (const sample of simulate(42, 20)) {
      expect(distance(sample, anchor)).toBeLessThan(130);
    }
  });

  it('moves continuously (one 16ms frame moves < 2px at walk speed)', () => {
    const state = createWanderState(7);
    let pos = { ...anchor };
    for (let i = 0; i < 600; i += 1) {
      const next = wanderWalkNext(state, anchor, pos, 16);
      expect(distance(next, pos)).toBeLessThan(2);
      pos = next;
    }
  });

  it('is non-periodic over 10s: no candidate period reproduces the path', () => {
    const samples = simulate(99, 10);
    // 50ms steps → sample k covers t = k * 50ms.
    for (let periodMs = 1000; periodMs <= 5000; periodMs += 500) {
      const lag = periodMs / 50;
      let sum = 0;
      let n = 0;
      for (let i = 0; i + lag < samples.length; i += 1) {
        sum += distance(samples[i], samples[i + lag]);
        n += 1;
      }
      // A periodic path would reproduce itself (mean ≈ 0) at its
      // period; a random walk stays far from its lagged self.
      expect(sum / n).toBeGreaterThan(12);
    }
  });

  it('decorrelates across cursors (different seeds trace different walks)', () => {
    const a = simulate(11, 10);
    const b = simulate(23, 10);
    let sum = 0;
    for (let i = 0; i < a.length; i += 1) sum += distance(a[i], b[i]);
    expect(sum / a.length).toBeGreaterThan(12);
  });
});

describe('planJourney (per-trip path SHAPES: arc / S-curve / waypoint)', () => {
  const from = { x: 100, y: 300 };
  const to = { x: 700, y: 300 };

  it('lands exactly: t=0 is from, t=1 is to, overshoot still lands on to', () => {
    for (let seed = 0; seed < 40; seed += 1) {
      const path = planJourney(from, to, { rng: mulberry32(seed) });
      expect(journeyPathPoint(path, 0)).toEqual(from);
      expect(journeyPathPoint(path, 1)).toEqual(to);
      expect(journeyPathPointWithOvershoot(path, 1, 0.08)).toEqual(to);
      expect(journeyPathPointWithOvershoot(path, 0.5, 0.08)).not.toEqual(to);
    }
  });

  it('yields all three shape families for the same start/end', () => {
    const sig = (seed: number) => {
      const path = planJourney(from, to, { rng: mulberry32(seed) });
      if (path.segments.length === 2) return 'waypoint';
      const s = path.segments[0];
      return s.c1.x === s.c2.x && s.c1.y === s.c2.y ? 'arc' : 'scurve';
    };
    const seen = new Set(Array.from({ length: 60 }, (_, i) => sig(i * 131 + 7)));
    expect(seen.has('arc')).toBe(true);
    expect(seen.has('scurve')).toBe(true);
    expect(seen.has('waypoint')).toBe(true);
  });

  it('bends arcs to BOTH sides of the chord (sign randomized, not fixed)', () => {
    const signs = new Set<number>();
    for (let seed = 0; seed < 60; seed += 1) {
      const path = planJourney(from, to, { rng: mulberry32(seed) });
      if (path.segments.length !== 1) continue;
      const s = path.segments[0];
      if (s.c1.x === s.c2.x && s.c1.y === s.c2.y) signs.add(Math.sign(s.c1.y - 300));
    }
    expect(signs.has(1)).toBe(true);
    expect(signs.has(-1)).toBe(true);
  });

  it('varies trip-to-trip for one cursor seed base (not one shape per cursor)', () => {
    const sig = (trip: number) => {
      const path = planJourney(from, to, { rng: mulberry32(131 + trip * 7919) });
      if (path.segments.length === 2) return 'waypoint';
      const s = path.segments[0];
      return s.c1.x === s.c2.x && s.c1.y === s.c2.y ? 'arc' : 'scurve';
    };
    const trips = Array.from({ length: 12 }, (_, t) => sig(t + 1));
    expect(new Set(trips).size).toBeGreaterThan(1);
  });

  it('carries momentum: incoming velocity pulls the launch toward itself', () => {
    const from = { x: 100, y: 300 };
    const to = { x: 700, y: 300 };
    const vel = { x: 1000, y: 0 };
    const base = planJourney(from, to, { rng: mulberry32(5) });
    const carried = planJourney(from, to, { rng: mulberry32(5), prevVel: vel });
    // Same seed → same shape/offsets; only the carryover differs.
    // The carried first control point is the midpoint of the base
    // control point and the velocity-thrown point (capped at 110px):
    // the launch bends toward the incoming velocity, never corners.
    const dist = distance(from, to);
    const carry = Math.min(dist * 0.3, 110) * Math.min(1, 1000 / 500);
    const thrown = { x: from.x + carry, y: from.y };
    const b = base.segments[0].c1;
    const c = carried.segments[0].c1;
    expect(c.x).toBeCloseTo((b.x + thrown.x) / 2, 6);
    expect(c.y).toBeCloseTo((b.y + thrown.y) / 2, 6);
    expect(distance(c, thrown)).toBeCloseTo(distance(b, thrown) / 2, 6);
    // Later segments are untouched by carryover.
    expect(carried.segments.slice(1)).toEqual(base.segments.slice(1));
  });

  it('ignores carryover below the ~40px/s rest threshold', () => {
    const from = { x: 100, y: 300 };
    const to = { x: 700, y: 300 };
    const base = planJourney(from, to, { rng: mulberry32(5) });
    const slow = planJourney(from, to, { rng: mulberry32(5), prevVel: { x: 10, y: 0 } });
    expect(slow).toEqual(base);
  });
});

describe('edgeAnchor (dwell/point anchors OUTSIDE the target rect)', () => {
  const rect = { left: 400, top: 200, width: 300, height: 120 };
  const right = 700;
  const bottom = 320;

  it('never lands inside the rect, and sits margin-clear of its edge', () => {
    const margin = 38;
    for (const from of [
      { x: 550, y: 100 },
      { x: 550, y: 400 },
      { x: 300, y: 260 },
      { x: 800, y: 260 },
      { x: 550, y: 260 },
    ]) {
      const a = edgeAnchor(rect, from, margin, 1440, 900);
      const inside =
        a.x > rect.left && a.x < right && a.y > rect.top && a.y < bottom;
      expect(inside).toBe(false);
      const clear =
        a.y <= rect.top - margin ||
        a.y >= bottom + margin ||
        a.x <= rect.left - margin ||
        a.x >= right + margin;
      expect(clear).toBe(true);
    }
  });

  it('picks the nearest edge (approach from above → top edge)', () => {
    expect(edgeAnchor(rect, { x: 550, y: 100 }, 38, 1440, 900)).toEqual({
      x: 550,
      y: 162,
    });
  });

  it('stays inside the viewport when the rect hugs an edge', () => {
    const edgeRect = { left: 0, top: 0, width: 200, height: 100 };
    const a = edgeAnchor(edgeRect, { x: 100, y: 300 }, 38, 1440, 900);
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.x).toBeLessThanOrEqual(1440);
    expect(a.y).toBeLessThanOrEqual(900);
  });
});

describe('edgeSideFor / edgePointForSide (dwell edge tracks the live rect)', () => {
  const rect = { left: 400, top: 200, width: 300, height: 120 };

  it('names the nearest side for each approach direction', () => {
    expect(edgeSideFor(rect, { x: 550, y: 100 })).toBe('top');
    expect(edgeSideFor(rect, { x: 550, y: 400 })).toBe('bottom');
    expect(edgeSideFor(rect, { x: 300, y: 260 })).toBe('left');
    expect(edgeSideFor(rect, { x: 800, y: 260 })).toBe('right');
  });

  it('returns the margin-offset midpoint of the named side', () => {
    expect(edgePointForSide(rect, 'top', 38)).toEqual({ x: 550, y: 162 });
    expect(edgePointForSide(rect, 'bottom', 38)).toEqual({ x: 550, y: 358 });
    expect(edgePointForSide(rect, 'left', 38)).toEqual({ x: 362, y: 260 });
    expect(edgePointForSide(rect, 'right', 38)).toEqual({ x: 738, y: 260 });
  });
});

describe('edgeSideInView (detach rule: a side that leaves the viewport ends the gesture)', () => {
  it('reports all sides in view for a fully visible rect', () => {
    const rect = { left: 400, top: 200, width: 300, height: 120 };
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      expect(edgeSideInView(rect, side, 38, 1440, 900)).toBe(true);
    }
  });

  it('reports the top side out of view when the target straddles the top edge', () => {
    // Target half scrolled past the top: top midpoint sits above the
    // viewport, bottom midpoint is still visible — the gesture ends
    // only if its remembered side is the departed one.
    const rect = { left: 400, top: -30, width: 300, height: 100 };
    expect(edgeSideInView(rect, 'top', 10, 1440, 900)).toBe(false);
    expect(edgeSideInView(rect, 'bottom', 10, 1440, 900)).toBe(true);
  });

  it('reports every side out of view for a fully passed target', () => {
    const rect = { left: 400, top: -200, width: 300, height: 100 };
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      expect(edgeSideInView(rect, side, 10, 1440, 900)).toBe(false);
    }
  });
});

describe('nudgeOutOfRects (idle/think points never settle on content)', () => {
  it('pushes a point inside a rect to just outside its nearest edge', () => {
    const rect = { left: 400, top: 200, width: 300, height: 120 };
    const out = nudgeOutOfRects({ x: 410, y: 260 }, [rect], 38);
    expect(out.x).toBe(362);
    expect(out.y).toBe(260);
  });

  it('leaves points already outside untouched', () => {
    const rect = { left: 400, top: 200, width: 300, height: 120 };
    expect(nudgeOutOfRects({ x: 100, y: 100 }, [rect], 38)).toEqual({ x: 100, y: 100 });
  });

  it('clears a point inside a later rect of a nine-rect wave (all jobs guarded, not just the first)', () => {
    const rects = Array.from({ length: 9 }, (_, i) => ({
      left: 100 + i * 120,
      top: 100 + (i % 3) * 150,
      width: 100,
      height: 100,
    }));
    const out = nudgeOutOfRects({ x: 650, y: 280 }, rects, 38);
    for (const r of rects) {
      const inside =
        out.x > r.left - 4 &&
        out.x < r.left + r.width + 4 &&
        out.y > r.top - 4 &&
        out.y < r.top + r.height + 4;
      expect(inside).toBe(false);
    }
  });
});

describe('chooseBubbleSide (bubble never covers its pointed element)', () => {
  const vw = 1440;
  const vh = 900;

  it('prefers right in open space', () => {
    expect(chooseBubbleSide({ x: 700, y: 450 }, 230, 32, vw, vh, null)).toBe('right');
  });

  it('flips left at the right viewport edge', () => {
    expect(chooseBubbleSide({ x: 1400, y: 450 }, 230, 32, vw, vh, null)).toBe('left');
  });

  it('avoids a target to the right by going left', () => {
    const target = { left: 740, top: 400, width: 300, height: 100 };
    expect(chooseBubbleSide({ x: 700, y: 450 }, 230, 32, vw, vh, target)).toBe('left');
  });

  it('goes above when both sides would cover the target', () => {
    const target = { left: 400, top: 440, width: 700, height: 100 };
    expect(chooseBubbleSide({ x: 700, y: 450 }, 230, 32, vw, vh, target)).toBe('above');
  });

  it('goes below when right, left, and above all overlap the target', () => {
    // Target spans the side bubbles' y-range (436–468) and the above
    // bubble's (394–426) but ends at 480, clear of below (484–516).
    const target = { left: 400, top: 380, width: 700, height: 100 };
    expect(chooseBubbleSide({ x: 700, y: 450 }, 230, 32, vw, vh, target)).toBe('below');
  });

  it('avoids a neighboring card too, not just the pointed target', () => {
    // Right is blocked by the (short) target; left would park the
    // bubble on the neighboring card, so the picker goes above.
    const target = { left: 740, top: 430, width: 300, height: 40 };
    const neighbor = { left: 400, top: 440, width: 300, height: 60 };
    expect(chooseBubbleSide({ x: 700, y: 450 }, 230, 32, vw, vh, target, [neighbor])).toBe('above');
  });

  it('goes below when target and neighbors block right, left, and above', () => {
    const target = { left: 740, top: 430, width: 300, height: 40 };
    const neighbors = [
      { left: 400, top: 440, width: 300, height: 40 },
      { left: 500, top: 380, width: 400, height: 60 },
    ];
    expect(chooseBubbleSide({ x: 700, y: 450 }, 230, 32, vw, vh, target, neighbors)).toBe('below');
  });
});

describe('chooseBubblePlacement (small targets get a target label, not a covering bubble)', () => {
  const vw = 1440;
  const vh = 900;

  it('stays cursor-side in open space', () => {
    expect(chooseBubblePlacement({ x: 700, y: 450 }, 230, 32, vw, vh, null)).toEqual({
      kind: 'cursor',
      side: 'right',
    });
  });

  it('labels above the card when a right-edge cursor has no clear side', () => {
    // 150px card row: cursor at the right edge, next card 90px on.
    // Every cursor side covers the card or its neighbor, so the
    // bubble becomes a label above the pointed card.
    const target = { left: 67, top: 136, width: 150, height: 150 };
    const neighbor = { left: 307, top: 142, width: 150, height: 150 };
    expect(
      chooseBubblePlacement({ x: 253, y: 211 }, 89, 81, vw, vh, target, [neighbor]),
    ).toEqual({ kind: 'target', side: 'above' });
  });

  it('labels below when above would hide the speaking cursor', () => {
    // Top-edge cursor: above the card would cover the cursor itself.
    const target = { left: 67, top: 136, width: 150, height: 150 };
    expect(
      chooseBubblePlacement({ x: 142, y: 100 }, 89, 81, vw, vh, target, []),
    ).toEqual({ kind: 'target', side: 'below' });
  });
});

describe('wanderWalkNext energy multiplier (round 3 scroll liveliness)', () => {
  it('moves further with higher energy on the same seed', () => {
    const run = (energy: number) => {
      const state = createWanderState(1234);
      let pos = { x: 500, y: 400 };
      const anchor = { x: 500, y: 400 };
      let total = 0;
      for (let i = 0; i < 200; i += 1) {
        const next = wanderWalkNext(state, anchor, pos, 50, energy);
        total += distance(next, pos);
        pos = next;
      }
      return total;
    };
    const base = run(1);
    const hot = run(1.6);
    expect(hot).toBeGreaterThan(base * 1.3);
  });

  it('defaults to energy 1 (unchanged behavior)', () => {
    const a = createWanderState(77);
    const b = createWanderState(77);
    let pa = { x: 500, y: 400 };
    let pb = { x: 500, y: 400 };
    for (let i = 0; i < 50; i += 1) {
      pa = wanderWalkNext(a, { x: 500, y: 400 }, pa, 50);
      pb = wanderWalkNext(b, { x: 500, y: 400 }, pb, 50, 1);
    }
    expect(pa).toEqual(pb);
  });
});

describe('benchSlots (the bench: idle cursors parked in formation)', () => {
  const sizes16 = Array.from({ length: 16 }, (_, i) => 24 + (i % 5));

  it('lays one centered, bottom-anchored row when it fits', () => {
    const slots = benchSlots(1440, 900, sizes16);
    expect(slots).toHaveLength(16);
    // One row: every cursor shares a bottom baseline.
    for (let i = 0; i < 16; i += 1) {
      expect(slots[i].y + sizes16[i]).toBe(900 - BENCH_BOTTOM_MARGIN);
    }
    // Centered: formation midpoint is the viewport midpoint.
    const left = Math.min(...slots.map((s) => s.x));
    const right = Math.max(...slots.map((s, i) => s.x + sizes16[i]));
    expect((left + right) / 2).toBeCloseTo(720, 0);
  });

  it('wraps to two rows on narrow widths, second row above the first', () => {
    const slots = benchSlots(390, 844, sizes16);
    expect(slots).toHaveLength(16);
    // Compare bottom baselines (y + size): bottoms align per row,
    // so there are exactly two distinct baselines, 40px apart.
    const baselines = [...new Set(slots.map((s, i) => s.y + sizes16[i]))].sort((a, b) => a - b);
    expect(baselines).toHaveLength(2);
    expect(baselines[1] - baselines[0]).toBe(28 + 12);
    // Row 0 (first indices) is the bottom row; row 1 sits above it.
    expect(slots[0].y + sizes16[0]).toBeGreaterThan(slots[8].y + sizes16[8]);
  });

  it('keeps every slot inside the viewport', () => {
    for (const [vw, vh] of [[1440, 900], [390, 844], [1024, 768]] as const) {
      const slots = benchSlots(vw, vh, sizes16);
      for (let i = 0; i < 16; i += 1) {
        expect(slots[i].x).toBeGreaterThanOrEqual(0);
        expect(slots[i].x + sizes16[i]).toBeLessThanOrEqual(vw);
        expect(slots[i].y).toBeGreaterThanOrEqual(0);
        expect(slots[i].y + sizes16[i]).toBeLessThanOrEqual(vh);
      }
    }
  });

  it('is stable per index and deterministic (same input, same slots)', () => {
    const a = benchSlots(1440, 900, sizes16);
    const b = benchSlots(1440, 900, sizes16);
    expect(a).toEqual(b);
    // Slots depend only on viewport + sizes — never on scroll:
    // there is no scroll parameter, so a scroll jump cannot move them.
    expect(benchSlots(1440, 900, sizes16)).toEqual(a);
  });

  it('parks above the HUD band at a fixed offset (item 4)', () => {
    // HUD band ≈ 33px (hairline + row); the bench bottoms at
    // vh − BENCH_BOTTOM_MARGIN, so the margin must clear it with room.
    expect(BENCH_BOTTOM_MARGIN).toBeGreaterThanOrEqual(40);
    const slots = benchSlots(1440, 900, sizes16);
    for (let i = 0; i < 16; i += 1) {
      expect(slots[i].y + sizes16[i]).toBe(900 - BENCH_BOTTOM_MARGIN);
      expect(slots[i].y).toBeLessThan(900 - 40);
    }
  });

  it('handles an empty crew and a single cursor', () => {
    expect(benchSlots(1440, 900, [])).toEqual([]);
    const [one] = benchSlots(1440, 900, [26]);
    expect(one.y + 26).toBe(900 - BENCH_BOTTOM_MARGIN);
    expect(one.x + 13).toBeCloseTo(720, 0);
  });

  it('lifts the whole formation by liftPx for the footer build (round 4, B11)', () => {
    const base = benchSlots(1440, 900, sizes16);
    const lifted = benchSlots(1440, 900, sizes16, 120);
    expect(lifted).toHaveLength(16);
    // Same x formation, every slot exactly 120px higher.
    for (let i = 0; i < 16; i += 1) {
      expect(lifted[i].x).toBe(base[i].x);
      expect(lifted[i].y).toBe(base[i].y - 120);
    }
    // Zero lift is the default (no-arg call is unchanged).
    expect(benchSlots(1440, 900, sizes16)).toEqual(base);
  });
});

describe('regroupSlots (debate round 4, B6: regroup cloud between sections)', () => {
  it('places 16 distinct positions in a spiral around the viewport centre', () => {
    const slots = regroupSlots(1440, 900, 16);
    expect(slots).toHaveLength(16);
    const keys = new Set(slots.map((s) => `${s.x.toFixed(2)},${s.y.toFixed(2)}`));
    expect(keys.size).toBe(16);
    // Centred on (720, 405): the golden-angle spiral is not
    // centroid-symmetric for 16 points, so the centroid sits a few
    // px off — within 5px is a cloud, not a drift.
    const cx = slots.reduce((a, s) => a + s.x, 0) / 16;
    const cy = slots.reduce((a, s) => a + s.y, 0) / 16;
    expect(Math.abs(cx - 720)).toBeLessThan(5);
    expect(Math.abs(cy - 405)).toBeLessThan(5);
    // Compact: no slot strays more than ~200px from the centre.
    for (const s of slots) {
      expect(Math.hypot(s.x - 720, s.y - 405)).toBeLessThan(220);
    }
  });

  it('is deterministic and empty-safe', () => {
    expect(regroupSlots(1440, 900, 16)).toEqual(regroupSlots(1440, 900, 16));
    expect(regroupSlots(1440, 900, 0)).toEqual([]);
  });
});

describe('benchLeanForQuadrant (item 14: one-shot pointer, ≤8px)', () => {
  it('leans toward each viewport quadrant', () => {
    expect(benchLeanForQuadrant(100, 100, 1440, 900)).toEqual({ x: -6, y: -5 });
    expect(benchLeanForQuadrant(1300, 100, 1440, 900)).toEqual({ x: 6, y: -5 });
    expect(benchLeanForQuadrant(100, 800, 1440, 900)).toEqual({ x: -6, y: 5 });
    expect(benchLeanForQuadrant(1300, 800, 1440, 900)).toEqual({ x: 6, y: 5 });
  });

  it('never exceeds 8px of magnitude', () => {
    for (const [x, y] of [[0, 0], [720, 450], [1439, 899], [100, 800]] as const) {
      const lean = benchLeanForQuadrant(x, y, 1440, 900);
      expect(Math.hypot(lean.x, lean.y)).toBeLessThanOrEqual(8);
    }
  });
});

describe('shouldGhostBench (item 1: two-threshold hysteresis)', () => {
  it('dims on scroll state alone', () => {
    expect(shouldGhostBench(false, true, 0)).toBe(true);
    expect(shouldGhostBench(true, true, 0)).toBe(true);
  });

  it('dims at rest only past the dim threshold', () => {
    expect(shouldGhostBench(false, false, BENCH_GHOST_DIM_PX)).toBe(true);
    expect(shouldGhostBench(false, false, BENCH_GHOST_DIM_PX - 1)).toBe(false);
  });

  it('restores only strictly below the dim threshold, and holds between', () => {
    expect(BENCH_GHOST_RESTORE_PX).toBeLessThan(BENCH_GHOST_DIM_PX);
    expect(shouldGhostBench(true, false, BENCH_GHOST_RESTORE_PX - 1)).toBe(false);
    // Between restore and dim: hold the current state, never blink.
    expect(shouldGhostBench(true, false, BENCH_GHOST_RESTORE_PX)).toBe(true);
    expect(shouldGhostBench(true, false, BENCH_GHOST_DIM_PX - 1)).toBe(true);
    expect(shouldGhostBench(false, false, BENCH_GHOST_RESTORE_PX)).toBe(false);
  });
});

describe('benchBob (whisper bob, effectively still)', () => {
  it('never strays more than ~1.2px from the slot', () => {
    for (const phase of [0, 1.7, 3.4, 5.1]) {
      for (let t = 0; t < 20000; t += 137) {
        const b = benchBob(phase, t);
        expect(Math.hypot(b.x, b.y)).toBeLessThanOrEqual(1.2);
      }
    }
  });

  it('moves slowly: 100ms changes position by under 0.2px', () => {
    for (const phase of [0, 1.7, 3.4]) {
      for (let t = 0; t < 10000; t += 500) {
        const a = benchBob(phase, t);
        const b = benchBob(phase, t + 100);
        expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(0.2);
      }
    }
  });
});

describe('isSeatedAtBench (debate round 2, B3: ghost by position, not mode)', () => {
  it('seats a cursor exactly on its slot and through bob / think / lean range', () => {
    expect(isSeatedAtBench(608, 818, 608, 818)).toBe(true);
    expect(isSeatedAtBench(609, 819, 608, 818)).toBe(true); // ~1px bob
    expect(isSeatedAtBench(608 + 7, 818 - 3, 608, 818)).toBe(true); // think drift ≤7.5px
    expect(isSeatedAtBench(608 + 8, 818, 608, 818)).toBe(true); // lean ≤8px
    expect(isSeatedAtBench(608 + SEATED_BENCH_RADIUS_PX, 818, 608, 818)).toBe(true);
  });

  it('unseats beyond the radius, and never seats a working cursor far away', () => {
    expect(isSeatedAtBench(608 + SEATED_BENCH_RADIUS_PX + 1, 818, 608, 818)).toBe(false);
    expect(isSeatedAtBench(1308, 785, 608, 818)).toBe(false); // frozen-orphan position
  });
});

describe('edgeAnchorAvoiding (debate round 2, B4: dwell anchor never parks on a neighbor)', () => {
  const rect = { left: 400, top: 200, width: 300, height: 120 };
  const vw = 1440;
  const vh = 900;

  it('matches edgeAnchor when nothing is avoided', () => {
    expect(edgeAnchorAvoiding(rect, { x: 550, y: 100 }, 38, vw, vh, [], 28)).toEqual(
      edgeAnchor(rect, { x: 550, y: 100 }, 38, vw, vh),
    );
  });

  it('skips blocked sides, taking the nearest clear one', () => {
    // From above, the order is top (62px), left/right (247px),
    // bottom (258px). Neighbors cover the top, left, and right
    // anchors, so the bottom edge (550, 358) is the nearest clear.
    const neighbors = [
      { left: 500, top: 140, width: 100, height: 60 },
      { left: 340, top: 230, width: 60, height: 60 },
      { left: 720, top: 230, width: 60, height: 60 },
    ];
    expect(edgeAnchorAvoiding(rect, { x: 550, y: 100 }, 38, vw, vh, neighbors, 28)).toEqual({
      x: 550,
      y: 358,
    });
  });

  it('skips a side when only the cursor BOX (not the anchor point) would overlap', () => {
    // Top anchor (550, 162) with a 28px cursor spans y 162–190; a
    // neighbor starting at y 185 overlaps the box but not the point,
    // so the nearest clear side is the left edge (362, 260).
    const neighbor = { left: 540, top: 185, width: 60, height: 40 };
    expect(edgeAnchorAvoiding(rect, { x: 550, y: 100 }, 38, vw, vh, [neighbor], 28)).toEqual({
      x: 362,
      y: 260,
    });
  });

  it('falls back to the plain nearest edge when every side is blocked', () => {
    const all = [
      { left: 500, top: 140, width: 100, height: 60 },
      { left: 500, top: 340, width: 100, height: 60 },
      { left: 340, top: 230, width: 60, height: 60 },
      { left: 700, top: 230, width: 60, height: 60 },
    ];
    expect(edgeAnchorAvoiding(rect, { x: 550, y: 100 }, 38, vw, vh, all, 28)).toEqual(
      edgeAnchor(rect, { x: 550, y: 100 }, 38, vw, vh),
    );
  });
});
