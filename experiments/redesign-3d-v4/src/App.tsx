import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { ArchitecturePlayground } from '../../../src/components/ArchitecturePlayground';
import { CapabilityMap } from '../../../src/components/CapabilityMap';
import { CommandPalette } from '../../../src/components/CommandPalette';
import { Contact } from '../../../src/components/Contact';
import { ExperimentRack } from '../../../src/components/ExperimentRack';
import { FieldNotes } from '../../../src/components/FieldNotes';
import { Flagship } from '../../../src/components/Flagship';
import { Footer } from '../../../src/components/Footer';
import { Header } from '../../../src/components/Header';
import { Hero } from '../../../src/components/Hero';
import { PortfolioTerminal } from '../../../src/components/PortfolioTerminal';
import { ProjectLab } from '../../../src/components/ProjectLab';
import { profile } from '../../../src/data/profile';
import { projects } from '../../../src/data/projects';
import { useDiscovery } from '../../../src/hooks/useDiscovery';
import { useSignalAudio } from '../../../src/hooks/useSignalAudio';
import { useSignalMode } from '../../../src/hooks/useSignalMode';
import { useVisitorMode } from '../../../src/hooks/useVisitorMode';
import type { Project } from '../../../src/types';
import SwarmLayer, { type SwarmProgress } from './agents/SwarmLayer';
import {
  ALL_UNITS,
  HERO_JOBS,
  SECTION_LABEL,
  SECTION_ORDER,
  SECTION_UNITS,
  heroBuiltClass,
  type SectionId,
} from './lib/choreography';
import { decideAnimation, probeCapabilities } from './lib/motion';

/** v4 overlay architecture.
 *
 *  The real main portfolio renders exactly as it does on the live site:
 *  the same components, the same data (imported live, never copied),
 *  the same internal animations (Flagship's GSAP pin/scrub, Hero's own
 *  reveal classes, the terminal engine). The ONLY wiring deliberately
 *  left out is PortfolioPage's page-level GSAP reveal pass ([data-reveal]
 *  y:42 fade-ins + .motion-visual scrubs): it would animate the same
 *  elements the swarm is building and fight it. Section components'
 *  own internal animations stay intact — that is the whole point of
 *  the overlay.
 *
 *  HERO GATING (no main file touched): the Hero mounts inside a
 *  `.hero-build-scope` wrapper. While `.building` is present, v4-side
 *  CSS hides each hero element with `visibility: hidden` — layout is
 *  preserved, so the swarm can measure every target rect, and no
 *  hero-owned animation is suppressed: the elements simply aren't
 *  painted. As the swarm finishes each job it fires onJobReveal and
 *  App adds `.hero-revealed-<jobId>`, which lifts that element's
 *  hiding rule. The reveal is staged by the swarm's own performances:
 *  fills and types set their initial clip/empty-text synchronously
 *  BEFORE the callback, so no full-content frame can flash between
 *  the class flip and the wipe. After the last job, `.building` drops
 *  and the hero is exactly main's hero. Interactive controls (mode
 *  switch) are never clip-manipulated — they reveal whole on select.
 *
 *  SECTION GATING (debate round 4, B3): every below-fold section
 *  mounts inside its own `.section-build-scope.section-<id>` wrapper
 *  (plain div, no styles — layout-neutral). A section is untriggered
 *  (rendered finished) until the swarm arms it on approach; while
 *  `.building` is present, v4-side CSS hides that section's units
 *  the same way the hero's are hidden, and each unit's reveal lifts
 *  its own `.revealed-<unitId>` rule. When the section completes,
 *  `.building` drops and the section is exactly main's section.
 *  The header is never gated.
 *
 *  No swarm on reduced-motion or coarse-pointer devices: no scope
 *  ever gets `.building`, everything renders finished, and no layer
 *  mounts at all.
 */
