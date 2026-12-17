import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BAND_SPECS,
  groundHeightAt,
  mulberry32,
  type DroneTypeId,
  type FrequencyBand,
} from './rules.ts';

export interface JammerDisplayState {
  jammingOn: boolean;
  freqText: string;
  band: FrequencyBand;
  lockPct: number;
  heatPct: number;
  overheated: boolean;
}

export interface R7V2Asset {
  root: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  ledMat: THREE.MeshStandardMaterial;
  screenTexture: THREE.CanvasTexture;
  updateScreen: (state: JammerDisplayState, elapsed: number) => void;
  dispose: () => void;
}

export interface OperatorAsset {
  root: THREE.Group;
  jammerSocket: THREE.Group;
  ponytail: THREE.Object3D;
  headGroup: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  update: (t: number) => void;
}

export interface DroneAsset {
  root: THREE.Group;
  body: THREE.Group;
  rotors: THREE.Object3D[];
  ledMat: THREE.MeshStandardMaterial;
  auraRing: THREE.Mesh | null;
  update: (t: number, dt: number, spinningOut: boolean, spinRate: number) => void;
}

export interface WorldHandles {
  terrain: THREE.Mesh;
  sky: THREE.Mesh;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  radarSpinner: THREE.Object3D;
  windUniforms: Array<{ value: number }>;
  envTexture: THREE.Texture;
  dispose: () => void;
}

/** Generate procedural meadow grass/soil albedo + roughness CanvasTextures (zero external URLs). */
function createMeadowTextures(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const rand = mulberry32(4049);
  ctx.fillStyle = '#2d571e';
  ctx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1.2 + rand() * 3.8;
    const tone = rand();
    if (tone < 0.45) {
      ctx.fillStyle = 'rgba(35, 74, 22, 0.44)';
      rCtx.fillStyle = 'rgba(218, 218, 218, 0.35)';
    } else if (tone < 0.8) {
      ctx.fillStyle = 'rgba(64, 108, 34, 0.38)';
      rCtx.fillStyle = 'rgba(192, 192, 192, 0.35)';
    } else {
      ctx.fillStyle = 'rgba(98, 112, 46, 0.25)';
      rCtx.fillStyle = 'rgba(235, 235, 235, 0.3)';
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    rCtx.beginPath();
    rCtx.arc(x, y, r, 0, Math.PI * 2);
    rCtx.fill();
  }

  ctx.lineWidth = 1;
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 6;
    const ang = -Math.PI / 2 + (rand() - 0.5) * 0.7;
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(84, 132, 42, 0.34)' : 'rgba(24, 54, 16, 0.38)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(36, 36);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(36, 36);

  return { map, roughnessMap };
}

