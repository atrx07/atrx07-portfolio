import { useEffect, useRef } from 'react';
import {
  ALL_UNITS,
  CHAIN_CARRY_VERBS,
  CHAIN_MERGED_JOB_IDS,
  HERO_FANOUT_DELAY_MS,
  HERO_FANOUT_ORDER,
  HERO_FANOUT_STAGGER_MAX_MS,
  HERO_FANOUT_STAGGER_MIN_MS,
  HERO_JOBS,
  HERO_SETTLE_MS,
  SECTION_ARM_PX,
  SECTION_CAP_MS,
  SECTION_LABEL,
  SECTION_ORDER,
  SECTION_UNITS,
  SECTION_WAVE_MAX,
  SWARM_SIZE,
  TERMINAL_DEMO_COMMAND,
  TERMINAL_IDLE_MS,
  WATCHDOG_UNRESOLVABLE_MS,
  WIRE_VISIBLE_FLOOR_MS,
  actorProfile,
  allocateWave,
  clampPoint,
  createWipeBudget,
  cursorColor,
  cursorSize,
  CURSOR_OUTLINE,
  firstStepThinkDurMs,
  heroQuietResumeDue,
  jobAnchor,
  nearestBalancedAssignment,
  quietResumeDue,
  stagedCursorIndices,
  stagedFadeFactor,
  STAGED_FADE_MS,
  stepsForJob,
  terminalDemoHasVisitorText,
  terminalDemoShouldSkip,
  thinkJitterMs,
  verbDurationMs,
  WIPE_BUDGET_PER_FRAME,
  type BuildJob,
  type MotionArchetype,
  type SectionId,
  type VerbStep,
} from '../lib/choreography';
import {
  BENCH_BOTTOM_MARGIN,
  benchBob,
  benchLeanForQuadrant,
  benchSlots,
  chooseBubblePlacement,
  createWanderState,
  distance,
  easeInOutExpo,
  edgeAnchorAvoiding,
  edgePointForSide,
  edgeSideFor,
  edgeSideInView,
  type EdgeSide,
  fluidJourneyDurationMs,
  holdDriftPoint,
  hopDurationMs,
  imperfectDelay,
  isRectVisible,
  isSeatedAtBench,
  journeyPathPointWithOvershoot,
  liveTravelPoint,
  mulberry32,
  nudgeOutOfRects,
  planJourney,
  regroupSlots,
  shouldCorrect,
  shouldGhostBench,
  springStep,
  thinkPoint,
  wanderOffset,
  wobblePoint,
  type JourneyPath,
  type ThinkVariation,
  type WanderState,
  type WobbleVariation,
} from '../lib/cursorMath';
import {
  MAX_CONCURRENT_FOCUS,
  ROAM_IDLE_RESUME_MS,
  ROAM_REVISIT_COOLDOWN_MS,
  ROAM_SCROLL_QUIET_MS,
  ROAM_SUBSEQUENT_QUIET_MS,
  ROAM_TARGETS,
  allocateGestureCursors,
  isGestureEligible,
  isScrollPaused,
  rankRoamTargets,
  roamCooldownMs,
  roamDwellMs,
} from '../lib/roaming';
import {
  banterFor,
  bubbleLineFor,
  bubbleReadMs,
  projectBubble,
} from '../lib/bubbles';

/** HUD progress: REAL page-wide unit counts (debate round 4, B9) —
 *  done units of ALL_UNITS.length, the section currently building,
 *  and the real cursor count (16). Never a rounded or invented
 *  denominator. */
export interface SwarmProgress {
  done: number;
  total: number;
  section: SectionId;
  agents: number;
}

type CursorMode = 'park' | 'standby' | 'think' | 'travel' | 'work';

interface CursorState {
  x: number;
  y: number;
  size: number;
  color: string;
  mode: CursorMode;
  jobId: string | null;
  /** Roaming gesture key this cursor serves (null during the build). */
  roamKey: string | null;
  slot: number;
  // Journey path (planned per trip: arc / S-curve / waypoint — never
  // the same shape twice in a row for one cursor) + trip counter that
  // seeds the shape choice, so shapes vary trip-to-trip.
  path: JourneyPath | null;
  trip: number;
  // Random-walk wander state (idle drift — no periodic shape).
  walk: WanderState;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  travelElapsed: number;
  travelDur: number;
  travelHold: number;
  pauseDone: boolean;
  holdCx: number;
  holdCy: number;
  travelLeg: number;
  legToX: number;
  legToY: number;
  /** True while gliding back to the bench after release. */
  benchReturn: boolean;
  /** Round 4b, R4b-3: staged-crew invisibility. A cursor staged at
   *  a hidden job's anchor is invisible (opacity 0) until its wire
   *  appears; on consumption it fades in over STAGED_FADE_MS
   *  (≤300ms). `wasStaged` marks an in-progress fade;
   *  `stagedFadeUntil` is the wall-clock time the fade completes
   *  (null = no fade). Both clear on release (releaseCursor), so a
   *  released cursor is always visible on its bench return. */
  wasStaged: boolean;
  stagedFadeUntil: number | null;
  // Think hover.
  thinkElapsed: number;
  thinkDur: number;
  thinkCx: number;
  thinkCy: number;
  /** Per-cursor wobble / think shapes (not just phase): identical sine
   *  loops with a phase offset read as duplicate paths. */
  wobble: WobbleVariation;
  thinkVar: ThinkVariation;
  // Actor profile (permanent motion character).
  speedMul: number;
  thinkMs: number;
  phase: number;
  corrector: boolean;
  archetype: MotionArchetype;
  curvature: number;
  overshoot: number;
  wanderAmp: number;
  twoHop: boolean;
  // Last-frame velocity (px/s), for momentum carryover into the next
  // journey: a cursor finishing a verb flows into its next trip with
  // its direction intact, so turns are curves, not corners.
  velX: number;
  velY: number;
  // Dasher trail: recent positions, newest first (dashers only).
  trail: Array<{ x: number; y: number }>;
}

interface StepRuntime {
  step: VerbStep;
  /** Jittered performance duration (verbDurationMs at step start) —
   *  the frozen duration for suspend/resume and pipeline progress. */
  durMs: number;
  started: boolean;
  elapsed: number;
  arrived: number;
  assigned: number[];
  typeIdx: number;
  typeNextAt: number;
  typeFull: string;
  /** Debate round 4, B2: per-line typing state. A type step splits
   *  its element's text into visual lines (measured once at step
   *  start) and types each line in parallel, one cursor per line —
   *  the ~11.8s single-cursor pole dies. Each line keeps its own
   *  typed count + next-char clock; the lines render as block spans
   *  during the step (same font/line-height, so the layout is
   *  identical) and the single text node is restored at step end
   *  (finishStep / restoreTypeText), so the post-build DOM is
   *  identical to a no-swarm render. Null for non-type steps. */
  typeLines: Array<{ text: string; typed: number; nextAt: number }> | null;
  /** Draw/marquee verb: spring-lagged growing corner. Also the
   *  stored progress fraction's geometry for suspend-during-draw
   *  resume (debate round 4, B10): onResume re-places the wire at
   *  exactly this size instead of drawing invisibly. */
  drawX: number;
  drawY: number;
  /** Drag verb: spring-lagged ghost position. */
  ghostX: number;
  ghostY: number;
  /** Drag verb phase: 'to-chip' (travel system) then 'dragging'. */
  dragPhase: 'to-chip' | 'dragging';
  /** Terminal demo verb: chars of TERMINAL_DEMO_COMMAND typed so
   *  far, and the next-char clock. */
  termIdx: number;
  termNextAt: number;
}

interface JobRuntime {
  job: BuildJob;
  steps: VerbStep[];
  stepIndex: number;
  step: StepRuntime | null;
  done: boolean;
  started: boolean;
  revealed: boolean;
  el: Element | null;
  rect: DOMRect | null;
  /** Settle beat: timestamp until which the job's cursors linger at
   *  the finished element before dispersing (null = not settling). */
  settleUntil: number | null;
  /** Frozen settle remainder while paused/suspended (null = running).
   *  Exactly one of settleUntil / settleRemaining is ever set. */
  settleRemaining: number | null;
  /** Cursors held through the settle beat. */
  settleCursors: number[];
  /** Pipeline pre-assignment (debate round 1, item 7): cursors already
   *  travelling to the NEXT step while the current performance runs.
   *  Null when no next step is pre-staged. */
  nextAssigned: number[] | null;
  /** Debate round 3, R3: the title's concurrent wipe finished during
   *  its draw step, so the fill step must not reset the clip. */
  r3Done: boolean;
  /** Wire pool slot for section units (hero jobs use their fixed
   *  HERO_JOBS index; section units allocate from the pool at step
   *  start and free it at job end). Null = no wire allocated. */
  wireSlot: number | null;
  /** Timestamp the unit's wire was (re-)placed, for the 300ms wire
   *  visibility floor (debate round 4): a reveal may not fire until
   *  the wire has been visible at least this long. Null = no wire. */
  wirePlacedAt: number | null;
  /** En-route C1 guard (debate round 4, B7): true while the unit is
   *  revealed provisionally — wire drawn, ≥1 cursor en route, but no
   *  cursor has ARRIVED yet. A dissolve before arrival un-reveals
   *  and re-queues the unit; arrival clears the flag and the reveal
   *  becomes real. */
  provisional: boolean;
}

interface RoamGesture {
  key: string;
  defId: string;
  el: Element;
  assigned: number[];
  arrived: number;
  dwellElapsed: number;
  dwellDur: number;
  ringIndex: number;
  /** Bubble shown for this gesture yet (shown once, at dwell start). */
  bubbleShown: boolean;
  /** Visit count for bubble line rotation. */
  visitCount: number;
  /** Dwell edge point, captured at arrival: OUTSIDE the target rect,
   *  so the dwelling cursor never sits on the content it points at.
   *  edgeSide remembers which side, so the point can track the live
   *  rect across scroll/resize instead of going stale. */
  edgeX: number;
  edgeY: number;
  edgeSet: boolean;
  edgeSide: EdgeSide | null;
  /** Last throttled bubble re-validation (debate round 1, item 11):
   *  placement is re-checked during dwell, never frozen wrong. */
  lastBubbleCheckAt: number;
  /** Nearby interactive rects captured once at launch (debate
   *  round 2, B4): the dwell anchor + bubble avoid set. Captured
   *  once, not per frame — a per-frame DOM scan would break the
   *  no-new-per-frame-work constraint, and neighbors are
   *  effectively static during a gesture's life (scroll dissolves
   *  it outright). */
  neighborRects: DOMRect[];
  /** Ring-only gesture (debate round 2, B5): no bubble, ever.
   *  The curtain-call first gesture rings a hero element, which
   *  has no narration line, and item 10 bans process talk. */
  silent: boolean;
}

/** The swarm overlay: 16 big vivid cursor arrows in persistent colors,
 *  one rAF loop, direct transform writes, no React state per frame.
 *
 *  Two acts, one cursor crew:
 *  - BUILD (hero only): Figma-style verb performances on overlay
 *    wireframes. The real Hero component is never edited: v4's App hides
 *    each hero element with CSS (visibility — layout preserved) until
 *    this layer fires onJobReveal, and every reveal sets its initial
 *    clip/empty-text synchronously BEFORE the callback, so no
 *    full-content frame can flash.
 *  - ROAM (after the hero completes): the cursors tour the finished
 *    page, gliding to focus-worthy elements in/near the viewport and
 *    performing soft highlight-ring + underline-sweep gestures, max two
 *    at once, yielding to user interaction and resuming after idle.
 *
 *  Character model (approved standard, color part superseded by the
 *  user's vivid authorization): one vivid color and
 *  one motion archetype per cursor for the whole session; momentum
 *  carryover at every handoff; think dwells and holds are creeping
 *  drifts, never frozen cursors; the draw/marquee corner trails its
 *  cursor with a spring lag. */
