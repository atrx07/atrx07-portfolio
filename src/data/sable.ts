import type { Project } from "../types";
import { sableSummary } from "./sableMetadata";

export const sableEvidence = {
  commit: "8562a29337528480a5369f0e375de9376b56f66f",
  inspected: "2026-12-23",
  docsUrl: "https://github.com/atrx07/Sable-AI/blob/8562a29337528480a5369f0e375de9376b56f66f/docs/demo.md",
  architectureUrl: "https://github.com/atrx07/Sable-AI/blob/8562a29337528480a5369f0e375de9376b56f66f/docs/architecture.md",
} as const;

export const sableProject: Project = {
  slug: "sable",
  name: "Sable-AI",
  tagline: "A coding agent with a receipt for every change.",
  summary: sableSummary,
  categories: ["Developer tools", "Bots & automation"],
  technologies: ["Python", "Groq", "Google Vertex AI", "Ollama", "AST context", "JSONL traces", "Native / PRoot"],
  status: "active",
  featured: true,
  repoUrl: "https://github.com/atrx07/Sable-AI",
  proofPoints: [
    "Sable 2.1.0 is released — install from PyPI with `pip install sableai`, or from GitHub Releases; shipped with OIDC Trusted Publishing and Sigstore attestations.",
    "Sable 2.1.0 adds keyless local inference: run tasks against a loopback Ollama endpoint and check local configuration with offline `sable doctor` — no hosted API key.",
    "In source since 2.1.0 (unreleased): a Google Vertex AI provider live-verified on 2026-12-22 with `gemini-3.1-pro-preview`, plus batched read-only tool calls, reasoning-effort control, a leaner context budget, and prompt caching.",
    "The v2 foundation is complete: bounded sequential tools, capability approvals, transactions, context, verification, CLI automation, and evaluation infrastructure.",
    "File-tool edits capture a baseline before mutation; fingerprint-aware undo preserves later user changes as explicit conflicts.",
    "QUICK / AFFECTED / FULL checks distinguish failure, incomplete evidence, and policy blocks. Genuine failures can enter bounded repair; verified auto-commit requires passing checks.",
    "A committed 53-scenario deterministic suite exercises real runtime paths with scripted providers, including refusals, rollback, repair, and test-integrity attacks.",
    "One-shot automation emits a schema-versioned JSON result and explicit exit codes; bounded session summaries and redacted traces remain local.",
  ],
  constraints: [
    "Groq is the default provider; Google Vertex AI is live-verified, Ollama runs keyless local inference, and OpenAI, Anthropic, DeepSeek, and AgentRouter support is beta with mocked-test coverage only. Selected repository context is sent to hosted inference unless a local provider is selected; local-first does not mean offline.",
    "Native and PRoot processes do not provide kernel filesystem or network isolation. Transactions cover Sable file tools, not arbitrary subprocess side effects.",
    "Affected-test selection and integrity checks are heuristics. Scripted evaluations are acceptance fixtures, not live-model reliability benchmarks.",
  ],
  next: "Ongoing upgrades are proposed: richer code context, resumable tasks, and IDE integration. The completed v2 foundation is released on PyPI and remains available from source.",
  architecture: [
    { id: "sable-context", label: "Repository context", signal: "light", detail: "Bounded path, Python AST symbol, import, and test-neighbor selection feeds the model. Groq or Google Vertex AI supplies hosted inference; selected context leaves the host." },
    { id: "sable-policy", label: "Runtime authority", signal: "blue", detail: "The model requests an action; the runtime owns budgets, mode ceilings, exact-action capability approvals, workspace checks, and execution." },
    { id: "sable-transaction", label: "Recoverable edits", signal: "neutral", detail: "File-tool mutations snapshot their baseline and record post-state fingerprints. Undo restores matching paths and preserves later user edits as conflicts." },
    { id: "sable-verification", label: "Verification evidence", signal: "red", detail: "Required checks classify PASS, FAIL, INCOMPLETE, and BLOCKED. Only a genuine failure enters bounded repair; JSON results and local traces expose the outcome." },
  ],
  visual: "timeline",
};

// A portfolio explanation of documented contracts, not an execution or recorded run.
export const sableReceipt = {
  fixture: "coding.simple_bug",
  file: "calculator.py",
  signature: "def add(left, right):",
  before: "    return left - right",
  after: "    return left + right",
  preserved: "tests/test_calculator.py",
  checkCases: [
    { id: "pass", label: "Checks pass", status: "PASS", stamp: "VERIFIED", detail: "When required checks pass, verified auto-commit becomes eligible. A green check is evidence from those checks, not proof of global correctness." },
    { id: "missing", label: "Tool missing", status: "INCOMPLETE", stamp: "UNVERIFIED", detail: "A required tool is unavailable. Evidence is incomplete, so verified auto-commit is withheld. Missing tools do not trigger model repair." },
    { id: "blocked", label: "Policy blocks", status: "BLOCKED", stamp: "UNVERIFIED", detail: "Policy prevents a required check. The runtime reports a block and withholds verified auto-commit; model output cannot override that decision." },
  ],
  undoCases: {
    matching: { status: "RESTORE AVAILABLE", detail: "The current file matches Sable's recorded post-state. Undo can restore the pre-edit snapshot without rewriting Git history." },
    changed: { status: "LATER EDIT PRESERVED", detail: "The current fingerprint differs from Sable's post-state. Undo reports a conflict and preserves the newer user edit." },
  },
} as const;

// Expected stages of the documented fixture, not a live run or measured timing.
export const sableTimeline = [
  { id: "context", title: "Gather context", meta: "AST", detail: "Bounded repository paths, Python symbols, imports, and test neighbors supply context. Selected context is sent to hosted Groq or Google Vertex AI inference." },
  { id: "baseline", title: "Capture baseline", meta: "SNAPSHOT", detail: "Before a Sable file-tool mutation, the runtime captures the original file. This transaction boundary does not cover arbitrary subprocess effects." },
  { id: "patch", title: "Apply scoped edit", meta: "FILE TOOL", detail: "The documented calculator fixture changes subtraction to addition while preserving tests/test_calculator.py. The runtime owns workspace and capability checks." },
  { id: "checks", title: "Required checks", meta: "PASS", detail: "Required-check evidence determines the outcome; model output cannot declare a pass." },
  { id: "evidence", title: "Record evidence", meta: "JSONL", detail: "Local redacted traces and schema-versioned results expose the outcome, including incomplete or blocked evidence. Verified auto-commit is eligible only after required checks pass." },
] as const;
