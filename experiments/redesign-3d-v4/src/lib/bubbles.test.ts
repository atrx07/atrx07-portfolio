import { describe, expect, it } from 'vitest';
import {
  BANTER_LINES,
  FALLBACK_BUBBLE_LINES,
  MAX_BUBBLE_CHARS,
  ROAM_BUBBLE_LINES,
  banterFor,
  bubbleLineFor,
  bubbleReadMs,
  projectBubble,
} from './bubbles';
import { ROAM_TARGETS } from './roaming';

/** Chat bubbles: short, honest, tied to real targets. Every line is
 *  capped, every roaming target has rotating lines, banter is deleted
 *  (debate round 1, item 10). */

describe('bubble lines (short, honest, rotating)', () => {
  it('caps every authored line at one short line', () => {
    const all = [
      ...Object.values(ROAM_BUBBLE_LINES).flat(),
      ...FALLBACK_BUBBLE_LINES,
      ...Object.values(BANTER_LINES),
    ];
    expect(all.length).toBeGreaterThan(10);
    for (const line of all) {
      expect(line.length).toBeGreaterThan(0);
      expect(line.length).toBeLessThanOrEqual(MAX_BUBBLE_CHARS);
    }
  });

  it('covers every roaming target with 2–3 rotating lines', () => {
    for (const def of ROAM_TARGETS) {
      const lines = ROAM_BUBBLE_LINES[def.id];
      expect(lines, `missing lines for ${def.id}`).toBeDefined();
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.length).toBeLessThanOrEqual(3);
      expect(new Set(lines).size).toBe(lines.length);
    }
  });

  it('rotates lines by visit count instead of repeating', () => {
    expect(bubbleLineFor('terminal', 0)).not.toBe(bubbleLineFor('terminal', 1));
    expect(bubbleLineFor('terminal', 2)).toBe(bubbleLineFor('terminal', 0));
    expect(bubbleLineFor('no-such-target', 0)).toBe(FALLBACK_BUBBLE_LINES[0]);
  });

  it('names the project card from its real name, falling back cleanly', () => {
    expect(projectBubble('Traelyx', 0)).toContain('Traelyx');
    expect(projectBubble('Traelyx', 0).length).toBeLessThanOrEqual(MAX_BUBBLE_CHARS);
    expect(projectBubble('Traelyx', 1)).not.toBe(projectBubble('Traelyx', 0));
    expect(projectBubble(null, 0)).toBe(ROAM_BUBBLE_LINES['project-slice'][0]);
  });
});

describe('banter deleted (item 10: process narration goes)', () => {
  it('never speaks banter at any build moment', () => {
    expect(banterFor('hero-cta-marquee', 'marquee')).toBeNull();
    expect(banterFor('hero-cta-drag', 'drag')).toBeNull();
    expect(banterFor('hero-portrait', 'draw')).toBeNull();
    expect(banterFor('hero-title', 'fill')).toBeNull();
    expect(Object.keys(BANTER_LINES)).toHaveLength(0);
  });
});

describe('bubbleReadMs (long lines get time to be read)', () => {
  it('grows with line length and covers the 60-char cap', () => {
    expect(bubbleReadMs('Hi.')).toBe(600 + 40 * 3);
    expect(bubbleReadMs('x'.repeat(60))).toBe(3000);
    expect(bubbleReadMs('x'.repeat(60))).toBeGreaterThan(bubbleReadMs('Short line.'));
  });
});
