import * as THREE from 'three';
import { TacticalAudio } from './audio.ts';
import {
  buildDrone,
  buildOperatorWoman,
  buildR7V2Jammer,
  buildTerrainAndWorld,
  buildWreckageSite,
  type DroneAsset,
  type OperatorAsset,
  type R7V2Asset,
  type WorldHandles,
} from './models.ts';
import {
  BAND_ORDER,
  BAND_SPECS,
  DRONE_ARCHETYPES,
  HOOK_TOTAL_DURATION,
  computeLockRate,
  getHookBeat,
  getWaveConfig,
  groundHeightAt,
  scoreTakedown,
  stepHeatState,
  type DroneTypeId,
  type FrequencyBand,
  type GameState,
  type HookStageId,
} from './rules.ts';

export interface ProjectedDroneHud {
  id: number;
  type: DroneTypeId;
  label: string;
  band: FrequencyBand;
  screenX: number;
  screenY: number;
  onScreen: boolean;
  offscreenAngle: number;
  distanceM: number;
  altitudeM: number;
  lockPct: number;
  hpPct: number;
  isBeingHit: boolean;
  crashing: boolean;
  isPrimary: boolean;
  bandMatched: boolean;
}

export interface HudSnapshot {
  state: GameState;
  hookElapsed: number;
  hookStage: HookStageId;
  hookSubPhase: string;
  hookTargetScreen: { x: number; y: number; visible: boolean; distM: number; altM: number; elevDeg: number; azimDeg: number; lockPct: number };
  score: number;
  combo: number;
  maxCombo: number;
  kills: number;
  wave: number;
  integrity: number;
  activeBand: FrequencyBand;
  heat: number;
  overheated: boolean;
  firing: boolean;
  muted: boolean;
  aimAzimDeg: number;
  aimElevDeg: number;
  reticleScreen: { x: number; y: number };
  bannerEvent: { type: 'wave' | 'overheat'; wave: number; healed?: boolean } | null;
  jammedByStatic: boolean;
  drones: ProjectedDroneHud[];
  bestScore: number;
}

interface ActiveDrone {
  id: number;
  type: DroneTypeId;
  band: FrequencyBand;
  asset: DroneAsset;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseSpeed: number;
  orbitSign: number;
  swayPhase: number;
  hopTimer: number;
  lockProgress: number;
  isBeingHit: boolean;
  crashing: boolean;
  crashVel: THREE.Vector3;
  spinRate: number;
}

interface WaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  active: boolean;
  vel: THREE.Vector3;
}

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
  scale: number;
  color: THREE.Color;
}

const BEST_SCORE_STORAGE_KEY = 'r7_v2_3d_best_score';

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl =
      c.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      c.getContext('webgl', { failIfMajorPerformanceCaveat: false });
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|Software|Mesa OffScreen/i.test(name);
  } catch {
    return true;
  }
}

function loadBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    return raw ? Math.max(0, Number.parseInt(raw, 10) || 0) : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score: number): void {
  try {
    window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(score));
  } catch {
    // Ignore storage denial in restricted iframes
  }
}

export class R7V2Engine {
  private container: HTMLElement;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private audio = new TacticalAudio();

