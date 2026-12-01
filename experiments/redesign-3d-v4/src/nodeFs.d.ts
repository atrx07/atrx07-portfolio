// Test-only minimal typing for node:fs (v4 has no @types/node dep).
// Runtime is real Node under Vitest; this declaration only satisfies
// tsc for the token-guard test's readFileSync use.
declare module 'node:fs' {
  export function readFileSync(path: string | URL, encoding: 'utf8'): string;
}