export default function App() {
  const [mode, setMode] = useVisitorMode();
  const { count, discovered, discover } = useDiscovery();
  const { active: signalActive, activate: activateSignal, deactivate: deactivateSignal } =
    useSignalMode();
  const { muted, toggleMuted, playSignal } = useSignalAudio();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [requestedProject, setRequestedProject] = useState<Project | null>(null);
  const [copied, setCopied] = useState(false);
  const [showSystemLog, setShowSystemLog] = useState(false);
  const lastDiscovered = discovered[discovered.length - 1];
  const terminalInputRef = useRef<HTMLInputElement>(null);

  // Reduced-motion mid-session (debate round 1, item 13): the moment
  // reduce engages, the build completes immediately and the layer
  // stops. Latched: flipping reduce back off does not remount a
  // fresh build over a finished hero.
  const [reduceLatched, setReduceLatched] = useState(false);

  // Swarm gating uses the tested motion decision (motion.ts): reduced
  // motion always wins (no swarm, no roaming, hero renders finished),
  // as do coarse pointers and narrow viewports. A mid-session reduce
  // toggle latches the layer off (see reduceLatched above).
  const [swarmEnabledInitial] = useState(
    () => typeof window !== 'undefined' && decideAnimation(probeCapabilities()).cursors,
  );
  const swarmEnabled = swarmEnabledInitial && !reduceLatched;
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  const [buildComplete, setBuildComplete] = useState(false);
  // Debate round 4, B3/B10: page-wide build state. armedSections =
  // sections the swarm has gated (`.building` on); doneSections =
  // sections fully built (`.building` off); allBuilt = every unit
  // on the page done (or Skip fired) — the pill shows Replay.
  const [armedSections, setArmedSections] = useState<ReadonlySet<SectionId>>(new Set());
  const [doneSections, setDoneSections] = useState<ReadonlySet<SectionId>>(new Set());
  const [allBuilt, setAllBuilt] = useState(false);
  const [progress, setProgress] = useState<SwarmProgress>({
    done: 0,
    total: ALL_UNITS.length,
    section: 'hero',
    agents: 16,
  });
  const [paused, setPaused] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const hudTimer = useRef<number | undefined>(undefined);
  // Scroll-suspend (debate round 1, item 6): the layer reports when a
  // scroll pauses the build so the pill can show the Resume control.
  const [buildSuspended, setBuildSuspended] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => {
      if (!mq.matches) return;
      setReduceLatched(true);
      setRevealed(new Set(ALL_UNITS.map((j) => j.id)));
      setBuildComplete(true);
      setAllBuilt(true);
      setArmedSections(new Set(SECTION_ORDER.filter((s) => s !== 'hero')));
      setDoneSections(new Set(SECTION_ORDER.filter((s) => s !== 'hero')));
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((current) => !current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!lastDiscovered) return;
    setShowSystemLog(true);
    const timeout = window.setTimeout(() => setShowSystemLog(false), 2600);
    return () => window.clearTimeout(timeout);
  }, [lastDiscovered]);

  const pokeHud = useCallback(() => {
    setHudVisible(true);
    window.clearTimeout(hudTimer.current);
    hudTimer.current = window.setTimeout(() => setHudVisible(false), 3200);
  }, []);

  useEffect(() => {
    pokeHud();
    window.addEventListener('pointermove', pokeHud, { passive: true });
    return () => {
      window.removeEventListener('pointermove', pokeHud);
      window.clearTimeout(hudTimer.current);
    };
  }, [pokeHud]);

  const copyEmail = useCallback(async () => {
    let didCopy = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(profile.email);
        didCopy = true;
      }
    } catch {
      // Fall through to the selection-based copy path below.
    }
    if (!didCopy) {
      const textarea = document.createElement('textarea');
      textarea.value = profile.email;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        didCopy = document.execCommand('copy');
      } finally {
        textarea.remove();
      }
    }
    if (didCopy) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }, []);

  const openProject = useCallback(
    (project: Project) => {
      setRequestedProject(project);
      discover(project.slug);
      document.getElementById('projects')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [discover],
  );

  const openTerminal = useCallback(() => {
    document.getElementById('terminal')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => terminalInputRef.current?.focus(), 600);
  }, []);

  // In-page equivalent of PortfolioPage's /blog route (the experiment
  // mounts no blog routes): scroll to the FieldNotes section.
  const openFieldNotes = useCallback(() => {
    document.getElementById('about')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const onJobReveal = useCallback((jobId: string) => {
    setRevealed((prev) => {
      if (prev.has(jobId)) return prev;
      const next = new Set(prev);
      next.add(jobId);
      return next;
    });
  }, []);

  // En-route guard (debate round 4, B7): a provisional reveal
  // dissolved before arrival drops its revealed class — the unit
  // returns to hidden and re-queues.
  const onJobUnreveal = useCallback((jobId: string) => {
    setRevealed((prev) => {
      if (!prev.has(jobId)) return prev;
      const next = new Set(prev);
      next.delete(jobId);
      return next;
    });
  }, []);

  const onSectionArmed = useCallback((section: SectionId) => {
    setArmedSections((prev) => {
      if (prev.has(section)) return prev;
      const next = new Set(prev);
      next.add(section);
      return next;
    });
  }, []);

  const onSectionDone = useCallback((section: SectionId) => {
    setDoneSections((prev) => {
      if (prev.has(section)) return prev;
      const next = new Set(prev);
      next.add(section);
      return next;
    });
  }, []);

  const onAllBuilt = useCallback(() => {
    setAllBuilt(true);
  }, []);

  const onBuildComplete = useCallback(() => {
    setBuildComplete(true);
  }, []);

  const skipBuild = useCallback(() => {
    window.dispatchEvent(new Event('swarm-skip'));
  }, []);

  const resumeBuild = useCallback(() => {
    window.dispatchEvent(new Event('swarm-resume'));
  }, []);

  const replayBuild = useCallback(() => {
    setRevealed(new Set());
    setBuildComplete(false);
    setAllBuilt(false);
    setBuildSuspended(false);
    setArmedSections(new Set());
    setDoneSections(new Set());
    window.dispatchEvent(new Event('swarm-reset'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Round 4d, R4d-4: the hero scope carries hero classes ONLY.
  // The CSS has exactly 9 `.hero-build-scope.hero-revealed-hero-*`
  // rules (one per hero job) and no rule references a section unit
  // id here, so section ids were dead classes that also inflated
  // the probe signal (68 instead of 9 after a full build). Section
  // reveals still lift their own `.revealed-<unitId>` rules on
  // their own scopes below; the `revealed` set itself is untouched.
  const scopeClasses = [
    'hero-build-scope',
    swarmEnabled && !buildComplete ? 'building' : '',
    ...Array.from(revealed)
      .filter((id) => HERO_JOBS.some((j) => j.id === id))
      .map((id) => heroBuiltClass(id)),
  ]
    .filter(Boolean)
    .join(' ');

  // Section scope classes (debate round 4, B3): `.building` only
  // while the section is armed and not done; each revealed unit
  // lifts its own `.revealed-<unitId>` rule.
  const sectionScopeClasses = (id: SectionId) => {
    const classes = ['section-build-scope', `section-${id}`];
    if (swarmEnabled && armedSections.has(id) && !doneSections.has(id)) {
      classes.push('building');
    }
    for (const u of SECTION_UNITS[id]) {
      if (revealed.has(u.id)) classes.push(`revealed-${u.id}`);
    }
    return classes.join(' ');
  };

  return (
    <BrowserRouter>
      <div id="top" className={signalActive ? 'app-shell signal-mode' : 'app-shell'}>
        <Header
          mode={mode}
          onModeChange={setMode}
          onOpenPalette={() => setPaletteOpen(true)}
          muted={muted}
          onToggleMuted={toggleMuted}
          discoveredCount={count}
          showPortfolioControls
        />

        <main id="main" className="overflow-x-hidden w-full max-w-full">
          <div className={scopeClasses}>
            <Hero mode={mode} onModeChange={setMode} />
          </div>
          <div className={sectionScopeClasses('flagship')}>
            <Flagship mode={mode} />
          </div>
          <div className={sectionScopeClasses('projects')}>
            <ProjectLab
              mode={mode}
              onDiscover={discover}
              requestedProject={requestedProject}
              onRequestedProjectHandled={() => setRequestedProject(null)}
            />
          </div>
          <div className={sectionScopeClasses('architecture')}>
            <ArchitecturePlayground onDiscover={discover} />
          </div>
          <div className={sectionScopeClasses('experiments')}>
            <ExperimentRack />
          </div>
          <div className={sectionScopeClasses('terminal')}>
            <PortfolioTerminal
              ref={terminalInputRef}
              onModeChange={setMode}
              onSignal={activateSignal}
              onPlaySignal={playSignal}
              onDiscover={discover}
            />
          </div>
          <div className={sectionScopeClasses('capability')}>
            <CapabilityMap />
          </div>
          <div className={sectionScopeClasses('about')}>
            <FieldNotes />
          </div>
          <div className={sectionScopeClasses('contact')}>
            <Contact copied={copied} onCopyEmail={copyEmail} />
          </div>
        </main>

        <div className={sectionScopeClasses('footer')}>
          <Footer />
        </div>

        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          onModeChange={setMode}
          onOpenProject={openProject}
          onOpenTerminal={openTerminal}
          onOpenFieldNotes={openFieldNotes}
          onCopyEmail={copyEmail}
        />

        {lastDiscovered && showSystemLog && (
          <div className="system-log" aria-live="polite">
            <span>system discovered</span>
            <strong>{lastDiscovered}</strong>
            <i>
              {count}/{projects.length}
            </i>
          </div>
        )}

        {signalActive && (
          <div className="signal-overlay" role="status">
            <div>
              <span>ATRX SIGNAL MODE</span>
              <button type="button" onClick={deactivateSignal}>
                Exit signal
              </button>
            </div>
          </div>
        )}

        {swarmEnabled && (
          <>
            <SwarmLayer
              paused={paused}
              onJobReveal={onJobReveal}
              onProgress={setProgress}
              onBuildComplete={onBuildComplete}
              onSuspendChange={setBuildSuspended}
              onSectionArmed={onSectionArmed}
              onSectionDone={onSectionDone}
              onAllBuilt={onAllBuilt}
              onJobUnreveal={onJobUnreveal}
            />
            {/* Debate round 1, item 3: Skip + honesty note live here,
                off the bottom strip — always visible, real contrast,
                keyboard-reachable, never aria-hidden. During a
                scroll-suspend (item 6) the Resume control joins it.
                Debate round 4, B10: Skip is skip-ALL-remaining from
                any state — the pill shows Skip until every unit on
                the page is built, then Replay. */}
            <div className="swarm-skip-pill">
              <span className="swarm-skip-note">simulated swarm</span>
              {buildSuspended && !allBuilt && (
                <button type="button" onClick={resumeBuild}>
                  Resume build
                </button>
              )}
              {!allBuilt && (
                <button type="button" onClick={skipBuild}>
                  Skip build
                </button>
              )}
              {allBuilt && (
                <button type="button" onClick={replayBuild}>
                  Replay build
                </button>
              )}
            </div>
            {/* Debate round 1, item 4: hidden HUD controls are fully
                inert — visibility:hidden drops them from tab order
                and aria-hidden toggles in lockstep, never
                aria-hidden while focusable. */}
            <div
              className={`swarm-hud ${hudVisible ? 'swarm-hud--visible' : ''}`}
              aria-hidden={!hudVisible}
            >
              <div className="swarm-hud-hairline" />
              <div className="swarm-hud-row">
                <span className="swarm-hud-counter">
                  {/* Debate round 1, item 15 + round 4, B9: plain
                      visitor language, overlay-side only — real
                      page-wide unit counts and the real agent count. */}
                  {allBuilt
                    ? 'All built · touring the page'
                    : `Building ${SECTION_LABEL[progress.section]} · ${progress.done} of ${progress.total} units · ${progress.agents} agents`}
                </span>
                <span className="swarm-hud-actions">
                  <button type="button" onClick={() => setPaused((p) => !p)}>
                    {paused ? 'Resume' : 'Pause'}
                  </button>
                </span>
              </div>
            </div>
          </>
        )}
      </div>
    </BrowserRouter>
  );
}
