/** Motion capability decisions. Pure functions so tests can pin the rules:
 *  reduced motion always wins; coarse pointers / narrow screens lose cursors
 *  and most particles; everything else gets the full show. */

export interface AnimationDecision {
  /** Build any GSAP/Lenis choreography at all. */
  animate: boolean;
  /** Render the simulated agent cursor layer. */
  cursors: boolean;
  /** Particle budget for the hero canvas (0 = no canvas). */
  particles: number;
  /** Pin scroll distance multiplier (shorter pins on small screens). */
  pinScale: number;
}

export function decideAnimation(opts: {
  reducedMotion: boolean;
  coarsePointer: boolean;
  viewportWidth: number;
}): AnimationDecision {
  if (opts.reducedMotion) {
    return { animate: false, cursors: false, particles: 0, pinScale: 0 };
  }
  const small = opts.coarsePointer || opts.viewportWidth < 768;
  if (small) {
    return { animate: true, cursors: false, particles: 300, pinScale: 0.55 };
  }
  return { animate: true, cursors: true, particles: 900, pinScale: 1 };
}

/** Browser probes, kept separate so the pure decision above stays testable. */
export function probeCapabilities(): {
  reducedMotion: boolean;
  coarsePointer: boolean;
  viewportWidth: number;
} {
  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  return {
    reducedMotion: reduced,
    coarsePointer: coarse,
    viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
  };
}
