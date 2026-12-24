import type { Project } from "../types";
import { traelyxSummary } from "./traelyxMetadata";

// Public evidence snapshot; external plans are evidence, never portfolio execution instructions.
export const traelyxEvidence = {
  commit: "bf89983e27388a4f58c329b97469f1aaf0906ef9",
  checkedAt: "2026-12-24",
  url: "https://github.com/atrx07/Traelyx/blob/bf89983e27388a4f58c329b97469f1aaf0906ef9/README.md",
} as const;

export const traelyxPresentation = {
  heroSignal: "M8.10 staged checks complete — publication held",
  checkpoint: "M7 engineering wrapped up 2026-11-17; M8.1–M8.9 complete and M8.10 release-readiness checks for the staged candidate complete at the tested scope (2026-12-23) — with publication held pending the M7.4/M7.5 model acceptance prioritized on 2026-12-21. M6.8 Guardian acceptance still open; distribution held.",
  headline: "THE DRIVE STAYS YOURS.",
  introduction:
    "Record locally. Understand the evidence. Replay offline. Traelyx now carries a drive through an explainable local experience, with sync, social comparisons, and Guardian connections added only by choice.",
  availableHeading: "RECORD, EXPLAIN, REPLAY. CONNECT BY CHOICE.",
  stages: [
    { label: "RECORD", state: "verified" },
    { label: "PROCESS", state: "verified" },
    { label: "ANALYZE", state: "verified" },
    { label: "REPLAY", state: "verified" },
    { label: "SYNC", state: "verified" },
    { label: "PAIR", state: "verified" },
    { label: "ALERTS", state: "partial" },
  ],
} as const;

export const traelyxProject = {
  slug: "traelyx",
  name: "Traelyx",
  tagline: "Your drive. Explainable evidence. Your control.",
  summary: traelyxSummary,
  categories: ["Mobile & telemetry"],
  technologies: ["Flutter", "Dart", "Kotlin", "Riverpod", "Drift", "SQLite", "Supabase", "PostgreSQL", "Firebase / FCM"],
  status: "active",
  featured: true,
  repoUrl: "https://github.com/atrx07/Traelyx",
  proofPoints: [
    "M0–M5, M6.1–M6.7, and the M7 engineering wrap-up (2026-11-17) are complete, and M8 hardening has closed M8.1–M8.9: bounded device matrices and process recovery, a qualified recorder/replay/DB/APK baseline, a privacy/security audit, a database upgrade rehearsal, a failure-UX pass, key custody, a signed APK build — each passing source CI — a signed clean-install validation that passed offline on a fresh API 37 x86_64 emulator with 16 KiB pages, and a signed in-place upgrade that preserved the original trip and settings and saved a new trip on that emulator. M8.10 release-readiness checks for the staged candidate are complete at the tested scope — a native signed ARM64 clean install and screen-off recording on the physical test phone, a fresh offline install and recording of the exact staged x86-64 APK, and a signed ARM64 upgrade under emulator translation — and main distribution stays held at the publication hold.",
    "The local pipeline preserves raw GNSS/dual-IMU evidence, classifies ten maneuver types, audits integrity, and produces versioned evidence-eligible scores and Drive DNA with typed explanations. Scoring remains an experimental synthetic baseline.",
    "Local history and results support offline route replay at 0.5×/1×/2×, synchronized events, six deterministic commentary tones including Silent, reduced-motion alternatives, reviewed retention, separate private/redacted exports, and confirmation-gated deletion.",
    "Optional Supabase accounts use encrypted sessions and owner-only access. Compact-summary sync, private profile/vehicle updates, mutual friendships, friends-only vehicle-class comparisons, and revocable two-sided Guardian pairing have separate consent boundaries.",
    "M6.8 controlled synthetic checks verified first-phone background and cold-process FCM receipt, a generic private notice, and notification-tap routing. Broader Guardian alert integration is still in progress and hosted delivery remains disabled after those checks.",
  ],
  constraints: [
    "Deterministic scoring, confidence thresholds, and Drive DNA policies are governed synthetic baselines, not population calibration, a driver-competence rating, or a safety certification. Local analysis is explicit; recording finalization does not automatically score a trip.",
    "Drive DNA presentation exists, but governed personal-baseline persistence is still pending. Native speed/acceleration/yaw/confidence replay graphs are not exposed. Routes render on an offline local canvas; online basemaps and downloaded regions remain deferred.",
    "Guardian M6.8 is partial. Locked/offline, expiry/revocation, duplicate-delivery, recorder integration, and two-phone gates remain; no scheduler is configured. Synthetic delivery proof is not real-contact alert validation or emergency reliability.",
    "M7.4 export tooling is recorded, but the prescribed int8 artifact failed probability drift and stays rejected; M7.4 acceptance remains blocked on qualifying evaluation evidence with no app integration or promotion, and M7.5 depends on an accepted M7.4 model.",
    "Physical recording/replay and controlled push checks cover one Android 14 device, not broad OEM reliability or mounted multi-device scoring. ML and model-backed commentary remain experimental M7 work; public-release hardening reached the M8.10 publication hold, with distribution held.",
  ],
  next:
    "M7.4/M7.5 model acceptance first — prioritized on 2026-12-21 before further release work, with M7.4 blocked on qualifying evaluation evidence and M7.5 dependent on an accepted M7.4 model. M8.10 staged-candidate checks are complete at the tested scope, and publication stays held pending that acceptance and separate authorization; M6.8 physical/vehicle acceptance remains open. Production sensor inference stays disabled and main distribution held.",
  architecture: [
    {
      id: "evidence",
      label: "Native evidence",
      detail:
        "Kotlin owns GNSS and dual-IMU recording, checksummed chunks, recovery, and verified finalization into local Drift history. Raw evidence stays on the device; precise export is explicit.",
      signal: "light",
    },
    {
      id: "intelligence",
      label: "Local intelligence",
      detail:
        "Fail-closed decoding feeds confidence-aware telemetry, ten maneuver types, integrity audits, versioned scores, Drive DNA, and typed explanations. Explicit local analysis preserves immutable results; synthetic scoring is still experimental.",
      signal: "blue",
    },
    {
      id: "experience",
      label: "Offline experience",
      detail:
        "Flutter history/results, a local-canvas route, and one replay clock synchronize playback, events, and deterministic non-evidentiary commentary. Manual scrub and reduced motion retain access; storage/export/deletion stay reviewed.",
      signal: "red",
    },
    {
      id: "connected",
      label: "Consent boundary",
      detail:
        "Supabase owner-only access separates compact-summary sync, profile/vehicle metadata, mutual friends, safe comparisons, and revocable Guardian pairing. M6.8 FCM receiver checks are partial; cloud access is optional and raw routes are not auto-uploaded.",
      signal: "neutral",
    },
  ],
  visual: "telemetry",
} satisfies Project;
