import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud.tsx';
import { R7V2Engine, type HudSnapshot } from './game/engine.ts';
import { resolveInitialLocale, saveLocale, type Locale } from './game/i18n.ts';

const INITIAL_HUD: HudSnapshot = {
  state: 'intro',
  hookElapsed: 0,
  hookStage: 'operator',
  hookSubPhase: 'hero_orbit',
  hookTargetScreen: { x: 0, y: 0, visible: false, distM: 42, altM: 19, elevDeg: 24, azimDeg: 0, lockPct: 0 },
  score: 0,
  combo: 0,
  maxCombo: 0,
  kills: 0,
  wave: 1,
  integrity: 100,
  activeBand: '5.8GHz',
  heat: 0,
  overheated: false,
  firing: false,
  muted: false,
  aimAzimDeg: 0,
  aimElevDeg: 14,
  reticleScreen: { x: 640, y: 360 },
  bannerEvent: null,
  jammedByStatic: false,
  drones: [],
  bestScore: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<R7V2Engine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [locale, setLocale] = useState<Locale>(() => resolveInitialLocale());

  const handleLocaleChange = (next: Locale) => {
    setLocale(next);
    saveLocale(next);
  };

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const params = new URLSearchParams(window.location.search);
    const skipIntro = params.get('skipintro') === '1';
    const autostart = params.get('autostart') === '1';
    const rawHookT = params.get('hookt');
    const hookStartSec = rawHookT ? Number.parseFloat(rawHookT) || 0 : 0;

    const engine = new R7V2Engine(mount, (snap) => setHud(snap), {
      skipIntro,
      autostart,
      hookStartSec,
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0a1420]">
      <div ref={mountRef} id="three-viewport" className="absolute inset-0 w-full h-full" />
      <GameHud
        hud={hud}
        locale={locale}
        onChangeLocale={handleLocaleChange}
        onSkipIntro={() => engineRef.current?.skipIntro()}
        onReplayIntro={() => engineRef.current?.enterIntro()}
        onStartMission={() => engineRef.current?.startNewMission()}
        onPause={() => engineRef.current?.pauseGame()}
        onResume={() => engineRef.current?.resumeGame()}
        onSelectBand={(band) => engineRef.current?.setBand(band)}
        onToggleMute={() => engineRef.current?.toggleMute()}
      />
    </main>
  );
}