/** Build a tapered 4-row curved grass blade geometry with pivot at y = 0 (3DCodeVerse grass craft). */
function createGrassBladeGeometry(): THREE.BufferGeometry {
  const rows = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const baseWidth = 0.048;
  const bladeHeight = 0.44;

  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const y = t * bladeHeight;
    const w = baseWidth * (1 - t * 0.88);
    const curveZ = t * t * 0.07;
    positions.push(-w * 0.5, y, curveZ);
    positions.push(w * 0.5, y, curveZ);
    uvs.push(0, t, 1, t);
  }
  for (let i = 0; i < rows; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build complete 3D sunlit meadow world, graded cerulean sky dome, wind grass, tree clusters & radar landmark. */
export function buildTerrainAndWorld(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): WorldHandles {
  const windUniforms: Array<{ value: number }> = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTarget = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.68;
  roomEnv.dispose();
  pmrem.dispose();

  // Sun placed off to upper-right-rear so front-facing targets remain clearly lit against blue sky
  const sunDir = new THREE.Vector3(0.56, 0.58, 0.58).normalize();
  const horizonHex = 0xbfdcf2;

  // Custom graded cerulean sky dome (3dcode: no-fog, sky dome exempt, calibrated for ACES exposure 1.0)
  const skyTime = { value: 0 };
  windUniforms.push(skyTime);
  const skyGeo = new THREE.SphereGeometry(900, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    name: 'SkyDome',
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: skyTime,
      uSunDir: { value: sunDir },
      uZenith: { value: new THREE.Color(0x1f5ca8) },
      uMidSky: { value: new THREE.Color(0x4b93d6) },
      uHorizon: { value: new THREE.Color(horizonHex) },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uZenith;
      uniform vec3 uMidSky;
      uniform vec3 uHorizon;
      varying vec3 vWorldDir;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbmCloud(vec2 p) {
        float v = 0.0;
        v += 0.55 * vnoise(p);
        v += 0.30 * vnoise(p * 2.13 + vec2(3.7, 1.9));
        v += 0.15 * vnoise(p * 4.41 - vec2(2.1, 5.3));
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 skyCol = mix(uHorizon, uMidSky, smoothstep(0.0, 0.24, h));
        skyCol = mix(skyCol, uZenith, smoothstep(0.22, 0.82, h));

        // Soft drifting cumulus clouds above horizon
        if (dir.y > 0.03) {
          vec2 uv = dir.xz / (dir.y + 0.28) * 1.45 + vec2(uTime * 0.012, uTime * 0.004);
          float c = fbmCloud(uv);
          float cloudMask = smoothstep(0.54, 0.78, c) * smoothstep(0.03, 0.18, dir.y);
          vec3 cloudCol = mix(vec3(0.84, 0.91, 0.98), vec3(1.0, 0.99, 0.96), smoothstep(0.55, 0.85, c));
          skyCol = mix(skyCol, cloudCol, cloudMask * 0.62);
        }

        // Subtle warm solar glow behind-right (never blows out front-looking combat sky)
        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        skyCol += vec3(1.0, 0.92, 0.78) * pow(sunAmt, 24.0) * 0.32;
        skyCol += vec3(1.0, 0.96, 0.88) * smoothstep(0.9985, 0.9997, sunAmt) * 0.9;

        gl_FragColor = vec4(skyCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.name = 'SkyDome';
  scene.add(sky);
  disposables.push(skyGeo, skyMat);

  // Horizon-matched atmospheric fog
  scene.fog = new THREE.FogExp2(horizonHex, 0.0042);

  // Key sunlight + sky/ground hemisphere fill
  const sunLight = new THREE.DirectionalLight(0xfff4e0, 2.35);
  sunLight.position.copy(sunDir).multiplyScalar(90);
  if (!isSoftwareGl) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 220;
    sunLight.shadow.camera.left = -45;
    sunLight.shadow.camera.right = 45;
    sunLight.shadow.camera.top = 45;
    sunLight.shadow.camera.bottom = -45;
    sunLight.shadow.bias = -0.0005;
  }
  scene.add(sunLight);

  const hemiLight = new THREE.HemisphereLight(0x7fbcf4, 0x354a24, 0.88);
  scene.add(hemiLight);

  // Terrain mesh following groundHeightAt(x, z)
  const { map: grassMap, roughnessMap: grassRough } = createMeadowTextures();
  disposables.push(grassMap, grassRough);

  const groundGeo = new THREE.PlaneGeometry(340, 340, 96, 96);
  groundGeo.rotateX(-Math.PI / 2);
  const posAttr = groundGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, groundHeightAt(x, z));
  }
  groundGeo.computeVertexNormals();

  const groundMat = new THREE.MeshStandardMaterial({
    map: grassMap,
    roughnessMap: grassRough,
    roughness: 0.9,
    metalness: 0.02,
    color: 0xffffff,
  });
  const terrain = new THREE.Mesh(groundGeo, groundMat);
  terrain.name = 'Ground';
  terrain.receiveShadow = !isSoftwareGl;
  scene.add(terrain);
  disposables.push(groundGeo, groundMat);

  // Wind-animated tapered grass blades (single InstancedMesh draw call)
  const bladeCount = isSoftwareGl ? 2200 : 4800;
  const bladeGeo = createGrassBladeGeometry();
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x4b8328,
    roughness: 0.78,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  bladeMat.customProgramCacheKey = () => 'meadow_wind_grass_v1';
  bladeMat.onBeforeCompile = (shader) => {
    const uTime = { value: 0 };
    windUniforms.push(uTime);
    shader.uniforms.uTime = uTime;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vec4 instOrigin = vec4(0.0, 0.0, 0.0, 1.0);
      #ifdef USE_INSTANCING
        instOrigin = instanceMatrix * instOrigin;
      #endif
      float hFactor = clamp(position.y / 0.44, 0.0, 1.0);
      float gust = sin(uTime * 2.4 + instOrigin.x * 0.35 + instOrigin.z * 0.25) * 0.16
                 + sin(uTime * 4.1 + instOrigin.x * 0.8) * 0.05;
      transformed.x += gust * hFactor * hFactor * 0.95;
      transformed.z += gust * hFactor * hFactor * 0.45;
      `
    );
  };

  const grassInst = new THREE.InstancedMesh(bladeGeo, bladeMat, bladeCount);
  grassInst.name = 'MeadowGrass';
  const rand = mulberry32(9001);
  const dummy = new THREE.Object3D();
  const bladeColor = new THREE.Color();

  for (let i = 0; i < bladeCount; i++) {
    // Concentrate blades densely inside the 22m clearing & wreckage area, sparser out to 46m
    const bias = rand() < 0.72 ? Math.pow(rand(), 0.75) * 20 : 18 + rand() * 28;
    const ang = rand() * Math.PI * 2;
    const gx = Math.cos(ang) * bias;
    const gz = Math.sin(ang) * bias;
    const gy = groundHeightAt(gx, gz);

    dummy.position.set(gx, gy - 0.02, gz);
    dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.2);
    const s = 0.78 + rand() * 0.78;
    dummy.scale.set(0.85 + rand() * 0.5, s, 1);
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);

    bladeColor.setHSL(0.25 + (rand() - 0.5) * 0.045, 0.52 + rand() * 0.14, 0.25 + rand() * 0.13);
    grassInst.setColorAt(i, bladeColor);
  }
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  scene.add(grassInst);
  disposables.push(bladeGeo, bladeMat);

  // Distant 3-tiered pine clusters & boulders framing the horizon (seated cleanly on groundHeightAt)
  const treeCount = 68;
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 2.6, 8);
  trunkGeo.translate(0, 1.3, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.92, metalness: 0.02 });
  const crownGeo1 = new THREE.ConeGeometry(2.35, 3.2, 9);
  crownGeo1.translate(0, 3.3, 0);
  const crownGeo2 = new THREE.ConeGeometry(1.82, 2.9, 9);
  crownGeo2.translate(0, 5.1, 0);
  const crownGeo3 = new THREE.ConeGeometry(1.2, 2.5, 9);
  crownGeo3.translate(0, 6.7, 0);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x245222, roughness: 0.86, metalness: 0.02 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crowns1 = new THREE.InstancedMesh(crownGeo1, crownMat, treeCount);
  const crowns2 = new THREE.InstancedMesh(crownGeo2, crownMat, treeCount);
  const crowns3 = new THREE.InstancedMesh(crownGeo3, crownMat, treeCount);
  trunks.name = 'PerimeterTrunks';
  crowns1.name = 'PerimeterCrownsLow';
  crowns2.name = 'PerimeterCrownsMid';
  crowns3.name = 'PerimeterCrownsTop';
  if (!isSoftwareGl) {
    trunks.castShadow = true;
    crowns1.castShadow = true;
    crowns2.castShadow = true;
    crowns3.castShadow = true;
  }

  for (let i = 0; i < treeCount; i++) {
    const clusterAngle = ((i % 9) / 9) * Math.PI * 2 + (rand() - 0.5) * 0.36;
    const dist = 36 + rand() * 68;
    const tx = Math.cos(clusterAngle) * dist + (rand() - 0.5) * 7;
    const tz = Math.sin(clusterAngle) * dist + (rand() - 0.5) * 7;
    const ty = groundHeightAt(tx, tz);
    const scale = 0.85 + rand() * 0.85;

    dummy.position.set(tx, ty - 0.15, tz);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    crowns1.setMatrixAt(i, dummy.matrix);
    crowns2.setMatrixAt(i, dummy.matrix);
    crowns3.setMatrixAt(i, dummy.matrix);

    bladeColor.setHSL(0.3 + (rand() - 0.5) * 0.05, 0.44, 0.2 + rand() * 0.08);
    crowns1.setColorAt(i, bladeColor);
    crowns2.setColorAt(i, bladeColor.clone().multiplyScalar(1.08));
    crowns3.setColorAt(i, bladeColor.clone().multiplyScalar(1.16));
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns1.instanceMatrix.needsUpdate = true;
  crowns2.instanceMatrix.needsUpdate = true;
  crowns3.instanceMatrix.needsUpdate = true;
  if (crowns1.instanceColor) crowns1.instanceColor.needsUpdate = true;
  if (crowns2.instanceColor) crowns2.instanceColor.needsUpdate = true;
  if (crowns3.instanceColor) crowns3.instanceColor.needsUpdate = true;
  scene.add(trunks, crowns1, crowns2, crowns3);
  disposables.push(trunkGeo, trunkMat, crownGeo1, crownGeo2, crownGeo3, crownMat);

  // Field boulders for natural depth breakup
  const rockGeo = new THREE.DodecahedronGeometry(0.9, 1);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6c7278, roughness: 0.9, metalness: 0.04 });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 24);
  rocks.name = 'MeadowRocks';
  for (let i = 0; i < 24; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 16 + rand() * 44;
    const rx = Math.cos(ang) * dist;
    const rz = Math.sin(ang) * dist;
    const ry = groundHeightAt(rx, rz);
    dummy.position.set(rx, ry - 0.2, rz);
    dummy.rotation.set(rand() * 2, rand() * 3, rand() * 2);
    dummy.scale.set(0.7 + rand() * 1.1, 0.45 + rand() * 0.65, 0.7 + rand() * 1.1);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
  }
  rocks.instanceMatrix.needsUpdate = true;
  scene.add(rocks);
  disposables.push(rockGeo, rockMat);

  // Tactical perimeter defense radar mast (defended outpost landmark on ridge)
  const radarTower = new THREE.Group();
  radarTower.name = 'OutpostRadarMast';
  const rx = -24;
  const rz = -34;
  radarTower.position.set(rx, groundHeightAt(rx, rz), rz);

  const concretePad = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.5, 0.4, 8),
    new THREE.MeshStandardMaterial({ color: 0x7b8288, roughness: 0.92, metalness: 0.05 })
  );
  concretePad.position.y = 0.2;
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.36, 7.4, 10),
    new THREE.MeshStandardMaterial({ color: 0x454e56, roughness: 0.45, metalness: 0.72 })
  );
  mast.position.y = 3.9;
  const shelter = new THREE.Mesh(
    new RoundedBoxGeometry(2.4, 1.8, 2.1, 2, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x424d3f, roughness: 0.78, metalness: 0.18 })
  );
  shelter.position.set(0.9, 1.1, 0.4);

  const radarSpinner = new THREE.Group();
  radarSpinner.position.y = 7.75;
  const dishBar = new THREE.Mesh(
    new RoundedBoxGeometry(2.6, 0.48, 0.22, 2, 0.05),
    new THREE.MeshStandardMaterial({ color: 0xdbe3ea, roughness: 0.36, metalness: 0.42 })
  );
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 10),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    })
  );
  beacon.position.y = 0.42;
  radarSpinner.add(dishBar, beacon);
  radarTower.add(concretePad, mast, shelter, radarSpinner);
  scene.add(radarTower);

  return {
    terrain,
    sky,
    sunLight,
    hemiLight,
    radarSpinner,
    windUniforms,
    envTexture: envTarget.texture,
    dispose: () => {
      envTarget.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

/** Draw live OLED telemetry screen onto the R7 V2 side/rear CanvasTexture. */
function drawJammerOled(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: JammerDisplayState,
  elapsed: number
): void {
  const spec = BAND_SPECS[state.band];
  ctx.fillStyle = '#040b12';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  ctx.fillStyle = state.overheated ? '#ef4444' : state.jammingOn ? '#34d399' : '#38bdf8';
  ctx.fillRect(10, 10, w - 20, 28);
  ctx.fillStyle = '#041019';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(
    state.overheated ? 'THERMAL LOCK' : state.jammingOn ? 'JAMMING ON' : 'R7 V2 READY',
    18,
    30
  );
  ctx.textAlign = 'right';
  ctx.fillText('R7 V2', w - 18, 30);

  ctx.textAlign = 'left';
  ctx.fillStyle = state.jammingOn ? '#fbbf24' : spec.color;
  ctx.font = 'bold 34px monospace';
  ctx.fillText(state.freqText, 16, 78);

  const barCount = 16;
  const bw = (w - 32) / barCount;
  for (let i = 0; i < barCount; i++) {
    const wave =
      0.35 +
      0.55 *
        Math.abs(
          Math.sin(elapsed * (state.jammingOn ? 9.5 : 2.2) + i * 0.68) *
            Math.cos(elapsed * 3.1 - i * 0.35)
        );
    const bh = Math.max(6, wave * 42);
    ctx.fillStyle = state.overheated ? '#ef4444' : i % 3 === 0 ? '#fbbf24' : spec.color;
    ctx.fillRect(16 + i * bw, 134 - bh, bw - 3, bh);
  }

  ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.fillRect(16, 146, w - 32, 10);
  ctx.fillStyle = state.heatPct > 75 ? '#ef4444' : '#38bdf8';
  ctx.fillRect(16, 146, ((w - 32) * Math.min(100, Math.max(0, state.heatPct))) / 100, 10);
}

/** Build detailed composite 3D R7 V2 handheld anti-drone jammer rifle (12+ parts, OLED screen). */
export function buildR7V2Jammer(): R7V2Asset {
  const root = new THREE.Group();
  root.name = 'R7V2Jammer';

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1c242d, roughness: 0.42, metalness: 0.65 });
  const armorMat = new THREE.MeshStandardMaterial({ color: 0x2f3b47, roughness: 0.56, metalness: 0.32 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x13181e, roughness: 0.88, metalness: 0.05 });
  const copperMat = new THREE.MeshStandardMaterial({ color: 0xc27b3a, roughness: 0.28, metalness: 0.88 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.65,
    roughness: 0.2,
    metalness: 0.1,
  });

  const receiver = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.14, 0.56, 3, 0.018), bodyMat);
  receiver.position.set(0, 0.02, 0.04);
  root.add(receiver);

  const rail = new THREE.Mesh(new RoundedBoxGeometry(0.046, 0.024, 0.42, 2, 0.005), armorMat);
  rail.position.set(0, 0.098, 0.02);
  root.add(rail);

  const opticTube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.12, 16), bodyMat);
  opticTube.rotation.x = Math.PI / 2;
  opticTube.position.set(0, 0.135, 0.04);
  root.add(opticTube);

  const opticLens = new THREE.Mesh(
    new THREE.CircleGeometry(0.022, 16),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.9, roughness: 0.1, metalness: 0.8 })
  );
  opticLens.position.set(0, 0.135, -0.021);
  opticLens.rotation.y = Math.PI;
  root.add(opticLens);

  for (let i = 0; i < 6; i++) {
    const fin = new THREE.Mesh(new RoundedBoxGeometry(0.126, 0.09, 0.016, 1, 0.004), armorMat);
    fin.position.set(0, 0.025, -0.06 - i * 0.038);
    root.add(fin);
  }

  const dishPts = [
    new THREE.Vector2(0.015, 0),
    new THREE.Vector2(0.048, 0.02),
    new THREE.Vector2(0.092, 0.09),
    new THREE.Vector2(0.105, 0.145),
    new THREE.Vector2(0.094, 0.148),
    new THREE.Vector2(0.082, 0.095),
    new THREE.Vector2(0.012, 0.025),
  ];
  const dishGeo = new THREE.LatheGeometry(dishPts, 24);
  dishGeo.rotateX(-Math.PI / 2);
  const dish = new THREE.Mesh(dishGeo, bodyMat);
  dish.position.set(0, 0.024, -0.24);
  root.add(dish);

  const helixCore = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.024, 0.11, 14), copperMat);
  helixCore.rotation.x = Math.PI / 2;
  helixCore.position.set(0, 0.024, -0.31);
  root.add(helixCore);

  const emitterRing = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.008, 10, 24), ledMat);
  emitterRing.position.set(0, 0.024, -0.382);
  root.add(emitterRing);

  const stock = new THREE.Mesh(new RoundedBoxGeometry(0.072, 0.11, 0.24, 2, 0.014), gripMat);
  stock.position.set(0, -0.005, 0.39);
  root.add(stock);

  const pistolGrip = new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.15, 0.064, 2, 0.012), gripMat);
  pistolGrip.position.set(0, -0.105, 0.14);
  pistolGrip.rotation.x = 0.28;
  root.add(pistolGrip);

  const foreGrip = new THREE.Mesh(new RoundedBoxGeometry(0.044, 0.11, 0.05, 2, 0.01), gripMat);
  foreGrip.position.set(0, -0.088, -0.11);
  foreGrip.rotation.x = -0.18;
  root.add(foreGrip);

  for (const side of [-1, 1]) {
    const antBase = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.04, 10), armorMat);
    antBase.position.set(side * 0.056, 0.08, 0.19);
    antBase.rotation.z = -side * 0.24;
    const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.007, 0.26, 8), gripMat);
    whip.position.set(side * 0.086, 0.21, 0.19);
    whip.rotation.z = -side * 0.22;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 8), ledMat);
    tip.position.set(side * 0.114, 0.335, 0.19);
    root.add(antBase, whip, tip);
  }

  // Live OLED Telemetry Screen (on left side for Beat 1 orbit AND top-rear for FPS viewmodel)
  const oledCanvas = document.createElement('canvas');
  oledCanvas.width = 256;
  oledCanvas.height = 164;
  const oledCtx = oledCanvas.getContext('2d')!;
  const screenTexture = new THREE.CanvasTexture(oledCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTexture });

  const leftScreenBezel = new THREE.Mesh(new RoundedBoxGeometry(0.115, 0.078, 0.018, 2, 0.006), armorMat);
  leftScreenBezel.position.set(-0.072, 0.048, 0.14);
  leftScreenBezel.rotation.set(-0.18, -Math.PI * 0.42, 0);
  const leftScreenFace = new THREE.Mesh(new THREE.PlaneGeometry(0.102, 0.066), screenMat);
  leftScreenFace.position.set(0, 0, 0.011);
  leftScreenBezel.add(leftScreenFace);
  root.add(leftScreenBezel);

  const rearBezel = new THREE.Mesh(new RoundedBoxGeometry(0.104, 0.068, 0.016, 2, 0.005), armorMat);
  rearBezel.position.set(-0.01, 0.095, 0.27);
  rearBezel.rotation.x = -0.32;
  const rearFace = new THREE.Mesh(new THREE.PlaneGeometry(0.094, 0.058), screenMat);
  rearFace.position.set(0, 0, 0.01);
  rearBezel.add(rearFace);
  root.add(rearBezel);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.024, -0.39);
  root.add(muzzleAnchor);

  const updateScreen = (state: JammerDisplayState, elapsed: number) => {
    const hex = BAND_SPECS[state.band].hex;
    ledMat.color.setHex(state.overheated ? 0xef4444 : hex);
    ledMat.emissive.setHex(state.overheated ? 0xef4444 : hex);
    ledMat.emissiveIntensity = state.jammingOn ? 2.4 : 1.1;
    drawJammerOled(oledCtx, oledCanvas.width, oledCanvas.height, state, elapsed);
    screenTexture.needsUpdate = true;
  };

  updateScreen(
    {
      jammingOn: true,
      freqText: '5.920 GHz',
      band: '5.8GHz',
      lockPct: 0,
      heatPct: 18,
      overheated: false,
    },
    0
  );

  return {
    root,
    muzzleAnchor,
    ledMat,
    screenTexture,
    updateScreen,
    dispose: () => {
      screenTexture.dispose();
      screenMat.dispose();
    },
  };
}

/** Build 4-band cel-shaded toon gradient ramp texture (NearestFilter) for Japanese anime lighting. */
function createToonGradientMap(): THREE.DataTexture {
  const data = new Uint8Array([
    105, 105, 118, 255,
    170, 172, 185, 255,
    228, 228, 236, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Draw expressive Japanese Manga/Anime eyes, blush, eyebrows, and smile centered at u = 0.5. */
function createAnimeFaceTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Soft warm anime cel skin base
  ctx.fillStyle = '#ffe5d6';
  ctx.fillRect(0, 0, w, h);

  // Delicate forehead shadow under bangs
  const foreheadGrad = ctx.createLinearGradient(0, 130, 0, 225);
  foreheadGrad.addColorStop(0, 'rgba(225, 168, 148, 0.45)');
  foreheadGrad.addColorStop(1, 'rgba(255, 229, 214, 0)');
  ctx.fillStyle = foreheadGrad;
  ctx.fillRect(0, 130, w, 96);

  const cx = w * 0.5;
  const eyeY = h * 0.545;
  const eyeOffsetX = 36;

  // Soft rosy anime cheek blush ovals with diagonal manga hash highlights
  for (const side of [-1, 1]) {
    const bx = cx + side * (eyeOffsetX + 12);
    const by = eyeY + 34;
    const blush = ctx.createRadialGradient(bx, by, 2, bx, by, 26);
    blush.addColorStop(0, 'rgba(251, 113, 133, 0.48)');
    blush.addColorStop(1, 'rgba(251, 113, 133, 0)');
    ctx.fillStyle = blush;
    ctx.beginPath();
    ctx.ellipse(bx, by, 24, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
    ctx.lineWidth = 1.6;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(bx + k * 6 - 2, by + 3);
      ctx.lineTo(bx + k * 6 + 2, by - 3);
      ctx.stroke();
    }
  }

  // Big sparkling Japanese manga/anime eyes (left & right)
  for (const side of [-1, 1]) {
    const ex = cx + side * eyeOffsetX;
    const ey = eyeY;

    // Sclera (large vertical anime eye white)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(ex, ey, 21, 27, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft upper sclera cel shadow
    ctx.fillStyle = 'rgba(165, 180, 218, 0.48)';
    ctx.beginPath();
    ctx.ellipse(ex, ey - 13, 20, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rich jewel-like sapphire-cyan anime iris gradient
    const irisGrad = ctx.createLinearGradient(ex, ey - 20, ex, ey + 21);
    irisGrad.addColorStop(0, '#0f1f4d');
    irisGrad.addColorStop(0.45, '#1d4ed8');
    irisGrad.addColorStop(0.78, '#38bdf8');
    irisGrad.addColorStop(1, '#bae6fd');
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.ellipse(ex, ey + 2, 15, 21, 0, 0, Math.PI * 2);
    ctx.fill();

    // Deep dark pupil
    ctx.fillStyle = '#070f26';
    ctx.beginPath();
    ctx.ellipse(ex, ey + 2, 7.2, 9.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bright dual manga catchlights + subtle rim reflection
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(ex - 6, ey - 8, 6.2, 5.2, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex + 6.5, ey + 9, 3.0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp winged upper anime eyelash
    ctx.strokeStyle = '#151726';
    ctx.lineWidth = 5.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - 21 * side, ey - 4);
    ctx.quadraticCurveTo(ex, ey - 31, ex + 24 * side, ey - 8);
    ctx.stroke();

    // Subtle lower lash line
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(ex - 13, ey + 25);
    ctx.quadraticCurveTo(ex, ey + 28, ex + 13, ey + 25);
    ctx.stroke();

    // Expressive fine anime eyebrow above eye
    ctx.strokeStyle = '#1e2547';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(ex - 17 * side, ey - 37);
    ctx.quadraticCurveTo(ex, ey - 43, ex + 17 * side, ey - 37);
    ctx.stroke();
  }

  // Delicate anime nose dot + tiny shadow
  ctx.fillStyle = '#d48d7a';
  ctx.beginPath();
  ctx.arc(cx + 1.5, eyeY + 34, 2.0, 0, Math.PI * 2);
  ctx.fill();

  // Confident gentle anime smile
  ctx.strokeStyle = '#b45c5a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - 10, eyeY + 51);
  ctx.quadraticCurveTo(cx, eyeY + 57, cx + 10, eyeY + 50);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Add a crisp inverted-hull manga ink outline mesh to a parent Mesh. */
function addInkOutline(mesh: THREE.Mesh, outlineMat: THREE.Material, scale = 1.042): void {
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(scale);
  mesh.add(outline);
}

/** Build stylized Japanese Manga/Anime 3D field operator girl holding the R7 V2 jammer. */
export function buildOperatorWoman(isSoftwareGl: boolean): OperatorAsset {
  const root = new THREE.Group();
  root.name = 'OperatorWomanAnime';

  const toonGrad = createToonGradientMap();
  const faceTex = createAnimeFaceTexture();
  const inkMat = new THREE.MeshBasicMaterial({ color: 0x161925, side: THREE.BackSide });

  const skinMat = new THREE.MeshToonMaterial({ color: 0xffe5d6, gradientMap: toonGrad });
  const faceMat = new THREE.MeshToonMaterial({ map: faceTex, color: 0xffffff, gradientMap: toonGrad });
  const jacketMat = new THREE.MeshToonMaterial({ color: 0x294b63, gradientMap: toonGrad });
  const shirtMat = new THREE.MeshToonMaterial({ color: 0xf8fafc, gradientMap: toonGrad });
  const skirtMat = new THREE.MeshToonMaterial({ color: 0x1c2538, gradientMap: toonGrad });
  const sockMat = new THREE.MeshToonMaterial({ color: 0x171b28, gradientMap: toonGrad });
  const bootMat = new THREE.MeshToonMaterial({ color: 0x252b3b, gradientMap: toonGrad });
  const hairMat = new THREE.MeshToonMaterial({ color: 0x1e2547, gradientMap: toonGrad });
  const ribbonMat = new THREE.MeshToonMaterial({ color: 0xf43f5e, gradientMap: toonGrad });
  const cyanTrimMat = new THREE.MeshToonMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.4,
    gradientMap: toonGrad,
  });

  // Slender anime legs with boots & thigh-high tactical socks seated at y = 0
  for (const side of [-1, 1]) {
    const boot = new THREE.Mesh(new RoundedBoxGeometry(0.095, 0.14, 0.21, 2, 0.025), bootMat);
    boot.position.set(side * 0.105, 0.07, side > 0 ? 0.03 : -0.04);
    boot.castShadow = !isSoftwareGl;
    addInkOutline(boot, inkMat, 1.045);
    root.add(boot);

    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.044, 0.46, 12), sockMat);
    sock.position.set(side * 0.102, 0.36, side > 0 ? 0.02 : -0.03);
    sock.castShadow = !isSoftwareGl;
    addInkOutline(sock, inkMat, 1.045);
    root.add(sock);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.056, 0.34, 12), skinMat);
    thigh.position.set(side * 0.1, 0.72, 0);
    thigh.castShadow = !isSoftwareGl;
    addInkOutline(thigh, inkMat, 1.04);
    root.add(thigh);
  }

  // Pleated flared anime tactical skirt + slim utility belt
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.235, 0.28, 18), skirtMat);
  skirt.position.set(0, 0.94, 0);
  skirt.castShadow = !isSoftwareGl;
  addInkOutline(skirt, inkMat, 1.04);
  root.add(skirt);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.138, 0.045, 16), cyanTrimMat);
  belt.scale.set(1.12, 1, 0.78);
  belt.position.set(0, 1.07, 0);
  addInkOutline(belt, inkMat, 1.045);
  root.add(belt);

  // Fitted white inner shirt + cropped tactical jacket
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.124, 0.22, 14), shirtMat);
  waist.scale.set(1.12, 1, 0.76);
  waist.position.set(0, 1.16, 0);
  addInkOutline(waist, inkMat, 1.04);
  root.add(waist);

  const jacket = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.124, 0.28, 14), jacketMat);
  jacket.scale.set(1.16, 1, 0.8);
  jacket.position.set(0, 1.33, 0);
  jacket.castShadow = !isSoftwareGl;
  addInkOutline(jacket, inkMat, 1.04);
  root.add(jacket);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.02, 8, 18), cyanTrimMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 1.465, 0);
  root.add(collar);

  // Expressive Manga Head (rotated +PI/2 so u=0.5 face paints forward along -Z)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.595, -0.01);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.044, 0.12, 12), skinMat);
  neck.position.y = -0.06;

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.152, 24, 20), faceMat);
  skull.scale.set(0.95, 1.05, 0.94);
  skull.rotation.y = Math.PI / 2;
  skull.position.y = 0.095;
  skull.castShadow = !isSoftwareGl;
  addInkOutline(skull, inkMat, 1.036);

  // Layered Anime Hair Crown + Back Volume Shell
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hairCap.position.set(0, 0.122, 0.022);
  hairCap.rotation.x = 0.34;
  addInkOutline(hairCap, inkMat, 1.032);

  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.156, 18, 14), hairMat);
  hairBack.scale.set(0.95, 1.02, 0.72);
  hairBack.position.set(0, 0.105, 0.062);
  addInkOutline(hairBack, inkMat, 1.032);

  // Swept Anime Bangs positioned cleanly above eyebrows so big anime eyes sparkle unobstructed
  const bangOffsets: Array<[number, number, number, number, number]> = [
    [-0.085, 0.22, -0.108, 0.38, -0.44],
    [-0.032, 0.235, -0.118, 0.45, -0.16],
    [0.036, 0.235, -0.118, 0.44, 0.18],
    [0.088, 0.22, -0.108, 0.36, 0.45],
  ];
  for (const [bx, by, bz, rx, rz] of bangOffsets) {
    const bang = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.105, 8), hairMat);
    bang.position.set(bx, by, bz);
    bang.rotation.set(rx + Math.PI, 0, rz);
    addInkOutline(bang, inkMat, 1.042);
    headGroup.add(bang);
  }

  // Cheek-framing anime side locks tucked softly beside jawline
  for (const side of [-1, 1]) {
    const sideLock = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.22, 8), hairMat);
    sideLock.position.set(side * 0.145, 0.035, -0.042);
    sideLock.rotation.set(Math.PI + 0.08, 0, side * 0.18);
    addInkOutline(sideLock, inkMat, 1.042);
    headGroup.add(sideLock);
  }

  // Tactical comms earpiece + glowing cyan strip
  const headset = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.022, 12), cyanTrimMat);
  headset.rotation.z = Math.PI / 2;
  headset.position.set(-0.15, 0.09, -0.005);
  headGroup.add(headset);

  // Flowing High Anime Ponytail with red ribbon tie
  const ponytail = new THREE.Group();
  ponytail.position.set(0, 0.16, 0.155);
  const ribbon = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.014, 8, 16), ribbonMat);
  ribbon.rotation.x = Math.PI / 3;
  ponytail.add(ribbon);

  const hairCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.03, 0.02, 0.11),
    new THREE.Vector3(0.08, -0.12, 0.23),
    new THREE.Vector3(0.12, -0.34, 0.28),
    new THREE.Vector3(0.14, -0.5, 0.24),
  ]);
  const hairStrand = new THREE.Mesh(new THREE.TubeGeometry(hairCurve, 16, 0.044, 10, false), hairMat);
  addInkOutline(hairStrand, inkMat, 1.045);
  ponytail.add(hairStrand);

  headGroup.add(neck, skull, hairCap, hairBack, ponytail);
  root.add(headGroup);

  // Slender articulated arms gripping the R7 V2 jammer cleanly on her right-front side
  const rightArm = new THREE.Group();
  rightArm.position.set(0.16, 1.40, 0);
  const rShoulder = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), jacketMat);
  const rUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.034, 0.23, 10), jacketMat);
  rUpper.position.set(0.01, -0.075, -0.08);
  rUpper.rotation.x = 0.92;
  const rElbow = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), skinMat);
  rElbow.position.set(0.02, -0.13, -0.17);
  const rFore = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.24, 10), skinMat);
  rFore.position.set(0.0, -0.085, -0.27);
  rFore.rotation.set(1.28, 0, 0.14);
  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 10), skinMat);
  rHand.position.set(-0.02, -0.055, -0.36);
  addInkOutline(rUpper, inkMat, 1.045);
  addInkOutline(rFore, inkMat, 1.045);
  rightArm.add(rShoulder, rUpper, rElbow, rFore, rHand);
  root.add(rightArm);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.16, 1.40, 0);
  const lShoulder = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), jacketMat);
  const lUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.034, 0.25, 10), jacketMat);
  lUpper.position.set(0.04, -0.065, -0.11);
  lUpper.rotation.set(1.06, 0, -0.34);
  const lElbow = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), skinMat);
  lElbow.position.set(0.08, -0.12, -0.22);
  const lFore = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.28, 10), skinMat);
  lFore.position.set(0.18, -0.065, -0.35);
  lFore.rotation.set(1.38, 0, -0.62);
  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 10), skinMat);
  lHand.position.set(0.28, -0.03, -0.47);
  addInkOutline(lUpper, inkMat, 1.045);
  addInkOutline(lFore, inkMat, 1.045);
  leftArm.add(lShoulder, lUpper, lElbow, lFore, lHand);
  root.add(leftArm);

  const jammerSocket = new THREE.Group();
  jammerSocket.position.set(0.14, 1.35, -0.44);
  jammerSocket.rotation.set(0.24, 0.04, 0);
  root.add(jammerSocket);

  return {
    root,
    jammerSocket,
    ponytail,
    headGroup,
    rightArm,
    leftArm,
    update: (t: number) => {
      ponytail.rotation.y = Math.sin(t * 2.6) * 0.24 + 0.16;
      ponytail.rotation.z = Math.sin(t * 2.0 + 0.8) * 0.15;
      headGroup.rotation.y = Math.sin(t * 0.9) * 0.07;
      jammerSocket.position.y = 1.33 + Math.sin(t * 2.1) * 0.008;
    },
  };
}

/** Build one of 4 distinct multi-part 3D enemy drone archetypes with spinning propellers. */
export function buildDrone(type: DroneTypeId, band: FrequencyBand, isSoftwareGl: boolean): DroneAsset {
  const root = new THREE.Group();
  root.name = `Drone_${type}`;
  const body = new THREE.Group();
  root.add(body);

  const rotors: THREE.Object3D[] = [];
  const bandHex = BAND_SPECS[band].hex;

  const carbonMat = new THREE.MeshStandardMaterial({ color: 0x202730, roughness: 0.42, metalness: 0.64 });
  const shellMat = new THREE.MeshStandardMaterial({
    color: type === 'fpv' ? 0x991b1b : type === 'jammer' ? 0x3b3848 : type === 'stealth' ? 0x232d3b : 0x475569,
    roughness: type === 'stealth' ? 0.3 : 0.48,
    metalness: 0.38,
  });
  const propMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.2, transparent: true, opacity: 0.88 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: bandHex,
    emissive: bandHex,
    emissiveIntensity: 2.1,
    roughness: 0.18,
  });

  const addRotorAssembly = (x: number, y: number, z: number, propRadius: number, armStart = new THREE.Vector3(0, 0, 0)) => {
    // Strut arm from center to motor
    const end = new THREE.Vector3(x, y, z);
    const len = armStart.distanceTo(end);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, len, 8), carbonMat);
    arm.position.copy(armStart).lerp(end, 0.5);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(armStart).normalize());
    body.add(arm);

    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.11, 12), carbonMat);
    motor.position.set(x, y + 0.03, z);
    body.add(motor);

    const rotor = new THREE.Group();
    rotor.position.set(x, y + 0.1, z);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(propRadius * 2, 0.014, 0.065), propMat);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.014, propRadius * 2), propMat);
    const disc = new THREE.Mesh(
      new THREE.RingGeometry(propRadius * 0.25, propRadius, 18),
      new THREE.MeshBasicMaterial({ color: bandHex, transparent: true, opacity: 0.16, side: THREE.DoubleSide })
    );
    disc.rotation.x = Math.PI / 2;
    rotor.add(blade1, blade2, disc);
    body.add(rotor);
    rotors.push(rotor);
  };

  let auraRing: THREE.Mesh | null = null;

  if (type === 'scout' || type === 'fpv') {
    const span = type === 'fpv' ? 0.68 : 0.85;
    const fuselage = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.18, 0.66, 2, 0.04), shellMat);
    fuselage.castShadow = !isSoftwareGl;
    const canopy = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.14, 0.36, 2, 0.035), carbonMat);
    canopy.position.set(0, 0.1, -0.04);
    const camPod = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 12), ledMat);
    camPod.position.set(0, -0.05, -0.32);
    const rearBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.05), ledMat);
    rearBeacon.position.set(0, 0.04, 0.33);
    body.add(fuselage, canopy, camPod, rearBeacon);

    const corners: Array<[number, number]> = [
      [-span, -span],
      [span, -span],
      [-span, span],
      [span, span],
    ];
    for (const [cx, cz] of corners) {
      addRotorAssembly(cx, 0.05, cz, type === 'fpv' ? 0.34 : 0.42);
    }
  } else if (type === 'jammer') {
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.38, 0.32, 12), shellMat);
    core.castShadow = !isSoftwareGl;
    const payload = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.28, 12), carbonMat);
    payload.position.y = -0.25;
    const beaconDome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), ledMat);
    beaconDome.position.y = 0.22;
    body.add(core, payload, beaconDome);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addRotorAssembly(Math.cos(a) * 1.12, 0.08, Math.sin(a) * 1.12, 0.42);
    }

    auraRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.55, 0.035, 10, 36),
      new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.45 })
    );
    auraRing.rotation.x = Math.PI / 2;
    body.add(auraRing);
  } else {
    // Stealth swept delta-wing fixed-wing UAV built with ExtrudeGeometry
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0.85);
    wingShape.lineTo(1.35, -0.52);
    wingShape.lineTo(1.22, -0.78);
    wingShape.lineTo(0.28, -0.58);
    wingShape.lineTo(0, -0.72);
    wingShape.lineTo(-0.28, -0.58);
    wingShape.lineTo(-1.22, -0.78);
    wingShape.lineTo(-1.35, -0.52);
    wingShape.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    wingGeo.rotateX(Math.PI / 2);
    const wing = new THREE.Mesh(wingGeo, shellMat);
    wing.position.y = 0.04;
    wing.castShadow = !isSoftwareGl;

    const spine = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.18, 0.96, 2, 0.04), carbonMat);
    spine.position.set(0, 0.08, 0.02);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.03, 0.07), ledMat);
    stripe.position.set(0, 0.09, -0.1);
    body.add(wing, spine, stripe);

    // Pusher propeller at tail
    const pusher = new THREE.Group();
    pusher.position.set(0, 0.06, 0.78);
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.018), propMat);
    pusher.add(p1);
    body.add(pusher);
    rotors.push(pusher);
  }

  return {
    root,
    body,
    rotors,
    ledMat,
    auraRing,
    update: (t: number, dt: number, spinningOut: boolean, spinRate: number) => {
      for (let i = 0; i < rotors.length; i++) {
        const r = rotors[i];
        if (type === 'stealth') {
          r.rotation.z += dt * (spinningOut ? 8 : 34);
        } else {
          r.rotation.y += dt * (spinningOut ? 9 : 36) * (i % 2 === 0 ? 1 : -1);
        }
      }
      if (auraRing) {
        auraRing.rotation.z = t * 1.8;
        const s = 1 + Math.sin(t * 4.5) * 0.14;
        auraRing.scale.set(s, s, 1);
      }
      if (spinningOut) {
        body.rotation.z += dt * spinRate;
        body.rotation.x += dt * (spinRate * 0.62);
      }
    },
  };
}

/** Build detailed close-up broken drone wreckage resting in meadow grass for Hook Beat 3 (`12..18s`). */
export function buildWreckageSite(): { group: THREE.Group; emberPoints: THREE.Points; update: (t: number) => void } {
  const group = new THREE.Group();
  group.name = 'TargetDroneWreckage';
  const wx = 3.2;
  const wz = -4.2;
  const wy = groundHeightAt(wx, wz);
  group.position.set(wx, wy, wz);

  const scorchCanvas = document.createElement('canvas');
  scorchCanvas.width = 128;
  scorchCanvas.height = 128;
  const sCtx = scorchCanvas.getContext('2d')!;
  const sGrad = sCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  sGrad.addColorStop(0, 'rgba(20, 22, 16, 0.86)');
  sGrad.addColorStop(0.55, 'rgba(28, 30, 22, 0.52)');
  sGrad.addColorStop(1, 'rgba(28, 30, 22, 0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const scorchTex = new THREE.CanvasTexture(scorchCanvas);
  scorchTex.colorSpace = THREE.SRGBColorSpace;

  const scorchMat = new THREE.MeshStandardMaterial({
    map: scorchTex,
    roughness: 0.96,
    metalness: 0.02,
    transparent: true,
    depthWrite: false,
  });
  const scorch = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), scorchMat);
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.y = 0.025;
  group.add(scorch);

  const foamMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.86, metalness: 0.04 });
  const carbonMat = new THREE.MeshStandardMaterial({ color: 0x1b2129, roughness: 0.44, metalness: 0.62 });
  const pcbMat = new THREE.MeshStandardMaterial({ color: 0x146c43, roughness: 0.35, metalness: 0.25 });
  const solderMat = new THREE.MeshStandardMaterial({ color: 0xd4d8de, roughness: 0.22, metalness: 0.92 });

  // Cracked composite fuselage shell halves
  const hullLeft = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.16, 0.54, 2, 0.03), foamMat);
  hullLeft.position.set(-0.22, 0.11, 0.06);
  hullLeft.rotation.set(0.18, 0.42, -0.34);
  group.add(hullLeft);

  const hullRight = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.14, 0.44, 2, 0.025), foamMat);
  hullRight.position.set(0.32, 0.09, -0.14);
  hullRight.rotation.set(-0.22, -0.58, 0.28);
  group.add(hullRight);

  // Snapped carbon motor booms + bent rotor blades
  const armAngles = [0.4, 2.1, -0.8, -2.5];
  for (let i = 0; i < armAngles.length; i++) {
    const a = armAngles[i];
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.58, 8), carbonMat);
    arm.position.set(Math.cos(a) * 0.42, 0.08 + (i % 2) * 0.04, Math.sin(a) * 0.42);
    arm.rotation.set(Math.PI / 2 + (i - 1.5) * 0.18, a, 0.22);
    group.add(arm);

    const brokenProp = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.012, 0.055), carbonMat);
    brokenProp.position.set(Math.cos(a) * 0.72, 0.05, Math.sin(a) * 0.72);
    brokenProp.rotation.set(0.15, a + 0.9, -0.12);
    group.add(brokenProp);
  }

  // Exposed green PCB flight controller with metallic components
  const pcb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.018, 0.24), pcbMat);
  pcb.position.set(0.02, 0.13, 0.02);
  pcb.rotation.set(0.12, -0.3, 0.08);
  group.add(pcb);

  const cpuChip = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.022, 0.085), carbonMat);
  cpuChip.position.set(0.02, 0.148, 0.02);
  cpuChip.rotation.copy(pcb.rotation);
  const capacitor = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 10), solderMat);
  capacitor.position.set(-0.07, 0.155, -0.03);
  group.add(cpuChip, capacitor);

  // Tangled copper/signal wires spilled onto the grass (TubeGeometry)
  const wireSpecs: Array<{ color: number; pts: Array<[number, number, number]> }> = [
    {
      color: 0xef4444,
      pts: [
        [0.04, 0.14, 0.04],
        [0.18, 0.22, 0.19],
        [0.36, 0.08, 0.34],
        [0.54, 0.04, 0.28],
      ],
    },
    {
      color: 0xfbbf24,
      pts: [
        [-0.03, 0.14, 0.01],
        [-0.18, 0.21, 0.16],
        [-0.38, 0.09, 0.31],
        [-0.49, 0.04, 0.45],
      ],
    },
    {
      color: 0x38bdf8,
      pts: [
        [0.05, 0.13, -0.05],
        [0.24, 0.18, -0.22],
        [0.44, 0.06, -0.39],
      ],
    },
  ];
  for (const ws of wireSpecs) {
    const curve = new THREE.CatmullRomCurve3(ws.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 14, 0.011, 6, false),
      new THREE.MeshStandardMaterial({ color: ws.color, roughness: 0.45, metalness: 0.25 })
    );
    group.add(wire);
  }

  // Soft radial-alpha texture for rising embers/smoke (no hard-edged squares!)
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 64;
  pCanvas.height = 64;
  const pCtx = pCanvas.getContext('2d')!;
  const grad = pCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 220, 130, 1)');
  grad.addColorStop(0.4, 'rgba(251, 146, 60, 0.65)');
  grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
  pCtx.fillStyle = grad;
  pCtx.fillRect(0, 0, 64, 64);
  const pTex = new THREE.CanvasTexture(pCanvas);
  pTex.colorSpace = THREE.SRGBColorSpace;

  const emberCount = 26;
  const emberPos = new Float32Array(emberCount * 3);
  const rand = mulberry32(7731);
  const emberSeeds = Array.from({ length: emberCount }, () => ({
    ox: (rand() - 0.5) * 0.85,
    oz: (rand() - 0.5) * 0.85,
    speed: 0.55 + rand() * 0.65,
    phase: rand() * 4,
  }));
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const emberMat = new THREE.PointsMaterial({
    size: 0.16,
    map: pTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const emberPoints = new THREE.Points(emberGeo, emberMat);
  group.add(emberPoints);

  const update = (t: number) => {
    const pos = emberGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < emberCount; i++) {
      const s = emberSeeds[i];
      const life = ((t * s.speed + s.phase) % 1.8) / 1.8;
      pos.setXYZ(
        i,
        s.ox + Math.sin(t * 2.2 + s.phase) * 0.12 * life,
        0.14 + life * 1.15,
        s.oz + Math.cos(t * 1.9 + s.phase) * 0.1 * life
      );
    }
    pos.needsUpdate = true;
  };

  return { group, emberPoints, update };
}
