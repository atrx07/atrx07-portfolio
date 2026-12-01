import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Source guard for the 2026-11-03 de-Christmas round: the glow is gone,
 * premium-pass inventions are gone, and every v4-owned chrome color /
 * font is main's own token, copied from production code. These read
 * the actual source files (not the built output) so a regression in
 * any source file fails the suite, not just a screenshot review.
 *
 * Reads via node:fs (not Vite ?raw: Vitest empties CSS ?raw imports,
 * which would make every negative assertion pass vacuously). Each
 * source also gets a positive anchor assertion below, so an empty
 * read can never silently pass this file.
 *
 * Note on font assertions: style.css legitimately contains the word
 * "Interactive" in comments, so Inter is asserted via quoted font
 * names ('Inter' / "Inter"), never a raw substring.
 */

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const styleCss = read('../style.css');
const swarmLayer = read('../agents/SwarmLayer.tsx');
const indexHtml = read('../../index.html');
const choreography = read('./choreography.ts');
const mainGlobals = read('../../../../src/styles/globals.css');

describe('token guard (no glow, no premium-pass inventions)', () => {
  it('reads are real (positive anchors — no vacuous passes)', () => {
    expect(styleCss).toContain('.swarm-bubble');
    expect(swarmLayer).toContain('SwarmLayer');
    expect(indexHtml).toContain('<title>');
    expect(choreography).toContain('CURSOR_OUTLINE');
    expect(mainGlobals).toContain(':root');
  });

  it('no glow element or style anywhere in the swarm UI', () => {
    expect(styleCss).not.toContain('swarm-glow');
    expect(swarmLayer).not.toContain('swarm-glow');
  });

  it('no cursor-color bubble tie (--bubble-color) anywhere', () => {
    expect(styleCss).not.toContain('--bubble-color');
    expect(swarmLayer).not.toContain('--bubble-color');
  });

  it('no v4 red accent or invented font leftovers in swarm UI', () => {
    for (const src of [styleCss, swarmLayer, indexHtml]) {
      expect(src).not.toContain('#ff4d42');
      expect(src).not.toContain('Instrument Serif');
      expect(src).not.toContain('fonts.googleapis');
      expect(src).not.toContain("'Inter'");
      expect(src).not.toContain('"Inter"');
    }
  });

  it('v4-owned chrome references main tokens (not literals)', () => {
    for (const token of [
      'var(--panel)',
      'var(--line)',
      'var(--signal-light)',
      'var(--ink)',
      'var(--canvas)',
      'var(--muted)',
      'var(--body)',
      'var(--card)',
    ]) {
      expect(styleCss).toContain(token);
    }
    expect(styleCss).toContain('Cabinet Grotesk');
    expect(styleCss).toContain('IBM Plex Mono');
  });

  it('cursor outline is main canvas black, not the premium near-black', () => {
    expect(choreography).toContain("CURSOR_OUTLINE = '#000000'");
    expect(choreography).not.toContain('#1a0f12');
  });

  it('font loading matches main: full-weight Cabinet, no Google fonts', () => {
    expect(indexHtml).toContain('cabinet-grotesk@200,300,400,500,600,700,800,900');
  });

  it('the tokens v4 references are the values main actually defines', () => {
    for (const def of [
      '--canvas: #000000',
      '--panel: #0d0d0d',
      '--card: #1a1a1a',
      '--line: #3c3c3c',
      '--ink: #ffffff',
      '--body: #bbbbbb',
      '--muted: #7e7e7e',
      '--signal-light: #36a3ff',
      '--signal-blue: #1c69d4',
      '--signal-red: #e22718',
    ]) {
      expect(mainGlobals).toContain(def);
    }
    expect(mainGlobals).toContain('cabinet-grotesk@200,300,400,500,600,700,800,900');
  });
});
