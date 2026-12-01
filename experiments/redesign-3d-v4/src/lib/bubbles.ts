/** Chat bubbles: cursor character + story while pointing.
 *
 * Two modes, mixed:
 * - Narration: the pointing cursor says something about what it points
 *   at. Every factual claim matches the real portfolio content (live
 *   data / real copy) — never invented metrics, features, or claims.
 * - Banter: deleted (debate round 1, item 10).
 *
 * Rules enforced here and in the layer:
 * - One line, MAX_BUBBLE_CHARS max — witty, never a paragraph.
 * - Each roaming target rotates 2–3 lines by visit count.
 * - Max 2 bubbles visible at once (one per roaming gesture); bubbles
 *   dismiss when the dwell ends. Reduced-motion/mobile: no swarm at
 *   all, so no bubbles either. Overlay is pointer-events: none, so a
 *   bubble can never block a click.
 */

export const MAX_BUBBLE_CHARS = 60;

/** Minimum ms a bubble line should stay up to be readable: a base
 *  beat plus per-character time. Dwell durations (1400–2600ms) cut
 *  long lines off mid-read, so a dwell showing a bubble is extended
 *  to at least this floor — never shortened, never applied to
 *  banter (build steps already outlast their short lines). */
export function bubbleReadMs(line: string): number {
  return 600 + 40 * line.length;
}

/** Narration lines per roaming target definition id (see roaming.ts
 *  ROAM_TARGETS). All claims check out against the real page: Traelyx
 *  is the local-first flagship with fail-closed analysis; the terminal
 *  is a fixed command parser ('help' works); capability groups carry no
 *  percentage bars; the about principles start with "local where it
 *  matters"; contact is a direct email action with no fake form; the
 *  header palette opens on Ctrl/Cmd+K. */
export const ROAM_BUBBLE_LINES: Record<string, string[]> = {
  'flagship-nodes': [
    'Traelyx’s pipeline — evidence in, answers out.',
    'Fail-closed analysis. Nothing guessed.',
    'The flagship. Local-first, on purpose.',
  ],
  'flagship-visual': [
    'The current build, not a mockup.',
    'Real hardware, real trips, real receipts.',
  ],
  'project-slice': [
    'Seven systems, one workshop.',
    'Every card opens a real case study.',
  ],
  'arch-node': [
    'Every node has a job. Click one.',
    'Architecture you can inspect, not admire.',
  ],
  terminal: [
    "A shell with nothing sharp. Try 'help'.",
    "Type 'projects' — it actually answers.",
  ],
  'capability-group': [
    'No percentage bars. Groups, not grades.',
    'Capabilities by purpose, not a logo wall.',
  ],
  about: [
    'Local where it matters. Principle one.',
    'Tested on real targets, not mockups.',
  ],
  'contact-cta': [
    'This is the part where you say hi.',
    'Email works. No fake form here.',
  ],
};

/** Fallback for a target id with no authored lines (never blank). */
export const FALLBACK_BUBBLE_LINES: string[] = [
  'Worth a look, this one.',
  'This part does real work.',
];

/** Narration line for a roaming target: rotates its lines by visit
 *  count so repeat visits don't repeat the same line. */
export function bubbleLineFor(defId: string, visitCount: number): string {
  const lines = ROAM_BUBBLE_LINES[defId] ?? FALLBACK_BUBBLE_LINES;
  return lines[((visitCount % lines.length) + lines.length) % lines.length];
}

/** Project-card bubble: the card's real name (read from its own
 *  `<strong>` by the layer) plus a short rotating clause. Falls back
 *  to the generic lab lines when no name could be read. */
export function projectBubble(name: string | null, visitCount: number): string {
  if (!name) return bubbleLineFor('project-slice', visitCount);
  const clauses = ['one of seven systems.', 'open it, the details are good.'];
  const clause = clauses[((visitCount % clauses.length) + clauses.length) % clauses.length];
  return `${name} — ${clause}`;
}

/** Banter moments during the hero build: DELETED (debate round 1,
 *  item 10 — process narration goes; any future line must describe
 *  an action visibly on screen at that moment). banterFor stays as a
 *  null-returning stub so the layer's call site needs no surgery. */
export const BANTER_LINES: Record<string, string> = {};

/** Banter line for a build step: always null (banter deleted). */
export function banterFor(_jobId: string, _verb: string): string | null {
  return null;
}
