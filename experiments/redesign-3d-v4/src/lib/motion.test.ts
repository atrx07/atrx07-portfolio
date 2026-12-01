import { describe, expect, it } from 'vitest';
import { decideAnimation } from './motion';

describe('decideAnimation (reduced-motion final-state logic)', () => {
  it('reduced motion renders everything final: no animation, cursors, or particles', () => {
    expect(
      decideAnimation({ reducedMotion: true, coarsePointer: false, viewportWidth: 1600 }),
    ).toEqual({ animate: false, cursors: false, particles: 0, pinScale: 0 });
  });

  it('reduced motion wins even on a capable desktop', () => {
    const d = decideAnimation({ reducedMotion: true, coarsePointer: false, viewportWidth: 1920 });
    expect(d.animate).toBe(false);
    expect(d.cursors).toBe(false);
  });

  it('full desktop gets cursors and the full particle budget', () => {
    expect(
      decideAnimation({ reducedMotion: false, coarsePointer: false, viewportWidth: 1440 }),
    ).toEqual({ animate: true, cursors: true, particles: 900, pinScale: 1 });
  });

  it('coarse pointers lose cursors and drop to the mobile particle budget', () => {
    const d = decideAnimation({ reducedMotion: false, coarsePointer: true, viewportWidth: 1440 });
    expect(d).toEqual({ animate: true, cursors: false, particles: 300, pinScale: 0.55 });
  });

  it('narrow viewports behave like mobile even with a fine pointer', () => {
    const d = decideAnimation({ reducedMotion: false, coarsePointer: false, viewportWidth: 390 });
    expect(d.cursors).toBe(false);
    expect(d.particles).toBe(300);
    expect(d.pinScale).toBe(0.55);
  });

  it('the 768px boundary is exclusive: 768 gets the full show', () => {
    const d = decideAnimation({ reducedMotion: false, coarsePointer: false, viewportWidth: 768 });
    expect(d.cursors).toBe(true);
    expect(d.particles).toBe(900);
  });
});
