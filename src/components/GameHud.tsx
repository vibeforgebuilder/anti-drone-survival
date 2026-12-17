import React from 'react';
import {
  AlertTriangle,
  ArrowUpFromLine,
  Compass,
  Crosshair,
  FastForward,
  Flame,
  Globe,
  Layers,
  MousePointer2,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Ruler,
  Shield,
  Target,
  Trophy,
  Volume2,
  VolumeX,
  WifiOff,
  Zap,
} from 'lucide-react';
import { BAND_ORDER, BAND_SPECS, HOOK_TOTAL_DURATION, type FrequencyBand } from '../game/rules.ts';
import type { HudSnapshot } from '../game/engine.ts';
import { LOCALE_LABELS, LOCALE_ORDER, UI_COPY, type Locale } from '../game/i18n.ts';

interface GameHudProps {
  hud: HudSnapshot;
  locale: Locale;
  onChangeLocale: (locale: Locale) => void;
  onSkipIntro: () => void;
  onReplayIntro: () => void;
  onStartMission: () => void;
  onPause: () => void;
  onResume: () => void;
  onSelectBand: (band: FrequencyBand) => void;
  onToggleMute: () => void;
}

const BandWaveIcon: React.FC<{ band: FrequencyBand; color: string }> = ({ band, color }) => {
  if (band === '900MHz') {
    return (
      <svg viewBox="0 0 28 14" className="w-6 h-3.5 shrink-0" fill="none">
        <path
          d="M1 7 Q7.5 1 14 7 T27 7"
          stroke={color}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (band === '2.4GHz') {
    return (
      <svg viewBox="0 0 28 14" className="w-6 h-3.5 shrink-0" fill="none">
        <path
          d="M1 7 Q4.2 1 7.5 7 T14 7 T20.5 7 T27 7"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 14" className="w-6 h-3.5 shrink-0" fill="none">
      <path
        d="M1 7 L3.2 2 L5.4 12 L7.6 2 L9.8 12 L12 2 L14.2 12 L16.4 2 L18.6 12 L20.8 2 L23 12 L25.2 2 L27 7"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

const LocaleSwitcher: React.FC<{ locale: Locale; onChange: (l: Locale) => void }> = ({ locale, onChange }) => (
  <div className="pointer-events-auto hud-panel flex items-center divide-x divide-slate-700/80 rounded-sm overflow-hidden">
    <span className="px-2 py-1.5 text-sky-300 flex items-center">
      <Globe className="w-3.5 h-3.5" />
    </span>
    {LOCALE_ORDER.map((loc) => {
      const active = loc === locale;
      return (
        <button
          key={loc}
          type="button"
          data-locale-btn={loc}
          onClick={() => onChange(loc)}
          className={`px-2.5 py-1.5 text-[11px] font-mono cursor-pointer transition-colors ${
            active ? 'bg-sky-400 text-slate-950 font-bold' : 'text-slate-300 hover:text-white'
          }`}
        >
          {LOCALE_LABELS[loc]}
        </button>
      );
    })}
  </div>
);

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  locale,
  onChangeLocale,
  onSkipIntro,
  onReplayIntro,
  onStartMission,
  onPause,
  onResume,
  onSelectBand,
  onToggleMute,
}) => {
  const bandSpec = BAND_SPECS[hud.activeBand];
  const copy = UI_COPY[locale];

  const cycleLocale = () => {
    const idx = LOCALE_ORDER.indexOf(locale);
    onChangeLocale(LOCALE_ORDER[(idx + 1) % LOCALE_ORDER.length]);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden select-none">
      {/* ============================================================
          INTRO / 3-STAGE CINEMATIC HOOK (ICON-FIRST)
         ============================================================ */}
      {hud.state === 'intro' && (
        <>
          {hud.hookStage === 'tracking' && <div className="scope-vignette absolute inset-0" />}

          {/* Top bar: stage gauge + language switcher + Skip */}
          <div className="flex items-start justify-between gap-3 p-4 sm:p-6">
            <div className="hud-panel px-3.5 py-2 rounded-sm flex items-center gap-3">
              <Radio className="w-3.5 h-3.5 text-sky-300" />
              <span className="text-xs font-mono tracking-widest text-sky-300">
                0{hud.hookStage === 'operator' ? 1 : hud.hookStage === 'tracking' ? 2 : 3} / 03
              </span>
              <div className="w-24 sm:w-28 h-1.5 bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-100"
                  style={{ width: `${Math.min(100, (hud.hookElapsed / HOOK_TOTAL_DURATION) * 100)}%` }}
                />
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-300">
                {hud.hookElapsed.toFixed(1)}s
              </span>
            </div>

            <div className="flex items-center gap-2">
              <LocaleSwitcher locale={locale} onChange={onChangeLocale} />
              <button
                id="skip-hook-btn"
                type="button"
                onClick={onSkipIntro}
                className="pointer-events-auto hud-panel hover:border-sky-400 hover:text-white px-3.5 py-1.5 rounded-sm text-xs font-mono tracking-wider text-sky-200 flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <span>{copy.skip}</span>
                <FastForward className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Stage 1 (0-5s): Minimal R7 V2 + 5.920 GHz + signal icon */}
          {hud.hookStage === 'operator' && (
            <div className="absolute bottom-8 left-6 sm:left-10 space-y-2">
              <div className="inline-flex items-center gap-2 bg-emerald-500 text-slate-950 px-3 py-1 text-xs font-mono font-bold tracking-widest">
                <Radio className="w-3.5 h-3.5" />
                <span>{copy.jammingOn}</span>
              </div>
              <div className="hud-panel-strong px-5 py-3.5 rounded-sm border-l-4 border-l-amber-400 flex items-center gap-5">
                <div>
                  <div className="text-xs font-mono text-sky-300 tracking-wider">{copy.gameTitle}</div>
                  <div className="text-3xl font-extrabold tracking-wider text-white">R7 V2</div>
                </div>
                <div className="h-9 w-px bg-slate-700" />
                <div className="flex items-center gap-2.5">
                  <BandWaveIcon band="5.8GHz" color="#fbbf24" />
                  <span className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-amber-400">
                    5.920 GHz
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Stage 2 (5-12s): Optical tracking reticle + icon-only telemetry */}
          {hud.hookStage === 'tracking' && (
            <>
              <div className="tactical-grid-lines absolute inset-0 opacity-35" />
              <div className="absolute inset-x-0 top-12 flex justify-center">
                <div className="hud-panel px-4 py-1.5 border-t-2 border-t-emerald-400 flex items-center gap-2.5 font-mono text-sm font-bold tracking-widest text-white">
                  <Crosshair className="w-4 h-4 text-emerald-400" />
                  <span>{hud.hookSubPhase === 'acquire' ? copy.acquiring : copy.tracking}</span>
                </div>
              </div>

              {hud.hookTargetScreen.visible && (
                <div
                  className="absolute -translate-x-1/2 -translate-y-1/2"
                  style={{
                    left: `${hud.hookTargetScreen.x}px`,
                    top: `${hud.hookTargetScreen.y}px`,
                  }}
                >
                  {hud.hookSubPhase === 'acquire' ? (
                    <div className="w-20 h-20 rounded-full border-2 border-red-500 flex items-center justify-center shadow-[0_0_20px_rgba(239,68,68,0.45)]">
                      <div className="w-2 h-2 bg-red-500 rounded-full" />
                    </div>
                  ) : (
                    <div className="relative w-24 h-24 border border-emerald-400/80 flex items-center justify-center">
                      <span className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap bg-slate-950/90 border border-emerald-400/60 px-2 py-0.5 text-[11px] font-mono text-emerald-300 tabular-nums">
                        {hud.hookTargetScreen.lockPct}%
                      </span>
                      <div className="w-3 h-3 border border-amber-400 rotate-45" />
                    </div>
                  )}
                </div>
              )}

              <div className="absolute bottom-7 left-1/2 -translate-x-1/2 hud-panel px-5 py-2.5 flex items-center gap-6 sm:gap-8 font-mono text-xs sm:text-sm tabular-nums">
                <div className="flex items-center gap-2 text-sky-300 font-bold">
                  <Ruler className="w-4 h-4 text-slate-400" />
                  <span>{hud.hookTargetScreen.distM}m</span>
                </div>
                <div className="flex items-center gap-2 text-sky-300 font-bold">
                  <ArrowUpFromLine className="w-4 h-4 text-slate-400" />
                  <span>{hud.hookTargetScreen.altM}m</span>
                </div>
                <div className="flex items-center gap-2 text-amber-300 font-bold">
                  <Compass className="w-4 h-4 text-slate-400" />
                  <span>+{hud.hookTargetScreen.elevDeg}°</span>
                </div>
                <div className="flex items-center gap-2 text-emerald-300 font-bold">
                  <Radio className="w-4 h-4 text-slate-400" />
                  <span>5.920 GHz</span>
                </div>
              </div>
            </>
          )}

          {/* Stage 3 (12-18s): Compact crash / wreckage badge */}
          {hud.hookStage === 'wreckage' && (
            <div className="absolute bottom-8 left-1/2 -translate-x-1/2">
              <div className="hud-panel-strong px-6 py-3.5 border-l-4 border-l-red-500 flex items-center gap-3">
                <AlertTriangle className="w-6 h-6 text-red-400 shrink-0" />
                <div className="text-xl sm:text-2xl font-bold tracking-wider text-white uppercase">
                  {hud.hookSubPhase === 'midair_breakup' ? copy.downed : copy.wreckage}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ============================================================
          TITLE SCREEN OVERLAY (ICON-FIRST + MULTILINGUAL)
         ============================================================ */}
      {hud.state === 'title' && (
        <div className="absolute inset-0 flex flex-col justify-between p-5 sm:p-8">
          <div className="flex justify-end items-center gap-2">
            <LocaleSwitcher locale={locale} onChange={onChangeLocale} />
            <button
              type="button"
              onClick={onToggleMute}
              title={hud.muted ? 'Unmute' : 'Mute'}
              className="pointer-events-auto hud-panel p-2 rounded-sm text-slate-200 hover:border-sky-400 cursor-pointer"
            >
              {hud.muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-sky-300" />}
            </button>
          </div>

          <div className="my-auto mx-auto lg:ml-auto lg:mr-10 w-[min(92vw,450px)] hud-panel-strong p-6 sm:p-7 border-t-4 border-t-sky-400">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono tracking-widest text-sky-300">
                <Radio className="w-3.5 h-3.5" />
                <span>R7 V2</span>
              </span>
              {hud.bestScore > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-amber-300 tabular-nums">
                  <Trophy className="w-3.5 h-3.5" />
                  <span>{hud.bestScore.toLocaleString()}</span>
                </span>
              )}
            </div>

            <h1 className="mt-2.5 text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              {copy.gameTitle}
            </h1>

            {/* 3 Visual Control Tiles (icon + short key hint) */}
            <div className="mt-5 grid grid-cols-3 gap-2.5 font-mono text-[11px] border-y border-slate-700/80 py-4">
              <div className="flex flex-col items-center gap-1.5 text-center">
                <MousePointer2 className="w-5 h-5 text-sky-300" />
                <span className="text-slate-200 font-bold">{copy.aimHint}</span>
              </div>
              <div className="flex flex-col items-center gap-1.5 text-center border-x border-slate-800">
                <Zap className="w-5 h-5 text-amber-400" />
                <span className="text-amber-300 font-bold">{copy.fireHint}</span>
              </div>
              <div className="flex flex-col items-center gap-1.5 text-center">
                <Radio className="w-5 h-5 text-emerald-400" />
                <span className="text-emerald-300 font-bold">{copy.bandHint}</span>
              </div>
            </div>

            <div className="mt-5 flex gap-3">
              <button
                id="start-game-btn"
                data-start="true"
                type="button"
                onClick={onStartMission}
                className="pointer-events-auto flex-1 bg-sky-400 hover:bg-sky-300 text-slate-950 font-extrabold tracking-wider py-3.5 px-5 text-base flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{copy.play}</span>
              </button>
              <button
                id="replay-hook-btn"
                type="button"
                onClick={onReplayIntro}
                className="pointer-events-auto hud-panel hover:border-amber-400 text-slate-200 font-mono text-xs sm:text-sm py-3.5 px-4 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{copy.demo}</span>
              </button>
            </div>
          </div>

          <div className="h-4" />
        </div>
      )}

      {/* ============================================================
          ACTIVE GAMEPLAY TACTICAL HUD (ICON-FIRST, MINIMAL TEXT)
         ============================================================ */}
      {hud.state === 'playing' && (
        <>
          {/* Top-left: Trophy+Score, Target+Wave/Kills/Combo, Compass+Vector */}
          <div className="absolute top-4 left-4 flex items-center gap-2.5">
            <div className="hud-panel px-3.5 py-2 flex items-center gap-2.5">
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xl font-mono font-bold tabular-nums text-white leading-none">
                {hud.score.toLocaleString()}
              </span>
            </div>

            <div className="hud-panel px-3 py-2 flex items-center gap-2 font-mono tabular-nums text-xs">
              <Layers className="w-3.5 h-3.5 text-sky-300" />
              <span className="text-slate-200 font-bold">W{String(hud.wave).padStart(2, '0')}</span>
              <span className="text-slate-600">·</span>
              <Target className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-sky-300 font-bold">{hud.kills}</span>
              {hud.combo > 1 && (
                <span className="ml-1 inline-flex items-center gap-0.5 text-amber-300 font-bold">
                  <Flame className="w-3.5 h-3.5" />x{hud.combo}
                </span>
              )}
            </div>

            <div className="hidden sm:flex hud-panel px-3 py-2 items-center gap-2 font-mono text-xs tabular-nums text-sky-100">
              <Compass className="w-3.5 h-3.5 text-sky-300" />
              <span>{hud.aimAzimDeg}° · +{hud.aimElevDeg}°</span>
            </div>
          </div>

          {/* Top-right: Shield Integrity Bar + Quick Lang + Mute + Pause */}
          <div className="absolute top-4 right-4 flex items-center gap-2">
            <div className="hud-panel px-3 py-2 min-w-[140px]">
              <div className="flex items-center justify-between text-xs font-mono mb-1">
                <Shield className={`w-3.5 h-3.5 ${hud.integrity <= 35 ? 'text-red-400' : 'text-emerald-400'}`} />
                <span className={`font-bold tabular-nums ${hud.integrity <= 35 ? 'text-red-400' : 'text-emerald-300'}`}>
                  {hud.integrity}%
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    hud.integrity <= 35 ? 'bg-red-500' : hud.integrity <= 65 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${hud.integrity}%` }}
                />
              </div>
            </div>

            <button
              id="hud-lang-btn"
              type="button"
              onClick={cycleLocale}
              title="Language"
              className="pointer-events-auto hud-panel hover:border-sky-400 px-2.5 py-2 text-xs font-mono text-sky-200 flex items-center gap-1 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{LOCALE_LABELS[locale]}</span>
            </button>

            <button
              id="hud-mute-btn"
              type="button"
              onClick={onToggleMute}
              title="Mute [M]"
              className="pointer-events-auto hud-panel hover:border-sky-400 p-2 text-slate-200 cursor-pointer"
            >
              {hud.muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-sky-300" />}
            </button>

            <button
              id="hud-pause-btn"
              type="button"
              onClick={onPause}
              title="Pause [P]"
              className="pointer-events-auto hud-panel hover:border-sky-400 p-2 text-slate-200 cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>

          {/* Transient Icon Banner */}
          {(hud.bannerEvent || hud.jammedByStatic) && (
            <div className="absolute top-18 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5">
              {hud.bannerEvent && (
                <div
                  className={`hud-panel-strong px-4 py-1.5 border-l-4 text-xs sm:text-sm font-mono font-bold tracking-wider flex items-center gap-2 ${
                    hud.bannerEvent.type === 'overheat'
                      ? 'border-l-red-500 text-red-300'
                      : 'border-l-amber-400 text-amber-300'
                  }`}
                >
                  {hud.bannerEvent.type === 'overheat' ? (
                    <>
                      <AlertTriangle className="w-4 h-4" />
                      <span>{copy.overheat}</span>
                    </>
                  ) : (
                    <>
                      <Zap className="w-4 h-4" />
                      <span>W{String(hud.bannerEvent.wave).padStart(2, '0')}</span>
                      {hud.bannerEvent.healed && (
                        <span className="inline-flex items-center gap-1 text-emerald-300 ml-1">
                          +15% <Shield className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
              {hud.jammedByStatic && (
                <div className="bg-purple-950/85 border border-purple-400/70 px-3 py-1 text-[11px] font-mono text-purple-200 flex items-center gap-1.5">
                  <WifiOff className="w-3.5 h-3.5" />
                  <span>{copy.ewStatic}</span>
                </div>
              )}
            </div>
          )}

          {/* Minimal Optical Reticle */}
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${hud.reticleScreen.x}px`, top: `${hud.reticleScreen.y}px` }}
          >
            <div
              className="relative w-24 h-24 rounded-full border transition-colors duration-100 flex items-center justify-center"
              style={{
                borderColor: hud.overheated
                  ? 'rgba(239, 68, 68, 0.8)'
                  : hud.firing
                    ? bandSpec.color
                    : 'rgba(226, 232, 240, 0.5)',
                boxShadow: hud.firing && !hud.overheated ? `0 0 24px ${bandSpec.color}44` : 'none',
              }}
            >
              <div className="w-1.5 h-1.5 rounded-full bg-white" />
              <div className="absolute -top-2 w-0.5 h-3 bg-slate-200/75" />
              <div className="absolute -bottom-2 w-0.5 h-3 bg-slate-200/75" />
              <div className="absolute -left-2 h-0.5 w-3 bg-slate-200/75" />
              <div className="absolute -right-2 h-0.5 w-3 bg-slate-200/75" />
            </div>
          </div>

          {/* 3D-Projected Target Brackets & Offscreen Directional Chevrons */}
          {hud.drones.map((d) => {
            const targetSpec = BAND_SPECS[d.band];
            if (!d.onScreen) {
              const cx = hud.reticleScreen.x;
              const cy = hud.reticleScreen.y;
              const radius = Math.min(cx, cy) - 36;
              const ex = cx + Math.cos(d.offscreenAngle) * radius;
              const ey = cy + Math.sin(d.offscreenAngle) * radius;
              return (
                <div
                  key={d.id}
                  className="absolute -translate-x-1/2 -translate-y-1/2 font-mono text-[10px] px-1.5 py-0.5 bg-slate-950/85 border flex items-center gap-1"
                  style={{
                    left: `${ex}px`,
                    top: `${ey}px`,
                    borderColor: targetSpec.color,
                    color: targetSpec.color,
                  }}
                >
                  <span>▸ [{targetSpec.keyHint}]</span>
                </div>
              );
            }

            return (
              <div
                key={d.id}
                data-testid="drone-bracket"
                data-drone-id={d.id}
                data-hp={d.hpPct}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${d.screenX}px`, top: `${d.screenY}px` }}
              >
                <div
                  className="w-14 h-14 border-2 flex items-center justify-center relative transition-transform duration-75"
                  style={{
                    borderColor: d.crashing
                      ? '#ef4444'
                      : d.isBeingHit
                        ? '#ffffff'
                        : d.bandMatched
                          ? '#34d399'
                          : targetSpec.color,
                    transform: d.isBeingHit ? 'scale(1.08)' : 'scale(1)',
                  }}
                >
                  {/* Top compact tag: [key] + distance */}
                  <div
                    className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap px-1.5 py-0.5 bg-slate-950/90 text-[10px] font-mono font-bold tabular-nums border flex items-center gap-1"
                    style={{ borderColor: targetSpec.color, color: targetSpec.color }}
                  >
                    <span>[{targetSpec.keyHint}]</span>
                    <span>{d.distanceM}m</span>
                  </div>

                  {/* Active HIT! icon badge */}
                  {d.isBeingHit && !d.crashing && (
                    <div className="absolute -right-12 top-1/2 -translate-y-1/2 bg-amber-400 text-slate-950 px-1.5 py-0.5 text-[10px] font-mono font-extrabold flex items-center gap-0.5">
                      <Zap className="w-2.5 h-2.5 fill-current" />
                      <span>{copy.hit}</span>
                    </div>
                  )}

                  {/* HP bar + numeric % */}
                  {!d.crashing && (
                    <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 w-20 flex flex-col items-center gap-0.5">
                      <div className="w-full h-1.5 bg-slate-950/95 border border-slate-700 overflow-hidden">
                        <div
                          className="h-full transition-all duration-75"
                          style={{
                            width: `${d.hpPct}%`,
                            backgroundColor:
                              d.hpPct > 55 ? '#34d399' : d.hpPct > 25 ? '#fbbf24' : '#ef4444',
                          }}
                        />
                      </div>
                      <span className="text-[9px] font-mono font-bold tabular-nums text-slate-100 bg-slate-950/80 px-1 leading-tight">
                        {d.hpPct}%
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Bottom-center Thermal Gauge & 3 Waveform Band Buttons */}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 w-[min(92vw,440px)]">
            <div className="hud-panel px-3.5 py-1.5 w-full flex items-center gap-2.5 font-mono text-xs">
              <Flame className={`w-3.5 h-3.5 shrink-0 ${hud.overheated ? 'text-red-400' : hud.heat > 75 ? 'text-amber-400' : 'text-sky-300'}`} />
              <div className="flex-1 h-2 bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    hud.overheated ? 'bg-red-500' : hud.heat > 75 ? 'bg-amber-400' : 'bg-sky-400'
                  }`}
                  style={{ width: `${hud.heat}%` }}
                />
              </div>
              <span className={`tabular-nums w-10 text-right font-bold ${hud.overheated ? 'text-red-400' : 'text-slate-200'}`}>
                {hud.overheated ? '!' : `${hud.heat}%`}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 w-full">
              {BAND_ORDER.map((bandId) => {
                const spec = BAND_SPECS[bandId];
                const active = hud.activeBand === bandId;
                return (
                  <button
                    key={bandId}
                    type="button"
                    onClick={() => onSelectBand(bandId)}
                    className={`pointer-events-auto px-3 py-2 font-mono border cursor-pointer transition-colors flex items-center justify-between gap-1.5 ${
                      active ? 'bg-slate-900/95 text-white' : 'bg-slate-950/75 text-slate-400 hover:text-slate-200'
                    }`}
                    style={{
                      borderColor: active ? spec.color : 'rgba(148, 163, 184, 0.28)',
                    }}
                  >
                    <div className="flex items-center gap-1.5">
                      <BandWaveIcon band={bandId} color={active ? spec.color : '#64748b'} />
                      <span className="text-xs font-bold" style={{ color: active ? spec.color : undefined }}>
                        {spec.shortLabel}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400">[{spec.keyHint}]</span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* ============================================================
          PAUSED MODAL (ICON-FIRST + LANGUAGE SWITCHER)
         ============================================================ */}
      {hud.state === 'paused' && (
        <div className="absolute inset-0 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="hud-panel-strong p-6 sm:p-7 w-[min(90vw,360px)] text-center border-t-4 border-t-amber-400 flex flex-col items-center">
            <Pause className="w-8 h-8 text-amber-400" />
            <h2 className="mt-2 text-2xl font-bold text-white">{copy.paused}</h2>
            <div className="mt-3 flex items-center justify-center gap-4 text-xs font-mono text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-1"><Layers className="w-3.5 h-3.5 text-sky-300" />W{hud.wave}</span>
              <span className="inline-flex items-center gap-1"><Trophy className="w-3.5 h-3.5 text-amber-300" />{hud.score.toLocaleString()}</span>
              <span className="inline-flex items-center gap-1"><Target className="w-3.5 h-3.5 text-emerald-300" />{hud.kills}</span>
            </div>

            <div className="mt-4">
              <LocaleSwitcher locale={locale} onChange={onChangeLocale} />
            </div>

            <div className="mt-5 w-full flex flex-col gap-2.5">
              <button
                id="resume-btn"
                type="button"
                onClick={onResume}
                className="pointer-events-auto bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold py-3 px-4 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{copy.resume}</span>
              </button>
              <button
                type="button"
                onClick={onStartMission}
                className="pointer-events-auto hud-panel hover:border-amber-400 text-slate-200 font-mono text-sm py-2.5 px-4 flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{copy.restart}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          GAME OVER DEBRIEF (ICON-FIRST)
         ============================================================ */}
      {hud.state === 'gameover' && (
        <div className="absolute inset-0 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="hud-panel-strong p-6 sm:p-7 w-[min(92vw,410px)] border-t-4 border-t-red-500">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-6 h-6 text-red-400" />
                <h2 className="text-2xl font-bold text-white">{copy.gameOver}</h2>
              </div>
              <LocaleSwitcher locale={locale} onChange={onChangeLocale} />
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 font-mono border-y border-slate-700/80 py-4 tabular-nums">
              <div className="hud-panel p-3 flex items-center gap-3">
                <Trophy className="w-5 h-5 text-amber-300 shrink-0" />
                <span className="text-xl font-bold text-amber-300">{hud.score.toLocaleString()}</span>
              </div>
              <div className="hud-panel p-3 flex items-center gap-3">
                <Target className="w-5 h-5 text-sky-300 shrink-0" />
                <span className="text-xl font-bold text-sky-300">{hud.kills}</span>
              </div>
              <div className="hud-panel p-3 flex items-center gap-3">
                <Flame className="w-5 h-5 text-emerald-300 shrink-0" />
                <span className="text-lg font-bold text-emerald-300">x{hud.maxCombo}</span>
              </div>
              <div className="hud-panel p-3 flex items-center gap-3">
                <Layers className="w-5 h-5 text-white shrink-0" />
                <span className="text-lg font-bold text-white">W{String(hud.wave).padStart(2, '0')}</span>
              </div>
            </div>

            <div className="mt-5 flex gap-3">
              <button
                id="retry-btn"
                data-start="true"
                type="button"
                onClick={onStartMission}
                className="pointer-events-auto flex-1 bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold py-3 px-5 flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{copy.retry}</span>
              </button>
              <button
                type="button"
                onClick={onReplayIntro}
                className="pointer-events-auto hud-panel hover:border-amber-400 text-slate-200 font-mono text-xs py-3 px-4 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>{copy.demo}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