  private isSoftwareGl = detectSoftwareWebGL();
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 1400);
  private world: WorldHandles;

  private operator: OperatorAsset;
  private operatorJammer: R7V2Asset;
  private fpsJammer: R7V2Asset;
  private fpsMount = new THREE.Group();
  private wreckage: ReturnType<typeof buildWreckageSite>;

  private hookDrone: DroneAsset;
  private hookDronePos = new THREE.Vector3(12, 19, -42);

  private beamMesh: THREE.Mesh;
  private beamMat: THREE.ShaderMaterial;
  private waveRings: WaveRing[] = [];
  private waveSpawnTimer = 0;

  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

  private activeDrones: ActiveDrone[] = [];
  private nextDroneId = 1;

  private gameState: GameState = 'intro';
  private simTime = 0;
  private hookElapsed = 0;
  private spawnTimer = 0;
  private hitstopTimer = 0;
  private trauma = 0;

  private score = 0;
  private bestScore = loadBestScore();
  private combo = 0;
  private maxCombo = 0;
  private kills = 0;
  private wave = 1;
  private integrity = 100;
  private activeBand: FrequencyBand = '5.8GHz';
  private heat = 0;
  private overheated = false;
  private bannerEvent: { type: 'wave' | 'overheat'; wave: number; healed?: boolean } | null = null;
  private bannerTimer = 0;

  // First-person aim state (yaw around +Y, pitch up from horizon)
  private aimYaw = 0;
  private aimPitch = 0.24;
  private targetYaw = 0;
  private targetPitch = 0.24;
  private pointerNdcX = 0;
  private pointerNdcY = 0;
  private hasPointerAim = false;
  private pointerHeld = false;
  private spaceHeld = false;
  private keysHeld = new Set<string>();
  private hitSparkTimer = 0;

  private viewportW = 1280;
  private viewportH = 720;
  private resizeObserver: ResizeObserver;

  private rafId: number | null = null;
  private timerId: number | null = null;
  private destroyed = false;
  private lastFrameMs = performance.now();
  private hudEmitAccum = 0;

  // Scratch vectors & raycaster (hoisted to avoid per-frame allocations)
  private raycaster = new THREE.Raycaster();
  private readonly _pointerVec = new THREE.Vector2();
  private readonly _aimDir = new THREE.Vector3(0, 0.25, -1);
  private readonly _aimPoint = new THREE.Vector3();
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _camFwd = new THREE.Vector3();
  private readonly _camRight = new THREE.Vector3();
  private readonly _basePos = new THREE.Vector3();
  private readonly _dummy = new THREE.Object3D();

  constructor(
    container: HTMLElement,
    onHudUpdate: (snap: HudSnapshot) => void,
    options: { skipIntro?: boolean; autostart?: boolean; hookStartSec?: number } = {}
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    if (!this.isSoftwareGl) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.style.cursor = 'crosshair';
    this.container.appendChild(this.renderer.domElement);

    // Build 3D world, sky, meadow wind grass, perimeter trees & radar landmark
    this.world = buildTerrainAndWorld(this.scene, this.renderer, this.isSoftwareGl);

    // Operator woman + R7 V2 rifle for Hook Beat 1 (seated at y = groundHeightAt(0,0))
    this.operator = buildOperatorWoman(this.isSoftwareGl);
    this.operator.root.position.set(0, groundHeightAt(0, 0), 0);
    this.operator.root.rotation.y = -0.35;
    this.operatorJammer = buildR7V2Jammer();
    this.operatorJammer.root.scale.setScalar(0.86);
    this.operator.jammerSocket.add(this.operatorJammer.root);
    this.scene.add(this.operator.root);

    // First-person R7 V2 viewmodel mounted to camera (framed so OLED telemetry screen is fully readable)
    this.fpsJammer = buildR7V2Jammer();
    this.fpsJammer.root.scale.setScalar(0.82);
    this.fpsMount.position.set(0.29, -0.175, -0.46);
    this.fpsMount.rotation.set(0.06, 0.12, 0);
    this.fpsMount.add(this.fpsJammer.root);
    this.camera.add(this.fpsMount);
    this.scene.add(this.camera);

    // Hook Beat 2/3 target drone
    this.hookDrone = buildDrone('fpv', '5.8GHz', this.isSoftwareGl);
    this.scene.add(this.hookDrone.root);

    // Hook Beat 3 close-up grass wreckage site
    this.wreckage = buildWreckageSite();
    this.scene.add(this.wreckage.group);

    // Volumetric RF Jamming Beam with tight Fresnel edge fade + custom GLSL wave shader + Three fog chunks
    const beamGeo = new THREE.CylinderGeometry(0.06, 0.85, 42, 24, 1, true);
    beamGeo.translate(0, 21, 0);
    beamGeo.rotateX(-Math.PI / 2); // Extends along -Z forward

    this.beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(0xfbbf24) },
          uIntensity: { value: 0.0 },
        },
      ]),
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        #include <fog_pars_vertex>
        void main() {
          vUv = uv;
          vNormalView = normalize(normalMatrix * normal);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPosition.xyz;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        #include <fog_pars_fragment>
        void main() {
          float axial = 1.0 - vUv.y;
          float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 2.8);
          float pulse = 0.5 + 0.5 * sin(vUv.y * 32.0 - uTime * 24.0);
          float core = pow(axial, 1.35) * fresnel * pulse * uIntensity * 0.55;
          gl_FragColor = vec4(uColor * (0.95 + pulse * 0.45), clamp(core, 0.0, 0.62));
          #include <fog_fragment>
        }
      `,
    });
    this.beamMesh = new THREE.Mesh(beamGeo, this.beamMat);
    this.beamMesh.visible = false;
    this.scene.add(this.beamMesh);

    // Pooled RF wave rings (sleek high-tech electromagnetic ripples)
    const ringGeo = new THREE.TorusGeometry(0.32, 0.014, 8, 32);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.waveRings.push({
        mesh,
        mat,
        age: 0,
        maxAge: 0.9,
        active: false,
        vel: new THREE.Vector3(),
      });
    }

    // Pooled 3D explosion spark/debris InstancedMesh
    const shardCount = 160;
    const shardGeo = new THREE.TetrahedronGeometry(0.14, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.45,
      emissive: 0x331100,
      emissiveIntensity: 0.6,
    });
    this.particleMesh = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);

    for (let i = 0; i < shardCount; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 1,
        scale: 0,
        color: new THREE.Color(0xfbbf24),
      });
      this._dummy.position.set(0, -100, 0);
      this._dummy.scale.setScalar(0);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
      this.particleMesh.setColorAt(i, new THREE.Color(0xfbbf24));
    }

    // ResizeObserver for crisp iframe/container responsiveness
    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(200, Math.floor(entry.contentRect.height));
        this.resize(w, h);
      }
    });
    this.resizeObserver.observe(this.container);
    this.resize(this.container.clientWidth || window.innerWidth, this.container.clientHeight || window.innerHeight);

    // Event bindings
    this.bindEvents();

    // Initial state routing (?skipintro=1 / ?autostart=1 / ?hookt=sec)
    if (options.autostart) {
      this.startNewMission();
    } else if (options.skipIntro) {
      this.enterTitle();
    } else {
      this.enterIntro(options.hookStartSec ?? 0);
    }

    // Render frame 0 immediately so WebGL canvas and HUD projections are synced on initial paint
    this.step(0.016);
    this.emitHud();
    this.renderer.render(this.scene, this.camera);
    this.scheduleNextTick();
  }

  private resize(w: number, h: number): void {
    this.viewportW = w;
    this.viewportH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    const updateAimFromClient = (clientX: number, clientY: number) => {
      const rect = dom.getBoundingClientRect();
      const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
      this.pointerNdcX = THREE.MathUtils.clamp(nx, -1, 1);
      this.pointerNdcY = THREE.MathUtils.clamp(ny, -1, 1);
      this.hasPointerAim = true;

      // Gentle camera pan so the player's cursor aims straight at any target on screen
      this.targetYaw = -this.pointerNdcX * 0.48;
      this.targetPitch = THREE.MathUtils.clamp(0.26 + this.pointerNdcY * 0.24, 0.04, 0.84);
    };

    dom.addEventListener('pointermove', (e) => {
      if (this.gameState === 'playing') {
        updateAimFromClient(e.clientX, e.clientY);
      }
    });

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.audio.unlock();
      if (this.gameState === 'playing') {
        updateAimFromClient(e.clientX, e.clientY);
        this.pointerHeld = true;
      }
    });

    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearHeldInputs);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  private handlePointerUp = (): void => {
    this.pointerHeld = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.gameState !== 'playing') return;
    e.preventDefault();
    const idx = BAND_ORDER.indexOf(this.activeBand);
    const delta = e.deltaY > 0 ? 1 : -1;
    const nextIdx = (idx + delta + BAND_ORDER.length) % BAND_ORDER.length;
    this.setBand(BAND_ORDER[nextIdx]);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.keysHeld.add(e.code);
    if (e.code === 'Digit1') this.setBand('2.4GHz');
    if (e.code === 'Digit2') this.setBand('5.8GHz');
    if (e.code === 'Digit3') this.setBand('900MHz');

    if (
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      this.hasPointerAim = false;
      this.pointerNdcX = 0;
      this.pointerNdcY = 0;
    }

    if (e.code === 'Space') {
      if (this.gameState === 'playing') {
        e.preventDefault();
        this.audio.unlock();
        this.spaceHeld = true;
      }
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (this.gameState === 'playing') {
        this.pauseGame();
      } else if (this.gameState === 'paused') {
        this.resumeGame();
      }
    }

    if (e.code === 'KeyM') {
      this.toggleMute();
    }

    if (e.code === 'KeyR' && (this.gameState === 'playing' || this.gameState === 'paused' || this.gameState === 'gameover')) {
      this.startNewMission();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
    if (e.code === 'Space') {
      this.spaceHeld = false;
    }
  };

  private handleVisibility = (): void => {
    if (document.hidden) {
      this.clearHeldInputs();
    }
  };

  private clearHeldInputs = (): void => {
    this.pointerHeld = false;
    this.spaceHeld = false;
    this.keysHeld.clear();
    this.audio.stopCarrier();
  };

  private resetOperatorPose(): void {
    this.operator.root.position.set(0, groundHeightAt(0, 0), 0);
    this.operator.root.rotation.set(0, -0.35, 0);
    this.operator.jammerSocket.rotation.set(0.28, 0.06, 0);
    this.operator.headGroup.rotation.set(0, 0, 0);
  }

  public enterIntro(startSec = 0): void {
    this.clearDrones();
    this.clearHeldInputs();
    this.gameState = 'intro';
    this.hookElapsed = Math.max(0, startSec);
    this.resetOperatorPose();
    this.operator.root.visible = true;
    this.fpsMount.visible = false;
    this.hookDrone.root.visible = true;
    this.wreckage.group.visible = true;
    document.body.dataset.state = 'intro';
    this.emitHud();
  }

  public skipIntro(): void {
    this.audio.unlock();
    this.enterTitle();
  }

  public enterTitle(): void {
    this.clearDrones();
    this.clearHeldInputs();
    this.gameState = 'title';
    this.resetOperatorPose();
    this.operator.root.visible = true;
    this.fpsMount.visible = false;
    this.hookDrone.root.visible = true;
    this.wreckage.group.visible = true;
    this.beamMesh.visible = false;
    document.body.dataset.state = 'title';
    this.emitHud();
  }

  public startNewMission(): void {
    this.audio.unlock();
    this.clearDrones();
    this.clearHeldInputs();

    this.gameState = 'playing';
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.kills = 0;
    this.wave = 1;
    this.integrity = 100;
    this.heat = 0;
    this.overheated = false;
    this.activeBand = '5.8GHz';
    this.aimYaw = 0;
    this.aimPitch = 0.22;
    this.targetYaw = 0;
    this.targetPitch = 0.22;
    this.pointerNdcX = 0;
    this.pointerNdcY = 0;
    this.hasPointerAim = false;
    this.spawnTimer = 0.9;
    this.hitSparkTimer = 0;
    this.hitstopTimer = 0;
    this.trauma = 0;
    this.bannerEvent = { type: 'wave', wave: 1 };
    this.bannerTimer = 2.4;

    this.operator.root.position.set(0, groundHeightAt(0, 0), 0);
    this.operator.root.rotation.set(0, 0, 0);
    this.operator.jammerSocket.rotation.set(0.28, 0.04, 0);
    this.operator.root.visible = true;
    this.fpsMount.visible = false;
    this.hookDrone.root.visible = false;
    this.wreckage.group.visible = false;

    // Seed 2 initial visible targets in the open center/right sky clear of the operator silhouette
    this.spawnDrone('scout', 0.02, 62);
    this.spawnDrone('fpv', -0.34, 68);

    document.body.dataset.state = 'playing';
    this.emitHud();
  }

  public pauseGame(): void {
    if (this.gameState !== 'playing') return;
    this.clearHeldInputs();
    this.gameState = 'paused';
    this.beamMesh.visible = false;
    document.body.dataset.state = 'paused';
    this.emitHud();
  }

  public resumeGame(): void {
    if (this.gameState !== 'paused') return;
    this.audio.unlock();
    this.gameState = 'playing';
    this.lastFrameMs = performance.now();
    document.body.dataset.state = 'playing';
    this.emitHud();
  }

  public setBand(band: FrequencyBand): void {
    if (this.activeBand === band) return;
    this.activeBand = band;
    this.audio.playBandSwitch(band);
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  private clearDrones(): void {
    for (const d of this.activeDrones) {
      this.scene.remove(d.asset.root);
    }
    this.activeDrones = [];
  }

  private spawnDrone(forcedType?: DroneTypeId, forcedAzimuthRad?: number, forcedDistM?: number): void {
    const cfg = getWaveConfig(this.wave);
    const pool = cfg.unlockPool;
    const type = forcedType ?? pool[Math.floor(Math.random() * pool.length)];
    const arch = DRONE_ARCHETYPES[type];
    const band = type === 'stealth' ? BAND_ORDER[Math.floor(Math.random() * BAND_ORDER.length)] : arch.defaultBand;

    const az = forcedAzimuthRad ?? (Math.random() - 0.5) * 1.32;
    const dist = forcedDistM ?? (70 + Math.random() * 22);
    const alt = arch.altitudeMin + Math.random() * (arch.altitudeMax - arch.altitudeMin);

    const pos = new THREE.Vector3(-Math.sin(az) * dist, alt, -Math.cos(az) * dist);
    const asset = buildDrone(type, band, this.isSoftwareGl);
    asset.root.position.copy(pos);
    this.scene.add(asset.root);

    this.activeDrones.push({
      id: this.nextDroneId++,
      type,
      band,
      asset,
      pos,
      vel: new THREE.Vector3(),
      baseSpeed: arch.speed * cfg.speedMultiplier * (0.92 + Math.random() * 0.16),
      orbitSign: Math.random() > 0.5 ? 1 : -1,
      swayPhase: Math.random() * Math.PI * 2,
      hopTimer: arch.hopIntervalSec,
      lockProgress: 0,
      isBeingHit: false,
      crashing: false,
      crashVel: new THREE.Vector3(),
      spinRate: (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 6),
    });
  }

  private spawnBurst(origin: THREE.Vector3, hexColor: number, count: number, speedScale = 1): void {
    const c = new THREE.Color(hexColor);
    for (let i = 0; i < count; i++) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;

      slot.active = true;
      slot.age = 0;
      slot.maxAge = 0.65 + Math.random() * 0.75;
      slot.scale = 0.75 + Math.random() * 1.4;
      slot.pos.copy(origin);
      slot.vel.set(
        (Math.random() - 0.5) * 13 * speedScale,
        (2 + Math.random() * 9) * speedScale,
        (Math.random() - 0.5) * 13 * speedScale
      );
      slot.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      slot.rotVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      slot.color.copy(c);
      if (i % 3 === 0) slot.color.setHex(0xfb923c);
      if (i % 5 === 0) slot.color.setHex(0x38bdf8);
    }
  }

  private spawnWaveRing(origin: THREE.Vector3, dir: THREE.Vector3, hexColor: number): void {
    for (const ring of this.waveRings) {
      if (!ring.active) {
        ring.active = true;
        ring.age = 0;
        ring.maxAge = 0.85;
        ring.mesh.visible = true;
        ring.mesh.position.copy(origin);
        ring.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
        ring.mesh.scale.setScalar(0.35);
        ring.mat.color.setHex(hexColor);
        ring.mat.opacity = 0.82;
        ring.vel.copy(dir).multiplyScalar(28);
        return;
      }
    }
  }

  private scheduleNextTick(): void {
    if (this.destroyed) return;
    if (!this.isSoftwareGl) {
      this.rafId = window.requestAnimationFrame(this.tick);
      return;
    }
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const pollFence = () => {
        if (this.destroyed) return;
        if (!fence) {
          this.timerId = window.setTimeout(this.tick, 80);
          return;
        }
        const status = gl.clientWaitSync(fence, 0, 0);
        if (status === gl.TIMEOUT_EXPIRED) {
          this.timerId = window.setTimeout(pollFence, 16);
        } else {
          gl.deleteSync(fence);
          this.timerId = window.setTimeout(this.tick, 80);
        }
      };
      this.timerId = window.setTimeout(pollFence, 12);
    } else {
      this.timerId = window.setTimeout(this.tick, 80);
    }
  }

  private tick = (): void => {
    if (this.destroyed) return;
    const now = performance.now();
    const rawDt = (now - this.lastFrameMs) / 1000;
    this.lastFrameMs = now;
    const dt = Math.min(Math.max(rawDt, 0.001), this.gameState === 'intro' ? 0.14 : 0.05);

    this.step(dt);
    this.renderer.render(this.scene, this.camera);

    this.scheduleNextTick();
  };

  private step(dt: number): void {
    if (this.gameState === 'paused') {
      return;
    }

    // Sim-level hitstop (camera & world shaders stay alive; gameplay kinematics freeze briefly)
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.trauma = Math.max(0, this.trauma - dt * 1.4);
      return;
    }

    this.simTime += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.45);

    // Update global meadow wind shaders & outpost radar mast
    for (const u of this.world.windUniforms) {
      u.value = this.simTime;
    }
    this.world.radarSpinner.rotation.y = this.simTime * 0.9;
    this.beamMat.uniforms.uTime.value = this.simTime;

    // Update wave rings
    for (const r of this.waveRings) {
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.maxAge) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const p = r.age / r.maxAge;
      r.mesh.position.addScaledVector(r.vel, dt);
      r.mesh.scale.setScalar(0.35 + p * 5.4);
      r.mat.opacity = (1 - p) * 0.72;
    }

    // Update pooled 3D particles
    let particlesMoved = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      particlesMoved = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this._dummy.position.set(0, -100, 0);
        this._dummy.scale.setScalar(0);
        this._dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      p.vel.y -= 14.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const groundY = groundHeightAt(p.pos.x, p.pos.z) + 0.08;
      if (p.pos.y < groundY) {
        p.pos.y = groundY;
        p.vel.y *= -0.32;
        p.vel.x *= 0.72;
        p.vel.z *= 0.72;
      }
      p.rot.x += p.rotVel.x * dt;
      p.rot.y += p.rotVel.y * dt;
      p.rot.z += p.rotVel.z * dt;
      const lifeRatio = 1 - p.age / p.maxAge;
      this._dummy.position.copy(p.pos);
      this._dummy.rotation.copy(p.rot);
      this._dummy.scale.setScalar(p.scale * lifeRatio);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (particlesMoved) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    if (this.gameState === 'intro') {
      this.stepIntro(dt);
    } else if (this.gameState === 'title') {
      this.stepTitle(dt);
    } else if (this.gameState === 'playing') {
      this.stepPlaying(dt);
    } else if (this.gameState === 'gameover') {
      this.stepTitle(dt);
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.045) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private stepIntro(dt: number): void {
    this.hookElapsed += dt;
    const beat = getHookBeat(this.hookElapsed);

    if (beat.done) {
      this.enterTitle();
      return;
    }

    this.operator.update(this.simTime);
    this.wreckage.update(this.simTime);

    // Beat 1 (0..5s): Woman on grass holding R7 V2 + live 5.920 GHz OLED + RF ripples
    if (beat.stage === 'operator') {
      this.operator.root.visible = true;
      this.fpsMount.visible = false;
      this.hookDrone.root.visible = true;

      // Subtle live frequency jitter around 5.920 GHz
      const jitter = Math.sin(this.simTime * 11) * 0.004;
      this.operatorJammer.updateScreen(
        {
          jammingOn: true,
          freqText: `${(5.92 + jitter).toFixed(3)} GHz`,
          band: '5.8GHz',
          lockPct: 100,
          heatPct: 24 + beat.stageProgress * 18,
          overheated: false,
        },
        this.simTime
      );

      // Emit RF pulse rings forward from operator's R7 V2 muzzle
      this.operatorJammer.muzzleAnchor.getWorldPosition(this._v1);
      this.operatorJammer.muzzleAnchor.getWorldDirection(this._v2).negate();
      this.waveSpawnTimer -= dt;
      if (this.waveSpawnTimer <= 0) {
        this.waveSpawnTimer = 0.34;
        this.spawnWaveRing(this._v1, this._v2, 0x38bdf8);
      }

      // Position beam smoothly along jammer forward axis
      this.beamMesh.visible = true;
      this.beamMesh.position.copy(this._v1);
      this.beamMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), this._v2);
      this.beamMat.uniforms.uColor.value.setHex(0x38bdf8);
      this.beamMat.uniforms.uIntensity.value = 0.72;

      // Orbiting heroic shot showcasing anime girl operator + R7 V2 + sunlit meadow
      const angle = -0.48 + beat.stageProgress * 0.56;
      const dist = 2.08 - beat.stageProgress * 0.28;
      this.camera.position.set(
        Math.sin(angle) * dist + 0.06,
        1.48 + beat.stageProgress * 0.08,
        -Math.cos(angle) * dist
      );
      this.camera.lookAt(0.0, 1.44, -0.10);

      // Keep distant Hook drone orbiting overhead
      this.hookDronePos.set(
        Math.sin(this.hookElapsed * 0.45) * 14,
        21,
        -38 + Math.cos(this.hookElapsed * 0.3) * 6
      );
      this.hookDrone.root.position.copy(this.hookDronePos);
      this.hookDrone.update(this.simTime, dt, false, 0);
      return;
    }

    // Beat 2 (5..12s): Optical sight tracking drone in high sky (UNFAZED BY INTERFERENCE / Tracking)
    if (beat.stage === 'tracking') {
      this.operator.root.visible = false;
      this.fpsMount.visible = true;
      this.hookDrone.root.visible = true;

      const sp = beat.stageProgress;
      this.hookDronePos.set(
        -12 + sp * 24 + Math.sin(this.simTime * 2.2) * 2.1,
        19 + Math.sin(sp * Math.PI) * 3.8,
        -42 + sp * 11
      );
      this.hookDrone.root.position.copy(this.hookDronePos);
      this.hookDrone.body.rotation.set(0.18, -0.45, -0.22);
      this.hookDrone.update(this.simTime, dt, false, 0);

      const eyeY = groundHeightAt(0, 0) + 1.65;
      this.camera.position.set(0, eyeY, 0);
      // Slight lead in acquire phase, snapping cleanly on target once locked
      const leadOffset = beat.subPhase === 'acquire' ? (1 - sp * 3.0) * 3.5 : 0;
      this._v1.copy(this.hookDronePos);
      this._v1.x += Math.max(0, leadOffset);
      this.camera.lookAt(this._v1);

      const locked = beat.subPhase === 'locked';
      this.fpsJammer.updateScreen(
        {
          jammingOn: locked,
          freqText: '5.920 GHz',
          band: '5.8GHz',
          lockPct: locked ? Math.min(100, ((this.hookElapsed - 7.2) / 4.8) * 100) : 14,
          heatPct: locked ? 42 : 20,
          overheated: false,
        },
        this.simTime
      );

      this.fpsJammer.muzzleAnchor.getWorldPosition(this._v2);
      this._v3.copy(this.hookDronePos).sub(this._v2).normalize();
      this.beamMesh.visible = locked;
      if (locked) {
        this.beamMesh.position.copy(this._v2);
        this.beamMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), this._v3);
        this.beamMat.uniforms.uColor.value.setHex(0xfbbf24);
        this.beamMat.uniforms.uIntensity.value = 1.05;
        this.waveSpawnTimer -= dt;
        if (this.waveSpawnTimer <= 0) {
          this.waveSpawnTimer = 0.24;
          this.spawnWaveRing(this._v2, this._v3, 0xfbbf24);
        }
      }
      return;
    }

    // Beat 3 (12..18s): Midair breakup spiral -> close-up grass wreckage (Target drone wreckage)
    this.operator.root.visible = false;
    this.fpsMount.visible = false;
    this.beamMesh.visible = false;

    if (beat.subPhase === 'midair_breakup') {
      const bp = (this.hookElapsed - 12.0) / 2.6;
      if (bp < 0.08 && this.particles.every((p) => !p.active)) {
        this.spawnBurst(this.hookDronePos, 0xfbbf24, 38, 1.1);
        this.trauma = 0.55;
      }
      this.hookDrone.root.visible = true;
      this.hookDronePos.y = Math.max(groundHeightAt(this.hookDronePos.x, this.hookDronePos.z) + 0.5, 21 - bp * bp * 20);
      this.hookDronePos.x += dt * 4.5;
      this.hookDrone.root.position.copy(this.hookDronePos);
      this.hookDrone.update(this.simTime, dt, true, 14);

      this.camera.position.set(0, groundHeightAt(0, 0) + 1.65, 0);
      this.camera.lookAt(this.hookDronePos);
    } else {
      this.hookDrone.root.visible = false;
      const wp = (this.hookElapsed - 14.6) / 3.4;
      const wreckPos = this.wreckage.group.position;
      const orbitAng = 0.35 + wp * 0.72;
      this.camera.position.set(
        wreckPos.x + Math.sin(orbitAng) * 1.95,
        wreckPos.y + 0.78 - wp * 0.14,
        wreckPos.z + Math.cos(orbitAng) * 1.95
      );
      this.camera.lookAt(wreckPos.x, wreckPos.y + 0.12, wreckPos.z);
    }
  }

  private stepTitle(dt: number): void {
    this.operator.root.visible = true;
    this.fpsMount.visible = false;
    this.beamMesh.visible = false;
    this.wreckage.group.visible = true;
    this.hookDrone.root.visible = true;

    this.operator.update(this.simTime);
    this.wreckage.update(this.simTime);
    this.operatorJammer.updateScreen(
      {
        jammingOn: true,
        freqText: '5.920 GHz',
        band: this.activeBand,
        lockPct: 0,
        heatPct: 14,
        overheated: false,
      },
      this.simTime
    );

    // Front-3/4 meadow framing showing the Japanese manga girl cleanly on the left side clear of Title card
    const a = this.simTime * 0.25;
    this.camera.position.set(
      -0.28 + Math.sin(a) * 0.18,
      groundHeightAt(0, 0) + 1.48 + Math.cos(a * 0.8) * 0.04,
      -2.28 + Math.cos(a * 0.6) * 0.12
    );
    this.camera.lookAt(-0.78, 1.32, -0.10);

    this.hookDronePos.set(
      Math.sin(this.simTime * 0.38) * 18,
      20 + Math.sin(this.simTime * 0.9) * 2.5,
      -34 + Math.cos(this.simTime * 0.25) * 9
    );
    this.hookDrone.root.position.copy(this.hookDronePos);
    this.hookDrone.body.rotation.set(0.08, -this.simTime * 0.4, 0.12);
    this.hookDrone.update(this.simTime, dt, false, 0);
  }

  private stepPlaying(dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEvent = null;
    }

    // Optional keyboard yaw/pitch adjustments alongside mouse aim
    const yawSpeed = 1.6;
    const pitchSpeed = 1.25;
    if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) this.targetYaw += yawSpeed * dt;
    if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) this.targetYaw -= yawSpeed * dt;
    if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) this.targetPitch += pitchSpeed * dt;
    if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) this.targetPitch -= pitchSpeed * dt;

    this.targetYaw = THREE.MathUtils.clamp(this.targetYaw, -1.25, 1.25);
    this.targetPitch = THREE.MathUtils.clamp(this.targetPitch, 0.04, 0.58);

    const smooth = 1 - Math.exp(-14 * dt);
    this.aimYaw += (this.targetYaw - this.aimYaw) * smooth;
    this.aimPitch += (this.targetPitch - this.aimPitch) * smooth;

    const shake = this.trauma * this.trauma * 0.035;
    const shakeYaw = shake * Math.sin(this.simTime * 49);
    const shakePitch = shake * Math.cos(this.simTime * 43);

    const groundY = groundHeightAt(0, 0);
    this._basePos.set(0, groundY + 1.48, 0);

    // Third-person over-the-shoulder camera looking past the 3D anime operator's back (lower-left framing)
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.aimYaw + shakeYaw;
    this.camera.rotation.x = this.aimPitch + shakePitch;
    this.camera.rotation.z = 0;
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(this._camFwd);
    this._camRight.crossVectors(this._camFwd, this.camera.up).normalize();

    this.camera.position
      .copy(this._basePos)
      .addScaledVector(this._camFwd, -2.42)
      .addScaledVector(this._camRight, 0.84);
    this.camera.position.y = Math.max(
      groundHeightAt(this.camera.position.x, this.camera.position.z) + 0.48,
      this.camera.position.y + 0.26
    );
    this.camera.updateMatrixWorld();

    // Camera forward unit vector + exact cursor 3D raycast aim vector
    if (this.hasPointerAim) {
      this._pointerVec.set(this.pointerNdcX, this.pointerNdcY);
      this.raycaster.setFromCamera(this._pointerVec, this.camera);
      this._aimDir.copy(this.raycaster.ray.direction).normalize();
    } else {
      this._aimDir.copy(this._camFwd);
    }

    const wantsFire = this.pointerHeld || this.spaceHeld;
    const isFiring = wantsFire && !this.overheated;

    // Animate 3D anime operator back view, swaying ponytail & R7 V2 aiming pose
    this.operator.update(this.simTime);
    const bodyTurn = this.aimYaw - (this.hasPointerAim ? this.pointerNdcX * 0.28 : 0);
    this.operator.root.rotation.y += (bodyTurn - this.operator.root.rotation.y) * smooth;
    const aimTilt = 0.16 + this.aimPitch * 0.72 + (this.hasPointerAim ? this.pointerNdcY * 0.26 : 0);
    const recoilKick = isFiring ? Math.sin(this.simTime * 42) * 0.015 + 0.025 : 0;
    this.operator.jammerSocket.rotation.set(
      THREE.MathUtils.clamp(aimTilt + recoilKick, 0.05, 0.85),
      this.hasPointerAim ? -this.pointerNdcX * 0.16 : 0.04,
      0
    );
    this.operator.headGroup.rotation.x = THREE.MathUtils.clamp(this.aimPitch * 0.45, 0, 0.35);

    // Spawn waves
    const waveCfg = getWaveConfig(this.wave);
    this.spawnTimer -= dt;
    const activeAliveCount = this.activeDrones.filter((d) => !d.crashing).length;
    if (this.spawnTimer <= 0 && activeAliveCount < waveCfg.maxActive) {
      this.spawnTimer = waveCfg.spawnInterval;
      this.spawnDrone();
    }

    // Check EW jammer proximity static penalty
    const hasJammerStatic = this.activeDrones.some(
      (d) =>
        !d.crashing &&
        d.type === 'jammer' &&
        d.pos.length() < 42
    );

    let maxLockThisFrame = 0;
    let matchedAny = false;
    let lockedTargetPos: THREE.Vector3 | null = null;
    let bestLockedAngle = 999;
    const coneMaxRad = 0.22;
    const camPos = this.camera.position;
    this.hitSparkTimer = Math.max(0, this.hitSparkTimer - dt);

    for (let i = this.activeDrones.length - 1; i >= 0; i--) {
      const d = this.activeDrones[i];
      d.isBeingHit = false;

      if (d.crashing) {
        d.crashVel.y -= 17.5 * dt;
        d.pos.addScaledVector(d.crashVel, dt);
        d.asset.root.position.copy(d.pos);
        d.asset.update(this.simTime, dt, true, d.spinRate);

        const gy = groundHeightAt(d.pos.x, d.pos.z) + 0.3;
        if (d.pos.y <= gy) {
          this.spawnBurst(d.pos, BAND_SPECS[d.band].hex, 18, 0.7);
          this.scene.remove(d.asset.root);
          this.activeDrones.splice(i, 1);
        }
        continue;
      }

      // Frequency hop for stealth wing
      const arch = DRONE_ARCHETYPES[d.type];
      if (arch.hopIntervalSec > 0) {
        d.hopTimer -= dt;
        if (d.hopTimer <= 0) {
          d.hopTimer = arch.hopIntervalSec;
          const idx = BAND_ORDER.indexOf(d.band);
          d.band = BAND_ORDER[(idx + 1) % BAND_ORDER.length];
          const hex = BAND_SPECS[d.band].hex;
          d.asset.ledMat.color.setHex(hex);
          d.asset.ledMat.emissive.setHex(hex);
        }
      }

      // 3D flight approach toward operator defense perimeter with smooth orbital arc
      this._v1.copy(this._basePos).sub(d.pos);
      const dist = this._v1.length();
      const dirToBase = this._v1.normalize();

      // Lateral tangent vector for smooth sweeping airframe arc
      this._v2.set(-dirToBase.z, 0, dirToBase.x).normalize();
      const swayFreq = d.type === 'fpv' ? 1.5 : 0.9;
      const lateralAmp = d.type === 'fpv' ? 5.2 : d.type === 'stealth' ? 4.4 : 2.8;
      const sway = (2.2 * d.orbitSign) + Math.sin(this.simTime * swayFreq + d.swayPhase) * lateralAmp * d.orbitSign;
      const radialFactor = dist > 30 ? 0.62 : 0.78;

      d.vel.copy(dirToBase).multiplyScalar(d.baseSpeed * radialFactor);
      d.vel.addScaledVector(this._v2, sway);
      d.vel.y += Math.sin(this.simTime * 1.4 + d.swayPhase) * 1.1;

      d.pos.addScaledVector(d.vel, dt);
      const floorY = groundHeightAt(d.pos.x, d.pos.z) + 5.5;
      if (d.pos.y < floorY) d.pos.y = floorY;

      d.asset.root.position.copy(d.pos);
      d.asset.root.lookAt(d.pos.x + d.vel.x, d.pos.y + d.vel.y * 0.25, d.pos.z + d.vel.z);
      d.asset.body.rotation.z = THREE.MathUtils.clamp(-sway * 0.045, -0.35, 0.35);
      d.asset.update(this.simTime, dt, false, 0);

      // Perimeter breach check
      if (dist <= 6.5) {
        this.integrity = Math.max(0, this.integrity - arch.breachDamage);
        this.combo = 0;
        this.trauma = Math.min(1, this.trauma + 0.68);
        this.audio.playBreachAlert();
        this.spawnBurst(d.pos, 0xef4444, 24, 0.9);
        this.scene.remove(d.asset.root);
        this.activeDrones.splice(i, 1);

        if (this.integrity <= 0) {
          this.triggerGameOver();
          return;
        }
        continue;
      }

      // Compute 3D cursor-ray alignment angle & jamming damage/lock rate
      this._v3.copy(d.pos).sub(camPos).normalize();
      const angleRad = Math.acos(THREE.MathUtils.clamp(this._aimDir.dot(this._v3), -1, 1));
      const lockEval = computeLockRate({
        angleRad,
        coneMaxRad,
        distanceM: dist,
        activeBand: this.activeBand,
        targetBand: d.band,
        hasNearbyJammerStatic: hasJammerStatic && d.type !== 'jammer',
      });

      if (isFiring && lockEval.inCone) {
        d.isBeingHit = true;
        d.asset.ledMat.emissiveIntensity = 4.6;
        if (angleRad < bestLockedAngle) {
          bestLockedAngle = angleRad;
          lockedTargetPos = d.pos;
        }
        if (this.hitSparkTimer <= 0) {
          this.hitSparkTimer = 0.085;
          this.spawnBurst(d.pos, lockEval.bandMatched ? 0x34d399 : 0xfbbf24, 4, 0.42);
        }

        if (lockEval.bandMatched) matchedAny = true;
        d.lockProgress = Math.min(1, d.lockProgress + (lockEval.ratePerSec / arch.hp) * dt);
        maxLockThisFrame = Math.max(maxLockThisFrame, d.lockProgress);
        this.audio.playLockPulse(d.lockProgress);

        if (d.lockProgress >= 1) {
          // Drone intercepted!
          const res = scoreTakedown(
            {
              score: this.score,
              combo: this.combo,
              maxCombo: this.maxCombo,
              kills: this.kills,
              wave: this.wave,
            },
            d.type,
            lockEval.bandMatched
          );
          this.score = res.nextScore;
          this.combo = res.nextCombo;
          this.maxCombo = res.nextMaxCombo;
          this.kills = res.nextKills;
          this.wave = res.nextWave;
          if (this.score > this.bestScore) {
            this.bestScore = this.score;
            saveBestScore(this.bestScore);
          }
          if (res.waveAdvanced) {
            this.integrity = Math.min(100, this.integrity + 15);
            this.bannerEvent = { type: 'wave', wave: this.wave, healed: true };
            this.bannerTimer = 2.6;
          }

          d.crashing = true;
          d.isBeingHit = false;
          d.crashVel.copy(d.vel).multiplyScalar(0.55);
          d.crashVel.y = -2.5;
          this.hitstopTimer = 0.038;
          this.trauma = Math.min(1, this.trauma + 0.44);
          this.audio.playTakedown();
          this.spawnBurst(d.pos, BAND_SPECS[d.band].hex, 34, 1.0);
        }
      } else {
        d.asset.ledMat.emissiveIntensity = 2.1;
        d.lockProgress = Math.max(0, d.lockProgress - 0.10 * dt);
      }
    }

    // Thermal overheat progression
    const wasOverheated = this.overheated;
    const nextHeat = stepHeatState(
      { heat: this.heat, overheated: this.overheated },
      isFiring,
      matchedAny,
      dt
    );
    this.heat = nextHeat.heat;
    this.overheated = nextHeat.overheated;
    if (!wasOverheated && this.overheated) {
      this.audio.playOverheat();
      this.bannerEvent = { type: 'overheat', wave: this.wave };
      this.bannerTimer = 2.0;
    }

    // Update operator's R7 V2 OLED & emit RF beam from her rifle muzzle onto cursor ray / locked drone
    const spec = BAND_SPECS[this.activeBand];
    this.operatorJammer.updateScreen(
      {
        jammingOn: isFiring,
        freqText: spec.freqGHz,
        band: this.activeBand,
        lockPct: maxLockThisFrame * 100,
        heatPct: this.heat,
        overheated: this.overheated,
      },
      this.simTime
    );

    this.beamMesh.visible = isFiring;
    if (isFiring) {
      this.operatorJammer.muzzleAnchor.getWorldPosition(this._v1);
      if (lockedTargetPos) {
        this._aimPoint.copy(lockedTargetPos);
      } else {
        this._aimPoint.copy(camPos).addScaledVector(this._aimDir, 44);
      }
      this._v2.copy(this._aimPoint).sub(this._v1).normalize();

      this.beamMesh.position.copy(this._v1);
      this.beamMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), this._v2);
      this.beamMat.uniforms.uColor.value.setHex(spec.hex);
      this.beamMat.uniforms.uIntensity.value = 0.82 + maxLockThisFrame * 0.65;

      this.waveSpawnTimer -= dt;
      if (this.waveSpawnTimer <= 0) {
        this.waveSpawnTimer = 0.22;
        this.spawnWaveRing(this._v1, this._v2, spec.hex);
      }
    }

    this.audio.updateCarrier(isFiring, this.activeBand, maxLockThisFrame);
  }

  private triggerGameOver(): void {
    this.clearHeldInputs();
    this.gameState = 'gameover';
    this.beamMesh.visible = false;
    this.fpsMount.visible = false;
    document.body.dataset.state = 'gameover';
    this.emitHud();
  }

  private projectToScreen(worldPos: THREE.Vector3): { x: number; y: number; inFront: boolean } {
    this._v1.copy(worldPos).project(this.camera);
    const inFront = this._v1.z < 1.0;
    const x = (this._v1.x * 0.5 + 0.5) * this.viewportW;
    const y = (-this._v1.y * 0.5 + 0.5) * this.viewportH;
    return { x, y, inFront };
  }

  private emitHud(): void {
    this.camera.updateMatrixWorld();
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    const beat = getHookBeat(this.hookElapsed);

    // Hook target projection (during Beat 2 tracking)
    const hookProj = this.projectToScreen(this.hookDronePos);
    const hookDist = this.hookDronePos.distanceTo(this.camera.position);
    const hookAlt = Math.max(0, this.hookDronePos.y - groundHeightAt(this.hookDronePos.x, this.hookDronePos.z));
    const hookElev = THREE.MathUtils.radToDeg(Math.atan2(this.hookDronePos.y - this.camera.position.y, Math.hypot(this.hookDronePos.x, this.hookDronePos.z)));
    const hookAzim = THREE.MathUtils.radToDeg(Math.atan2(-this.hookDronePos.x, -this.hookDronePos.z));

    // Gameplay drone projections
    const camPos = this.camera.position;
    let bestPrimaryId = -1;
    let bestPrimaryScore = -1;

    const projectedDrones: ProjectedDroneHud[] = this.activeDrones.map((d) => {
      const p = this.projectToScreen(d.pos);
      const dist = d.pos.distanceTo(camPos);
      const alt = Math.max(0, d.pos.y - groundHeightAt(d.pos.x, d.pos.z));
      const onScreen =
        p.inFront && p.x >= 20 && p.x <= this.viewportW - 20 && p.y >= 20 && p.y <= this.viewportH - 20;

      const dx = p.x - this.viewportW * 0.5;
      const dy = p.y - this.viewportH * 0.5;
      const offscreenAngle = p.inFront ? Math.atan2(dy, dx) : Math.atan2(-dy, -dx);

      const centerDist = Math.hypot(dx, dy);
      const priScore = d.crashing ? -1 : d.lockProgress * 1000 + Math.max(0, 400 - centerDist);
      if (priScore > bestPrimaryScore) {
        bestPrimaryScore = priScore;
        bestPrimaryId = d.id;
      }

      const lockPct = Math.round(d.lockProgress * 100);
      return {
        id: d.id,
        type: d.type,
        label: DRONE_ARCHETYPES[d.type].label,
        band: d.band,
        screenX: p.x,
        screenY: p.y,
        onScreen,
        offscreenAngle,
        distanceM: Math.round(dist),
        altitudeM: Math.round(alt),
        lockPct,
        hpPct: Math.max(0, 100 - lockPct),
        isBeingHit: d.isBeingHit,
        crashing: d.crashing,
        isPrimary: false,
        bandMatched: d.band === this.activeBand,
      };
    });

    for (const d of projectedDrones) {
      if (d.id === bestPrimaryId) d.isPrimary = true;
    }

    const jammedByStatic = this.activeDrones.some(
      (d) => !d.crashing && d.type === 'jammer' && d.pos.length() < 42
    );

    const reticleX =
      this.hasPointerAim && this.gameState === 'playing'
        ? (this.pointerNdcX * 0.5 + 0.5) * this.viewportW
        : this.viewportW * 0.5;
    const reticleY =
      this.hasPointerAim && this.gameState === 'playing'
        ? (-this.pointerNdcY * 0.5 + 0.5) * this.viewportH
        : this.viewportH * 0.5;

    const azimDir = this.gameState === 'playing' ? this._aimDir : this._camFwd;
    const azimDeg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(azimDir.x, -azimDir.z)));
    const elevDeg = Math.round(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(azimDir.y, -1, 1))));

    this.onHudUpdate({
      state: this.gameState,
      hookElapsed: this.hookElapsed,
      hookStage: beat.stage,
      hookSubPhase: beat.subPhase,
      hookTargetScreen: {
        x: hookProj.x,
        y: hookProj.y,
        visible: hookProj.inFront,
        distM: Math.round(hookDist),
        altM: Math.round(hookAlt),
        elevDeg: Math.round(hookElev),
        azimDeg: Math.round(hookAzim),
        lockPct: beat.subPhase === 'locked' ? Math.min(100, Math.round(((this.hookElapsed - 7.2) / 4.8) * 100)) : 0,
      },
      score: this.score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      kills: this.kills,
      wave: this.wave,
      integrity: this.integrity,
      activeBand: this.activeBand,
      heat: Math.round(this.heat),
      overheated: this.overheated,
      firing: (this.pointerHeld || this.spaceHeld) && !this.overheated && this.gameState === 'playing',
      muted: this.audio.isMuted(),
      aimAzimDeg: azimDeg,
      aimElevDeg: elevDeg,
      reticleScreen: { x: reticleX, y: reticleY },
      bannerEvent: this.bannerEvent,
      jammedByStatic,
      drones: projectedDrones,
      bestScore: this.bestScore,
    });
  }

  public dispose(): void {
    this.destroyed = true;
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    if (this.timerId !== null) window.clearTimeout(this.timerId);
    this.resizeObserver.disconnect();
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearHeldInputs);
    document.removeEventListener('visibilitychange', this.handleVisibility);

    this.audio.stopCarrier();
    this.operatorJammer.dispose();
    this.fpsJammer.dispose();
    this.world.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