export default function SwarmLayer({
  paused,
  onJobReveal,
  onProgress,
  onBuildComplete,
  onSuspendChange,
  onSectionArmed,
  onSectionDone,
  onAllBuilt,
  onJobUnreveal,
}: {
  paused: boolean;
  onJobReveal: (jobId: string) => void;
  onProgress: (progress: SwarmProgress) => void;
  onBuildComplete: () => void;
  onSuspendChange?: (suspended: boolean) => void;
  /** A section armed (gated): App adds `.building` to its scope. */
  onSectionArmed?: (section: SectionId) => void;
  /** A section completed: App drops `.building` from its scope. */
  onSectionDone?: (section: SectionId) => void;
  /** Every unit on the page is done (or Skip fired): the pill shows Replay. */
  onAllBuilt?: () => void;
  /** En-route guard (B7): a provisional reveal dissolved before
   *  arrival un-reveals the unit — App drops its revealed class. */
  onJobUnreveal?: (jobId: string) => void;
}) {
  const cursorRefs = useRef<Array<HTMLDivElement | null>>([]);
  const benchLineRef = useRef<HTMLDivElement | null>(null);
  const trailRefs = useRef<Array<Array<HTMLSpanElement | null>>>([]);
  const bubbleRefs = useRef<Array<HTMLDivElement | null>>([]);
  const wireRefs = useRef<Array<HTMLDivElement | null>>([]);
  /** Section wire pool (debate round 4): hero jobs keep their fixed
   *  HERO_JOBS-indexed wires; section units allocate from these 10
   *  slots (max ~5 concurrent section units + pre-staged wires). */
  const sectionWireRefs = useRef<Array<HTMLDivElement | null>>([]);
  const marqueeRef = useRef<HTMLDivElement | null>(null);
  const paletteRef = useRef<HTMLDivElement | null>(null);
  const chipRef = useRef<HTMLDivElement | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const guideHRef = useRef<HTMLDivElement | null>(null);
  const guideVRef = useRef<HTMLDivElement | null>(null);
  const ringRefs = useRef<Array<HTMLDivElement | null>>([]);
  const propsRef = useRef({ paused, onJobReveal, onProgress, onBuildComplete, onSuspendChange, onSectionArmed, onSectionDone, onAllBuilt, onJobUnreveal });
  propsRef.current = { paused, onJobReveal, onProgress, onBuildComplete, onSuspendChange, onSectionArmed, onSectionDone, onAllBuilt, onJobUnreveal };

  useEffect(() => {
    let jobs: JobRuntime[] = [];
    let cursors: CursorState[] = [];
    let mode: 'build' | 'roam' = 'build';
    let buildCompleteFired = false;
    let lastReported = '';
    let gestures: RoamGesture[] = [];
    const visitedAt = new Map<string, number>();
    const visitCounts = new Map<string, number>();
    let yieldUntil = 0;
    // Last scroll activity (ms): scrolling dissolves gestures and
    // gates new picks until the quiet window passes. Debate round 1,
    // item 14: NO stationary exception anymore — scrolling dissolves
    // gestures on every surface, and the scroll-burst baseline code
    // is deleted with it.
    let lastWheelAt = 0;
    let prevScrolling = false;
    // One gesture per scroll pause (debate round 1, item 9): the token
    // is spent by a launch and refills on the next scroll→quiet
    // transition, or 600ms after a gesture ends naturally. A pause
    // spent by a yielded gesture gets no replacement: yieldSpentPause
    // blocks refills until the next scroll→quiet transition.
    // Debate round 3, R10: the first gesture of a stationary stretch
    // fires promptly after the quiet threshold; SUBSEQUENT gestures
    // in the same stretch need ≥6s of true quiet (no ring, no
    // bubble) since the previous gesture cleared. stationaryFirstPick
    // marks the stretch's first pick; it is spent by any launch.
    let pauseToken = true;
    let pauseFresh = false;
    let stationaryFirstPick = true;
    let yieldSpentPause = false;
    let lastGestureEndAt = 0;
    let prevGestureCount = 0;
    const pauseFailedKeys = new Set<string>();
    // Bench lean (item 14): one-shot offset toward the active
    // gesture's quadrant, eased in/out; returns to slot on end.
    let benchLeanTarget = { x: 0, y: 0 };
    let benchLeanCurrent = { x: 0, y: 0 };
    // Bench ghost-dim (item 1): interpolated factor (1 = full, 0.25 =
    // ghost) and scale (1 → 0.85), crossfading over ~300ms. The rest
    // check runs throttled, never per frame.
    let ghostOn = false;
    let ghostFactor = 1;
    let ghostScale = 1;
    let lastRestCheckAt = 0;
    // Roam dim between gestures (item 9): parked opacity multiplier,
    // snapped to 1 synchronously at gesture launch.
    let roamDimFactor = 1;
    // Curtain call (item 8): wave window after 9/9. Seated-at-call
    // cursors hop; the first tour gesture launches from the
    // formation, and later allocations wait for re-seating.
    let curtainCallStart = 0;
    let curtainCallUntil = 0;
    let curtainFirstDone = false;
    const curtainSeated = new Set<number>();
    // Scroll-suspend (item 6) + programmatic scroll (item 5).
    let buildSuspended = false;
    let programmaticScroll = false;
    let programmaticTimer: ReturnType<typeof setTimeout> | undefined;
    // Watchdog (item 13 + debate round 4, B10): per-unit
    // unresolvable tracking + per-section caps (budget + 50%).
    // There is NO global wall-clock cap anymore — round-3b's 60s cap
    // is superseded; a cap-fire force-completes THAT section only.
    const unresolvableSince = new Map<string, number>();
    /** Units already warned as unresolvable while untriggered (once
     *  each — the per-unit watchdog must never force-complete a unit
     *  in a section that has not triggered, or content reveals before
     *  its crew arrives; see the experiments-row-5/6 + capability-
     *  heading phantom-selector hole, builder round 4). */
    const warnedUnresolvable = new Set<string>();
    const watchdogQueue: JobRuntime[] = [];
    const watchdogInFlight = new Map<number, JobRuntime>();
    /** Section build state (debate round 4, B3): untriggered →
     *  armed (gated, hidden) → building → done. Suspended sections
     *  freeze and resume on scroll-back; skipped sections never
     *  build. Hero is not in this map (it builds at load). */
    type SectionState = 'untriggered' | 'armed' | 'building' | 'suspended' | 'done' | 'skipped';
    const sectionState = new Map<SectionId, SectionState>();
    /** Per-section cap clocks (B10): accumulated ACTIVE ms while the
     *  section builds (pauses while suspended). */
    const sectionCapElapsed = new Map<SectionId, number>();
    /** The section currently building (null = none, tour runs). */
    let activeSection: SectionId | null = null;
    /** HUD section label: the last section that built (hero at load),
     *  so the HUD never flickers to a stale label between sections. */
    let hudSection: SectionId = 'hero';
    /** Hero fan-out (B1): false until the title completes (or the
     *  2500ms timer fires); then the other 8 jobs launch staggered. */
    let heroFanoutOpen = false;
    let heroFanoutOpenedAt = 0;
    let heroTitleStartedAt = 0;
    /** Regroup cloud (B6): after a section completes, idle cursors
     *  gather mid-screen until this timestamp, then disperse. */
    let regroupUntil = 0;
    /** Footer bench lift (B11-adjacent): px the bench rises while the
     *  footer builds, so it never covers footer work. */
    let benchLiftPx = 0;
    /** Pre-staged wires (B8, L6(a)): unit ids whose wires are staged
     *  for the NEXT section during a quiet pause; dissolved on
     *  scroll resume. */
    const prestagedWires = new Set<string>();
    /** Roam candidate cache (B10 perf): the full-document scan runs
     *  on scroll-settle or at most once per 500ms, never per frame. */
    let lastCandidateScanAt = 0;
    let cachedCandidates: Array<{
      key: string;
      defId: string;
      el: Element;
      rect: DOMRect;
      inView: boolean;
    }> = [];
    /** Last user scroll activity (B3 trigger gate): a section
     *  triggers only after ≥600ms of true quiet. */
    let lastScrollAt = 0;
    /** Last scrollY seen by the frame loop. The quiet gate must not
     *  depend on the 'scroll' event alone: with an instant programmatic
     *  jump (scrollTo) the event can lag the frame loop by a frame,
     *  and the trigger would fire on a STALE quiet timestamp — a
     *  section would start building ~600ms before its arrival-pause
     *  (probed: experiments/capability revealed 1–2 units within
     *  300ms of arrival). Reading scrollY directly in the loop closes
     *  the race: a position change IS scroll activity. */
    let lastSeenScrollY = window.scrollY;
    /** Terminal idle tracking (B10): last visitor input/focus on the
     *  real terminal input (swarm-typed events excluded via flag). */
    let terminalLastUserAt = 0;
    let terminalSwarmTyping = false;
    /** Round 4b, R4b-2: when the terminal window revealed — the
     *  continuous idle check's anchor (a visitor interaction at or
     *  after this time skips the demo). 0 = not yet revealed. */
    let terminalWindowRevealedAt = 0;
    /** Round 4b, R4b-4: per-frame wipe budget (max 4 progressive
     *  clipPath writes per frame); reset at the top of frame(). */
    const wipeBudget = createWipeBudget(WIPE_BUDGET_PER_FRAME);
    /** All-built fired (pill Replay): once, when every unit is done
     *  or Skip fired. */
    let allBuiltFired = false;
    // True-freeze clock machinery (items 6 + 13): settle + bubble-hide
    // + yield + type clocks freeze on HUD pause / suspend and restore
    // on resume. freezeDepth nests pause-inside-suspend without
    // double-shifting wall-clock timers.
    let freezeDepth = 0;
    let freezeStartedAt = 0;
    let yieldRemaining: number | null = null;
    let prevPaused = false;
    const frozenBubbleRemaining = new Map<number, number>();
    // Pending bubble fade-out timers: hideBubble fades through the
    // CSS transition, then hides; a re-show clears the pending hide
    // so it can never clobber a new bubble. endsAt drives the freeze.
    const bubbleHideTimers: Array<{ id: ReturnType<typeof setTimeout>; endsAt: number } | undefined> = [];

    const setSuspended = (v: boolean) => {
      if (buildSuspended === v) return;
      buildSuspended = v;
      propsRef.current.onSuspendChange?.(v);
    };

    const buildState = () => {
      // Debate round 4: the engine iterates ALL units (hero + every
      // section), in page order. Hero jobs keep their existing
      // semantics; section units are driven by the section loop.
      jobs = ALL_UNITS.map((job) => ({
        job,
        steps: stepsForJob(job),
        stepIndex: 0,
        step: null,
        done: false,
        started: false,
        revealed: false,
        el: null,
        rect: null,
        settleUntil: null,
        settleRemaining: null,
        settleCursors: [],
        nextAssigned: null,
        r3Done: false,
        wireSlot: null,
        wirePlacedAt: null,
        provisional: false,
      }));
      // Spawn ON the bench: the video opens with the team lined up
      // along the bottom edge, then they fly out to build.
      const benchAtLoad = benchSlots(
        window.innerWidth,
        window.innerHeight,
        Array.from({ length: SWARM_SIZE }, (_, j) => cursorSize(j)),
      );
      cursors = Array.from({ length: SWARM_SIZE }, (_, i) => {
        const profile = actorProfile(i);
        const size = cursorSize(i);
        const park = benchAtLoad[i];
        return {
          x: park.x,
          y: park.y,
          size,
          color: cursorColor(i),
          mode: 'park',
          jobId: null,
          roamKey: null,
          slot: 0,
          path: null,
          trip: 0,
          walk: createWanderState(i * 97 + 13),
          fromX: park.x,
          fromY: park.y,
          toX: park.x,
          toY: park.y,
          travelElapsed: 0,
          travelDur: 1000,
          travelHold: 0,
          pauseDone: false,
          holdCx: park.x,
          holdCy: park.y,
          travelLeg: 0,
          legToX: park.x,
          legToY: park.y,
          benchReturn: false,
          wasStaged: false,
          stagedFadeUntil: null,
          thinkElapsed: 0,
          thinkDur: 0,
          thinkCx: park.x,
          thinkCy: park.y,
          wobble: profile.wobble,
          thinkVar: profile.think,
          speedMul: profile.speedMul,
          thinkMs: profile.thinkMs,
          phase: profile.phase,
          corrector: profile.corrector,
          archetype: profile.archetype,
          curvature: profile.curvature,
          overshoot: profile.overshoot,
          wanderAmp: profile.wanderAmp,
          twoHop: profile.twoHop,
          velX: 0,
          velY: 0,
          trail: [],
        };
      });
      mode = 'build';
      buildCompleteFired = false;
      gestures = [];
      visitedAt.clear();
      visitCounts.clear();
      yieldUntil = 0;
      prevScrolling = false;
      pauseToken = true;
      pauseFresh = false;
      stationaryFirstPick = true;
      yieldSpentPause = false;
      lastGestureEndAt = 0;
      prevGestureCount = 0;
      pauseFailedKeys.clear();
      benchLeanTarget = { x: 0, y: 0 };
      benchLeanCurrent = { x: 0, y: 0 };
      ghostOn = false;
      ghostFactor = 1;
      ghostScale = 1;
      roamDimFactor = 1;
      curtainCallStart = 0;
      curtainCallUntil = 0;
      curtainFirstDone = false;
      curtainSeated.clear();
      buildSuspended = false;
      programmaticScroll = false;
      if (programmaticTimer) {
        clearTimeout(programmaticTimer);
        programmaticTimer = undefined;
      }
      for (const s of SECTION_ORDER) {
        if (s === 'hero') continue;
        sectionState.set(s, 'untriggered');
        sectionCapElapsed.set(s, 0);
      }
      activeSection = null;
      heroFanoutOpen = false;
      heroFanoutOpenedAt = 0;
      heroTitleStartedAt = 0;
      regroupUntil = 0;
      benchLiftPx = 0;
      prestagedWires.clear();
      lastCandidateScanAt = 0;
      cachedCandidates = [];
      lastScrollAt = 0;
      allBuiltFired = false;
      unresolvableSince.clear();
      warnedUnresolvable.clear();
      watchdogQueue.length = 0;
      watchdogInFlight.clear();
      freezeDepth = 0;
      yieldRemaining = null;
      frozenBubbleRemaining.clear();
      hideAllChrome();
    };

    const report = () => {
      const done = jobs.filter((j) => j.done).length;
      const key = `${done}|${mode}|${hudSection}`;
      if (key === lastReported) return;
      lastReported = key;
      propsRef.current.onProgress({
        done,
        total: ALL_UNITS.length,
        section: hudSection,
        agents: SWARM_SIZE,
      });
    };

    // ---- Overlay chrome helpers (all imperative, pointer-events: none).

    /** Nearby interactive rects (debate round 2, B4): every visible
     *  interactive element close enough that a dwell bubble (up to
     *  230px wide, launched from the target's edge) or a dwell
     *  anchor could land on it. The target itself, its children,
     *  and its containers are NOT neighbors; swarm/HUD/pill chrome
     *  is excluded; hidden hero elements (visibility-gated) are
     *  excluded. Called once per gesture launch, never per frame. */
    const nearbyInteractiveRects = (target: DOMRect): DOMRect[] => {
      const pad = 260;
      const out: DOMRect[] = [];
      const els = document.querySelectorAll(
        'a, button, [role="button"], input, select, textarea, summary',
      );
      for (const el of Array.from(els)) {
        const htmlEl = el as HTMLElement;
        if (htmlEl.closest('.swarm-layer, .swarm-hud, .swarm-skip-pill')) continue;
        const r = htmlEl.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const style = getComputedStyle(htmlEl);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const insideTarget =
          r.left >= target.left &&
          r.top >= target.top &&
          r.right <= target.right &&
          r.bottom <= target.bottom;
        const containsTarget =
          r.left <= target.left &&
          r.top <= target.top &&
          r.right >= target.right &&
          r.bottom >= target.bottom;
        if (insideTarget || containsTarget) continue;
        if (
          r.right < target.left - pad ||
          r.left > target.right + pad ||
          r.bottom < target.top - pad ||
          r.top > target.bottom + pad
        ) {
          continue;
        }
        out.push(r);
      }
      return out;
    };

    /** Placement styles for a bubble beside cursor `ci`, relative to
     *  the cursor element (the bubble is a child of the cursor div).
     *  Shared by showBubble (fade-in) and the dwell re-validation
     *  (item 11: placement re-checked, never frozen wrong — the
     *  re-check updates class + offsets WITHOUT touching opacity,
     *  so a corrected bubble never flickers). */
    const bubbleStyleFor = (
      ci: number,
      avoidRect?: DOMRect | null,
      extraAvoid?: DOMRect[],
    ): { side: string; left: string; top: string } => {
      const b = bubbleRefs.current[ci];
      const c = cursors[ci];
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = (b?.offsetWidth || 230);
      const h = (b?.offsetHeight || 32);
      const placement = chooseBubblePlacement(
        { x: c.x, y: c.y },
        w,
        h,
        vw,
        vh,
        avoidRect ?? null,
        extraAvoid ?? [],
      );
      const side = placement.side;
      if (placement.kind === 'target' && avoidRect) {
        const centerX = avoidRect.left + avoidRect.width / 2;
        const top = avoidRect.top;
        const bottom = avoidRect.bottom ?? avoidRect.top + avoidRect.height;
        return {
          side,
          left: `${centerX - w / 2 - c.x}px`,
          top: side === 'above' ? `${top - h - 14 - c.y}px` : `${bottom + 14 - c.y}px`,
        };
      }
      if (side === 'right') return { side, left: '32px', top: '-14px' };
      if (side === 'left') return { side, left: `${-(w + 32)}px`, top: '-14px' };
      if (side === 'above') return { side, left: `${-w / 2}px`, top: `${-(h + 14)}px` };
      return { side, left: `${-w / 2}px`, top: '34px' };
    };

    const applyBubbleStyle = (ci: number, style: { side: string; left: string; top: string }) => {
      const b = bubbleRefs.current[ci];
      if (!b) return;
      b.classList.remove('bubble-left', 'bubble-above', 'bubble-below');
      if (style.side === 'left') b.classList.add('bubble-left');
      else if (style.side === 'above') b.classList.add('bubble-above');
      else if (style.side === 'below') b.classList.add('bubble-below');
      b.style.left = style.left;
      b.style.top = style.top;
    };

    /** Show a chat bubble beside cursor `ci`. The side is picked by
     *  chooseBubbleSide: it must stay in the viewport AND must not
     *  cover the pointed-at element's rect (a bubble over the content
     *  it describes would defeat the pointing). Width/height are
     *  measured after the text is set, before the fade-in. */
    const showBubble = (ci: number, text: string, avoidRect?: DOMRect | null, extraAvoid?: DOMRect[]) => {
      const b = bubbleRefs.current[ci];
      if (!b) return;
      // A pending fade-out must never clobber a fresh bubble.
      if (bubbleHideTimers[ci]) {
        clearTimeout(bubbleHideTimers[ci].id);
        bubbleHideTimers[ci] = undefined;
      }
      frozenBubbleRemaining.delete(ci);
      b.textContent = text;
      b.style.display = 'block';
      b.style.opacity = '0';
      b.style.left = '';
      b.style.top = '';
      applyBubbleStyle(ci, bubbleStyleFor(ci, avoidRect, extraAvoid));
      requestAnimationFrame(() => {
        b.style.opacity = '1';
        b.style.transform = 'translateY(0) scale(1)';
      });
    };

    const hideBubble = (ci: number) => {
      const b = bubbleRefs.current[ci];
      if (!b) return;
      if (bubbleHideTimers[ci]) {
        clearTimeout(bubbleHideTimers[ci].id);
        bubbleHideTimers[ci] = undefined;
      }
      frozenBubbleRemaining.delete(ci);
      // Fade through the 200ms CSS transition, then hide: setting
      // display:none in the same frame kills the transition, which is
      // why bubbles used to pop out of existence mid-read.
      b.style.opacity = '0';
      b.style.transform = 'translateY(2px) scale(0.92)';
      const startedAt = performance.now();
      const id = setTimeout(() => {
        b.style.display = 'none';
        bubbleHideTimers[ci] = undefined;
      }, 220);
      bubbleHideTimers[ci] = { id, endsAt: startedAt + 220 };
    };

    const hideAllChrome = () => {
      wireRefs.current.forEach((w) => {
        if (w) w.style.display = 'none';
      });
      // Section wire pool + pre-staged wires dissolve with the rest.
      sectionWireRefs.current.forEach((w) => {
        if (w) w.style.display = 'none';
      });
      prestagedWires.clear();
      bubbleRefs.current.forEach((b, i) => {
        if (b) hideBubble(i);
      });
      if (marqueeRef.current) {
        marqueeRef.current.style.display = 'none';
        marqueeRef.current.style.opacity = '1';
      }
      if (paletteRef.current) {
        paletteRef.current.style.display = 'none';
        paletteRef.current.style.opacity = '0';
      }
      if (ghostRef.current) ghostRef.current.style.display = 'none';
      if (guideHRef.current) guideHRef.current.style.display = 'none';
      if (guideVRef.current) guideVRef.current.style.display = 'none';
      ringRefs.current.forEach((r) => {
        if (r) r.style.display = 'none';
      });
    };

    /** True-freeze clock machinery (debate round 1, items 6 + 13).
     *  HUD pause and scroll-suspend must freeze settle beats,
     *  bubble-hide timers, yield timers, and type clocks — never let
     *  wall-clock timers expire behind a frozen frame loop.
     *  freezeDepth nests pause-inside-suspend: only the outermost
     *  freeze records the start, only the innermost restore shifts
     *  wall-clock timers, so overlapping freezes never double-shift. */
    const freezeClocks = (now: number) => {
      if (freezeDepth === 0) freezeStartedAt = now;
      freezeDepth += 1;
      if (freezeDepth > 1) return;
      for (const jr of jobs) {
        if (jr.settleUntil != null) {
          jr.settleRemaining = Math.max(0, jr.settleUntil - now);
          jr.settleUntil = null;
        }
      }
      bubbleHideTimers.forEach((t, i) => {
        if (!t) return;
        clearTimeout(t.id);
        frozenBubbleRemaining.set(i, Math.max(0, t.endsAt - now));
        bubbleHideTimers[i] = undefined;
      });
      if (yieldUntil > now) {
        yieldRemaining = yieldUntil - now;
        yieldUntil = 0;
      }
    };

    const restoreClocks = (now: number) => {
      if (freezeDepth <= 0) return;
      freezeDepth -= 1;
      if (freezeDepth > 0) return;
      const frozenMs = Math.max(0, now - freezeStartedAt);
      for (const jr of jobs) {
        if (jr.settleRemaining != null) {
          jr.settleUntil = now + jr.settleRemaining;
          jr.settleRemaining = null;
        }
        // Type clocks are wall-clock: shift past the frozen window
        // so a resumed type step never bursts catch-up characters.
        // Per-line clocks shift with the single clock.
        if (jr.step) {
          jr.step.typeNextAt += frozenMs;
          jr.step.termNextAt += frozenMs;
          if (jr.step.typeLines) {
            for (const line of jr.step.typeLines) line.nextAt += frozenMs;
          }
        }
      }
      frozenBubbleRemaining.forEach((remaining, i) => {
        const b = bubbleRefs.current[i];
        if (!b) return;
        const id = setTimeout(() => {
          b.style.display = 'none';
          bubbleHideTimers[i] = undefined;
        }, remaining);
        bubbleHideTimers[i] = { id, endsAt: now + remaining };
      });
      frozenBubbleRemaining.clear();
      if (yieldRemaining != null) {
        yieldUntil = now + yieldRemaining;
        yieldRemaining = null;
      }
    };

    /** Wire div for a unit: hero jobs use their fixed HERO_JOBS
     *  index; section units use their allocated pool slot (null =
     *  unallocated, which must never happen for an active unit). */
    const wireFor = (jobId: string): HTMLDivElement | null => {
      const idx = HERO_JOBS.findIndex((j) => j.id === jobId);
      if (idx >= 0) return wireRefs.current[idx] ?? null;
      const jr = jobs.find((j) => j.job.id === jobId);
      if (!jr || jr.wireSlot == null) return null;
      return sectionWireRefs.current[jr.wireSlot] ?? null;
    };

    /** Allocate a pool wire slot for a section unit (no-op for hero
     *  jobs and already-allocated units). Returns the slot or null
     *  when the pool is exhausted (the unit then builds without a
     *  wire — never a crash, and the pool is sized for the max
     *  concurrent wave + pre-staging). */
    const allocWireSlot = (jr: JobRuntime): number | null => {
      if (jr.job.section === 'hero') return null;
      if (jr.wireSlot != null) return jr.wireSlot;
      const used = new Set(jobs.map((j) => j.wireSlot).filter((s) => s != null));
      for (let i = 0; i < sectionWireRefs.current.length; i += 1) {
        if (!used.has(i)) {
          jr.wireSlot = i;
          return i;
        }
      }
      return null;
    };

    const freeWireSlot = (jr: JobRuntime) => {
      if (jr.wireSlot == null) return;
      const w = sectionWireRefs.current[jr.wireSlot];
      if (w) w.style.display = 'none';
      jr.wireSlot = null;
    };

    const placeWire = (jobId: string, rect: DOMRect) => {
      const w = wireFor(jobId);
      if (!w) return;
      w.style.display = 'block';
      w.style.left = `${rect.left}px`;
      w.style.top = `${rect.top}px`;
      w.style.width = `${rect.width}px`;
      w.style.height = `${rect.height}px`;
      const jr = jobs.find((j) => j.job.id === jobId);
      if (jr) jr.wirePlacedAt = performance.now();
    };

    const showGuides = (rect: DOMRect) => {
      const h = guideHRef.current;
      const v = guideVRef.current;
      if (h) {
        h.style.display = 'block';
        h.style.left = `${rect.left - 40}px`;
        h.style.top = `${rect.top + rect.height / 2}px`;
        h.style.width = `${rect.width + 80}px`;
      }
      if (v) {
        v.style.display = 'block';
        v.style.left = `${rect.left + rect.width / 2}px`;
        v.style.top = `${rect.top - 40}px`;
        v.style.height = `${rect.height + 80}px`;
      }
    };

    const hideGuides = () => {
      if (guideHRef.current) guideHRef.current.style.display = 'none';
      if (guideVRef.current) guideVRef.current.style.display = 'none';
    };

    const releaseCursor = (ci: number) => {
      const c = cursors[ci];
      c.jobId = null;
      c.roamKey = null;
      c.mode = 'park';
      // Round 4b, R4b-3: a released cursor is always visible again —
      // clear any staged fade so a mid-fade release glides back to
      // the bench visibly instead of travelling invisible.
      c.wasStaged = false;
      c.stagedFadeUntil = null;
      hideBubble(ci);
    };

    const releaseStepCursors = (jr: JobRuntime) => {
      if (!jr.step) return;
      for (const ci of jr.step.assigned) releaseCursor(ci);
    };

    /** Release pipeline pre-assigned cursors (item 7): they are not
     *  step cursors yet, so the normal release paths miss them. */
    const releaseNextAssigned = (jr: JobRuntime) => {
      if (!jr.nextAssigned) return;
      for (const ci of jr.nextAssigned) releaseCursor(ci);
      jr.nextAssigned = null;
    };

    /** Release a watchdog arrival cursor for a job, re-queueing the
     *  job if it was already in flight (cap-dispatched) when suspend
     *  hit. A job that was never in flight must NOT be queued: the
     *  old unconditional requeue turned every suspend into a
     *  delayed reveal-all (probe: 2→9 reveals ~1.9s after suspend,
     *  via the ungated watchdog drive block). */
    const releaseWatchdogFor = (jr: JobRuntime, requeue: boolean) => {
      let wasInFlight = false;
      for (const [ci, queued] of Array.from(watchdogInFlight.entries())) {
        if (queued !== jr) continue;
        watchdogInFlight.delete(ci);
        releaseCursor(ci);
        wasInFlight = true;
      }
      if (requeue && wasInFlight && !jr.done && !watchdogQueue.includes(jr)) {
        watchdogQueue.push(jr);
      }
    };

    /** Section completion (debate round 4, B3/B6): when a section's
     *  last unit finishes, the section is done, the bench regroups
     *  mid-screen briefly, and the HUD moves on. When EVERY unit on
     *  the page is done, the pill flips to Replay. */
    const checkSectionDone = (section: SectionId) => {
      if (section === 'hero') return;
      const units = jobs.filter((j) => j.job.section === section);
      if (units.length === 0 || !units.every((j) => j.done)) return;
      if (sectionState.get(section) === 'done') return;
      sectionState.set(section, 'done');
      if (activeSection === section) activeSection = null;
      regroupUntil = performance.now() + 800;
      propsRef.current.onSectionDone?.(section);
      checkAllBuilt();
    };

    const checkAllBuilt = () => {
      if (allBuiltFired) return;
      if (!jobs.every((j) => j.done)) return;
      allBuiltFired = true;
      propsRef.current.onAllBuilt?.();
      report();
    };

    const markDone = (jr: JobRuntime) => {
      if (jr.done) return;
      jr.done = true;
      jr.step = null;
      freeWireSlot(jr);
      report();
      if (jr.job.section === 'hero') {
        if (jobs.filter((j) => j.job.section === 'hero').every((j) => j.done) && !buildCompleteFired) {
          buildCompleteFired = true;
          mode = 'roam';
          hideAllChrome();
          // Curtain call (item 8): the bench wave starts now, inside
          // the existing settle gap — the first tour gesture launches
          // from the formation, later allocations wait for re-seating.
          curtainCallStart = performance.now();
          curtainCallUntil = curtainCallStart + 1800;
          curtainFirstDone = false;
          curtainSeated.clear();
          cursors.forEach((c, i) => {
            if (c.mode === 'park') curtainSeated.add(i);
          });
          setSuspended(false);
          report();
          propsRef.current.onBuildComplete();
        }
      } else {
        checkSectionDone(jr.job.section);
      }
    };

    /** Reveal an element + clean its performance state. The reveal
     *  callback fires AFTER the caller has set the initial clip /
     *  empty text synchronously, so App's class flip can never paint
     *  a full-content frame. En-route C1 (debate round 4, B7): a
     *  reveal that fires while its step's performance has NOT
     *  started (cursors still travelling) is PROVISIONAL — it
     *  becomes real only when a cursor arrives (the step advance
     *  clears the flag on sr.started). A dissolve before arrival
     *  un-reveals and re-queues the unit. */
    const revealJob = (jr: JobRuntime) => {
      if (jr.revealed) return;
      jr.revealed = true;
      // Round 4b, R4b-2: anchor the continuous idle check — the
      // terminal demo skips on any visitor interaction at or after
      // the window reveal.
      if (jr.job.id === 'terminal-window') terminalWindowRevealedAt = performance.now();
      jr.provisional = jr.step != null && !jr.step.started;
      propsRef.current.onJobReveal(jr.job.id);
    };

    const cleanupJobElement = (jr: JobRuntime) => {
      const el = jr.el as HTMLElement | null;
      if (!el) return;
      el.style.clipPath = '';
      el.style.transform = '';
      el.style.minHeight = '';
      const label = el.querySelector('.mask-action__content') as HTMLElement | null;
      if (label) {
        label.style.opacity = '';
        label.style.transform = '';
      }
      const w = wireFor(jr.job.id);
      if (w) w.style.display = 'none';
      freeWireSlot(jr);
    };

    /** Debate round 1, item 12: a type job cut short (Skip, watchdog,
     *  force-complete) must keep its full text — including trailing
     *  punctuation. Without this, a mid-type skip left the support
     *  line truncated at whatever slice was showing. Call BEFORE
     *  the step is nulled. */
    const restoreTypeText = (jr: JobRuntime) => {
      if (!jr.step || jr.job.kind !== 'type' || !jr.el) return;
      const el = jr.el as HTMLElement;
      el.textContent = jr.step.typeFull;
      el.style.minHeight = '';
    };

    const forceComplete = (jr: JobRuntime) => {
      if (jr.done) return;
      restoreTypeText(jr);
      releaseStepCursors(jr);
      releaseNextAssigned(jr);
      releaseWatchdogFor(jr, false);
      for (const ci of jr.settleCursors) releaseCursor(ci);
      jr.settleCursors = [];
      jr.settleUntil = null;
      jr.settleRemaining = null;
      jr.step = null;
      cleanupJobElement(jr);
      // A force-completed element must be visible: reveal even if its
      // performance never reached its reveal step (e.g. hero scrolled
      // offscreen mid-build — invisible completion, by design).
      revealJob(jr);
      markDone(jr);
    };

    const textElOf = (el: Element): HTMLElement => {
      // Hero support is a plain-text <p>; typing manipulates the element
      // itself, never its children (there are none to destroy).
      return el as HTMLElement;
    };

    const caretPoint = (el: Element, idx: number): { x: number; y: number } | null => {
      const textEl = textElOf(el);
      const node = textEl.firstChild;
      if (node && node.nodeType === 3) {
        const len = node.textContent?.length ?? 0;
        const at = Math.max(0, Math.min(idx, len));
        try {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at);
          const r = range.getBoundingClientRect();
          // Debate round 1, item 12: the caret sits at the TOP of the
          // line, not its middle — a middle-anchored arrow straddles
          // the line and its body covers finished glyphs below. With
          // the tip at the line top, the arrow hangs over untyped
          // ground to the right, never over finished text.
          return { x: r.right, y: r.top };
        } catch {
          // Fall through to the element rect.
        }
      }
      const r = textEl.getBoundingClientRect();
      return { x: r.left, y: r.top };
    };

    /** Caret point for one typed line (debate round 4, B2): the line
     *  span's text node, at char offset `charIdx` — tip at the line
     *  top, never over finished text (same rule as caretPoint). */
    const lineCaretPoint = (
      el: Element,
      lineIndex: number,
      charIdx: number,
    ): { x: number; y: number } | null => {
      const spans = (el as HTMLElement).querySelectorAll('.swarm-type-line');
      const span = spans[lineIndex] as HTMLElement | undefined;
      const node = span?.firstChild;
      if (!node || node.nodeType !== 3) return null;
      const len = node.textContent?.length ?? 0;
      const at = Math.max(0, Math.min(charIdx, len));
      try {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at);
        const r = range.getBoundingClientRect();
        return { x: r.right, y: r.top };
      } catch {
        return null;
      }
    };

    /** Measure a plain-text element's visual lines (debate round 4,
     *  B2): one string per wrapped line, splitting at the exact char
     *  offsets where the line top changes. The concatenation of the
     *  returned lines is exactly the original text. Returns null when
     *  the element is not a single text node (formatted content must
     *  never be typed — it wipes instead). */
    const measureTypeLines = (el: Element): string[] | null => {
      const textEl = el as HTMLElement;
      if (textEl.childNodes.length !== 1) return null;
      const node = textEl.firstChild;
      if (!node || node.nodeType !== 3) return null;
      const full = node.textContent ?? '';
      if (full.length === 0) return [''];
      const range = document.createRange();
      const lines: string[] = [];
      let lineStart = 0;
      let lineTop: number | null = null;
      for (let i = 1; i <= full.length; i += 1) {
        range.setStart(node, 0);
        range.setEnd(node, i);
        const rects = range.getClientRects();
        if (rects.length === 0) continue;
        const lastTop = rects[rects.length - 1].top;
        if (lineTop == null) {
          lineTop = lastTop;
          continue;
        }
        if (lastTop > lineTop + 1) {
          lines.push(full.slice(lineStart, i - 1));
          lineStart = i - 1;
          lineTop = lastTop;
        }
      }
      lines.push(full.slice(lineStart));
      return lines;
    };

    /** Flagship pin detector (debate round 4, B11): GSAP pins
     *  `.flagship-title` with pinSpacing:false (min-width 1024px),
     *  which presents as computed `position: fixed` while pinned.
     *  The pinned VISUAL (.flagship-visual) may not START while the
     *  pin is engaged — the pinned title overlaps the scrolling
     *  content, so a visual build under it would draw wires/cursors
     *  through the title. A step that started before the pin engages
     *  completes (start gate only, never a mid-build abort); the
     *  watchdog cap is the safety net if a visitor pauses mid-section
     *  with the pin engaged. Below 1024px there is no pin at all, so
     *  the gate is always open there. */
    const isFlagshipPinned = (): boolean => {
      const title = document.querySelector('.flagship-title');
      if (!title) return false;
      return window.getComputedStyle(title).position === 'fixed';
    };

    /** Drive a React controlled input (debate round 4, B10): set
     *  through the native value setter (React reads the native value
     *  on the input event) and dispatch a bubbling input event, so
     *  the real terminal engine sees exactly what a visitor typing
     *  would produce. Callers set terminalSwarmTyping around the
     *  call so the idle tracker ignores swarm-typed events. */
    const setReactInputValue = (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(input, value);
      else input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    /** Travel target for a cursor beginning a verb performance.
     *  Every slot gets a DIFFERENT destination — the old code sent all
     *  slots of a draw/marquee step to the same corner, which read as a
     *  cluster trailing one leader. Now: slot 0 takes the working
     *  corner, supports take spread anchors (draw) or the far corner
     *  they "hold" while the marquee stretches (marquee). Type slots
     *  take their own line's caret (debate round 4, B2); line slots
     *  take the connector's left end; term slots take the input's
     *  caret start. */
    const travelTargetFor = (
      jr: JobRuntime,
      step: VerbStep,
      slot: number,
      slots: number,
      rect: DOMRect,
    ): { x: number; y: number } => {
      if (step.verb === 'draw') {
        if (slot === 0) return { x: rect.left + 4, y: rect.top + 4 };
        return jobAnchor(rect, slot, slots);
      }
      if (step.verb === 'marquee') {
        if (slot === 0) return { x: rect.left + 4, y: rect.top + 4 };
        return { x: rect.left + rect.width - 4, y: rect.top + rect.height - 4 };
      }
      if (step.verb === 'drag' && slot === 0) {
        // Lead cursor starts at the palette chip, where the ghost drag
        // begins. The chip lives in the bottom-center components tray.
        const chip = chipRef.current?.getBoundingClientRect();
        if (chip && chip.width > 0) {
          return { x: chip.left + chip.width / 2, y: chip.top + chip.height / 2 };
        }
        return { x: window.innerWidth / 2, y: window.innerHeight - 130 };
      }
      if (step.verb === 'type') {
        const sr = jr.step;
        if (sr?.typeLines) {
          const lineIndex = Math.min(slot, sr.typeLines.length - 1);
          const typed = sr.typeLines[lineIndex]?.typed ?? 0;
          return (
            lineCaretPoint(jr.el!, lineIndex, typed) ??
            jobAnchor(rect, slot, slots)
          );
        }
        return caretPoint(jr.el!, 0) ?? jobAnchor(rect, slot, slots);
      }
      if (step.verb === 'line') {
        // Connector draw starts at the line's left end, mid-height.
        return { x: rect.left + 2, y: rect.top + rect.height / 2 };
      }
      if (step.verb === 'term') {
        // Terminal input caret start (left edge, vertically centred).
        return { x: rect.left + 8, y: rect.top + rect.height / 2 };
      }
      return jobAnchor(rect, slot, slots);
    };

    /** Hero fan-out stagger (debate round 4, B1): a deterministic
     *  150–300ms launch spacing per job, seeded by job id — the
     *  fan-out wave never ticks on a fixed metronome. Pure. */
    const fanoutStaggerMs = (jobId: string): number => {
      let h = 0;
      for (let i = 0; i < jobId.length; i += 1) h = (h * 31 + jobId.charCodeAt(i)) >>> 0;
      return 150 + (h % 151);
    };

    const startStep = (jr: JobRuntime, now: number, preassigned?: number[]): boolean => {
      const step = jr.steps[jr.stepIndex];
      const el = jr.el as HTMLElement | null;
      const rect = jr.rect;
      if (!step || !el || !rect) return false;
      // Debate round 4: section units allocate a pool wire at their
      // first step (hero jobs keep their fixed wire).
      if (jr.job.section !== 'hero') allocWireSlot(jr);
      // Debate round 4, B2: measure the type step's lines BEFORE
      // assignment — one cursor per line, never more cursors than
      // lines (extras would stack on one caret). A non-plain element
      // (formatted children) measures null and types as a single
      // line; such units are 'wipe' in choreography, so this is a
      // belt-and-braces fallback, never the normal path.
      let measuredLines: string[] | null = null;
      if (step.verb === 'type') {
        measuredLines = measureTypeLines(el);
      }
      // Pipeline handoff (item 7): cursors pre-assigned while the
      // previous performance ran keep their live think/travel state
      // — re-initializing them would throw away the overlap.
      // Debate round 4, B1: the section allocator may also hand a
      // crew directly (preassigned) — those cursors get fresh think
      // (they are not a pipeline handoff), like a fresh assignment.
      const usingNext = jr.nextAssigned != null && jr.nextAssigned.length > 0;
      let assigned: number[];
      if (preassigned) {
        assigned = preassigned;
      } else if (usingNext) {
        assigned = jr.nextAssigned!;
        jr.nextAssigned = null;
        // Round 4b, R4b-3: a fresh job's FIRST-step crew was staged
        // invisible at hidden anchors — fade it in with the wire
        // (≤300ms). Pipeline next-step crews and chain-carried crews
        // (stepIndex > 0) were visible at the element throughout and
        // never fade.
        if (jr.stepIndex === 0) {
          for (const ci of assigned) {
            cursors[ci].wasStaged = true;
            cursors[ci].stagedFadeUntil = now + STAGED_FADE_MS;
          }
        }
      } else {
        const idle = cursors
          .map((c, i) => (c.mode === 'park' || c.mode === 'standby' ? i : -1))
          .filter((i) => i >= 0);
        // Debate round 3, R6: a job's FIRST step assigns the nearest
        // idle cursors to the job's center (distance, not speed),
        // subject to archetype balance — at unchanged px/s, shorter
        // distances mean shorter durations with no multiplier (C2).
        // Later steps keep rotation: their pool is the pipelined set
        // or whatever idle remains, and rotation keeps different
        // cursors leading different performances.
        if (jr.stepIndex === 0) {
          const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          const picked = nearestBalancedAssignment(
            idle.map((i) => ({
              index: i,
              archetype: cursors[i].archetype,
              x: cursors[i].x,
              y: cursors[i].y,
            })),
            center,
            step.cursors,
          );
          if (picked.length <= 0) return false;
          assigned = picked;
        } else {
          // Rotated assignment, not index order: the same low-index cursors
          // must not lead every job (that reads as a fixed commander). The
          // rotation offset moves with job + step, so different cursors
          // lead different performances.
          const jobIndex = ALL_UNITS.findIndex((j) => j.id === jr.job.id);
          const offset = idle.length > 0 ? (jobIndex * 5 + jr.stepIndex * 3) % idle.length : 0;
          const rotated = idle.length > 0 ? [...idle.slice(offset), ...idle.slice(0, offset)] : [];
          const take = Math.min(step.cursors, rotated.length);
          if (take <= 0) return false;
          assigned = rotated.slice(0, take);
        }
      }
      // Clamp a type step's crew to its line count (B2): surplus
      // pipelined cursors release back to the bench, never stack.
      if (step.verb === 'type' && measuredLines) {
        const keep = Math.max(1, Math.min(assigned.length, measuredLines.length));
        if (assigned.length > keep) {
          for (const ci of assigned.slice(keep)) releaseCursor(ci);
          assigned = assigned.slice(0, keep);
        }
      }
      const sr: StepRuntime = {
        step,
        durMs: verbDurationMs(jr.job.id, jr.stepIndex, step.durMs),
        started: false,
        elapsed: 0,
        arrived: 0,
        assigned,
        typeIdx: 0,
        typeNextAt: now + 120,
        typeFull: '',
        typeLines: null,
        drawX: rect.left + 4,
        drawY: rect.top + 4,
        ghostX: 0,
        ghostY: 0,
        dragPhase: 'to-chip',
        termIdx: 0,
        termNextAt: now + 120,
      };
      jr.step = sr;

      // Stage setup, all synchronous so no intermediate state paints.
      if (step.verb === 'draw') {
        placeWire(jr.job.id, rect);
        const w = wireFor(jr.job.id);
        if (w) {
          w.style.width = '0px';
          w.style.height = '0px';
          w.classList.remove('wire-pulse');
        }
        // Debate round 3, R3 + round 4, B3: concurrent wire+wipe —
        // clip fully first, reveal second (same order as fill setup:
        // no full-content frame can flash), then the draw
        // performance wipes the clip open as the wire grows. Applies
        // to the hero title AND every section 'wipe' headline.
        if (jr.job.id === 'hero-title' || jr.job.kind === 'wipe') {
          el.style.clipPath = 'inset(0 100% 0 0)';
          revealJob(jr);
        }
      } else if (step.verb === 'select') {
        placeWire(jr.job.id, rect);
        const w = wireFor(jr.job.id);
        if (w) w.classList.add('wire-pulse');
        // NOTE (debate round 4, B7 en-route C1): 'reveal'-kind
        // elements are NOT revealed here. The reveal fires in the
        // select performance below, when the wire has been visible
        // ≥300ms AND ≥1 cursor is en route — provisionally, until a
        // cursor actually arrives (then the flag clears). A dissolve
        // before arrival un-reveals and re-queues the unit.
      } else if (step.verb === 'fill') {
        placeWire(jr.job.id, rect);
        const w = wireFor(jr.job.id);
        if (w) w.classList.add('wire-pulse');
        // Clip FIRST, reveal second: App's class flip can only ever
        // paint the wiped state, never full content. EXCEPT a wipe
        // whose draw already completed (title R3, section headlines):
        // resetting the clip here would re-hide finished text and
        // re-wipe it — the one thing the concurrent wipe removes.
        if (!((jr.job.id === 'hero-title' || jr.job.kind === 'wipe') && jr.r3Done)) {
          el.style.clipPath = 'inset(0 100% 0 0)';
          revealJob(jr);
        }
      } else if (step.verb === 'type') {
        placeWire(jr.job.id, rect);
        const w = wireFor(jr.job.id);
        if (w) w.classList.add('wire-pulse');
        sr.typeFull = el.textContent ?? '';
        // Debate round 4, B2: split into per-line block spans (same
        // font/line-height, so the layout is identical) and type
        // each line in parallel. The spans are restored to the single
        // text node at step end, so the post-build DOM is identical
        // to a no-swarm render.
        const lines = measuredLines ?? [sr.typeFull];
        sr.typeLines = lines.map((text) => ({ text, typed: 0, nextAt: now + 120 }));
        // Pin the height before emptying: empty spans collapse to
        // zero height, which would null the job's rect and freeze the
        // performance (and shift the layout while typing).
        el.style.minHeight = `${rect.height}px`;
        el.textContent = '';
        for (const line of lines) {
          const span = document.createElement('span');
          span.className = 'swarm-type-line';
          span.style.display = 'block';
          span.textContent = '';
          el.appendChild(span);
        }
        revealJob(jr);
      } else if (step.verb === 'line') {
        // Connector line-draw: the wire starts as a zero-width
        // sliver at the connector's left end and grows along it.
        placeWire(jr.job.id, rect);
        const w = wireFor(jr.job.id);
        if (w) {
          w.style.width = '0px';
          w.style.height = `${rect.height}px`;
          w.classList.remove('wire-pulse');
        }
      } else if (step.verb === 'term') {
        // Terminal demo: no wire. The input reveals here, at setup,
        // so the typing is visible — the window unit runs in the
        // same wave, so "the window is already built" does not hold.
        // The idle gate runs in the frame loop before typing.
        revealJob(jr);
        sr.termIdx = 0;
        sr.termNextAt = now + 120;
      } else if (step.verb === 'marquee') {
        const m = marqueeRef.current;
        if (m) {
          m.style.display = 'block';
          m.style.opacity = '1';
          m.style.left = `${rect.left}px`;
          m.style.top = `${rect.top}px`;
          m.style.width = '0px';
          m.style.height = '0px';
        }
      } else if (step.verb === 'buildin') {
        // Button wipes in INSIDE the marquee square: clip + label
        // hidden first, reveal second, marquee still framing it.
        el.style.clipPath = 'inset(0 100% 0 0)';
        const label = el.querySelector('.mask-action__content') as HTMLElement | null;
        if (label) {
          label.style.opacity = '0';
          label.style.transform = 'translateY(6px)';
        }
        revealJob(jr);
      } else if (step.verb === 'drag') {
        // Components tray appears at the bottom-center; the target's
        // future spot gets a dashed outline while the button travels.
        if (paletteRef.current) {
          paletteRef.current.style.display = 'block';
          requestAnimationFrame(() => {
            if (paletteRef.current) paletteRef.current.style.opacity = '1';
          });
        }
        placeWire(jr.job.id, rect);
        const w = wireFor(jr.job.id);
        if (w) w.classList.remove('wire-pulse');
      } else if (step.verb === 'settle') {
        showGuides(rect);
        el.style.transform = 'scale(0.94)';
        if (paletteRef.current) paletteRef.current.style.opacity = '0';
        // The drop moment: the button appears where the ghost lands.
        revealJob(jr);
      }

      // Fresh assignment only: pipeline cursors keep their live
      // think/travel state (see above).
      if (!usingNext) {
        assigned.forEach((ci, slotIdx) => {
          const c = cursors[ci];
          c.jobId = jr.job.id;
          c.roamKey = null;
          c.slot = slotIdx;
          c.mode = 'think';
          c.benchReturn = false;
          c.thinkElapsed = 0;
          // Per-cursor think jitter: the old shared job jitter made every
          // cursor on a job depart in the same frame (lockstep army).
          // Debate round 2, B1(c): the first step's think is capped
          // at FIRST_STEP_THINK_CAP_MS — hesitators drew ~2.4s of
          // dead air before the first cursor moved.
          c.thinkDur =
            jr.stepIndex === 0
              ? firstStepThinkDurMs(c.thinkMs, thinkJitterMs(ci, jr.job.id))
              : Math.min(c.thinkMs, 350) + (thinkJitterMs(ci, jr.job.id) % 120);
          c.thinkCx = c.x;
          c.thinkCy = c.y;
          // Think-center is wherever the cursor already is, UNLESS that
          // point sits inside the job's own rect — then nudge it just
          // outside the nearest edge (a parked think cursor on the
          // content it is about to build reads as blocking it).
          if (jr.rect) {
            const nudged = nudgeOutOfRects({ x: c.x, y: c.y }, [jr.rect], c.size + 10);
            c.thinkCx = nudged.x;
            c.thinkCy = nudged.y;
          }
        });
      }

      // Debate round 3, R4+R5: merged-chain select — the chain
      // cursors hop to their fill anchors DURING the select pulse
      // (R5), on hop durations (R2), with ~0 think (already at the
      // job, from the draw performance). The pulse runs concurrently
      // (started=true here, not on arrival), and the fill step reuses
      // the same set with no re-think. Only the true chain path
      // (usingNext); a fallback fresh assignment keeps its normal
      // think + arrival gate.
      if (usingNext && CHAIN_MERGED_JOB_IDS.has(jr.job.id) && step.verb === 'select') {
        assigned.forEach((ci) => {
          const c = cursors[ci];
          c.mode = 'think';
          c.thinkElapsed = 0;
          c.thinkDur = 0;
          c.thinkCx = c.x;
          c.thinkCy = c.y;
        });
        sr.started = true;
        sr.elapsed = 0;
      }

      // Banter, sparingly: one fixed moment per showpiece step, on the
      // lead cursor, for the step's duration (hidden on release).
      // The bubble avoids the job's own rect (it must not cover the
      // work being described).
      const banter = banterFor(jr.job.id, step.verb);
      if (banter && assigned.length > 0) showBubble(assigned[0], banter, jr.rect);

      if (!jr.started) {
        jr.started = true;
        report();
      }
      return true;
    };

    const finishStep = (jr: JobRuntime) => {
      const sr = jr.step;
      if (!sr) return;
      const el = jr.el as HTMLElement | null;
      // Per-verb teardown before cursors release.
      if (sr.step.verb === 'type') {
        if (el) {
          el.style.minHeight = '';
          // Restore the single text node from the per-line spans —
          // but ONLY if the spans are still there. On an abort
          // (mode change) React already replaced the children with
          // the new mode's text, and restoring the old text here
          // would clobber it (item 12: never fight React).
          if (el.querySelector('.swarm-type-line')) {
            el.textContent = sr.typeFull;
          }
        }
      } else if (sr.step.verb === 'term') {
        // Demo teardown: the input keeps whatever the engine shows
        // (the submitted command + its output); never clear it.
      } else if (sr.step.verb === 'buildin') {
        const m = marqueeRef.current;
        if (m) m.style.opacity = '0'; // fades out, hidden at nudge setup
        if (el) {
          el.style.clipPath = '';
          const label = el.querySelector('.mask-action__content') as HTMLElement | null;
          if (label) {
            label.style.opacity = '';
            label.style.transform = '';
          }
        }
      } else if (sr.step.verb === 'nudge') {
        hideGuides();
        if (el) el.style.transform = '';
        const m = marqueeRef.current;
        if (m) m.style.display = 'none';
      } else if (sr.step.verb === 'settle') {
        hideGuides();
        if (el) el.style.transform = '';
        if (paletteRef.current) paletteRef.current.style.display = 'none';
        const g = ghostRef.current;
        if (g) g.style.display = 'none';
      } else if (sr.step.verb === 'drag') {
        // Drop landed in the settle setup; nothing extra here.
      }
      // Per-verb teardown. Cursors release here for mid-job steps;
      // on the FINAL step they are held for the settle beat below
      // instead of dispersing on the reveal frame.
      const isLastStep = jr.stepIndex + 1 >= jr.steps.length;
      if (!isLastStep) {
        // Debate round 3, R1: REVERT of round-2 B1(a) carry. Carried
        // seats paid serial think+travel per boundary (+2.3s
        // measured) while the round-1 pipeline already overlapped
        // bench round-trips behind performances. Mid-job steps
        // release here; the next step uses its pipeline-staged
        // cursors (staged during this performance) or fresh
        // assignment — never a kept set paying a continuation beat.
        // Merged-chain boundaries (R4) are the exception: the chain
        // set carries across draw→select→fill with no think beat.
        const chainBoundary =
          CHAIN_MERGED_JOB_IDS.has(jr.job.id) && CHAIN_CARRY_VERBS.has(sr.step.verb);
        if (chainBoundary) {
          // Defensive only: the pipeline is disabled during chain
          // phases, so nothing should be staged — but a staged
          // cursor overwritten here would orphan (no step owns it).
          if (jr.nextAssigned) {
            for (const ci of jr.nextAssigned) releaseCursor(ci);
          }
          jr.nextAssigned = jr.step ? [...jr.step.assigned] : [];
        } else {
          const currentAssigned = jr.step ? [...jr.step.assigned] : [];
          for (const ci of currentAssigned) releaseCursor(ci);
        }
      }
      const settledAssigned = jr.step ? [...jr.step.assigned] : [];
      jr.step = null;
      jr.stepIndex += 1;
      if (isLastStep) {
        if (el) {
          el.style.clipPath = '';
          el.style.transform = '';
          const w = wireFor(jr.job.id);
          if (w) w.style.display = 'none';
        }
        // Settle beat (round 3): the step's cursors linger at the
        // finished element for HERO_SETTLE_MS before dispersing, so
        // the eye registers the piece. The job still counts as
        // active until the beat ends (see the resolve loop), and
        // markDone runs only after it.
        jr.settleUntil = performance.now() + HERO_SETTLE_MS;
        jr.settleCursors = settledAssigned;
      }
    };

    const onSkip = () => {
      // Skip-all-remaining (debate round 4, B10): explicit Skip beats
      // suspended state, and completes EVERYTHING — hero + all
      // sections, armed or not — within ~1s. Skipped ≠ suspended:
      // nothing is left hidden, nothing resumes later. The pill
      // flips to Replay via onAllBuilt.
      setSuspended(false);
      watchdogQueue.length = 0;
      for (const jr of jobs) {
        if (jr.done) continue;
        restoreTypeText(jr);
        releaseStepCursors(jr);
        releaseNextAssigned(jr);
        releaseWatchdogFor(jr, false);
        for (const ci of jr.settleCursors) releaseCursor(ci);
        jr.settleCursors = [];
        jr.settleUntil = null;
        jr.settleRemaining = null;
        jr.step = null;
        cleanupJobElement(jr);
        revealJob(jr);
        jr.done = true;
      }
      for (const s of SECTION_ORDER) {
        if (s === 'hero') continue;
        if (sectionState.get(s) !== 'done') {
          sectionState.set(s, 'done');
          propsRef.current.onSectionDone?.(s);
        }
      }
      activeSection = null;
      hideAllChrome();
      mode = 'roam';
      buildCompleteFired = true;
      allBuiltFired = true;
      report();
      propsRef.current.onBuildComplete();
      propsRef.current.onAllBuilt?.();
    };

    const onReset = () => {
      // Notify BEFORE buildState clears the flag, or App would keep
      // showing Resume for a build that no longer exists.
      setSuspended(false);
      buildState();
      // Replay scroll (item 5): if the page is already at the top
      // there is no scroll to suppress; otherwise the smooth
      // scroll-to-top is programmatic and must trip neither the
      // suspend trigger nor the (old) skip — the build holds until
      // the scroll lands, then starts from zero.
      if (window.scrollY > 1) {
        programmaticScroll = true;
        if (programmaticTimer) clearTimeout(programmaticTimer);
        programmaticTimer = setTimeout(() => {
          programmaticScroll = false;
        }, 2000);
      }
      report();
    };

    /** Un-reveal a provisionally revealed unit (debate round 4, B7):
     *  the App class comes off, so the element hides again until its
     *  re-queued build really arrives. */
    const unrevealJob = (jr: JobRuntime) => {
      if (!jr.revealed) return;
      jr.revealed = false;
      jr.provisional = false;
      propsRef.current.onJobUnreveal?.(jr.job.id);
    };

    /** Scroll-suspend (item 6 + debate round 4, B10): the CURRENT
     *  build PAUSES, it is not deleted. Cursors park (gliding home
     *  via benchIdle), job/step state freezes in place, settle +
     *  bubble + type clocks freeze with it, and the stage chrome
     *  clears. Revealed jobs stay revealed; nothing restarts from
     *  zero, nothing silently completes. Applies to the hero build
     *  AND to an active section build. */
    const onSuspend = (now: number, section: SectionId) => {
      if (buildSuspended || programmaticScroll) return;
      const units = jobs.filter((j) => j.job.section === section);
      if (units.length === 0) return;
      // Debate round 2, B2 (per-section): if every unit is already
      // done or revealed-and-settling, the section is over in
      // everything but finalization — suspending here strands the
      // HUD with an undiscoverable Resume. Complete synchronously
      // instead, through the normal markDone transition (curtain
      // for hero, regroup for sections), never a suspend. The
      // condition EXCLUDES provisional reveals (wire drawn, no
      // cursor arrived): a provisionally revealed unit is not
      // nearly done, it is barely started.
      const sectionOver = units.every(
        (jr) =>
          jr.done ||
          (jr.revealed && !jr.provisional && jr.step == null && jr.settleUntil != null),
      );
      if (sectionOver) {
        for (const jr of units) {
          if (jr.done) continue;
          restoreTypeText(jr);
          releaseStepCursors(jr);
          releaseNextAssigned(jr);
          releaseWatchdogFor(jr, false);
          for (const ci of jr.settleCursors) releaseCursor(ci);
          jr.settleCursors = [];
          jr.settleUntil = null;
          jr.settleRemaining = null;
          jr.step = null;
          cleanupJobElement(jr);
          revealJob(jr); // no-op: already revealed, kept for symmetry
          markDone(jr);
        }
        return;
      }
      freezeClocks(now);
      for (const jr of units) {
        if (jr.done) continue;
        // Debate round 4, B7 en-route guard: a unit revealed
        // provisionally (wire drawn, no cursor arrived) returns to
        // the queue on dissolve — never revealed-but-unfinished.
        // Its stage is unwound (clip cleared, type text restored to
        // the single node) so the re-queued start re-measures clean.
        if (jr.revealed && jr.provisional) {
          const sr = jr.step;
          if (sr && sr.step.verb === 'type' && jr.el) {
            (jr.el as HTMLElement).textContent = sr.typeFull;
            (jr.el as HTMLElement).style.minHeight = '';
          }
          if (jr.el) (jr.el as HTMLElement).style.clipPath = '';
          releaseStepCursors(jr);
          releaseNextAssigned(jr);
          releaseWatchdogFor(jr, false);
          for (const ci of jr.settleCursors) releaseCursor(ci);
          jr.settleCursors = [];
          jr.settleUntil = null;
          jr.settleRemaining = null;
          jr.step = null;
          // Restart-from-scratch: the stage was unwound (clip cleared,
          // type text restored), so the job re-queues from step 0.
          // Without this reset the allocator's queue filter
          // (stepIndex === 0 && !started) excludes the dissolved unit
          // forever — probed: a dissolved heading never revealed again
          // after resume, stranding its section at 4/9.
          jr.stepIndex = 0;
          jr.started = false;
          jr.provisional = false;
          unrevealJob(jr);
          const w = wireFor(jr.job.id);
          if (w) w.style.display = 'none';
          continue;
        }
        releaseStepCursors(jr);
        releaseNextAssigned(jr);
        releaseWatchdogFor(jr, true);
        for (const ci of jr.settleCursors) releaseCursor(ci);
        jr.settleCursors = [];
        // Settle clocks are frozen (settleUntil → remaining) by
        // freezeClocks above; the beat resumes on resume without
        // its cursors, which already parked.
      }
      hideAllChrome();
      if (section !== 'hero') {
        sectionState.set(section, 'suspended');
        if (activeSection === section) activeSection = null;
      }
      setSuspended(true);
    };

    /** Resume (item 6 + debate round 4, B10): continues from the
     *  paused state. Unrevealed jobs re-stage wire-first; revealed
     *  jobs stay revealed; in-flight steps resume from frozen state
     *  and are never re-emptied (clip / typed text / label styles
     *  were never cleared by suspend). Suspend-during-draw FIX:
     *  wires re-place for ALL step kinds including draw and line,
     *  at the stored progress geometry (drawX/drawY) — a resumed
     *  draw continues visibly from ~50%, never snaps or restarts,
     *  and the clip (recomputed from frozen elapsed each frame)
     *  resumes from its frozen percentage. */
    const onResume = (now: number) => {
      if (!buildSuspended) return;
      restoreClocks(now);
      // The suspended section is the one whose state is 'suspended'
      // (hero has no section-state entry; it resumes when the mode
      // is still 'build').
      let resumeSection: SectionId | null = null;
      if (mode === 'build') {
        resumeSection = 'hero';
      } else {
        for (const s of SECTION_ORDER) {
          if (s !== 'hero' && sectionState.get(s) === 'suspended') {
            resumeSection = s;
            break;
          }
        }
      }
      if (resumeSection == null) {
        setSuspended(false);
        return;
      }
      const units = jobs.filter((j) => j.job.section === resumeSection);
      for (const jr of units) {
        if (jr.done || !jr.rect) continue;
        // Re-measure the rect: the suspend was caused by a scroll,
        // so the frozen rect is stale (the element moved in the
        // viewport); placing the wire from it would put it ~a
        // viewport away from the element.
        if (jr.el && jr.el.isConnected) {
          const r = jr.el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) jr.rect = r;
        }
        if (jr.step) {
          // Re-stage wire-first. The gate is NOT "unrevealed only":
          // draw setup reveals the hero title and every 'wipe'
          // headline (clip-wipe), so a job suspended MID-DRAW is
          // already revealed — and the old `!jr.revealed` gate skipped
          // the re-placement for exactly that case, leaving the
          // resumed draw invisible (probed: title wire gone after
          // resume). Draw/line steps always re-place (the wire IS
          // the performance in progress); other verbs keep the
          // unrevealed-only gate (no wire over finished content).
          const verb = jr.step.step.verb;
          const needsWire = !jr.revealed || verb === 'draw' || verb === 'line';
          if (needsWire) {
            placeWire(jr.job.id, jr.rect);
            const w = wireFor(jr.job.id);
            if (w && (verb === 'select' || verb === 'fill' || verb === 'type')) {
              w.classList.add('wire-pulse');
            }
            // Suspend-during-draw: re-place the wire at its frozen
            // progress geometry (draw/marquee/line), so the resumed
            // performance draws visibly from where it froze.
            if (verb === 'draw' && w) {
              w.style.width = `${Math.max(0, jr.step.drawX - jr.rect.left)}px`;
              w.style.height = `${Math.max(0, jr.step.drawY - jr.rect.top)}px`;
            }
            if (verb === 'line' && w) {
              w.style.width = `${Math.max(0, jr.step.drawX - jr.rect.left)}px`;
              w.style.height = `${jr.rect.height}px`;
            }
            // Showpiece chrome at frozen geometry.
            if (verb === 'marquee' && marqueeRef.current) {
              const m = marqueeRef.current;
              m.style.display = 'block';
              m.style.left = `${jr.rect.left}px`;
              m.style.top = `${jr.rect.top}px`;
              m.style.width = `${Math.max(0, jr.step.drawX - jr.rect.left)}px`;
              m.style.height = `${Math.max(0, jr.step.drawY - jr.rect.top)}px`;
            }
            if (verb === 'drag' && paletteRef.current) {
              paletteRef.current.style.display = 'block';
              paletteRef.current.style.opacity = '1';
            }
          }
          // Re-assign cursors to the frozen step (fresh think, same
          // frozen performance state).
          const idle = cursors
            .map((c, i) => (c.mode === 'park' || c.mode === 'standby' ? i : -1))
            .filter((i) => i >= 0);
          const jobIndex = ALL_UNITS.findIndex((j) => j.id === jr.job.id);
          const offset = idle.length > 0 ? (jobIndex * 5 + jr.stepIndex * 3) % idle.length : 0;
          const rotated = idle.length > 0 ? [...idle.slice(offset), ...idle.slice(0, offset)] : [];
          const take = Math.min(jr.step.assigned.length, rotated.length);
          const assigned = rotated.slice(0, take);
          jr.step.assigned = assigned;
          assigned.forEach((ci, slotIdx) => {
            const c = cursors[ci];
            c.jobId = jr.job.id;
            c.roamKey = null;
            c.slot = slotIdx;
            c.mode = 'think';
            c.benchReturn = false;
            c.thinkElapsed = 0;
            c.thinkDur = Math.min(c.thinkMs, 350) + (thinkJitterMs(ci, jr.job.id) % 120);
            c.thinkCx = c.x;
            c.thinkCy = c.y;
            const nudged = nudgeOutOfRects({ x: c.x, y: c.y }, [jr.rect!], c.size + 10);
            c.thinkCx = nudged.x;
            c.thinkCy = nudged.y;
          });
        }
      }
      if (resumeSection !== 'hero') {
        sectionState.set(resumeSection, 'building');
        activeSection = resumeSection;
        hudSection = resumeSection;
      }
      setSuspended(false);
    };

    /** Watchdog (item 13 + debate round 4, B10): per-unit
     *  unresolvable force-complete (>5s) and per-section caps
     *  (budget + 50%). A cap-fire force-completes THAT section only
     *  — never the page — with the same arrival-gated grammar as
     *  before (resolvable units queue a watchdog arrival; the reveal
     *  fires on arrival, then the settle beat; unresolvable units
     *  complete directly). Every trigger logs a console warning with
     *  its own `[swarm cap] section <id>` prefix, so a cap-fire never
     *  masquerades as a per-unit watchdog event. Clocks pause while
     *  suspended (the frame loop only accumulates while building),
     *  and untriggered sections never trip a cap (their clock is 0).
     *  Runs in BOTH modes (hero build and tour), but never while
     *  suspended or programmatic-scrolling. */
    const runWatchdog = (now: number) => {
      if (buildSuspended || programmaticScroll) return;
      // Per-section caps: hero + the active section only (a section
      // that is not building accumulates nothing, so it cannot fire).
      const capSections: SectionId[] = mode === 'build' ? ['hero'] : activeSection ? [activeSection] : [];
      for (const section of capSections) {
        const elapsed = sectionCapElapsed.get(section) ?? 0;
        const cap = SECTION_CAP_MS[section];
        if (elapsed <= cap) continue;
        const units = jobs.filter((j) => j.job.section === section && !j.done);
        if (units.length === 0) continue;
        for (const jr of units) {
          // Round 4b, R4b-5: the pinned visual waits for pin release —
          // the cap must never force-complete it while pinned (it
          // would reveal the visual under the pin). Silent skip, no
          // warn; the clock reset below cycles harmlessly and the cap
          // re-fires after release if the visual is still unfinished.
          if (jr.job.id === 'flagship-visual' && isFlagshipPinned()) continue;
          if (!jr.el || !jr.el.isConnected) jr.el = document.querySelector(jr.job.to);
          const rect = jr.el?.getBoundingClientRect();
          const resolvable = !!jr.el && !!rect && rect.width > 0 && rect.height > 0;
          if (!resolvable) {
            console.warn(`[swarm cap] section ${section} cap ${cap}ms: unit ${jr.job.id} unresolvable; force-completing`);
            forceComplete(jr);
            continue;
          }
          console.warn(`[swarm cap] section ${section} cap ${cap}ms: unit ${jr.job.id} forced; arrival-gated reveal queued`);
          jr.rect = rect!;
          restoreTypeText(jr);
          releaseStepCursors(jr);
          releaseNextAssigned(jr);
          for (const ci of jr.settleCursors) releaseCursor(ci);
          jr.settleCursors = [];
          jr.settleUntil = null;
          jr.settleRemaining = null;
          jr.step = null;
          cleanupJobElement(jr);
          if (jr.job.section !== 'hero') allocWireSlot(jr);
          placeWire(jr.job.id, rect!);
          const w = wireFor(jr.job.id);
          if (w) w.classList.add('wire-pulse');
          watchdogQueue.push(jr);
        }
        // The cap fired once for this section build; reset the clock
        // so it cannot re-fire every frame on the same stalled build
        // (the queued arrivals now finish it).
        sectionCapElapsed.set(section, 0);
      }
      // Dispatch queued watchdog jobs to idle cursors.
      while (watchdogQueue.length > 0) {
        const idle = cursors.findIndex((c) => c.mode === 'park' || c.mode === 'standby');
        if (idle < 0) break;
        const jr = watchdogQueue.shift()!;
        if (jr.done || !jr.rect) continue;
        const c = cursors[idle];
        c.jobId = jr.job.id;
        c.roamKey = null;
        c.slot = 0;
        c.mode = 'think';
        c.benchReturn = false;
        c.thinkElapsed = 0;
        c.thinkDur = 200;
        c.thinkCx = c.x;
        c.thinkCy = c.y;
        const nudged = nudgeOutOfRects({ x: c.x, y: c.y }, [jr.rect], c.size + 10);
        c.thinkCx = nudged.x;
        c.thinkCy = nudged.y;
        watchdogInFlight.set(idle, jr);
      }
      // Per-unit unresolvable tracking — hero + the ACTIVE section
      // ONLY. An untriggered section's units are hidden by design;
      // force-completing one would reveal its content before its
      // crew arrives (the phantom-selector hole: experiments-row-5/6
      // + capability-heading were force-completed ~5s after load,
      // before their sections ever triggered). An untriggered
      // unresolvable unit is a bad selector, not a stuck build: warn
      // once so it is visible, never complete it. When its section
      // does trigger, the active-section path below handles it.
      const watchable = (section: SectionId) =>
        section === 'hero' || section === activeSection;
      for (const jr of jobs) {
        if (jr.done) {
          unresolvableSince.delete(jr.job.id);
          continue;
        }
        const el = jr.el && jr.el.isConnected ? jr.el : document.querySelector(jr.job.to);
        if (!el) {
          const since = unresolvableSince.get(jr.job.id) ?? now;
          unresolvableSince.set(jr.job.id, since);
          if (!watchable(jr.job.section)) {
            if (now - since > WATCHDOG_UNRESOLVABLE_MS && !warnedUnresolvable.has(jr.job.id)) {
              warnedUnresolvable.add(jr.job.id);
              console.warn(`[swarm watchdog] unit ${jr.job.id} unresolvable >5s in untriggered section ${jr.job.section}; NOT force-completing (bad selector?)`);
            }
            continue;
          }
          if (now - since > WATCHDOG_UNRESOLVABLE_MS) {
            console.warn(`[swarm watchdog] unit ${jr.job.id} unresolvable >5s; force-completing`);
            unresolvableSince.delete(jr.job.id);
            forceComplete(jr);
          }
        } else {
          unresolvableSince.delete(jr.job.id);
          if (!jr.el) jr.el = el;
        }
      }
    };

    const onYield = () => {
      yieldUntil = performance.now() + ROAM_IDLE_RESUME_MS;
      // Cancel live gestures: cursors drift aside, rings hide, targets
      // stay visitable (no cooldown on a cancelled gesture).
      // Debate round 3, R10: a yielded gesture must NOT re-arm via
      // refill — only a new scroll-settle re-arms. The frame loop's
      // yielding branch cannot set this flag: onYield already
      // emptied gestures, so its hadGestures check sees nothing.
      // Set here, only when a gesture was actually yielded.
      if (gestures.length > 0) yieldSpentPause = true;
      for (const g of gestures) {
        for (const ci of g.assigned) releaseCursor(ci);
        const ring = ringRefs.current[g.ringIndex];
        if (ring) ring.style.display = 'none';
      }
      gestures = [];
    };

    // Scroll activity (debate round 1, items 5 + 6 + 14): a deliberate
    // user scroll during the hero build SUSPENDS it (it no longer
    // skips/deletes it). Programmatic scroll — the replay's smooth
    // scroll-to-top — is invisible to the suspend trigger: the wheel
    // handler clears the flag on user takeover, and the scroll
    // handler clears it on arrival at the top.
    const clearProgrammatic = () => {
      programmaticScroll = false;
      if (programmaticTimer) {
        clearTimeout(programmaticTimer);
        programmaticTimer = undefined;
      }
    };
    const onUserScroll = () => {
      const now = performance.now();
      lastWheelAt = now;
      lastScrollAt = now;
      // Threshold 200px: a single wheel frame (160px) does not
      // suspend; a deliberate scroll does. Debate round 4: the same
      // rule suspends an active SECTION build (any scroll activity
      // while a section builds — the visitor is already scrolled,
      // so no absolute threshold applies there).
      if (mode === 'build' && window.scrollY > 200) {
        onSuspend(now, 'hero');
      } else if (mode === 'roam' && activeSection != null) {
        onSuspend(now, activeSection);
      }
    };
    const onWheelActivity = () => {
      // A real wheel during a programmatic scroll means the user
      // grabbed it — the rest of this scroll is theirs.
      if (programmaticScroll) clearProgrammatic();
      onUserScroll();
    };
    const onScrollActivity = () => {
      if (programmaticScroll) {
        if (window.scrollY <= 1) clearProgrammatic();
        return;
      }
      onUserScroll();
    };
    const onResumeEvent = () => {
      onResume(performance.now());
    };
    // Terminal idle tracker (debate round 4, B10): the swarm demo
    // must never clobber visitor input. Focus or typing in the
    // terminal input stamps terminalLastUserAt — the demo skips
    // unless the input has been idle ≥3s. Events raised by the
    // swarm's own typing (terminalSwarmTyping) are ignored.
    const onTerminalFocusIn = (e: FocusEvent) => {
      const t = e.target as Element | null;
      if (t && t.closest && t.closest('#terminal .terminal-window input')) {
        terminalLastUserAt = performance.now();
      }
    };
    const onTerminalInput = (e: Event) => {
      if (terminalSwarmTyping) return;
      const t = e.target as Element | null;
      if (t && t.closest && t.closest('#terminal .terminal-window input')) {
        terminalLastUserAt = performance.now();
      }
    };
    document.addEventListener('focusin', onTerminalFocusIn);
    document.addEventListener('input', onTerminalInput);
    window.addEventListener('swarm-skip', onSkip);
    window.addEventListener('swarm-reset', onReset);
    window.addEventListener('swarm-resume', onResumeEvent);
    window.addEventListener('pointerdown', onYield);
    window.addEventListener('keydown', onYield);
    // Round 1 fix: the wheel/scroll listeners were dropped when the
    // handlers were rewritten for items 5 + 6 — without them no user
    // scroll ever reaches onUserScroll, so suspend never engages
    // (probe: a scroll to 1800 completed the build via the offscreen
    // safety net instead of suspending it).
    window.addEventListener('wheel', onWheelActivity, { passive: true });
    window.addEventListener('scroll', onScrollActivity, { passive: true });
    buildState();
    report();

    let raf = 0;
    let last = performance.now();

    /** Start one journey for cursor `c` to `to` (already clamped).
     *  The path shape (arc / S-curve / waypoint) is picked per trip
     *  from a seed of `seedBase` + the cursor's trip counter, so the
     *  same cursor never repeats the same shape twice running — and
     *  two cursors never share a shape family to the same region.
     *  `twoHop` (hesitators) legs to the 70% point first; the second
     *  leg re-plans with a fresh shape. */
    const beginJourney = (
      c: CursorState,
      to: { x: number; y: number },
      seedBase: number,
      twoHop: boolean,
      hop = false,
    ) => {
      const fullDist = distance(c, to);
      c.fromX = c.x;
      c.fromY = c.y;
      c.toX = to.x;
      c.toY = to.y;
      c.legToX = to.x;
      c.legToY = to.y;
      c.travelElapsed = 0;
      c.travelHold = 0;
      c.pauseDone = false;
      c.travelLeg = 0;
      c.trip += 1;
      const rng = mulberry32(seedBase + c.trip * 7919);
      let legTo = to;
      let legDist = fullDist;
      // Debate round 3, R2: intra-job hops skip the two-hop split AND
      // the journey floors — a same-rect hop pays the distance rate
      // with only a ~250ms floor, never the 1000ms journey floor.
      // Long journeys (hop=false) are untouched (C2).
      if (hop) {
        // No split, no leg shortening.
      } else if (twoHop && fullDist >= 150) {
        legTo = { x: c.x + (to.x - c.x) * 0.7, y: c.y + (to.y - c.y) * 0.7 };
        legDist = distance(c, legTo);
        c.toX = legTo.x;
        c.toY = legTo.y;
      }
      c.path = planJourney(c, legTo, {
        rng,
        prevVel: { x: c.velX, y: c.velY },
        curvature: c.curvature,
      });
      // Debate round 4, B5: no journey under 600ms — a shorter floor
      // would read as a teleport, not travel. The old 400ms floor
      // for sub-150px legs is raised to 600ms; long legs already
      // floor at 750ms. Hops keep their own ~250ms floor (R2).
      c.travelDur = hop
        ? Math.max(250, hopDurationMs(legDist) / c.speedMul)
        : legDist < 150
          ? 600
          : Math.max(750, Math.min(3400, fluidJourneyDurationMs(legDist) / c.speedMul));
      c.mode = 'travel';
    };

    /** Shared think → journey travel → work driver. `targetFor` maps a
     *  cursor slot to its travel destination; `onArrive` runs when the
     *  last assigned cursor lands. Returns nothing; callers read mode.
     *  `hop` (debate round 3, R2) marks intra-job hops: no two-hop
     *  split, no 1000ms floor. */
    const driveCursors = (
      assigned: number[],
      targetFor: (ci: number, slot: number) => { x: number; y: number },
      now: number,
      dtMs: number,
      dt: number,
      vw: number,
      vh: number,
      jobIndex: number,
      stepIndex: number,
      onAllArrived: () => void,
      hop = false,
    ): { arrived: number } => {
      let arrived = 0;
      assigned.forEach((ci, slot) => {
        const c = cursors[ci];
        if (c.mode === 'think') {
          c.thinkElapsed += dtMs;
          const p = thinkPoint({ x: c.thinkCx, y: c.thinkCy }, c.phase, c.thinkElapsed, c.thinkVar);
          c.x = p.x;
          c.y = p.y;
          if (c.thinkElapsed >= c.thinkDur) {
            const raw = targetFor(ci, slot);
            const to = clampPoint(raw.x, raw.y, vw, vh, c.size);
            beginJourney(c, to, ci * 131 + stepIndex * 17 + jobIndex * 7, hop ? false : c.twoHop, hop);
          }
        } else if (c.mode === 'travel') {
          if (c.travelHold > 0) {
            c.travelHold -= dtMs;
            const p = holdDriftPoint({ x: c.holdCx, y: c.holdCy }, c.phase, now);
            c.x = p.x;
            c.y = p.y;
            if (c.travelHold <= 0 && c.twoHop && c.travelLeg === 0) {
              // Second hop: re-plan with a fresh path shape.
              beginJourney(
                c,
                { x: c.legToX, y: c.legToY },
                ci * 131 + stepIndex * 17 + jobIndex * 7 + 11,
                false,
              );
              c.travelLeg = 1;
            }
          } else {
            const prevX = c.x;
            const prevY = c.y;
            c.travelElapsed += dtMs;
            const t = Math.min(1, c.travelElapsed / c.travelDur);
            const p = c.path
              ? journeyPathPointWithOvershoot(c.path, t, c.overshoot)
              : { x: c.toX, y: c.toY };
            // Live re-target applies to resize-driven moves only.
            // While scrolling, the path stays frozen: scroll fully
            // detaches cursors from content, and translating the
            // path would ride the target upward. With no scroll and
            // no resize, liveTo equals the planned destination and
            // the point is unchanged.
            const scrolling = isScrollPaused(now, lastWheelAt, ROAM_SCROLL_QUIET_MS);
            const liveRaw = targetFor(ci, slot);
            const liveTo = clampPoint(liveRaw.x, liveRaw.y, vw, vh, c.size);
            const tp = scrolling
              ? p
              : liveTravelPoint(p, { x: c.legToX, y: c.legToY }, liveTo, t);
            let nx = tp.x;
            let ny = tp.y;
            if (c.wanderAmp > 0 && t > 0 && t < 1) {
              const dx = c.toX - c.fromX;
              const dy = c.toY - c.fromY;
              const len = Math.hypot(dx, dy) || 1;
              const swell = wanderOffset(t, c.wanderAmp);
              nx += (-dy / len) * swell;
              ny += (dx / len) * swell;
            }
            c.x = nx;
            c.y = ny;
            if (dt > 0) {
              c.velX = (c.x - prevX) / dt;
              c.velY = (c.y - prevY) / dt;
            }
            if (t >= 1) {
              if (c.twoHop && c.travelLeg === 0 && distance(c, { x: c.legToX, y: c.legToY }) > 40) {
                c.travelHold = 300;
                c.holdCx = c.x;
                c.holdCy = c.y;
              } else {
                // Land where the trip actually travelled: the
                // live-translated point when still, the frozen point
                // while scrolling. Either way there is no snap-back
                // to a stale destination.
                c.x = nx;
                c.y = ny;
                c.mode = 'work';
                arrived += 1;
              }
            }
          }
        } else if (c.mode === 'work') {
          arrived += 1;
        }
      });
      if (assigned.length > 0 && assigned.every((ci) => cursors[ci].mode === 'work')) {
        onAllArrived();
      }
      return { arrived };
    };

    /** Bench idle driver (build + roam share it). A parked cursor
     *  HOLDS its bench slot with only the whisper bob — no random
     *  walk (that read as jitter), no rect nudging (that fought the
     *  formation at content edges). A cursor far from its slot
     *  (just released, or its slot moved on resize) glides home on
     *  a normal journey — bezier path, archetype speed, two-hop
     *  hold for hesitators — never teleports. Slots are
     *  viewport-relative, so scrolling can never move the bench.
     *  A gliding cursor is not assignable until it lands: it is
     *  mid-journey, not idle. */
    const benchIdle = (
      c: CursorState,
      ci: number,
      slots: Array<{ x: number; y: number }>,
      now: number,
      dtMs: number,
      dt: number,
    ) => {
      const slot = slots[ci];
      if (!slot) return;
      if (c.mode === 'travel' && c.benchReturn) {
        // Drive the glide home. Mirrors driveCursors travel, minus
        // live re-target: the slot is viewport-fixed, so the path
        // never needs translating (and translating it would be
        // meaningless — there is no content target).
        if (c.travelHold > 0) {
          c.travelHold -= dtMs;
          const p = holdDriftPoint({ x: c.holdCx, y: c.holdCy }, c.phase, now);
          c.x = p.x;
          c.y = p.y;
          if (c.travelHold <= 0 && c.twoHop && c.travelLeg === 0) {
            beginJourney(c, { x: c.legToX, y: c.legToY }, ci * 131 + 11, false);
            c.travelLeg = 1;
          }
          return;
        }
        const prevX = c.x;
        const prevY = c.y;
        c.travelElapsed += dtMs;
        const t = Math.min(1, c.travelElapsed / c.travelDur);
        const p = c.path
          ? journeyPathPointWithOvershoot(c.path, t, c.overshoot)
          : { x: c.toX, y: c.toY };
        let nx = p.x;
        let ny = p.y;
        if (c.wanderAmp > 0 && t > 0 && t < 1) {
          const dx = c.toX - c.fromX;
          const dy = c.toY - c.fromY;
          const len = Math.hypot(dx, dy) || 1;
          const swell = wanderOffset(t, c.wanderAmp);
          nx += (-dy / len) * swell;
          ny += (dx / len) * swell;
        }
        c.x = nx;
        c.y = ny;
        if (dt > 0) {
          c.velX = (c.x - prevX) / dt;
          c.velY = (c.y - prevY) / dt;
        }
        if (t >= 1) {
          if (c.twoHop && c.travelLeg === 0 && distance(c, { x: c.legToX, y: c.legToY }) > 40) {
            c.travelHold = 300;
            c.holdCx = c.x;
            c.holdCy = c.y;
          } else {
            c.x = nx;
            c.y = ny;
            c.mode = 'park';
            c.benchReturn = false;
          }
        }
        return;
      }
      if (c.mode !== 'park' && c.mode !== 'standby') return;
      c.mode = 'park';
      if (Math.hypot(c.x - slot.x, c.y - slot.y) > 3) {
        c.benchReturn = true;
        beginJourney(c, slot, ci * 131 + 7, c.twoHop);
        return;
      }
      const bob = benchBob(c.phase, now);
      // Curtain-call wave (item 8): seated-at-call cursors rise in a
      // staggered wave (45ms apart), hold briefly, and settle back
      // onto their slots — the formation, not a scatter.
      let waveX = 0;
      let waveY = 0;
      if (now < curtainCallUntil && curtainSeated.has(ci)) {
        const t = now - curtainCallStart - ci * 45;
        if (t >= 0 && t < 1100) {
          let lift = 0;
          if (t < 400) lift = (1 - Math.cos((t / 400) * Math.PI)) / 2;
          else if (t < 700) lift = 1;
          else lift = (1 + Math.cos(((t - 700) / 400) * Math.PI)) / 2;
          waveY = -80 * lift;
          waveX = Math.sin(Math.PI * Math.min(1, t / 1100)) * (ci - 7.5) * 1.5;
        }
      }
      c.x = slot.x + bob.x + benchLeanCurrent.x + waveX;
      c.y = slot.y + bob.y + benchLeanCurrent.y + waveY;
    };

    /** Pipeline pre-assignment (item 7): stage the next step's
     *  cursors while the current performance runs. Same rotated
     *  assignment as startStep, continuation think cadence. Returns
     *  nothing; a short idle pool simply leaves nextAssigned null
     *  and the next step starts normally. Debate round 3, R1: the
     *  FULL next-step count is staged (round-1 pipeline) — the
     *  round-2 deficit cap died with the carry revert, so maxTake
     *  is gone. */
    /** Shared staged-crew init (pipeline + cross-job staging): a
     *  staged cursor thinks in place (nudged out of the target rect)
     *  on a short think beat, then travels when driven. The crew is
     *  released by the same paths as pipeline crews
     *  (releaseNextAssigned on suspend/skip/cleanup), so a staged
     *  crew can never orphan. */
    const initStagedCrew = (assigned: number[], jobId: string, rect: DOMRect) => {
      assigned.forEach((ci, slotIdx) => {
        const c = cursors[ci];
        c.jobId = jobId;
        c.roamKey = null;
        c.slot = slotIdx;
        c.mode = 'think';
        c.benchReturn = false;
        c.thinkElapsed = 0;
        c.thinkDur = Math.min(c.thinkMs, 350) + (thinkJitterMs(ci, jobId) % 120);
        c.thinkCx = c.x;
        c.thinkCy = c.y;
        const nudged = nudgeOutOfRects({ x: c.x, y: c.y }, [rect], c.size + 10);
        c.thinkCx = nudged.x;
        c.thinkCy = nudged.y;
      });
    };

    const preAssignNext = (jr: JobRuntime, now: number, rect: DOMRect) => {
      const nextStep = jr.steps[jr.stepIndex + 1];
      if (!nextStep) return;
      const idle = cursors
        .map((c, i) => (c.mode === 'park' || c.mode === 'standby' ? i : -1))
        .filter((i) => i >= 0);
      const jobIndex = ALL_UNITS.findIndex((j) => j.id === jr.job.id);
      const offset =
        idle.length > 0 ? (jobIndex * 5 + (jr.stepIndex + 1) * 3) % idle.length : 0;
      const rotated = idle.length > 0 ? [...idle.slice(offset), ...idle.slice(0, offset)] : [];
      const take = Math.min(nextStep.cursors, rotated.length);
      if (take <= 0) return;
      const assigned = rotated.slice(0, take);
      initStagedCrew(assigned, jr.job.id, rect);
      jr.nextAssigned = assigned;
      void now;
    };

    /** Cross-job pipeline staging (debate round 4, B1+B4 — pace
     *  fix): stage a fresh job's FIRST-step crew from idle cursors.
     *  Called for the fan-out jobs while the title runs solo, so
     *  their think + travel hides behind the solo instead of
     *  serializing after the fan-out opens (the fan-out pipeline
     *  starves: 15 of 16 cursors commit to the 9 hero jobs, leaving
     *  ~1 idle for next-step staging). The staged cursors are driven
     *  by the staged-crew pass in the advance loop; startStep
     *  consumes them via nextAssigned (usingNext — no re-init, no
     *  second think beat). Wires never appear before the fan-out
     *  opens; staging moves cursors only. */
    const preAssignFirst = (jr: JobRuntime, now: number, rect: DOMRect, pool?: number[]) => {
      const firstStep = jr.steps[0];
      if (!firstStep) return;
      // A caller-supplied pool (cross-wave staging) is used as the
      // idle list and spliced as cursors are taken, so successive
      // staging calls never re-pick the same cursor. Without a pool
      // (hero fan-out staging) the idle list is recomputed.
      const idle = pool ?? cursors
        .map((c, i) => (c.mode === 'park' || c.mode === 'standby' ? i : -1))
        .filter((i) => i >= 0);
      const jobIndex = ALL_UNITS.findIndex((j) => j.id === jr.job.id);
      const offset = idle.length > 0 ? (jobIndex * 5) % idle.length : 0;
      const rotated = idle.length > 0 ? [...idle.slice(offset), ...idle.slice(0, offset)] : [];
      const take = Math.min(firstStep.cursors, rotated.length);
      if (take <= 0) return;
      const assigned = rotated.slice(0, take);
      initStagedCrew(assigned, jr.job.id, rect);
      jr.nextAssigned = assigned;
      if (pool) {
        for (const ci of assigned) {
          const idx = pool.indexOf(ci);
          if (idx >= 0) pool.splice(idx, 1);
        }
      }
      void now;
    };

    /** Linear approach helper: move `cur` toward `target` by at most
     *  `maxDelta` this frame (exact-time crossfades, never asymptotic
     *  tails that never quite arrive). */
    const moveToward = (cur: number, target: number, maxDelta: number): number => {
      const d = target - cur;
      if (Math.abs(d) <= maxDelta) return target;
      return cur + Math.sign(d) * maxDelta;
    };

    /** Throttled bench-band text check (item 1, rest/settle only —
     *  never per frame): the worst direct-text overlap with the bench
     *  band, in px. Wrappers don't count (their textContent would
     *  ghost the bench for text living far from the band), hidden
     *  hero elements don't count (visibility-gated), swarm/HUD/pill
     *  chrome doesn't count. */
    const runGhostRestCheck = (bandTop: number, vh: number) => {
      let maxOverlap = 0;
      const els = document.querySelectorAll(
        'p, h1, h2, h3, h4, h5, h6, span, a, li, button, label, strong, em, code, small',
      );
      for (const el of Array.from(els)) {
        const htmlEl = el as HTMLElement;
        if (htmlEl.closest('.swarm-layer, .swarm-hud, .swarm-skip-pill')) continue;
        const r = htmlEl.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.bottom <= bandTop || r.top >= vh) continue;
        let hasDirectText = false;
        for (const n of Array.from(htmlEl.childNodes)) {
          if (n.nodeType === 3 && (n.textContent ?? '').trim().length > 0) {
            hasDirectText = true;
            break;
          }
        }
        if (!hasDirectText) continue;
        const check = (htmlEl as unknown as { checkVisibility?: (o?: object) => boolean })
          .checkVisibility;
        if (typeof check === 'function' && !check.call(htmlEl, { checkVisibilityCSS: true })) continue;
        const overlap = Math.min(r.bottom, vh) - Math.max(r.top, bandTop);
        if (overlap > maxOverlap) maxOverlap = overlap;
      }
      ghostOn = shouldGhostBench(ghostOn, false, maxOverlap);
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dtMs = Math.min(100, Math.max(0, now - last));
      const dt = dtMs / 1000;
      last = now;
      // Round 4b, R4b-4: the wipe budget resets every frame (max 4
      // progressive clipPath writes per frame).
      wipeBudget.reset();
      // Frame-loop scroll tracking (B3 trigger gate): a scrollY
      // change IS scroll activity, even if the 'scroll' event has
      // not been delivered yet. Keeps the ≥600ms quiet gate honest
      // for instant jumps (scrollTo, anchor navigation).
      if (window.scrollY !== lastSeenScrollY) {
        lastSeenScrollY = window.scrollY;
        lastWheelAt = now;
        lastScrollAt = now;
      }
      // True-freeze pause transitions (item 13): freeze on engage,
      // restore on release — before the early return, or the clocks
      // would expire behind the frozen loop.
      const pausedNow = propsRef.current.paused;
      if (pausedNow !== prevPaused) {
        if (pausedNow) freezeClocks(now);
        else restoreClocks(now);
        prevPaused = pausedNow;
      }
      // Bench slots are viewport-relative and pure, so they are
      // computed up front: the paused render needs them too (debate
      // round 2, B3 ghosts by bench-band position, not by mode, and
      // a paused frame still has to ghost seated cursors).
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Footer bench lift (debate round 4): while the footer builds,
      // the formation rises by the footer's visible height, so it
      // never covers footer work — the bench moves, never dims
      // below the signed 0.117 floor.
      let footerLift = 0;
      if (activeSection === 'footer') {
        const footerScope = document.querySelector('.section-build-scope.section-footer');
        if (footerScope) {
          const fr = footerScope.getBoundingClientRect();
          footerLift = Math.max(0, Math.min(fr.bottom, vh) - Math.max(fr.top, 0));
        }
      }
      benchLiftPx = footerLift;
      const bench = benchSlots(vw, vh, cursors.map((c) => c.size), footerLift);
      // Regroup cloud (debate round 4, B6): between sections, idle
      // cursors gather mid-screen instead of the bench.
      const regrouping = now < regroupUntil;
      const idleSlots = regrouping ? regroupSlots(vw, vh, cursors.length) : bench;
      // Round 4b, R4b-3: staged crews (fresh jobs' first-step crews
      // waiting at hidden anchors) are invisible until their wire
      // appears. Computed once per frame, before the paused branch
      // (a paused frame still renders cursors). Chain-carried and
      // pipeline next-step crews are excluded by the helper's
      // filter (stepIndex 0 + no active step + not done) — they stay
      // visible at the element throughout.
      const stagedSet = stagedCursorIndices(
        jobs.map((jr) => ({
          nextAssigned: jr.nextAssigned,
          stepIndex: jr.stepIndex,
          hasStep: jr.step != null,
          done: jr.done,
        })),
      );
      const stagedFadeFor = (i: number): number => {
        const c = cursors[i];
        const fadeStartMs =
          c.wasStaged && c.stagedFadeUntil != null
            ? c.stagedFadeUntil - STAGED_FADE_MS
            : null;
        const f = stagedFadeFactor({ staged: stagedSet.has(i), fadeStartMs, nowMs: now });
        if (c.wasStaged && c.stagedFadeUntil != null && now >= c.stagedFadeUntil) {
          c.wasStaged = false;
          c.stagedFadeUntil = null;
        }
        return f;
      };

      if (pausedNow) {
        cursors.forEach((c, i) => {
          const el = cursorRefs.current[i];
          if (el) {
            const seated = isSeatedAtBench(c.x, c.y, bench[i].x, bench[i].y);
            // Round 4b, R4b-3: staged crews stay invisible while
            // paused, too (the fade multiplies the seated ghost).
            const fade = stagedFadeFor(i);
            el.style.transform = seated
              ? `translate3d(${c.x}px, ${c.y}px, 0) scale(${ghostScale.toFixed(3)})`
              : `translate3d(${c.x}px, ${c.y}px, 0)`;
            el.style.opacity = seated
              ? String(0.85 * ghostFactor * (mode === 'roam' ? roamDimFactor : 1) * fade)
              : String(fade);
          }
        });
        return;
      }

      // Scroll activity for this frame: scrolling detaches cursors
      // from content (item 14: every surface) until the quiet window
      // passes.
      const scrolling = isScrollPaused(now, lastWheelAt, ROAM_SCROLL_QUIET_MS);

      // Bench slots were computed up front (above the paused
      // branch); they are viewport-relative, so parked cursors
      // glide to their new slots on resize.

      // Bench lean easing (item 14): one-shot target, eased return.
      const leanStep = Math.min(1, dtMs / 200);
      benchLeanCurrent.x += (benchLeanTarget.x - benchLeanCurrent.x) * leanStep;
      benchLeanCurrent.y += (benchLeanTarget.y - benchLeanCurrent.y) * leanStep;

      // Ghost-dim state (item 1): scrolling dims on scroll state
      // alone (no content sensing); at rest, the throttled check
      // decides with two-threshold hysteresis. Crossfade is exactly
      // 300ms linear for both opacity factor and scale.
      const scrollJustSettled = prevScrolling && !scrolling;
      prevScrolling = scrolling;
      const benchBandTop = Math.min(...bench.map((s) => s.y)) - 6;
      if (scrolling) {
        ghostOn = true;
      } else if (scrollJustSettled || now - lastRestCheckAt >= 500) {
        runGhostRestCheck(benchBandTop, vh);
        lastRestCheckAt = now;
      }
      ghostFactor = moveToward(ghostFactor, ghostOn ? 0.25 : 1, (dtMs / 300) * 0.75);
      ghostScale = moveToward(ghostScale, ghostOn ? 0.85 : 1, (dtMs / 300) * 0.15);

      // Roam dim between gestures (item 9): eased down when the tour
      // is idle, snapped to 1 synchronously at launch (assignment
      // sets it directly, below).
      const roamDimTarget = mode === 'roam' ? (gestures.length > 0 ? 1 : 0.55) : 1;
      roamDimFactor = moveToward(roamDimFactor, roamDimTarget, (dtMs / 300) * 0.45);

      // ---- BUILD ENGINE (debate round 4): the hero build and every
      // section build share this engine. `buildingSection` is 'hero'
      // during the hero build, the active section during a section
      // build, and null while touring (then the roam branch runs).
      const buildingSection: SectionId | null = mode === 'build' ? 'hero' : activeSection;
      if (buildingSection != null) {
        // Round 4b, R4b-1: quiet auto-resume of the SUSPENDED HERO
        // (the strand bug). Mirrors the section suspended-branch in
        // the trigger loop: ≥600ms quiet → the existing onResume,
        // no in-view gate (the hero's completion is what unblocks
        // the page; off-screen cursors work invisibly). The dialog
        // check matches the trigger loop's gate.
        if (
          buildSuspended &&
          mode === 'build' &&
          heroQuietResumeDue({
            suspended: buildSuspended,
            mode,
            nowMs: now,
            lastScrollAtMs: lastScrollAt,
            dialogOpen: !!document.querySelector('dialog[open]'),
          })
        ) {
          onResume(now);
        }
        // Watchdog runs in both modes (item 13 + B10); it gates
        // itself on suspend / programmatic scroll.
        runWatchdog(now);
        const buildHeld = buildSuspended || programmaticScroll;
        const activeUnits = jobs.filter((j) => j.job.section === buildingSection);
        // Per-section cap clock (B10): accumulates only while the
        // section actively builds (never while suspended).
        if (!buildHeld) {
          sectionCapElapsed.set(
            buildingSection,
            (sectionCapElapsed.get(buildingSection) ?? 0) + dtMs,
          );
        }
        // Scrolled-past section (B3 safety net): a section build
        // whose scope has fully left the viewport completes
        // invisibly, so a fast scroll never strands a hidden section.
        if (!buildHeld && buildingSection !== 'hero') {
          const scope = document.querySelector(`.section-build-scope.section-${buildingSection}`);
          if (scope) {
            const sr = scope.getBoundingClientRect();
            if (sr.bottom < 0) {
              for (const jr of activeUnits) {
                if (!jr.done) forceComplete(jr);
              }
              sectionState.set(buildingSection, 'done');
              if (activeSection === buildingSection) activeSection = null;
              propsRef.current.onSectionDone?.(buildingSection);
              checkAllBuilt();
            }
          }
        }
        // Section allocator (B1): fresh section starts go through
        // the wave allocator — queue order, wave cap on CONCURRENT
        // units (not per-frame starts) — never through the hero
        // fan-out gate. Rects are pre-resolved here (one pass) so
        // the allocator sees live rects on the trigger frame.
        // Round 4d, R4d-2 (perf audit): the resolve loop below used
        // to re-read every active unit's rect in the SAME frame —
        // same elements, same values (no DOM write runs between the
        // two passes), so the second read was pure waste. Units
        // resolved here (non-empty read) are recorded and re-used
        // below; anything else (done, missing el, empty rect) takes
        // the normal re-read path, so the empty-rect guard keeps
        // its exact behavior.
        const rectsResolvedThisFrame = new Set<string>();
        let sectionAssignments = new Map<string, number[]>();
        if (!buildHeld && buildingSection !== 'hero') {
          for (const jr of activeUnits) {
            if (jr.done) continue;
            if (!jr.el || !jr.el.isConnected) jr.el = document.querySelector(jr.job.to);
            if (jr.el) {
              const r = jr.el.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) {
                jr.rect = r;
                rectsResolvedThisFrame.add(jr.job.id);
              }
            }
          }
          const startedCount = activeUnits.filter(
            (j) => !j.done && (j.step != null || j.settleUntil != null || j.stepIndex > 0),
          ).length;
          const seats = Math.max(0, SECTION_WAVE_MAX - startedCount);
          const idle = cursors
            .map((c, i) => (c.mode === 'park' || c.mode === 'standby' ? i : -1))
            .filter((i) => i >= 0);
          if (seats > 0) {
            const queued = activeUnits
              .filter(
                (j) =>
                  !j.done &&
                  j.stepIndex === 0 &&
                  !j.started &&
                  !j.nextAssigned &&
                  j.rect &&
                  // B11: the pinned visual waits for pin release —
                  // filtering it OUT of the queue (not just skipping
                  // its start) so its wave seat goes to the next unit
                  // instead of starving the wave.
                  !(j.job.id === 'flagship-visual' && isFlagshipPinned()),
              )
              .map((j) => ({ id: j.job.id, cursors: j.steps[0]?.cursors ?? 1 }));
            for (const a of allocateWave(idle, queued, seats)) {
              sectionAssignments.set(a.unitId, a.cursorIndices);
            }
          }
          // Cross-wave staging (B1 pace fix): stage the NEXT wave's
          // crews while the current wave performs, so the next wave's
          // think + travel hides behind the current wave instead of
          // serializing after it drains (the wave-boundary gap that
          // put section budgets 1–3s over and reveal cadence at
          // ~2–3s instead of ~0.5s). Runs even when seats == 0 —
          // that is exactly when staging matters. The staged units
          // start (via nextAssigned) as soon as a wave seat frees
          // in the resolve loop below; the allocator never
          // fresh-assigns a staged unit (queue filter above), so a
          // staged crew can never be orphaned by a second crew.
          const usedFresh = new Set<number>();
          for (const a of sectionAssignments.values()) for (const ci of a) usedFresh.add(ci);
          const pool = idle.filter((i) => !usedFresh.has(i));
          const freshIds = new Set(sectionAssignments.keys());
          const stageQueue = activeUnits.filter(
            (j) =>
              !j.done &&
              j.stepIndex === 0 &&
              !j.started &&
              !j.nextAssigned &&
              j.rect &&
              !freshIds.has(j.job.id) &&
              !(j.job.id === 'flagship-visual' && isFlagshipPinned()),
          );
          for (const jr of stageQueue.slice(0, SECTION_WAVE_MAX)) {
            if (pool.length === 0) break;
            preAssignFirst(jr, now, jr.rect!, pool);
          }
        }
        // ---- Resolve rects + safety net.
        if (!buildHeld) for (const jr of activeUnits) {
          if (!jr.el || !jr.el.isConnected) jr.el = document.querySelector(jr.job.to);
          if (jr.done) continue;
          if (!jr.el) continue;
          // Round 4d, R4d-2: re-use the allocator pass's fresh rect
          // (same frame, same values — no DOM write between the two
          // passes) instead of re-reading the element. Only units
          // the allocator resolved non-empty this frame qualify;
          // everything else re-reads, so the empty-rect guard below
          // keeps its exact behavior.
          const rect =
            rectsResolvedThisFrame.has(jr.job.id) && jr.rect
              ? jr.rect
              : jr.el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            jr.rect = rect;
            // Hero safety net: scrolled past before finishing —
            // complete invisibly so the hero is always whole on
            // scroll-back. (Sections use the scope-level net above.)
            if (buildingSection === 'hero' && !isRectVisible(rect, vh, vw)) {
              forceComplete(jr);
              continue;
            }
          } else if (!jr.started) {
            jr.rect = null;
            continue;
          }
          // A started job keeps its last good rect through a transient
          // empty measurement (belt-and-braces beside the type step's
          // minHeight pin), so a performance can never freeze on a
          // collapsed element.
          if (!jr.rect) continue;
          if (jr.settleUntil != null) continue; // settle beat holds the stage
          // Debate round 2, B3: a cap-queued job must not resume
          // normal stepping while its watchdog arrival is pending.
          // The arrival's settle and a resumed step's settle would
          // overwrite each other's settleCursors, orphaning one
          // cursor in 'work' mode at its anchor forever (probe:
          // cursor frozen at (1308,785), mode 'work', jobId
          // 'hero-current', after an ordinary cap-fired run).
          if (
            !jr.step &&
            (watchdogQueue.includes(jr) ||
              Array.from(watchdogInFlight.values()).includes(jr))
          ) {
            continue;
          }
          if (!jr.step && jr.stepIndex < jr.steps.length) {
            // Fresh-start gating. Continuations of a started job
            // always proceed; only fresh starts gate.
            if (jr.stepIndex === 0) {
              if (buildingSection === 'hero') {
                // Hero fan-out (debate round 4, B1): the title runs
                // solo first; the other 8 jobs fan out in staggered
                // launches once the title completes (or 2500ms
                // after title start, whichever first). The round-3
                // max-2 + showpiece-solo gates are VOID (owner
                // mandate: hero at reference pace).
                if (jr.job.id !== 'hero-title') {
                  if (!heroFanoutOpen) {
                    const titleDone = jobs.find((j) => j.job.id === 'hero-title')?.done;
                    if (
                      titleDone ||
                      (heroTitleStartedAt > 0 && now - heroTitleStartedAt >= HERO_FANOUT_DELAY_MS)
                    ) {
                      heroFanoutOpen = true;
                      heroFanoutOpenedAt = now;
                    } else {
                      continue;
                    }
                  }
                  // Stagger: launch k of the fan-out order fires at
                  // open + k × that job's seeded stagger (150–300ms).
                  // CTA-first order (choreography.HERO_FANOUT_ORDER):
                  // the usable path gets the earliest slots.
                  const fanoutOrder = HERO_FANOUT_ORDER.findIndex((id) => id === jr.job.id);
                  const stagger = fanoutStaggerMs(jr.job.id);
                  if (now < heroFanoutOpenedAt + fanoutOrder * stagger) continue;
                } else if (heroTitleStartedAt === 0) {
                  heroTitleStartedAt = now;
                }
              } else {
                // Section fresh starts come only from the allocator
                // (computed above); a unit without an assignment
                // waits for seats — never self-starts. A STAGED unit
                // (nextAssigned from cross-wave staging) starts as
                // soon as a wave seat frees, with its think + travel
                // already done — startStep consumes the staged crew
                // via usingNext (no re-init, no second think beat).
                // The live seat count includes units started earlier
                // in this same pass, so fresh + staged can never
                // exceed the wave cap.
                const assigned = sectionAssignments.get(jr.job.id);
                if (assigned) {
                  // B11 belt-and-braces: the allocator already filters
                  // the pinned visual, but a pin engaging between
                  // allocation and start in the same frame must not
                  // slip through.
                  if (jr.job.id === 'flagship-visual' && isFlagshipPinned()) continue;
                  if (!startStep(jr, now, assigned)) continue;
                  continue;
                }
                if (jr.nextAssigned && jr.nextAssigned.length > 0) {
                  if (jr.job.id === 'flagship-visual' && isFlagshipPinned()) continue;
                  const startedNow = activeUnits.filter(
                    (j) => !j.done && (j.step != null || j.settleUntil != null || j.stepIndex > 0),
                  ).length;
                  if (startedNow >= SECTION_WAVE_MAX) continue;
                  if (!startStep(jr, now)) continue;
                  continue;
                }
                continue;
              }
            }
            startStep(jr, now);
          }
        }

        // ---- Cross-job pipeline staging (B1+B4 pace fix): while
        // the title runs solo, stage the fan-out jobs' first-step
        // crews (preAssignFirst above) so their think + travel hides
        // behind the solo. Triggered once the title's first step
        // exists; the crews are driven by the staged-crew pass below.
        // No wire appears, no step starts, no reveal fires before the
        // fan-out opens — staging moves cursors only.
        if (!buildHeld && buildingSection === 'hero' && !heroFanoutOpen) {
          const titleJr = jobs.find((j) => j.job.id === 'hero-title');
          if (titleJr && titleJr.step != null) {
            for (const jr of jobs) {
              if (jr.job.section !== 'hero' || jr.job.id === 'hero-title' || jr.done) continue;
              if (jr.step != null || jr.nextAssigned != null || jr.stepIndex > 0) continue;
              if (!jr.rect) continue;
              preAssignFirst(jr, now, jr.rect);
            }
          }
        }

        // ---- Settle beats: finished jobs linger their cursors at
        // the element before dispersing (see finishStep).
        if (!buildHeld) for (const jr of activeUnits) {
          if (jr.settleUntil == null || jr.done || !jr.rect) continue;
          if (now < jr.settleUntil) {
            for (const ci of jr.settleCursors) {
              const c = cursors[ci];
              const anchor = jobAnchor(jr.rect, c.slot, jr.settleCursors.length);
              const p = wobblePoint(anchor, c.phase, now, c.wobble);
              c.x = p.x;
              c.y = p.y;
            }
          } else {
            for (const ci of jr.settleCursors) releaseCursor(ci);
            jr.settleCursors = [];
            jr.settleUntil = null;
            // Watchdog arrivals stage a wire for their settle beat;
            // normal jobs already hid theirs in finishStep.
            const w = wireFor(jr.job.id);
            if (w) w.style.display = 'none';
            markDone(jr);
          }
        }

        // ---- Drive pre-staged fresh-job crews (cross-job pipeline):
        // a job with nextAssigned but no active step — and only a
        // FRESH job (stepIndex 0; a mid-flight chain job's carried set
        // is driven by its own step's block, never here) — is staged
        // for its first step. Drive its cursors toward the first
        // step's anchors; arrived ones wobble at the anchors while
        // they wait. Same drive the pipeline gives next-step crews.
        if (!buildHeld) for (const jr of activeUnits) {
          if (jr.step != null || jr.done || jr.stepIndex !== 0) continue;
          if (!jr.nextAssigned || !jr.rect) continue;
          const firstStep = jr.steps[0];
          if (!firstStep) continue;
          const jobIndex = ALL_UNITS.findIndex((j) => j.id === jr.job.id);
          const rect = jr.rect;
          driveCursors(
            jr.nextAssigned,
            (ci, slot) => travelTargetFor(jr, firstStep, slot, jr.nextAssigned!.length, rect),
            now,
            dtMs,
            dt,
            vw,
            vh,
            jobIndex,
            0,
            () => {},
          );
          jr.nextAssigned.forEach((ci) => {
            const c = cursors[ci];
            if (c.mode === 'work') {
              const anchor = jobAnchor(rect, c.slot, jr.nextAssigned!.length);
              const wp = wobblePoint(anchor, c.phase, now, c.wobble);
              c.x = wp.x;
              c.y = wp.y;
            }
          });
        }

        // ---- Advance build steps.
        if (!buildHeld) for (const jr of activeUnits) {
          const sr = jr.step;
          if (!sr || jr.done || !jr.el || !jr.rect) continue;
          const el = jr.el as HTMLElement;
          const rect = jr.rect;
          const jobIndex = ALL_UNITS.findIndex((j) => j.id === jr.job.id);

          driveCursors(
            sr.assigned,
            (ci, slot) => travelTargetFor(jr, sr.step, slot, sr.assigned.length, rect),
            now,
            dtMs,
            dt,
            vw,
            vh,
            jobIndex,
            jr.stepIndex,
            () => {
              if (!sr.started) {
                sr.started = true;
                sr.elapsed = 0;
                // Arrival confirms the reveal (B7): a provisional
                // reveal becomes real the moment a cursor arrives.
                jr.provisional = false;
              }
            },
            // Debate round 3, R2+R5 + round 4: merged-chain
            // continuation steps are intra-job hops (no 1000ms
            // floor, no two-hop split) — the crew is already at the
            // element, so only a short hop separates the steps.
            // Every other step keeps ordinary journey durations.
            CHAIN_MERGED_JOB_IDS.has(jr.job.id) && jr.stepIndex > 0,
          );
          // Early arrivals hover-wobble on their anchor until every
          // assigned cursor lands and the performance begins.
          for (const ci of sr.assigned) {
            const c = cursors[ci];
            if (c.mode === 'work' && !sr.started) {
              const anchor = jobAnchor(rect, c.slot, sr.assigned.length);
              const p = wobblePoint(anchor, c.phase, now, c.wobble);
              c.x = p.x;
              c.y = p.y;
            }
          }
          // En-route C1 (debate round 4, B7): a reveal-kind select
          // step reveals when the wire has been visible ≥300ms AND
          // ≥1 cursor is en route (travelling or arrived) — but NOT
          // before. The reveal is provisional until all cursors
          // arrive (see onAllArrived above); a dissolve before
          // arrival un-reveals and re-queues the unit.
          if (
            sr.step.verb === 'select' &&
            jr.job.kind === 'reveal' &&
            !jr.revealed &&
            jr.wirePlacedAt != null &&
            now - jr.wirePlacedAt >= WIRE_VISIBLE_FLOOR_MS &&
            sr.assigned.some((ci) => cursors[ci].mode === 'travel' || cursors[ci].mode === 'work')
          ) {
            revealJob(jr);
          }
          if (!sr.started) continue;

          // Pipeline (item 7): once the current performance is 20%
          // through, pre-assign the NEXT step's cursors so their
          // think + travel hides behind the running performance.
          // Performances stay strictly serial (one sr per job) and
          // no new job starts — only cursor travel overlaps.
          // Debate round 3, R1: the full next-step count is staged
          // (round-1 pipeline) — the round-2 deficit cap died with
          // the carry revert. Merged-chain phases (R4) stage
          // nothing: the chain set carries across draw→select→fill,
          // and a staged surplus overwritten at the boundary would
          // orphan (no step owns it).
          if (
            jr.stepIndex + 1 < jr.steps.length &&
            jr.nextAssigned == null &&
            !(CHAIN_MERGED_JOB_IDS.has(jr.job.id) &&
              CHAIN_CARRY_VERBS.has(sr.step.verb))
          ) {
            const p = sr.durMs > 0 ? sr.elapsed / sr.durMs : 1;
            if (p >= 0.2) {
              preAssignNext(jr, now, rect);
            }
          }
          // Drive pre-assigned cursors toward the next step's
          // targets; arrived ones wobble at the next anchors while
          // they wait (never frozen onlookers).
          if (jr.nextAssigned) {
            const nextStep = jr.steps[jr.stepIndex + 1];
            driveCursors(
              jr.nextAssigned,
              (ci, slot) => travelTargetFor(jr, nextStep, slot, jr.nextAssigned!.length, rect),
              now,
              dtMs,
              dt,
              vw,
              vh,
              jobIndex,
              jr.stepIndex + 1,
              () => {},
            );
            jr.nextAssigned.forEach((ci) => {
              const c = cursors[ci];
              if (c.mode === 'work') {
                const anchor = jobAnchor(rect, c.slot, jr.nextAssigned!.length);
                const wp = wobblePoint(anchor, c.phase, now, c.wobble);
                c.x = wp.x;
                c.y = wp.y;
              }
            });
          }

          // ---- Verb performances.
          const verb = sr.step.verb;
          sr.elapsed += dtMs;
          const dur = sr.durMs;
          let performanceDone = false;

          const wobbleAtAnchors = () => {
            for (const ci of sr.assigned) {
              const c = cursors[ci];
              const anchor = jobAnchor(rect, c.slot, sr.assigned.length);
              const p = wobblePoint(anchor, c.phase, now, c.wobble);
              c.x = p.x;
              c.y = p.y;
            }
          };

          if (verb === 'draw') {
            const p = Math.min(1, sr.elapsed / dur);
            const e = easeInOutExpo(p);
            const lead = cursors[sr.assigned[0]];
            const targetX = rect.left + 4 + (rect.width - 8) * e;
            const targetY = rect.top + 4 + (rect.height - 8) * e;
            if (lead) {
              lead.x = targetX;
              lead.y = targetY;
            }
            sr.drawX = springStep(sr.drawX, targetX, dt, 9);
            sr.drawY = springStep(sr.drawY, targetY, dt, 9);
            const w = wireFor(jr.job.id);
            if (w) {
              w.style.left = `${rect.left}px`;
              w.style.top = `${rect.top}px`;
              w.style.width = `${Math.max(0, sr.drawX - rect.left)}px`;
              w.style.height = `${Math.max(0, sr.drawY - rect.top)}px`;
            }
            const cornerE = Math.max(
              0,
              Math.min(1, (sr.drawX - (rect.left + 4)) / Math.max(1, rect.width - 8)),
            );
            // Debate round 3, R3 + round 4, B3: the concurrent clip
            // wipe tracks the wire — text reveals where the drawing
            // cursor has been, instead of waiting for wire completion
            // + fill-cursor arrival. Real content progressively, no
            // pop, no fake sketch. Applies to the hero title AND
            // every section 'wipe' headline.
            if (jr.job.id === 'hero-title' || jr.job.kind === 'wipe') {
              if (p >= 1 && cornerE > 0.99) {
                el.style.clipPath = '';
                jr.r3Done = true;
              } else if (
                // Round 4b, R4b-4 + round 4c fairness: progressive
                // wipe writes share a per-frame budget (max 4),
                // keyed by job id and served round-robin — a skipped
                // write retries within ceil(N/4) frames, never
                // stalls ~700ms then jumps. The terminal clear
                // above bypasses it.
                wipeBudget.tryWrite(
                  jr.job.id,
                  el.style.clipPath,
                  `inset(0 ${(1 - cornerE) * 100}% 0 0)`,
                )
              ) {
                el.style.clipPath = `inset(0 ${(1 - cornerE) * 100}% 0 0)`;
              }
            }
            // Supports work their own spread anchors (never the lead's
            // corner) and keep wobbling — no frozen onlookers.
            sr.assigned.forEach((ci, i) => {
              if (i === 0) return;
              const c = cursors[ci];
              const anchor = jobAnchor(rect, c.slot, sr.assigned.length);
              const wp = wobblePoint(anchor, c.phase, now, c.wobble);
              c.x = wp.x;
              c.y = wp.y;
            });
            if (p >= 1 && cornerE > 0.99) performanceDone = true;
          } else if (verb === 'select') {
            // 'reveal'-kind controls appear whole HERE at the latest
            // — the en-route gate above usually already revealed them
            // provisionally (wire ≥300ms + cursor en route); this is
            // the arrival confirmation for the case it did not fire.
            // Other kinds have nothing to reveal at this step.
            if (jr.job.kind === 'reveal' && !jr.revealed) revealJob(jr);
            const p = Math.min(1, sr.elapsed / dur);
            // Debate round 3, R4+R5: during a merged-chain select the
            // cursors are mid-hop to their fill anchors — wobbling
            // them at anchors would teleport the hopping cursors
            // back each frame. Only arrived ('work') cursors wobble;
            // hoppers are positioned by driveCursors.
            if (CHAIN_MERGED_JOB_IDS.has(jr.job.id)) {
              sr.assigned.forEach((ci) => {
                const c = cursors[ci];
                if (c.mode !== 'work') return;
                const anchor = jobAnchor(rect, c.slot, sr.assigned.length);
                const wp = wobblePoint(anchor, c.phase, now, c.wobble);
                c.x = wp.x;
                c.y = wp.y;
              });
            } else {
              wobbleAtAnchors();
            }
            if (p >= 1) {
              const w = wireFor(jr.job.id);
              if (w) w.classList.remove('wire-pulse');
              performanceDone = true;
            }
          } else if (verb === 'fill') {
            // Debate round 3, R3 + round 4, B3: the concurrent wipe
            // already ran during draw — the fill performance
            // completes at once (the arrival gate still applied;
            // only the redundant re-wipe is skipped). Applies to the
            // hero title AND every section 'wipe' headline.
            if ((jr.job.id === 'hero-title' || jr.job.kind === 'wipe') && jr.r3Done) {
              el.style.clipPath = '';
              performanceDone = true;
            } else {
              const p = Math.min(1, sr.elapsed / dur);
              // Round 4b, R4b-4 + round 4c fairness: progressive
              // wipe writes share a per-frame budget (max 4), keyed
              // by job id and served round-robin — a skipped write
              // retries within ceil(N/4) frames, never stalls ~700ms
              // then jumps. The p>=1 clear below bypasses it.
              if (
                wipeBudget.tryWrite(
                  jr.job.id,
                  el.style.clipPath,
                  `inset(0 ${100 * (1 - easeInOutExpo(p))}% 0 0)`,
                )
              ) {
                el.style.clipPath = `inset(0 ${100 * (1 - easeInOutExpo(p))}% 0 0)`;
              }
              wobbleAtAnchors();
              if (p >= 1) {
                el.style.clipPath = '';
                performanceDone = true;
              }
            }
          } else if (verb === 'type') {
            // Debate round 4, B2: per-line parallel typing. Each line
            // types on its own clock (~35ms/char with jitter, so a
            // ~35-char line lands in ~1.2s) with occasional backspace
            // corrections per line — never a paste, never the old
            // single-cursor pole. Abort-on-mode-change (item 12):
            // the text is React-owned. If the element's content no
            // longer matches what this step wrote, React re-rendered
            // it (a visitor-mode switch) — leave the full
            // current-mode text in place and finish the step. Never
            // fight React, never write stale text over new copy.
            const lines = sr.typeLines;
            if (!lines) {
              performanceDone = true;
            } else {
              const expected = lines.map((l) => l.text.slice(0, l.typed)).join('');
              if (el.textContent !== expected) {
                performanceDone = true;
              } else {
                let allDone = true;
                lines.forEach((line, li) => {
                  if (line.typed >= line.text.length) return;
                  allDone = false;
                  let n = 0;
                  while (now >= line.nextAt && line.typed < line.text.length && n < 2) {
                    if (line.typed > 3 && shouldCorrect(Math.random)) {
                      line.typed = Math.max(0, line.typed - (1 + Math.floor(Math.random() * 2)));
                    } else {
                      line.typed += 1;
                    }
                    line.nextAt = now + imperfectDelay(35, Math.random);
                    n += 1;
                  }
                  const span = el.querySelectorAll('.swarm-type-line')[li] as HTMLElement | undefined;
                  if (span) span.textContent = line.text.slice(0, line.typed);
                });
                if (allDone) performanceDone = true;
              }
            }
            // Every typing cursor sits at its OWN line's caret —
            // tip just past the caret, clear of finished glyphs.
            sr.assigned.forEach((ci, slot) => {
              const c = cursors[ci];
              const lineIndex = lines ? Math.min(slot, lines.length - 1) : 0;
              const typed = lines ? (lines[lineIndex]?.typed ?? 0) : sr.typeIdx;
              const pt = lines
                ? lineCaretPoint(el, lineIndex, typed)
                : caretPoint(el, typed);
              if (pt) {
                const cl = clampPoint(pt.x + 1, pt.y - 1, vw, vh, c.size);
                c.x = cl.x;
                c.y = cl.y;
              }
            });
          } else if (verb === 'line') {
            // Connector line-draw (debate round 4, B3): the wire
            // grows along the connector from its left end; the lead
            // cursor rides the growing tip. On completion the real
            // connector reveals whole (the wire hands off to it).
            const p = Math.min(1, sr.elapsed / dur);
            const e = easeInOutExpo(p);
            const lead = cursors[sr.assigned[0]];
            const tipX = rect.left + 2 + (rect.width - 4) * e;
            if (lead) {
              lead.x = tipX;
              lead.y = rect.top + rect.height / 2;
            }
            sr.drawX = springStep(sr.drawX, tipX, dt, 9);
            const w = wireFor(jr.job.id);
            if (w) {
              w.style.left = `${rect.left}px`;
              w.style.top = `${rect.top}px`;
              w.style.width = `${Math.max(0, sr.drawX - rect.left)}px`;
              w.style.height = `${rect.height}px`;
            }
            if (p >= 1) {
              revealJob(jr);
              performanceDone = true;
            }
          } else if (verb === 'term') {
            // Terminal demo (debate round 4, B10): types the
            // read-only command into the REAL input through the
            // REAL engine — never fake text. Idle gate on the first
            // frame: a focused input, recent visitor input, or
            // pre-existing visitor text SKIPS the demo (never
            // queued, never clobbering). Visitor focus mid-demo
            // aborts typing and submits instantly (full output).
            const input = jr.el as HTMLInputElement | null;
            if (!input) {
              performanceDone = true;
            } else if (sr.termIdx === 0) {
              // Round 4b, R4b-2: CONTINUOUS idle check from window
              // reveal to the first demo keystroke — not a single
              // sample at step start. Any focus, text, or visitor
              // interaction at/after the window reveal skips the
              // demo; the ~1.4s reveal→step race window is closed.
              // Runs every frame while termIdx === 0; once typing
              // starts the gate stops applying (mid-demo focus is
              // handled below).
              if (
                terminalDemoShouldSkip({
                  focused: document.activeElement === input,
                  inputValue: input.value,
                  lastUserAtMs: terminalLastUserAt,
                  windowRevealedAtMs: terminalWindowRevealedAt,
                  nowMs: now,
                  idleMs: TERMINAL_IDLE_MS,
                })
              ) {
                performanceDone = true;
              }
            }
            if (!performanceDone && input) {
              if (document.activeElement === input && sr.termIdx > 0) {
                // Round 4b, R4b-2 (mid-demo extension): the old
                // fast-forward restored the full demo command over
                // whatever the visitor typed. If the input holds
                // VISITOR text (non-empty, not a prefix of the demo
                // command), abort the demo and leave their text
                // alone; only pure demo text fast-forwards (case C).
                if (terminalDemoHasVisitorText(input.value, TERMINAL_DEMO_COMMAND)) {
                  performanceDone = true;
                } else {
                  terminalSwarmTyping = true;
                  setReactInputValue(input, TERMINAL_DEMO_COMMAND);
                  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
                  terminalSwarmTyping = false;
                  performanceDone = true;
                }
              } else if (terminalDemoHasVisitorText(input.value, TERMINAL_DEMO_COMMAND)) {
                // Round 4c (A3 residual clobber): the mid-demo
                // visitor-text guard must be focus-independent. A
                // visitor who types mid-demo then blurs lands here,
                // and the typing loop below would overwrite their
                // text with the demo prefix. Abort and leave their
                // text alone. Pure demo text (a prefix of the
                // command) still types on — the ambiguity is
                // accepted, as in the focused branch.
                performanceDone = true;
              } else {
                while (now >= sr.termNextAt && sr.termIdx < TERMINAL_DEMO_COMMAND.length) {
                  sr.termIdx += 1;
                  sr.termNextAt = now + imperfectDelay(60, Math.random);
                  terminalSwarmTyping = true;
                  setReactInputValue(input, TERMINAL_DEMO_COMMAND.slice(0, sr.termIdx));
                  terminalSwarmTyping = false;
                }
                const lead = cursors[sr.assigned[0]];
                if (lead) {
                  const estX = Math.min(
                    rect.left + 8 + sr.termIdx * 8,
                    rect.left + rect.width - 20,
                  );
                  lead.x = estX;
                  lead.y = rect.top + rect.height / 2;
                }
                if (sr.termIdx >= TERMINAL_DEMO_COMMAND.length) {
                  terminalSwarmTyping = true;
                  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
                  terminalSwarmTyping = false;
                  performanceDone = true;
                }
              }
            }
          } else if (verb === 'nudge') {
            const p = Math.min(1, sr.elapsed / dur);
            el.style.transform = `translateX(${5 * Math.sin(p * Math.PI * 2) * (1 - p * 0.5)}px)`;
            wobbleAtAnchors();
            if (p >= 1) {
              el.style.transform = '';
              performanceDone = true;
            }
          } else if (verb === 'marquee') {
            const p = Math.min(1, sr.elapsed / dur);
            const e = easeInOutExpo(p);
            const lead = cursors[sr.assigned[0]];
            const targetX = rect.left + 4 + (rect.width - 8) * e;
            const targetY = rect.top + 4 + (rect.height - 8) * e;
            if (lead) {
              lead.x = targetX;
              lead.y = targetY;
            }
            sr.drawX = springStep(sr.drawX, targetX, dt, 9);
            sr.drawY = springStep(sr.drawY, targetY, dt, 9);
            const m = marqueeRef.current;
            if (m) {
              m.style.left = `${rect.left}px`;
              m.style.top = `${rect.top}px`;
              m.style.width = `${Math.max(0, sr.drawX - rect.left)}px`;
              m.style.height = `${Math.max(0, sr.drawY - rect.top)}px`;
            }
            const cornerE = Math.max(
              0,
              Math.min(1, (sr.drawX - (rect.left + 4)) / Math.max(1, rect.width - 8)),
            );
            // Supports hold the far corner while the lead stretches the
            // marquee toward them — a different sub-part, not a trail.
            sr.assigned.forEach((ci, i) => {
              if (i === 0) return;
              const c = cursors[ci];
              const wp = wobblePoint(
                { x: rect.left + rect.width - 4, y: rect.top + rect.height - 4 },
                c.phase,
                now,
                c.wobble,
              );
              c.x = wp.x;
              c.y = wp.y;
            });
            if (p >= 1 && cornerE > 0.99) performanceDone = true;
          } else if (verb === 'buildin') {
            const p = Math.min(1, sr.elapsed / dur);
            const e = easeInOutExpo(p);
            // Round 4b, R4b-4 + round 4c fairness: progressive wipe
            // writes share a per-frame budget (max 4), keyed by job
            // id and served round-robin — a skipped write retries
            // within ceil(N/4) frames, never stalls ~700ms then
            // jumps. The p>=1 clear below bypasses it.
            if (
              wipeBudget.tryWrite(
                jr.job.id,
                el.style.clipPath,
                `inset(0 ${100 * (1 - e)}% 0 0)`,
              )
            ) {
              el.style.clipPath = `inset(0 ${100 * (1 - e)}% 0 0)`;
            }
            const label = el.querySelector('.mask-action__content') as HTMLElement | null;
            if (label) {
              label.style.opacity = String(e);
              label.style.transform = `translateY(${(1 - e) * 6}px)`;
            }
            wobbleAtAnchors();
            if (p >= 1) {
              el.style.clipPath = '';
              if (label) {
                label.style.opacity = '';
                label.style.transform = '';
              }
              performanceDone = true;
            }
          } else if (verb === 'drag') {
            const p = Math.min(1, sr.elapsed / dur);
            const lead = cursors[sr.assigned[0]];
            const chip = chipRef.current?.getBoundingClientRect();
            const chipCx = chip && chip.width > 0 ? chip.left + chip.width / 2 : vw / 2;
            const chipCy = chip && chip.width > 0 ? chip.top + chip.height / 2 : vh - 130;
            const destX = rect.left + rect.width / 2;
            const destY = rect.top + rect.height / 2;
            if (p < 0.25) {
              // Phase A: lead already travelled to the chip; hold it
              // there with a wobble while the ghost materialises.
              if (lead) {
                const wp = wobblePoint({ x: chipCx, y: chipCy }, lead.phase, now, lead.wobble);
                lead.x = wp.x;
                lead.y = wp.y;
              }
              const g = ghostRef.current;
              if (g) {
                g.style.display = 'block';
                g.style.opacity = String((p / 0.25) * 0.9);
                g.style.left = `${chipCx - 60}px`;
                g.style.top = `${chipCy - 16}px`;
                sr.ghostX = chipCx;
                sr.ghostY = chipCy;
              }
            } else {
              // Phase B: lead drags from chip to the button's centre;
              // the ghost trails it with a spring lag.
              const q = (p - 0.25) / 0.75;
              const e = easeInOutExpo(q);
              const lx = chipCx + (destX - chipCx) * e;
              const ly = chipCy + (destY - chipCy) * e;
              if (lead) {
                lead.x = lx;
                lead.y = ly;
              }
              sr.ghostX = springStep(sr.ghostX, lx, dt, 9);
              sr.ghostY = springStep(sr.ghostY, ly, dt, 9);
              const g = ghostRef.current;
              if (g) {
                g.style.left = `${sr.ghostX - 60}px`;
                g.style.top = `${sr.ghostY - 16}px`;
                g.style.opacity = q >= 0.95 ? String(Math.max(0, 0.9 * (1 - (q - 0.95) / 0.05))) : '0.9';
              }
            }
            sr.assigned.forEach((ci, i) => {
              if (i === 0) return;
              const c = cursors[ci];
              const anchor = jobAnchor(rect, c.slot, sr.assigned.length);
              const wp = wobblePoint(anchor, c.phase, now, c.wobble);
              c.x = wp.x;
              c.y = wp.y;
            });
            if (p >= 1) {
              const g = ghostRef.current;
              if (g) g.style.display = 'none';
              performanceDone = true;
            }
          } else if (verb === 'settle') {
            const p = Math.min(1, sr.elapsed / dur);
            // Overshoot settle: 0.94 → brief 1.03 swell → exactly 1.
            const scale = 1 + 0.05 * Math.sin(p * Math.PI * 2) * (1 - p) - 0.06 * (1 - p) * (1 - p);
            el.style.transform = `scale(${scale.toFixed(4)})`;
            wobbleAtAnchors();
            if (p >= 1) {
              el.style.transform = '';
              performanceDone = true;
            }
          }

          if (performanceDone) finishStep(jr);
        }

        // Drive watchdog arrival cursors (item 13): think → travel
        // to the job anchor; on arrival the reveal fires
        // (arrival-gated, C1) and the settle beat runs, after which
        // the settle block above marks the job done. Gated by
        // buildHeld: a suspended build moves nothing (the cap path
        // clears suspend before queueing, so it is unaffected).
        if (!buildHeld && watchdogInFlight.size > 0) {
          for (const [ci, jr] of Array.from(watchdogInFlight.entries())) {
            if (jr.done || !jr.rect) {
              watchdogInFlight.delete(ci);
              releaseCursor(ci);
            }
          }
          const live = Array.from(watchdogInFlight.entries());
          if (live.length > 0) {
            driveCursors(
              live.map(([ci]) => ci),
              (ci) => {
                const jr = watchdogInFlight.get(ci);
                const anchor = jr?.rect ? jobAnchor(jr.rect, 0, 1) : { x: 0, y: 0 };
                return anchor;
              },
              now,
              dtMs,
              dt,
              vw,
              vh,
              0,
              0,
              () => {
                for (const [ci, jr] of Array.from(watchdogInFlight.entries())) {
                  if (cursors[ci].mode !== 'work') continue;
                  watchdogInFlight.delete(ci);
                  revealJob(jr);
                  if (jr.rect) {
                    placeWire(jr.job.id, jr.rect);
                    const w = wireFor(jr.job.id);
                    if (w) w.classList.add('wire-pulse');
                  }
                  jr.settleUntil = now + HERO_SETTLE_MS;
                  jr.settleCursors = [ci];
                }
              },
            );
          }
        }

        // Idle cursors sit on THE BENCH: one neat row along the
        // bottom viewport edge, centered, holding their slots with
        // only a whisper bob. No random walk (that read as jitter),
        // no rect nudging (that fought the formation at edges).
        // Slots are viewport-relative, so scrolling can never move
        // the bench — detach-safe by construction. A released cursor
        // glides home on a normal journey, never teleports.
        cursors.forEach((c, i) => benchIdle(c, i, idleSlots, now, dtMs, dt));
      } else {
        // ---- ROAM MODE: tour the finished page — and arm/trigger
        // section builds (debate round 4, B3 + B10). Section builds
        // run in the build engine above; this branch owns their
        // lifecycle: arming, scrolled-past completion, triggering,
        // and pre-staging.
        const dialogOpen = !!document.querySelector('dialog[open]');
        // Round 4d, R4d-1: quiet auto-resume of ANY suspended section
        // (the section strand bug). Generalizes the R4b-1 hero fix:
        // a section suspended by a scroll-away resumes on ≥600ms
        // quiet through the existing onResume, with no in-view gate.
        // The trigger loop's suspended branch (below) requires the
        // scope top ≤80% vh, so a section suspended while the
        // visitor scrolls away can never satisfy that gate from the
        // visitor's new position while buildSuspended blocks every
        // other section — a deadlock (probed 4× by A2: scroll to
        // footer mid-hero-build → contact triggers → scroll back to
        // flagship → HUD frozen at "9 of 68", bench parked, only the
        // Resume pill recovers). Resuming off-screen is safe: the
        // cursors work on off-screen rects, invisible, and the
        // build-engine scrolled-past net completes a fully-above
        // section invisibly on the next frame. The dialog check
        // matches the trigger loop's gate. This runs before the
        // lifecycle below so the resumed build is visible to the
        // arm/trigger passes in this same frame; the trigger's
        // suspended branch stays as the in-view fallback.
        if (
          buildSuspended &&
          quietResumeDue({
            suspended: buildSuspended,
            nowMs: now,
            lastScrollAtMs: lastScrollAt,
            dialogOpen,
          })
        ) {
          onResume(now);
        }
        // ---- Section lifecycle (B3/B10).
        // 1) Arm: an untriggered section whose scope top is within
        // SECTION_ARM_PX below the viewport bottom is armed — its
        // gating class flips on, hiding its units until its crew
        // arrives. Arming is a hard visibility cut: it must never
        // happen while the section is being viewed (see below).
        const viewportTop = 0;
        for (const s of SECTION_ORDER) {
          if (s === 'hero') continue;
          const state = sectionState.get(s);
          const scope = document.querySelector(`.section-build-scope.section-${s}`);
          if (!scope || state !== 'untriggered') continue;
          const sr = scope.getBoundingClientRect();
          if (sr.top < vh + SECTION_ARM_PX && sr.bottom > viewportTop) {
            sectionState.set(s, 'armed');
            propsRef.current.onSectionArmed?.(s);
          }
        }
        // 2) Scrolled-past armed sections (never triggered, fully
        // above the viewport) complete invisibly, so a fast scroll
        // never strands a hidden section.
        for (const s of SECTION_ORDER) {
          if (s === 'hero') continue;
          if (sectionState.get(s) !== 'armed') continue;
          const scope = document.querySelector(`.section-build-scope.section-${s}`);
          if (!scope) continue;
          if (scope.getBoundingClientRect().bottom < 0) {
            for (const jr of jobs.filter((j) => j.job.section === s && !j.done)) {
              forceComplete(jr);
            }
            sectionState.set(s, 'done');
            propsRef.current.onSectionDone?.(s);
          }
        }
        // 3) Trigger: the topmost armed-or-suspended section in page
        // order, top ≤80% vh, intersects the viewport, ≥600ms quiet,
        // NO live gestures. NO "earlier sections done" gate: a visitor
        // who jumps ahead (nav anchor, End key, direct scroll) must
        // see the section they reached build — the gate stranded it
        // armed-but-hidden forever (probed: direct jump to contact
        // left it building=true, revealed=0 for 12s+). Only one
        // section builds at a time regardless (activeSection is
        // single, and this block runs only when it is null), so the
        // gate bought no concurrency protection. Earlier sections
        // skipped by a jump stay untriggered (visible, never hidden)
        // and build when the visitor scrolls back to them; armed
        // sections scrolled past complete via the net in (2).
        // Suspended sections resume through the existing resume path
        // (it re-stages wires for all step kinds incl. draw); armed
        // sections start fresh. A trigger is a one-way transition
        // into the build engine — it sets activeSection and returns
        // from this frame; the engine picks the build up next frame.
        // A suspended section resumes on scroll-back (quiet) — the
        // trigger's suspended branch is the resume path. The outer
        // gate therefore does NOT require !buildSuspended: a suspend
        // sets that flag, and requiring it here made the auto-resume
        // dead code (only the Resume pill could ever resume; probed:
        // a section suspended by a scroll-away sat armed-but-hidden
        // for 12s+ after scroll-back). While the flag is set, ONLY a
        // suspended section may trigger (a fresh start while a build
        // is paused would strand the paused one); a fresh start
        // requires the flag clear.
        if (activeSection == null && !dialogOpen && gestures.length === 0) {
          for (const s of SECTION_ORDER) {
            if (s === 'hero') continue;
            const state = sectionState.get(s);
            if (state !== 'armed' && state !== 'suspended') continue;
            if (buildSuspended && state !== 'suspended') continue;
            const scope = document.querySelector(`.section-build-scope.section-${s}`);
            if (!scope) continue;
            const sr = scope.getBoundingClientRect();
            if (sr.top > vh * 0.8 || sr.bottom <= 0) continue;
            if (now - lastScrollAt < 600) continue;
            if (state === 'suspended') {
              onResume(now);
            } else {
              sectionState.set(s, 'building');
              activeSection = s;
              hudSection = s;
              // Fresh unresolvable window for this section's units:
              // a unit that was unresolvable while untriggered carries
              // a stale `since` (>5s), and without this reset the
              // watchdog would force-complete it on the first frame
              // of its own build instead of giving it 5s to resolve.
              for (const jr of jobs) {
                if (jr.job.section === s) unresolvableSince.delete(jr.job.id);
              }
            }
            break;
          }
        }
        // 4) Pre-staging (B8, L6(a)): quiet, current in-view section
        // done, next section armed — place wires for its headline +
        // first lead unit only. The wires dissolve on scroll resume
        // (hideAllChrome clears prestagedWires) and are freed when
        // the section starts (startStep re-uses the pool slot).
        if (!scrolling && activeSection == null && !buildSuspended && !dialogOpen) {
          const doneSections = SECTION_ORDER.filter(
            (s) => s === 'hero' || sectionState.get(s) === 'done',
          );
          const nextArmed = SECTION_ORDER.find((s) => sectionState.get(s) === 'armed');
          if (doneSections.length > 0 && nextArmed) {
            const first = jobs
              .filter(
                (j) =>
                  j.job.section === nextArmed &&
                  !j.done &&
                  j.job.priority !== 'chip' &&
                  // B11: never pre-stage the pinned visual under a pin.
                  !(j.job.id === 'flagship-visual' && isFlagshipPinned()),
              )
              .sort((a, b) => {
                const pa = a.job.priority === 'headline' ? 0 : a.job.priority === 'lead' ? 1 : 2;
                const pb = b.job.priority === 'headline' ? 0 : b.job.priority === 'lead' ? 1 : 2;
                return pa - pb;
              })
              .slice(0, 2);
            for (const jr of first) {
              if (prestagedWires.has(jr.job.id)) continue;
              if (!jr.el || !jr.el.isConnected) jr.el = document.querySelector(jr.job.to);
              if (!jr.el) continue;
              const r = jr.el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0 || !isRectVisible(r, vh, vw)) continue;
              const w = wireFor(jr.job.id);
              if (!w) continue;
              placeWire(jr.job.id, r);
              prestagedWires.add(jr.job.id);
            }
          }
        }
        // ---- Tour candidate scan (B10 perf): event-driven, never
        // per frame — recomputed on scroll-settle or at most once
        // per 500ms; the cached list serves the frames between.
        const heroScope = document.querySelector('.hero-build-scope');
        let candidates: Array<{
          key: string;
          defId: string;
          el: Element;
          rect: DOMRect;
          inView: boolean;
        }> = [];
        if (scrollJustSettled || now - lastCandidateScanAt >= 500) {
          lastCandidateScanAt = now;
          ROAM_TARGETS.forEach((def) => {
            const els = document.querySelectorAll(def.selector);
            els.forEach((el, idx) => {
              if (heroScope && heroScope.contains(el)) return;
              const rect = el.getBoundingClientRect();
              if (!(rect.width > 0 && rect.height > 0)) return;
              // Eligible only while at least partly in the viewport.
              // The old ±200px near band let gestures start toward
              // targets that had already scrolled past.
              if (!isRectVisible(rect, vh, vw)) return;
              candidates.push({
                key: `${def.id}:${idx}`,
                defId: def.id,
                el,
                rect,
                inView: isRectVisible(rect, vh, vw),
              });
            });
          });
          cachedCandidates = candidates;
        } else {
          candidates = cachedCandidates;
        }
        // One gesture per scroll pause (item 9): a scroll→quiet
        // transition opens a fresh pause (token + cooldown-fresh
        // pick + cleared failure set + yielded pauses forgiven).
        if (scrollJustSettled) {
          pauseToken = true;
          pauseFresh = true;
          stationaryFirstPick = true;
          yieldSpentPause = false;
          pauseFailedKeys.clear();
        }
        // Gesture-end quiet refill: after the tour clears and 600ms
        // of quiet pass, the next pause opens — so a stationary page
        // keeps touring one gesture at a time. Never as a
        // replacement for a yielded pause.
        if (prevGestureCount > 0 && gestures.length === 0) lastGestureEndAt = now;
        if (
          gestures.length === 0 &&
          !yieldSpentPause &&
          now >= yieldUntil &&
          lastGestureEndAt > 0 &&
          now - lastGestureEndAt >= 600
        ) {
          pauseToken = true;
          // Debate round 2, B7: a fresh pick cycle re-validates
          // live at pick time, so a failed pick from an earlier
          // pause must not starve later pauses — the set used to
          // clear only on scroll-settle, which let a stationary
          // page sit ringless after one bad pick round.
          pauseFailedKeys.clear();
        }
        prevGestureCount = gestures.length;

        // Detach rule (item 14): interaction dissolves ALL gestures;
        // scrolling dissolves ALL gestures immediately — no surface
        // is exempt anymore. Nothing here lets a cursor follow
        // scrolling content upward.
        const yielding = now < yieldUntil || dialogOpen;
        if (yielding) {
          // Cursors drift aside; rings hide; gestures dissolve.
          const hadGestures = gestures.length > 0;
          for (const g of gestures) {
            for (const ci of g.assigned) releaseCursor(ci);
            const ring = ringRefs.current[g.ringIndex];
            if (ring) ring.style.display = 'none';
          }
          gestures = [];
          // A pause spent by a yielded gesture gets no replacement.
          if (hadGestures && now < yieldUntil) yieldSpentPause = true;
          benchLeanTarget = { x: 0, y: 0 };
        } else if (scrolling) {
          for (const g of gestures) {
            for (const ci of g.assigned) releaseCursor(ci);
            const ring = ringRefs.current[g.ringIndex];
            if (ring) ring.style.display = 'none';
          }
          gestures = [];
          benchLeanTarget = { x: 0, y: 0 };
        } else {
          const activeKeys = new Set(gestures.map((g) => g.key));
          // Eligibility (items 9 + 13): substantially visible only
          // (≥50% of height or ≥120 px), minus picks that already
          // failed validation this pause.
          const eligible = candidates.filter(
            (c) => isGestureEligible(c.rect, vw, vh) && !pauseFailedKeys.has(c.key),
          );
          let ranked = rankRoamTargets(
            eligible.map((c) => ({
              key: c.key,
              defId: c.defId,
              inView: c.inView,
              sinceVisitedMs:
                visitedAt.has(c.key) ? now - (visitedAt.get(c.key) ?? 0) : Infinity,
              // Per-visit cooldown: the gate for this pick varies with
              // how many times the target has been visited, so returns
              // never tick on a fixed 12s clock.
              cooldownMs: roamCooldownMs(
                c.key.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0),
                visitCounts.get(c.key) ?? 0,
              ),
              active: activeKeys.has(c.key),
            })),
            MAX_CONCURRENT_FOCUS,
          );
          // Fresh-pause fallback (frame condition, item 9): if the
          // tour would otherwise sit dead because every in-view
          // target is still on cooldown, allow ONE pick ignoring
          // cooldown — once per pause, only when ranked is empty.
          if (pauseFresh) {
            if (ranked.length === 0) {
              const fallback = eligible.find((c) => !activeKeys.has(c.key));
              if (fallback) {
                ranked = [
                  {
                    key: fallback.key,
                    defId: fallback.defId,
                    inView: fallback.inView,
                    sinceVisitedMs: Infinity,
                    active: false,
                  },
                ];
              }
            }
            pauseFresh = false;
          }
          // Assign new gestures: one per pause (item 9), and during
          // the curtain call only the first gesture may launch —
          // later allocations wait for re-seating (item 8).
          const curtainBlocking = now < curtainCallUntil && curtainFirstDone;
          const usedRings = new Set(gestures.map((g) => g.ringIndex));
          // Debate round 3, R10: the floor. The FIRST gesture of a
          // stationary stretch fires promptly (stationaryFirstPick,
          // set by a scroll→quiet transition); SUBSEQUENT gestures
          // need ≥6s of true quiet since the previous gesture
          // cleared — lastGestureEndAt is stamped when the tour
          // clears, after the 220ms bubble fade, so the quiet window
          // already excludes the fade. The gestures.length === 0
          // gate is explicit: a pick never overlaps a live gesture.
          const subsequentQuietOk =
            stationaryFirstPick || now - lastGestureEndAt >= ROAM_SUBSEQUENT_QUIET_MS;
          // Debate round 4, B3: no tour gestures while a section
          // builds — the build engine owns the cursors then. And no
          // tour gesture while a section is armed-and-in-view waiting
          // to trigger: the trigger requires gestures.length === 0,
          // so a gesture launched here would block the section's
          // build for its whole lifetime (probed: ~6s on a direct
          // jump to contact, the section sitting hidden). The build
          // takes priority over the tour; the tour resumes once the
          // section is done (or the visitor scrolls away).
          let triggerReady = false;
          for (const s of SECTION_ORDER) {
            if (s === 'hero') continue;
            const st = sectionState.get(s);
            if (st !== 'armed' && st !== 'suspended') continue;
            const sc = document.querySelector(`.section-build-scope.section-${s}`);
            if (!sc) continue;
            const r = sc.getBoundingClientRect();
            if (r.top <= vh * 0.8 && r.bottom > 0) { triggerReady = true; break; }
          }
          if (pauseToken && !curtainBlocking && gestures.length === 0 && subsequentQuietOk && activeSection == null && !triggerReady) {
            for (const pick of ranked) {
              if (gestures.length >= MAX_CONCURRENT_FOCUS) break;
              if (activeKeys.has(pick.key)) continue;
              const cand = candidates.find((c) => c.key === pick.key);
              if (!cand) continue;
              // Gesture-start re-validation (item 14): live rect,
              // right now — a moved or ineligible target dissolves
              // the pick, never launches a chase. A failed pick does
              // not spend the pause; the next candidate may try.
              const liveRect = cand.el.getBoundingClientRect();
              if (!isGestureEligible(liveRect, vw, vh)) {
                pauseFailedKeys.add(pick.key);
                continue;
              }
              const idle = cursors
                .map((c, i) => (c.mode === 'park' || c.mode === 'standby' ? i : -1))
                .filter((i) => i >= 0);
              // ONE cursor per gesture: two arrows on one ring read as a
              // commander + wingman. Other cursors keep their own plans.
              const taken = new Set(gestures.flatMap((gg) => gg.assigned));
              const assigned = allocateGestureCursors(idle, taken);
              if (assigned.length === 0) break;
              const ringIndex = [0, 1].find((r) => !usedRings.has(r)) ?? 0;
              usedRings.add(ringIndex);
              const visitCount = (visitCounts.get(pick.key) ?? 0) + 1;
              visitCounts.set(pick.key, visitCount);
              const g: RoamGesture = {
                key: pick.key,
                defId: pick.defId,
                el: cand.el,
                assigned,
                arrived: 0,
                dwellElapsed: 0,
                dwellDur: roamDwellMs(
                  pick.key.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0),
                  visitCount,
                ),
                ringIndex,
                bubbleShown: false,
                visitCount,
                edgeX: 0,
                edgeY: 0,
                edgeSet: false,
                edgeSide: null,
                lastBubbleCheckAt: 0,
                neighborRects: nearbyInteractiveRects(liveRect),
                silent: false,
              };
              gestures.push(g);
              // Lean (item 14): one-shot from the gesture's viewport
              // quadrant at gesture start, never tracked.
              benchLeanTarget = benchLeanForQuadrant(
                liveRect.left + liveRect.width / 2,
                liveRect.top + liveRect.height / 2,
                vw,
                vh,
              );
              // Synchronous brighten (item 9): the swarm lights up
              // the frame the gesture departs.
              roamDimFactor = 1;
              pauseToken = false;
              // Debate round 3, R10: any launch spends the stretch's
              // first pick — the next gesture faces the 6s floor.
              stationaryFirstPick = false;
              if (now < curtainCallUntil) curtainFirstDone = true;
              assigned.forEach((ci, slotIdx) => {
                const c = cursors[ci];
                c.jobId = null;
                c.roamKey = pick.key;
                c.slot = slotIdx;
                c.mode = 'think';
                c.benchReturn = false;
                c.thinkElapsed = 0;
                c.thinkDur = c.thinkMs * 0.7;
                // Think-center is wherever the cursor already is, UNLESS
                // that point sits inside the target's rect — then nudge
                // it just outside the nearest edge, so even the
                // pre-travel hover reads as pointing, not blocking.
                const tr = cand.el.getBoundingClientRect();
                const nudged = nudgeOutOfRects({ x: c.x, y: c.y }, [tr], c.size + 10);
                c.thinkCx = nudged.x;
                c.thinkCy = nudged.y;
              });
              // One gesture per pause (item 9): the token is spent
              // by the first launch. The old loop kept iterating
              // ranked (up to MAX_CONCURRENT_FOCUS = 2) and launched
              // a second gesture in the same frame — probe showed
              // two simultaneous rings after one pause.
              break;
            }
          }

          // Debate round 2, B5: FORCE one first tour gesture from
          // the formation inside the curtain gap. The normal launch
          // above finds nothing at scrollY 0 — hero elements are
          // not roam candidates and nothing else is in view — so
          // round 1 showed zero rings in a 15s post-wave watch.
          // If the curtain window is open, the first gesture is
          // still owed, and the pause token is unspent, ring a
          // hero element in view — SILENT (no narration line
          // exists for the hero, and item 10 bans process talk).
          // Later allocations still wait for re-seating via
          // curtainBlocking, and the departing cursor is
          // exclusively owned (formation-first pick, token spent
          // here, exactly one launch).
          if (
            pauseToken &&
            now < curtainCallUntil &&
            !curtainFirstDone &&
            gestures.length < MAX_CONCURRENT_FOCUS
          ) {
            const heroSelectors = ['#hero-title', '.hero-identity', '.hero-actions > a:first-child'];
            let heroEl: Element | null = null;
            let heroRect: DOMRect | null = null;
            for (const sel of heroSelectors) {
              const el = document.querySelector(sel);
              if (!el || !el.isConnected) continue;
              const r = el.getBoundingClientRect();
              if (r.width <= 0 || r.height <= 0) continue;
              if (!isRectVisible(r, vh, vw)) continue;
              // Actually visible, not just laid out: App drops
              // .building on the next React commit after markDone,
              // so a frame-early pick would ring a hidden element.
              if (getComputedStyle(el).visibility === 'hidden') continue;
              heroEl = el;
              heroRect = r;
              break;
            }
            if (heroEl && heroRect) {
              const idle = cursors
                .map((c, i) => (c.mode === 'park' || c.mode === 'standby' ? i : -1))
                .filter((i) => i >= 0);
              const taken = new Set(gestures.flatMap((gg) => gg.assigned));
              const ordered = [
                ...idle.filter((ci) => curtainSeated.has(ci)),
                ...idle.filter((ci) => !curtainSeated.has(ci)),
              ];
              const assigned = allocateGestureCursors(ordered, taken);
              if (assigned.length > 0) {
                const forceRings = new Set(gestures.map((g) => g.ringIndex));
                const ringIndex = [0, 1].find((r) => !forceRings.has(r)) ?? 0;
                const g: RoamGesture = {
                  key: 'curtain-hero',
                  defId: 'curtain-hero',
                  el: heroEl,
                  assigned,
                  arrived: 0,
                  dwellElapsed: 0,
                  dwellDur: roamDwellMs(
                    'curtain-hero'.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0),
                    1,
                  ),
                  ringIndex,
                  bubbleShown: false,
                  visitCount: 1,
                  edgeX: 0,
                  edgeY: 0,
                  edgeSet: false,
                  edgeSide: null,
                  lastBubbleCheckAt: 0,
                  neighborRects: nearbyInteractiveRects(heroRect),
                  silent: true,
                };
                gestures.push(g);
                benchLeanTarget = benchLeanForQuadrant(
                  heroRect.left + heroRect.width / 2,
                  heroRect.top + heroRect.height / 2,
                  vw,
                  vh,
                );
                roamDimFactor = 1;
                pauseToken = false;
                // Debate round 3, R10: the curtain gesture is the
                // stretch's first pick — later gestures face the
                // 6s floor.
                stationaryFirstPick = false;
                curtainFirstDone = true;
                assigned.forEach((ci, slotIdx) => {
                  const c = cursors[ci];
                  c.jobId = null;
                  c.roamKey = 'curtain-hero';
                  c.slot = slotIdx;
                  c.mode = 'think';
                  c.benchReturn = false;
                  c.thinkElapsed = 0;
                  c.thinkDur = c.thinkMs * 0.7;
                  const nudged = nudgeOutOfRects({ x: c.x, y: c.y }, [heroRect!], c.size + 10);
                  c.thinkCx = nudged.x;
                  c.thinkCy = nudged.y;
                });
              }
            }
          }

          // Advance gestures: think → travel → dwell with ring.
          gestures = gestures.filter((g) => {
            const rect = g.el.getBoundingClientRect();
            // Liveness rule: the gesture dies the moment its target
            // fully leaves the viewport — not 200px later. The old
            // near-band is what let rings + cursors keep pointing up
            // at frames that had already passed.
            const rectLive =
              rect.width > 0 &&
              rect.height > 0 &&
              isRectVisible(rect, vh, vw);
            if (!rectLive) {
              for (const ci of g.assigned) releaseCursor(ci);
              const ring = ringRefs.current[g.ringIndex];
              if (ring) ring.style.display = 'none';
              visitedAt.set(g.key, now);
              return false;
            }
            // Debate round 2, B4: the anchor + bubble avoid set —
            // launch-captured nearby interactive rects plus other
            // roam candidates' rects. Array ops only (the DOM scan
            // happened once at launch), so this per-frame merge
            // adds no sensing work.
            const gestureAvoid: DOMRect[] = [
              ...g.neighborRects,
              ...candidates.filter((c) => c.el !== g.el).map((c) => c.rect),
            ];
            let allWork = true;
            g.assigned.forEach((ci, slot) => {
              const c = cursors[ci];
              if (c.mode === 'think' || c.mode === 'travel') {
                // Drive one cursor toward its gesture anchor: the
                // anchor sits OUTSIDE the target's edge (never on the
                // content) — the ring frames the element, the cursor
                // points at it from beside it.
                if (c.mode === 'think') {
                  c.thinkElapsed += dtMs;
                  const p = thinkPoint({ x: c.thinkCx, y: c.thinkCy }, c.phase, c.thinkElapsed, c.thinkVar);
                  c.x = p.x;
                  c.y = p.y;
                  if (c.thinkElapsed >= c.thinkDur) {
                    const edge = edgeAnchorAvoiding(
                      rect,
                      { x: c.x, y: c.y },
                      c.size + 10,
                      vw,
                      vh,
                      gestureAvoid,
                      c.size,
                    );
                    const to = clampPoint(edge.x, edge.y, vw, vh, c.size);
                    // The destination is frozen at planning: scrolling
                    // dissolves the gesture outright, so travel must
                    // never follow a moving target.
                    beginJourney(c, to, ci * 131 + slot * 17, false);
                  }
                } else {
                  const prevX = c.x;
                  const prevY = c.y;
                  c.travelElapsed += dtMs;
                  const t = Math.min(1, c.travelElapsed / c.travelDur);
                  const p = c.path
                    ? journeyPathPointWithOvershoot(c.path, t, c.overshoot)
                    : { x: c.toX, y: c.toY };
                  // Frozen path, no live re-target: scrolling dissolves
                  // the gesture outright (see yielding), so travel
                  // must never translate toward a moving target — that
                  // translation is exactly what read as chasing a
                  // passed frame. Arrival still captures its dwell
                  // edge from the live rect below.
                  let nx = p.x;
                  let ny = p.y;
                  if (c.wanderAmp > 0 && t > 0 && t < 1) {
                    const dx = c.toX - c.fromX;
                    const dy = c.toY - c.fromY;
                    const len = Math.hypot(dx, dy) || 1;
                    const swell = wanderOffset(t, c.wanderAmp);
                    nx += (-dy / len) * swell;
                    ny += (dx / len) * swell;
                  }
                  c.x = nx;
                  c.y = ny;
                  if (dt > 0) {
                    c.velX = (c.x - prevX) / dt;
                    c.velY = (c.y - prevY) / dt;
                  }
                  if (t >= 1) {
                    // Land on the translated point, never back on the
                    // frozen destination (see the build driver).
                    c.x = nx;
                    c.y = ny;
                    c.mode = 'work';
                    // Capture the dwell edge once, at arrival: the
                    // cursor wobbles around this outside point for
                    // the whole dwell, never on the content. The side
                    // is remembered so the point tracks the live rect.
                    // Debate round 2, B4: the capture avoids
                    // neighboring interactive elements, so the dwell
                    // cursor never parks on a different button than
                    // the ringed target.
                    const edge = edgeAnchorAvoiding(
                      rect,
                      { x: c.x, y: c.y },
                      c.size + 10,
                      vw,
                      vh,
                      gestureAvoid,
                      c.size,
                    );
                    g.edgeX = edge.x;
                    g.edgeY = edge.y;
                    g.edgeSide = edgeSideFor(rect, { x: c.x, y: c.y });
                    g.edgeSet = true;
                  }
                }
              }
              if (c.mode !== 'work') allWork = false;
            });
            if (!allWork) return true;
            // Detach rule: if the remembered edge side leaves the
            // viewport (scroll or resize), END the gesture — never
            // re-anchor to a boundary point. Boundary parking is
            // what read as chasing a passed frame.
            if (g.edgeSet && g.edgeSide) {
              const ci0 = g.assigned[0];
              if (ci0 !== undefined) {
                const c0 = cursors[ci0];
                if (!edgeSideInView(rect, g.edgeSide, c0.size + 10, vw, vh)) {
                  for (const ci of g.assigned) releaseCursor(ci);
                  const ring0 = ringRefs.current[g.ringIndex];
                  if (ring0) ring0.style.display = 'none';
                  visitedAt.set(g.key, now);
                  return false;
                }
              }
            }
            // Dwell begins: the pointing cursor speaks. Project cards
            // get their real name (read from the card itself) + a short
            // rotating clause; other targets get their narration line.
            // Neighbors count too: a bubble parked on the card next
            // to the pointed one still blocks readable content, so
            // the picker avoids the merged gesture avoid set (other
            // candidates + launch-captured nearby interactive
            // elements) — the same set the re-validation below uses.
            const neighborRects = gestureAvoid;
            // Debate round 4, B9: at most ONE bubble on screen — the
            // lead gesture's (ringIndex 0). A second ring never
            // speaks; it points in silence.
            if (!g.silent && !g.bubbleShown && g.ringIndex === 0) {
              g.bubbleShown = true;
              const ci = g.assigned[0];
              if (ci !== undefined) {
                const line =
                  g.defId === 'project-slice'
                    ? projectBubble(
                        (g.el.querySelector('.project-slice-hit strong') as HTMLElement | null)
                          ?.textContent?.trim() ?? null,
                        g.visitCount,
                      )
                    : bubbleLineFor(g.defId, g.visitCount);
                // Let long lines be read: a short dwell must not cut
                // the bubble off mid-sentence.
                g.dwellDur = Math.max(g.dwellDur, bubbleReadMs(line));
                showBubble(ci, line, rect, neighborRects);
                g.lastBubbleCheckAt = now;
              }
            }
            // Dwelling: ring follows the live rect; sweep fills with dwell.
            // The cursor wobbles around its captured OUTSIDE edge point
            // (never on the content); if the edge was never captured
            // (defensive), compute it now from the live rect.
            const ring = ringRefs.current[g.ringIndex];
            if (ring) {
              ring.style.display = 'block';
              ring.style.left = `${rect.left - 10}px`;
              ring.style.top = `${rect.top - 10}px`;
              ring.style.width = `${rect.width + 20}px`;
              ring.style.height = `${rect.height + 20}px`;
              const sweep = ring.querySelector('.roam-sweep') as HTMLElement | null;
              if (sweep) {
                const q = Math.min(1, g.dwellElapsed / g.dwellDur);
                sweep.style.transform = `scaleX(${easeInOutExpo(q).toFixed(3)})`;
              }
            }
            for (const ci of g.assigned) {
              const c = cursors[ci];
              if (!g.edgeSet) {
                const edge = edgeAnchorAvoiding(
                  rect,
                  { x: c.x, y: c.y },
                  c.size + 10,
                  vw,
                  vh,
                  gestureAvoid,
                  c.size,
                );
                g.edgeX = edge.x;
                g.edgeY = edge.y;
                g.edgeSide = edgeSideFor(rect, { x: c.x, y: c.y });
                g.edgeSet = true;
              } else if (g.edgeSide) {
                // Track the live rect: resize moves the target, so a
                // captured edge point would go stale and end up
                // sitting on the content. The side stays fixed (no
                // flips); if the side leaves the viewport, the
                // gesture already ended above — this branch only
                // ever sees in-view sides.
                const live = edgePointForSide(rect, g.edgeSide, c.size + 10);
                g.edgeX = live.x;
                g.edgeY = live.y;
              }
              const p = wobblePoint({ x: g.edgeX, y: g.edgeY }, c.phase, now, c.wobble);
              c.x = p.x;
              c.y = p.y;
            }
            // Throttled bubble re-validation (item 11): the cursor
            // wobbles and the target tracks the live rect, so a
            // placement that was right at dwell start can go wrong
            // mid-dwell. Re-check every 500ms and correct class +
            // offsets WITHOUT touching opacity (no flicker).
            const ci0 = g.assigned[0];
            if (!g.silent && g.bubbleShown && ci0 !== undefined && now - g.lastBubbleCheckAt >= 500) {
              g.lastBubbleCheckAt = now;
              const style = bubbleStyleFor(ci0, rect, neighborRects);
              const b = bubbleRefs.current[ci0];
              if (b) {
                const sideClass = b.classList.contains('bubble-left')
                  ? 'left'
                  : b.classList.contains('bubble-above')
                    ? 'above'
                    : b.classList.contains('bubble-below')
                      ? 'below'
                      : 'right';
                if (
                  style.side !== sideClass ||
                  style.left !== b.style.left ||
                  style.top !== b.style.top
                ) {
                  applyBubbleStyle(ci0, style);
                }
              }
            }
            g.dwellElapsed += dtMs;
            if (g.dwellElapsed >= g.dwellDur) {
              for (const ci of g.assigned) releaseCursor(ci);
              if (ring) ring.style.display = 'none';
              visitedAt.set(g.key, now);
              return false;
            }
            return true;
          });
          // Lean returns to slot when the tour clears (item 14).
          if (gestures.length === 0) benchLeanTarget = { x: 0, y: 0 };
        }
        // Idle cursors sit on THE BENCH (same rule as build idle):
        // viewport-relative slots, whisper bob, glide home on
        // release. No walk, no rect nudging, no near-gesture ring.
        cursors.forEach((c, i) => benchIdle(c, i, idleSlots, now, dtMs, dt));
      }

      // ---- Render cursors + dasher trails.
      cursors.forEach((c, i) => {
        const el = cursorRefs.current[i];
        if (el) {
          // Seated presence (debate round 2, B3): ghost by
          // bench-band POSITION, not by mode — a think/travel
          // cursor staged at its bench slot ghosts like a parked
          // one, and a working cursor far from its slot never
          // does. Ghost-dim (scroll / text) times roam-dim
          // (between gestures), with the ~85% ghost scale.
          // Round 4b, R4b-3: staged crews stay invisible (the fade
          // multiplies the seated ghost, and replaces the plain 1).
          const seated = isSeatedAtBench(c.x, c.y, bench[i].x, bench[i].y);
          const fade = stagedFadeFor(i);
          el.style.transform = seated
            ? `translate3d(${c.x}px, ${c.y}px, 0) scale(${ghostScale.toFixed(3)})`
            : `translate3d(${c.x}px, ${c.y}px, 0)`;
          el.style.opacity = seated
            ? String(0.85 * ghostFactor * (mode === 'roam' ? roamDimFactor : 1) * fade)
            : String(fade);
        }
        if (c.archetype === 'dasher') {
          const ghosts = trailRefs.current[i];
          if (ghosts) {
            if (c.mode === 'travel') {
              c.trail.unshift({ x: c.x, y: c.y });
              if (c.trail.length > 6) c.trail.pop();
              const spots: Array<{ g: HTMLSpanElement | null; h: { x: number; y: number } | undefined; o: string }> = [
                { g: ghosts[0] ?? null, h: c.trail[2], o: '0.22' },
                { g: ghosts[1] ?? null, h: c.trail[4], o: '0.10' },
              ];
              for (const s of spots) {
                if (!s.g) continue;
                if (s.h) {
                  s.g.style.transform = `translate3d(${s.h.x - c.x}px, ${s.h.y - c.y}px, 0)`;
                  s.g.style.opacity = s.o;
                } else {
                  s.g.style.opacity = '0';
                }
              }
            } else {
              for (const g of ghosts) if (g) g.style.opacity = '0';
            }
          }
        }
      });

      // Bench baseline: faint hairline under the formation, spanning
      // the full bench width, shown only while at least one cursor
      // is seated. It marks the bench as a fixture, so its width
      // stays put as cursors fly out and glide back.
      const benchLine = benchLineRef.current;
      if (benchLine) {
        // During the regroup cloud the formation is not at the bench,
        // so the hairline hides (it marks the bench, not the cloud).
        // The line also rises with the footer lift (same benchLift).
        if (!cursors.some((c) => c.mode === 'park') || regrouping) {
          benchLine.style.display = 'none';
        } else {
          const left = Math.min(...bench.map((s) => s.x));
          const right = Math.max(...bench.map((s, i) => s.x + cursors[i].size));
          benchLine.style.display = 'block';
          benchLine.style.left = `${left - 12}px`;
          benchLine.style.width = `${right - left + 24}px`;
          benchLine.style.top = `${vh - BENCH_BOTTOM_MARGIN + 6 - benchLiftPx}px`;
          // The line ghosts with the bench (item 1).
          benchLine.style.opacity = String(0.55 * ghostFactor);
        }
      }
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      for (const t of bubbleHideTimers) if (t) clearTimeout(t.id);
      if (programmaticTimer) clearTimeout(programmaticTimer);
      document.removeEventListener('focusin', onTerminalFocusIn);
      document.removeEventListener('input', onTerminalInput);
      window.removeEventListener('swarm-skip', onSkip);
      window.removeEventListener('swarm-reset', onReset);
      window.removeEventListener('swarm-resume', onResumeEvent);
      window.removeEventListener('pointerdown', onYield);
      window.removeEventListener('keydown', onYield);
      window.removeEventListener('wheel', onWheelActivity);
      window.removeEventListener('scroll', onScrollActivity);
    };
  }, []);

  return (
    <div className="swarm-layer" aria-hidden="true">
      {/* Bench baseline: faint hairline grounding the parked
          formation. Positioned imperatively each frame; paints
          below the cursors (JSX order). */}
      <div ref={benchLineRef} className="swarm-bench-line" aria-hidden="true" />
      {Array.from({ length: SWARM_SIZE }, (_, i) => {
        const size = cursorSize(i);
        const color = cursorColor(i);
        const isDasher = actorProfile(i).archetype === 'dasher';
        return (
          <div
            key={i}
            ref={(node) => {
              cursorRefs.current[i] = node;
            }}
            className="swarm-cursor"
            style={{ width: size, height: size }}
          >
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
              <path d="M0 0l8 20 4-8 8-4z" fill={color} stroke={CURSOR_OUTLINE} strokeWidth="2" />
            </svg>
            <div
              ref={(node) => {
                bubbleRefs.current[i] = node;
              }}
              className="swarm-bubble"
            />
            {isDasher &&
              [0, 1].map((g) => (
                <span
                  key={g}
                  ref={(node) => {
                    trailRefs.current[i] = trailRefs.current[i] ?? [];
                    trailRefs.current[i][g] = node;
                  }}
                  className="swarm-trail"
                  aria-hidden="true"
                >
                  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M0 0l8 20 4-8 8-4z" fill={color} stroke={CURSOR_OUTLINE} strokeWidth="1.5" />
                  </svg>
                </span>
              ))}
          </div>
        );
      })}
      {/* One overlay wireframe per hero job (draw/select frames). */}
      {HERO_JOBS.map((job, idx) => (
        <div
          key={job.id}
          ref={(node) => {
            wireRefs.current[idx] = node;
          }}
          className="swarm-wireframe"
          style={{ display: 'none' }}
        >
          <i className="wf-handle tl" />
          <i className="wf-handle tr" />
          <i className="wf-handle bl" />
          <i className="wf-handle br" />
        </div>
      ))}
      {/* Section wire pool (debate round 4, B3): 10 divs shared by
          all section units — allocated per step, freed on finish.
          Pre-staged wires use the same pool. */}
      {Array.from({ length: 10 }, (_, slot) => (
        <div
          key={`section-wire-${slot}`}
          ref={(node) => {
            sectionWireRefs.current[slot] = node;
          }}
          className="swarm-wireframe"
          style={{ display: 'none' }}
        >
          <i className="wf-handle tl" />
          <i className="wf-handle tr" />
          <i className="wf-handle bl" />
          <i className="wf-handle br" />
        </div>
      ))}
      {/* Marquee selection square for the Explore CTA. */}
      <div
        ref={marqueeRef}
        className="swarm-marquee"
        style={{ display: 'none' }}
      >
        <i className="wf-handle tl" />
        <i className="wf-handle tr" />
        <i className="wf-handle bl" />
        <i className="wf-handle br" />
      </div>
      {/* Components tray: the GitHub button is dragged out of here. */}
      <div ref={paletteRef} className="swarm-palette" style={{ display: 'none', opacity: 0 }}>
        <span className="swarm-palette-label">Components</span>
        <div ref={chipRef} className="swarm-palette-chip">
          <span className="swarm-palette-chip-dot" />
          GitHub
        </div>
      </div>
      {/* Dragged button ghost. */}
      <div ref={ghostRef} className="swarm-ghost" style={{ display: 'none' }}>
        GitHub
      </div>
      {/* Alignment guides (nudge + settle). */}
      <div ref={guideHRef} className="swarm-guide swarm-guide-h" style={{ display: 'none' }} />
      <div ref={guideVRef} className="swarm-guide swarm-guide-v" style={{ display: 'none' }} />
      {/* Roaming focus rings (max two concurrent gestures). */}
      {[0, 1].map((r) => (
        <div
          key={r}
          ref={(node) => {
            ringRefs.current[r] = node;
          }}
          className="swarm-ring"
          style={{ display: 'none' }}
        >
          <span className="roam-sweep" />
        </div>
      ))}
    </div>
  );
}
