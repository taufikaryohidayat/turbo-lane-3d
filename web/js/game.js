import * as THREE from '../assets/vendor/three.module.min.js';
import { GLTFLoader } from '../assets/vendor/loaders/GLTFLoader.js';
import { SoundEngine } from './audio.js';

// ---------------------------------------------------------------------------
// Constants & Tuning
// ---------------------------------------------------------------------------
const LANES = [-3.6, 0, 3.6];
const ROAD_WIDTH = 12.2;
const ROAD_SEG_LEN = 40;
const ROAD_SEG_COUNT = 6;
const GRAVITY = -46;
const JUMP_VEL = 17.0;
const RAMP_VEL = 20.5;
const SLIDE_DURATION = 0.65;
const BASE_SPEED = 27;
const MAX_SPEED = 64;
const NITRO_SPEED = 84;
const SPAWN_Z = -175;
const DESPAWN_Z = 22;

const CAR_COLORS = [
  { name: 'Merah Nitro', hex: '#fa3833' },
  { name: 'Biru Elektrik', hex: '#18a8ff' },
  { name: 'Emas Senja', hex: '#ffaa14' },
  { name: 'Hijau Neon', hex: '#28dd68' },
  { name: 'Ungu Phantom', hex: '#9b4dff' },
  { name: 'Putih Arktik', hex: '#eef3ff' },
];

const TRAFFIC_TINTS = [0x298ff5, 0x2ec4b6, 0x9b5de5, 0xff595e, 0xffca3a, 0xe8edf5];

// ---------------------------------------------------------------------------
// DOM Refs
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game-canvas');
const loadingScreen = document.getElementById('loading-screen');
const loaderBar = document.getElementById('loader-bar');
const loaderText = document.getElementById('loader-text');
const hud = document.getElementById('hud');
const hudScore = document.getElementById('hud-score');
const hudMult = document.getElementById('hud-mult');
const hudCoins = document.getElementById('hud-coins');
const hudSpeed = document.getElementById('hud-speed');
const powerupBars = document.getElementById('powerup-bars');
const speedLines = document.getElementById('speed-lines');
const toastEl = document.getElementById('toast');

const startScreen = document.getElementById('start-screen');
const pauseScreen = document.getElementById('pause-screen');
const gameoverScreen = document.getElementById('gameover-screen');
const startBest = document.getElementById('start-best');
const startTotalCoins = document.getElementById('start-total-coins');
const colorPickerEl = document.getElementById('color-picker');
const btnMute = document.getElementById('btn-mute');

const goScore = document.getElementById('go-score');
const goBest = document.getElementById('go-best');
const goCoins = document.getElementById('go-coins');
const goDist = document.getElementById('go-dist');
const newBestTag = document.getElementById('new-best-tag');

// ---------------------------------------------------------------------------
// Persistent State
// ---------------------------------------------------------------------------
let bestScore = Number(localStorage.getItem('turbolane_best') || 0);
let totalCoins = Number(localStorage.getItem('turbolane_total_coins') || 0);
let selectedColorIdx = Number(localStorage.getItem('turbolane_color') || 0);
if (selectedColorIdx < 0 || selectedColorIdx >= CAR_COLORS.length) selectedColorIdx = 0;

// ---------------------------------------------------------------------------
// Haptics (Android WebView bridge when available)
// ---------------------------------------------------------------------------
function vibrate(ms) {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.vibrate === 'function') {
      window.AndroidBridge.vibrate(ms);
    } else if (navigator.vibrate) {
      navigator.vibrate(ms);
    }
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------
const sfx = new SoundEngine();
btnMute.textContent = sfx.muted ? '🔇' : '🔊';

// ---------------------------------------------------------------------------
// Three.js Scene Setup (Sunny Coastal Sunset like Subway Surfers)
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xffc994, 58, 178);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 260);
camera.position.set(0, 5.2, 10.6);

// Sky gradient dome + warm sun disc
function createSkyDome() {
  const skyGeo = new THREE.SphereGeometry(210, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x1f56c2) },
      midColor: { value: new THREE.Color(0x5299ea) },
      horizonColor: { value: new THREE.Color(0xffc58a) },
      sunDir: { value: new THREE.Vector3(0.0, 0.11, -0.99).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.26, h));
        col = mix(col, topColor, smoothstep(0.22, 0.74, h));
        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += vec3(1.0, 0.72, 0.32) * pow(sunAmt, 20.0) * 0.42;
        col += vec3(1.0, 0.88, 0.56) * smoothstep(0.9986, 0.9993, sunAmt) * 0.95;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));
}
createSkyDome();

// Lighting
const hemiLight = new THREE.HemisphereLight(0xaad8ff, 0xf2a679, 0.95);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
dirLight.position.set(16, 30, 18);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(1024, 1024);
dirLight.shadow.camera.near = 5;
dirLight.shadow.camera.far = 95;
const sd = 22;
dirLight.shadow.camera.left = -sd;
dirLight.shadow.camera.right = sd;
dirLight.shadow.camera.top = sd;
dirLight.shadow.camera.bottom = -sd * 1.8;
dirLight.shadow.bias = -0.0008;
dirLight.shadow.normalBias = 0.045;
scene.add(dirLight);

const fillLight = new THREE.DirectionalLight(0x6eb5ff, 0.42);
fillLight.position.set(-14, 10, -20);
scene.add(fillLight);

// Distant stylized ocean / coastal ground plane
const groundGeo = new THREE.PlaneGeometry(360, 420);
const groundMat = new THREE.MeshStandardMaterial({ color: 0x35b6a6, roughness: 0.9, metalness: 0.0 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.set(0, -0.35, -80);
scene.add(ground);

// Procedural Asphalt Road Texture
function makeRoadTexture() {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Rich slate-blue asphalt base
  ctx.fillStyle = '#2d3342';
  ctx.fillRect(0, 0, w, h);

  // Subtle asphalt grain
  for (let i = 0; i < 3600; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const b = 42 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgba(${b},${b + 4},${b + 12},0.35)`;
    ctx.fillRect(x, y, 2, 3);
  }

  // Center lane asphalt sheen strips
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  [0.18, 0.5, 0.82].forEach((t) => {
    ctx.fillRect(w * t - 36, 0, 72, h);
  });

  // Red & white racing curbs along edges
  const curbW = 24;
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ff4136' : '#f4f6fa';
    ctx.fillRect(0, (i * h) / stripes, curbW, h / stripes);
    ctx.fillRect(w - curbW, (i * h) / stripes, curbW, h / stripes);
  }

  // Yellow shoulder lines
  ctx.fillStyle = '#ffca28';
  ctx.fillRect(curbW + 10, 0, 10, h);
  ctx.fillRect(w - curbW - 20, 0, 10, h);

  // Crisp white dashed lane dividers (between 3 lanes)
  ctx.fillStyle = '#f8fafc';
  const d1 = w * (1 / 3);
  const d2 = w * (2 / 3);
  for (let y = 0; y < h; y += 128) {
    ctx.fillRect(d1 - 6, y + 18, 12, 72);
    ctx.fillRect(d2 - 6, y + 18, 12, 72);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.anisotropy = 4;
  return tex;
}

const roadTex = makeRoadTexture();
const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.78, metalness: 0.06 });
const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0xe6dcc8, roughness: 0.88 });
const railMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.4, metalness: 0.65 });

const roadSegments = [];
for (let i = 0; i < ROAD_SEG_COUNT; i++) {
  const seg = new THREE.Group();
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_SEG_LEN), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.receiveShadow = true;
  seg.add(road);

  // Sidewalks
  for (const side of [-1, 1]) {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.36, ROAD_SEG_LEN), sidewalkMat);
    sw.position.set(side * (ROAD_WIDTH * 0.5 + 2.7), 0.14, 0);
    sw.receiveShadow = true;
    seg.add(sw);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.55, ROAD_SEG_LEN), railMat);
    rail.position.set(side * (ROAD_WIDTH * 0.5 + 0.18), 0.52, 0);
    rail.castShadow = false;
    seg.add(rail);
  }

  seg.position.z = ROAD_SEG_LEN * 0.5 - i * ROAD_SEG_LEN;
  scene.add(seg);
  roadSegments.push(seg);
}

// ---------------------------------------------------------------------------
// Asset Loading (Blender GLB models)
// ---------------------------------------------------------------------------
const loader = new GLTFLoader();
const models = {};
const ASSET_LIST = [
  'player_car',
  'traffic_sedan',
  'traffic_suv',
  'traffic_truck',
  'barrier_low',
  'overhead_gate',
  'ramp',
  'coin',
  'powerup_magnet',
  'powerup_nitro',
  'powerup_shield',
  'building_a',
  'building_b',
  'building_c',
  'building_d',
  'palm_tree',
  'street_lamp',
];

function enableShadows(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

async function loadAllAssets() {
  let done = 0;
  const total = ASSET_LIST.length;
  await Promise.all(
    ASSET_LIST.map((name) =>
      new Promise((resolve, reject) => {
        loader.load(
          `./assets/models/${name}.glb`,
          (gltf) => {
            const root = gltf.scene;
            enableShadows(root, !name.startsWith('building'), true);
            models[name] = root;
            done += 1;
            const pct = Math.round((done / total) * 100);
            loaderBar.style.width = `${pct}%`;
            loaderText.textContent = `Memuat aset 3D (${done}/${total})...`;
            resolve();
          },
          undefined,
          (err) => {
            console.error(`Failed loading ${name}.glb`, err);
            reject(err);
          }
        );
      })
    )
  );
}

// ---------------------------------------------------------------------------
// Player Setup
// ---------------------------------------------------------------------------
const playerGroup = new THREE.Group();
scene.add(playerGroup);

let playerCarRoot = null;
let playerBodyMaterials = [];
let playerWheels = [];
let shieldBubble = null;
let nitroFlames = [];
let magnetRing = null;

function buildPlayer() {
  playerCarRoot = models.player_car.clone(true);
  playerBodyMaterials = [];
  playerWheels = [];

  playerCarRoot.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      const cloned = mats.map((m) => {
        const cm = m.clone();
        if (cm.name && cm.name.includes('CarBody')) {
          playerBodyMaterials.push(cm);
        }
        return cm;
      });
      child.material = Array.isArray(child.material) ? cloned : cloned[0];
    }
    if (child.name && child.name.startsWith('Wheel_')) {
      playerWheels.push(child);
    }
  });
  playerGroup.add(playerCarRoot);

  // Shield aura bubble
  shieldBubble = new THREE.Mesh(
    new THREE.SphereGeometry(2.65, 22, 16),
    new THREE.MeshBasicMaterial({
      color: 0x22e59f,
      transparent: true,
      opacity: 0.24,
      wireframe: true,
    })
  );
  shieldBubble.position.set(0, 1.0, 0);
  shieldBubble.visible = false;
  playerGroup.add(shieldBubble);

  // Magnet ring visual
  magnetRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.15, 0.08, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0xff4455, transparent: true, opacity: 0.72 })
  );
  magnetRing.rotation.x = Math.PI / 2;
  magnetRing.position.set(0, 0.35, 0);
  magnetRing.visible = false;
  playerGroup.add(magnetRing);

  // Twin Nitro flame cones behind exhausts
  const flameGeo = new THREE.ConeGeometry(0.24, 1.85, 10);
  flameGeo.rotateX(Math.PI / 2);
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x20e7ff, transparent: true, opacity: 0.88 });
  for (const sx of [-0.42, 0.42]) {
    const f = new THREE.Mesh(flameGeo, flameMat);
    f.position.set(sx, 0.34, 3.15);
    f.visible = false;
    playerGroup.add(f);
    nitroFlames.push(f);
  }

  applyCarColor(selectedColorIdx);
}

function applyCarColor(idx) {
  selectedColorIdx = idx;
  localStorage.setItem('turbolane_color', String(idx));
  const c = new THREE.Color(CAR_COLORS[idx].hex);
  for (const mat of playerBodyMaterials) {
    mat.color.copy(c);
  }
  const swatches = colorPickerEl.querySelectorAll('.color-swatch');
  swatches.forEach((s, i) => s.classList.toggle('active', i === idx));
}

function buildColorPicker() {
  colorPickerEl.innerHTML = '';
  CAR_COLORS.forEach((preset, idx) => {
    const btn = document.createElement('button');
    btn.className = 'color-swatch' + (idx === selectedColorIdx ? ' active' : '');
    btn.style.background = preset.hex;
    btn.title = preset.name;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      sfx.unlock();
      sfx.playLane();
      applyCarColor(idx);
    });
    colorPickerEl.appendChild(btn);
  });
}

// ---------------------------------------------------------------------------
// Particles
// ---------------------------------------------------------------------------
const particles = [];
const particleGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);

function spawnBurst(pos, colorHex, count = 10, spread = 8, up = 6) {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex });
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(particleGeo, mat);
    mesh.position.copy(pos);
    const scale = 0.55 + Math.random() * 1.1;
    mesh.scale.setScalar(scale);
    scene.add(mesh);
    particles.push({
      mesh,
      vx: (Math.random() - 0.5) * spread,
      vy: 2 + Math.random() * up,
      vz: (Math.random() - 0.5) * spread + 4,
      life: 0.42 + Math.random() * 0.35,
      maxLife: 0.77,
    });
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
      continue;
    }
    p.vy -= 22 * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;
    p.mesh.rotation.x += 7 * dt;
    p.mesh.rotation.y += 6 * dt;
    const t = Math.max(0.01, p.life / p.maxLife);
    p.mesh.scale.setScalar(t);
  }
}

// ---------------------------------------------------------------------------
// World Objects (Scenery, Obstacles, Coins, Power-ups)
// ---------------------------------------------------------------------------
const sceneryItems = [];
const entities = []; // obstacles, ramps, coins, powerups

function spawnSceneryRow(z) {
  const bldgKeys = ['building_a', 'building_b', 'building_c', 'building_d'];
  for (const side of [-1, 1]) {
    // Building
    const bk = bldgKeys[Math.floor(Math.random() * bldgKeys.length)];
    const b = models[bk].clone(true);
    const scaleY = 0.85 + Math.random() * 0.55;
    b.scale.set(1.0 + Math.random() * 0.25, scaleY, 1.0 + Math.random() * 0.2);
    b.position.set(side * (16.2 + Math.random() * 2.2), 0, z + (Math.random() - 0.5) * 4);
    b.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    scene.add(b);
    sceneryItems.push({ obj: b, kind: 'scenery' });

    // Palm tree alternating with street lamp
    if (Math.random() > 0.35) {
      const palm = models.palm_tree.clone(true);
      palm.position.set(side * 8.6, 0.32, z - 4 + Math.random() * 8);
      palm.rotation.y = Math.random() * Math.PI * 2;
      palm.scale.setScalar(0.95 + Math.random() * 0.35);
      scene.add(palm);
      sceneryItems.push({ obj: palm, kind: 'scenery' });
    }
    const lamp = models.street_lamp.clone(true);
    lamp.position.set(side * 7.2, 0.3, z);
    lamp.rotation.y = side < 0 ? 0 : Math.PI;
    scene.add(lamp);
    sceneryItems.push({ obj: lamp, kind: 'scenery' });
  }
}

function initScenery() {
  for (let z = 10; z > SPAWN_Z - 12; z -= 16) {
    spawnSceneryRow(z);
  }
}

function cloneTraffic(typeKey) {
  const obj = models[typeKey].clone(true);
  // Randomize sedan paint tint cleanly
  if (typeKey === 'traffic_sedan') {
    const tint = new THREE.Color(TRAFFIC_TINTS[Math.floor(Math.random() * TRAFFIC_TINTS.length)]);
    obj.traverse((child) => {
      if (child.isMesh && child.material) {
        const arr = Array.isArray(child.material) ? child.material : [child.material];
        const next = arr.map((m) => {
          if (m.name && m.name.includes('TrafficBody')) {
            const cm = m.clone();
            cm.color.copy(tint);
            return cm;
          }
          return m;
        });
        child.material = Array.isArray(child.material) ? next : next[0];
      }
    });
  }
  return obj;
}

function addEntity(obj, props) {
  obj.position.set(props.x, props.y || 0, props.z);
  scene.add(obj);
  entities.push({ obj, alive: true, nearMissed: false, ...props });
}

function addCoinLine(lane, startZ, count = 5, spacing = 3.2, yFn = null) {
  for (let i = 0; i < count; i++) {
    const coin = models.coin.clone(true);
    const y = yFn ? yFn(i, count) : 0.65;
    addEntity(coin, {
      kind: 'coin',
      lane,
      x: LANES[lane],
      y,
      z: startZ - i * spacing,
      hw: 0.72,
      hl: 0.72,
      hh: 0.85,
      baseY: y,
    });
  }
}

function addPowerup(lane, z) {
  const types = ['magnet', 'nitro', 'shield'];
  const ptype = types[Math.floor(Math.random() * types.length)];
  const obj = models[`powerup_${ptype}`].clone(true);
  addEntity(obj, {
    kind: 'powerup',
    ptype,
    lane,
    x: LANES[lane],
    y: 0.5,
    z,
    hw: 0.85,
    hl: 0.85,
    hh: 1.4,
    baseY: 0.5,
  });
}

function addTraffic(lane, z, oncoming = false) {
  const r = Math.random();
  let key = 'traffic_sedan';
  let hl = 1.9;
  let hh = 1.5;
  if (r > 0.72) {
    key = 'traffic_truck';
    hl = 2.95;
    hh = 2.85;
  } else if (r > 0.42) {
    key = 'traffic_suv';
    hl = 2.1;
    hh = 1.95;
  }
  const obj = cloneTraffic(key);
  // Flip oncoming traffic to face +Z toward the player (Blender +Y = -Z in Three.js, so rotate Y by PI to face +Z)
  obj.rotation.y = oncoming ? Math.PI : 0;
  addEntity(obj, {
    kind: 'obstacle',
    obsType: 'traffic',
    lane,
    x: LANES[lane],
    y: 0,
    z,
    hw: 0.96,
    hl,
    hh,
    extraSpeed: oncoming ? 14 : 6,
  });
}

function addBarrier(lane, z) {
  const obj = models.barrier_low.clone(true);
  addEntity(obj, {
    kind: 'obstacle',
    obsType: 'barrier',
    lane,
    x: LANES[lane],
    y: 0,
    z,
    hw: 1.15,
    hl: 0.45,
    hh: 1.12, // Jumpable!
    extraSpeed: 0,
  });
}

function addGate(lane, z) {
  const obj = models.overhead_gate.clone(true);
  addEntity(obj, {
    kind: 'obstacle',
    obsType: 'gate',
    lane,
    x: LANES[lane],
    y: 0,
    z,
    hw: 1.25,
    hl: 0.42,
    minY: 1.06, // Duck / crouch underneath!
    hh: 2.85,
    extraSpeed: 0,
  });
}

function addRamp(lane, z) {
  const obj = models.ramp.clone(true);
  addEntity(obj, {
    kind: 'ramp',
    lane,
    x: LANES[lane],
    y: 0,
    z,
    hw: 1.25,
    hl: 2.6,
    hh: 1.3,
    extraSpeed: 0,
    triggered: false,
  });
}

function shuffleLanes() {
  const arr = [0, 1, 2];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Always guarantees a fair, exciting solvable pattern!
function spawnWave(z, diff) {
  const lanes = shuffleLanes();
  const pick = Math.random();

  if (pick < 0.22) {
    // Pattern 1: Ramp launch over a truck/barrier with a thrilling coin arc!
    const rampLane = lanes[0];
    addRamp(rampLane, z + 6);
    addBarrier(rampLane, z - 6.5);
    addCoinLine(rampLane, z - 1, 6, 3.3, (i, n) => {
      const t = i / (n - 1);
      return 1.8 + Math.sin(t * Math.PI) * 3.1;
    });
    // Obstacle in another lane
    addTraffic(lanes[1], z - 4, diff > 0.35 && Math.random() > 0.5);
    addCoinLine(lanes[2], z + 4, 4, 3.2);
  } else if (pick < 0.44) {
    // Pattern 2: Overhead gates (duck!) + safe coin trail
    addGate(lanes[0], z);
    addCoinLine(lanes[0], z + 5, 4, 3.2);
    if (Math.random() > 0.35) {
      addGate(lanes[1], z);
    } else {
      addBarrier(lanes[1], z);
    }
    addCoinLine(lanes[2], z + 4, 5, 3.2);
  } else if (pick < 0.68) {
    // Pattern 3: Classic 2-lane traffic block with 1 open weaving lane
    addTraffic(lanes[0], z, diff > 0.25 && Math.random() > 0.45);
    addTraffic(lanes[1], z - (Math.random() * 5), false);
    addCoinLine(lanes[2], z + 4, 5, 3.2);
    if (Math.random() < 0.26) {
      addPowerup(lanes[2], z - 14);
    }
  } else if (pick < 0.86) {
    // Pattern 4: Jumpable barricades across 2 lanes + jump coin arc
    addBarrier(lanes[0], z);
    addCoinLine(lanes[0], z + 6, 5, 3.0, (i, n) => {
      const t = i / (n - 1);
      return 0.85 + Math.sin(t * Math.PI) * 2.5;
    });
    addBarrier(lanes[1], z);
    addTraffic(lanes[2], z - 10, false);
  } else {
    // Pattern 5: Coin jackpot lane + power-up + flanking obstacles
    addCoinLine(lanes[0], z + 6, 7, 3.1);
    if (Math.random() < 0.48) {
      addPowerup(lanes[0], z - 16);
    }
    addTraffic(lanes[1], z, diff > 0.3);
    addBarrier(lanes[2], z - 3);
    addGate(lanes[2], z - 16);
  }
}

// ---------------------------------------------------------------------------
// Game State
// ---------------------------------------------------------------------------
let state = 'loading'; // loading | menu | playing | paused | gameover
let lane = 1;
let playerX = 0;
let playerY = 0;
let vy = 0;
let isGrounded = true;
let slideTimer = 0;
let speed = BASE_SPEED;
let distance = 0;
let score = 0;
let coins = 0;
let bonusScore = 0;
let multiplier = 1;
let spawnDistAccum = 0;
let sceneryDistAccum = 0;
let shakeTime = 0;
let shakeMag = 0;
let menuOrbit = 0;
let camRoll = 0;
let flashTimer = 0;
let toastTimer = null;

// Active power-ups (seconds remaining)
const powerups = {
  magnet: 0,
  nitro: 0,
  shield: 0,
};

function showToast(text, color = '#ffcc24') {
  toastEl.textContent = text;
  toastEl.style.color = color;
  toastEl.classList.remove('show');
  void toastEl.offsetWidth;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 950);
}

function clearEntities() {
  for (const e of entities) {
    scene.remove(e.obj);
  }
  entities.length = 0;
}

function refreshMenuStats() {
  startBest.textContent = bestScore.toLocaleString('id-ID');
  startTotalCoins.textContent = totalCoins.toLocaleString('id-ID');
}

function resetRun() {
  clearEntities();
  lane = 1;
  playerX = 0;
  playerY = 0;
  vy = 0;
  isGrounded = true;
  slideTimer = 0;
  speed = BASE_SPEED;
  distance = 0;
  score = 0;
  coins = 0;
  bonusScore = 0;
  multiplier = 1;
  spawnDistAccum = 0;
  shakeTime = 0;
  shakeMag = 0;
  flashTimer = 0;
  powerups.magnet = 0;
  powerups.nitro = 0;
  powerups.shield = 0;

  playerGroup.position.set(0, 0, 0);
  playerGroup.rotation.set(0, 0, 0);
  playerGroup.scale.set(1, 1, 1);
  playerCarRoot.visible = true;
  speedLines.classList.remove('active');

  // Pre-seed friendly opening coin trail & first easy wave
  addCoinLine(1, -24, 6, 3.3);
  spawnWave(-62, 0.0);
  spawnWave(-102, 0.08);
  spawnWave(-142, 0.14);
  updateHUD();
}

function startGame() {
  sfx.unlock();
  resetRun();
  state = 'playing';
  startScreen.classList.add('hidden');
  pauseScreen.classList.add('hidden');
  gameoverScreen.classList.add('hidden');
  hud.classList.remove('hidden');
  showToast('GASSS!', '#20e7ff');
}

function pauseGame() {
  if (state !== 'playing') return;
  state = 'paused';
  pauseScreen.classList.remove('hidden');
  sfx.updateEngine(0, false, false);
}

function resumeGame() {
  if (state !== 'paused') return;
  sfx.unlock();
  state = 'playing';
  pauseScreen.classList.add('hidden');
}

function goHome() {
  resetRun();
  state = 'menu';
  hud.classList.add('hidden');
  pauseScreen.classList.add('hidden');
  gameoverScreen.classList.add('hidden');
  startScreen.classList.remove('hidden');
  refreshMenuStats();
  sfx.updateEngine(0, false, false);
}

function triggerGameOver() {
  state = 'gameover';
  sfx.playCrash();
  sfx.updateEngine(0, false, false);
  vibrate(180);
  shakeTime = 0.55;
  shakeMag = 0.85;
  spawnBurst(new THREE.Vector3(playerX, playerY + 1.0, 0), 0xff4c24, 24, 14, 10);
  spawnBurst(new THREE.Vector3(playerX, playerY + 0.8, 0), 0xffd024, 16, 12, 8);
  speedLines.classList.remove('active');

  const finalScore = Math.floor(score);
  const isNewBest = finalScore > bestScore;
  if (isNewBest) {
    bestScore = finalScore;
    localStorage.setItem('turbolane_best', String(bestScore));
  }
  totalCoins += coins;
  localStorage.setItem('turbolane_total_coins', String(totalCoins));

  goScore.textContent = finalScore.toLocaleString('id-ID');
  goBest.textContent = bestScore.toLocaleString('id-ID');
  goCoins.textContent = coins.toLocaleString('id-ID');
  goDist.textContent = `${Math.floor(distance)}m`;
  newBestTag.classList.toggle('hidden', !isNewBest);

  hud.classList.add('hidden');
  gameoverScreen.classList.remove('hidden');
}

// ---------------------------------------------------------------------------
// Player Actions
// ---------------------------------------------------------------------------
function moveLane(dir) {
  if (state !== 'playing') return;
  const next = Math.max(0, Math.min(2, lane + dir));
  if (next !== lane) {
    lane = next;
    sfx.playLane();
    vibrate(12);
  }
}

function jump() {
  if (state !== 'playing') return;
  if (isGrounded || playerY < 0.25) {
    vy = JUMP_VEL;
    isGrounded = false;
    slideTimer = 0;
    sfx.playJump();
    vibrate(18);
    spawnBurst(new THREE.Vector3(playerX, 0.25, 1.4), 0xffffff, 7, 5, 3);
  }
}

function duck() {
  if (state !== 'playing') return;
  if (!isGrounded) {
    vy = Math.min(vy, -36);
  }
  slideTimer = SLIDE_DURATION;
  sfx.playSlide();
  vibrate(15);
  spawnBurst(new THREE.Vector3(playerX, 0.25, 1.8), 0xffaa22, 6, 4, 2);
}

// Input listeners: Touch swipe + Keyboard
let touchStartX = 0;
let touchStartY = 0;
let touchActive = false;
const SWIPE_THRESHOLD = 28;

canvas.addEventListener('touchstart', (e) => {
  if (state !== 'playing') return;
  const t = e.touches[0];
  touchStartX = t.clientX;
  touchStartY = t.clientY;
  touchActive = true;
  sfx.unlock();
}, { passive: true });

canvas.addEventListener('touchmove', (e) => {
  if (!touchActive || state !== 'playing') return;
  const t = e.touches[0];
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  if (Math.hypot(dx, dy) < SWIPE_THRESHOLD) return;
  touchActive = false;
  if (Math.abs(dx) > Math.abs(dy)) {
    moveLane(dx > 0 ? 1 : -1);
  } else if (dy < 0) {
    jump();
  } else {
    duck();
  }
}, { passive: true });

canvas.addEventListener('touchend', () => {
  touchActive = false;
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (state === 'menu' && (e.code === 'Space' || e.code === 'Enter')) {
    startGame();
    return;
  }
  if (state === 'gameover' && (e.code === 'Space' || e.code === 'Enter')) {
    startGame();
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state === 'playing') pauseGame();
    else if (state === 'paused') resumeGame();
    return;
  }
  if (state !== 'playing') return;
  sfx.unlock();
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') moveLane(-1);
  else if (e.code === 'ArrowRight' || e.code === 'KeyD') moveLane(1);
  else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') {
    e.preventDefault();
    jump();
  } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
    e.preventDefault();
    duck();
  }
});

// UI Button Bindings
document.getElementById('btn-play').addEventListener('click', startGame);
document.getElementById('btn-pause').addEventListener('click', pauseGame);
document.getElementById('btn-resume').addEventListener('click', resumeGame);
document.getElementById('btn-restart-pause').addEventListener('click', startGame);
document.getElementById('btn-retry').addEventListener('click', startGame);
document.getElementById('btn-home').addEventListener('click', goHome);
btnMute.addEventListener('click', () => {
  sfx.unlock();
  const m = sfx.toggleMute();
  btnMute.textContent = m ? '🔇' : '🔊';
});

// ---------------------------------------------------------------------------
// HUD Update
// ---------------------------------------------------------------------------
function updateHUD() {
  hudScore.textContent = Math.floor(score).toLocaleString('id-ID');
  hudMult.textContent = `x${multiplier}`;
  hudCoins.textContent = coins.toLocaleString('id-ID');
  hudSpeed.textContent = `${Math.round(speed * 3.45)} KM/H`;

  const bars = [];
  if (powerups.magnet > 0) {
    bars.push(
      `<div class="pup-item pup-magnet"><span>🧲</span><div class="pup-bar-bg"><div class="pup-bar-fill" style="width:${Math.min(100, (powerups.magnet / 10) * 100)}%"></div></div></div>`
    );
  }
  if (powerups.nitro > 0) {
    bars.push(
      `<div class="pup-item pup-nitro"><span>🔥</span><div class="pup-bar-bg"><div class="pup-bar-fill" style="width:${Math.min(100, (powerups.nitro / 6) * 100)}%"></div></div></div>`
    );
  }
  if (powerups.shield > 0) {
    bars.push(
      `<div class="pup-item pup-shield"><span>🛡</span><div class="pup-bar-bg"><div class="pup-bar-fill" style="width:${Math.min(100, (powerups.shield / 14) * 100)}%"></div></div></div>`
    );
  }
  powerupBars.innerHTML = bars.join('');
}

// ---------------------------------------------------------------------------
// Main Loop
// ---------------------------------------------------------------------------
let lastTime = performance.now();

function step(now) {
  requestAnimationFrame(step);
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(rawDt, 0.05);

  if (state === 'menu') {
    menuOrbit += dt * 0.42;
    const cruise = 18 * dt;
    roadTex.offset.y += cruise / (ROAD_SEG_LEN * 0.5);
    for (let i = sceneryItems.length - 1; i >= 0; i--) {
      const s = sceneryItems[i];
      s.obj.position.z += cruise;
      if (s.obj.position.z > DESPAWN_Z) {
        scene.remove(s.obj);
        sceneryItems.splice(i, 1);
      }
    }
    sceneryDistAccum += cruise;
    if (sceneryDistAccum >= 16) {
      sceneryDistAccum -= 16;
      spawnSceneryRow(SPAWN_Z);
    }
    playerWheels.forEach((w) => (w.rotation.x -= cruise * 1.4));
    playerGroup.position.set(0, Math.sin(now * 0.003) * 0.04, 0);
    playerGroup.rotation.set(0, Math.sin(menuOrbit) * 0.35 + Math.PI * 0.08, 0);
    // Hero camera showcasing the Blender sports car cleanly above the start button
    const camX = Math.sin(menuOrbit) * 5.2;
    const camZ = 8.4 + Math.cos(menuOrbit) * 1.2;
    camera.position.set(camX, 3.1, camZ);
    camera.lookAt(0, 0.75, -0.4);
    renderer.render(scene, camera);
    return;
  }

  if (state === 'paused') {
    renderer.render(scene, camera);
    return;
  }

  if (state === 'gameover') {
    updateParticles(dt);
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      camera.position.x = (Math.random() - 0.5) * shakeMag * shakeTime * 2;
      camera.position.y = 5.6 + (Math.random() - 0.5) * shakeMag * shakeTime * 2;
    }
    renderer.render(scene, camera);
    return;
  }

  if (state !== 'playing') {
    renderer.render(scene, camera);
    return;
  }

  // Power-up timers
  powerups.magnet = Math.max(0, powerups.magnet - dt);
  powerups.nitro = Math.max(0, powerups.nitro - dt);
  powerups.shield = Math.max(0, powerups.shield - dt);
  if (flashTimer > 0) flashTimer = Math.max(0, flashTimer - dt);

  const nitroActive = powerups.nitro > 0;
  const diff = Math.min(1, distance / 2400);
  const targetSpeed = nitroActive ? NITRO_SPEED : BASE_SPEED + diff * (MAX_SPEED - BASE_SPEED);
  speed += (targetSpeed - speed) * Math.min(1, dt * 4.5);
  multiplier = 1 + Math.floor(distance / 350) + (nitroActive ? 2 : 0);

  const moveZ = speed * dt;
  distance += moveZ;
  score += moveZ * 0.48 * multiplier;

  sfx.updateEngine((speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED), true, nitroActive);
  speedLines.classList.toggle('active', nitroActive);

  // Horizontal smooth steering & juicy tilt
  const targetX = LANES[lane];
  const dx = targetX - playerX;
  playerX += dx * Math.min(1, dt * 14.5);
  const tilt = THREE.MathUtils.clamp(-dx * 0.08, -0.22, 0.22);
  const steerYaw = THREE.MathUtils.clamp(-dx * 0.055, -0.18, 0.18);

  // Vertical jump physics
  if (!isGrounded || vy > 0) {
    vy += GRAVITY * dt;
    playerY += vy * dt;
    if (playerY <= 0) {
      playerY = 0;
      vy = 0;
      isGrounded = true;
      spawnBurst(new THREE.Vector3(playerX, 0.15, 1.3), 0xe8e2d0, 5, 4, 2);
    }
  }

  // Crouch / slide timer
  let isSliding = false;
  if (slideTimer > 0) {
    slideTimer = Math.max(0, slideTimer - dt);
    isSliding = true;
    if (Math.random() < 0.4 && isGrounded) {
      spawnBurst(new THREE.Vector3(playerX + (Math.random() - 0.5) * 1.4, 0.15, 2.0), 0xffaa22, 1, 3, 2);
    }
  }

  const targetScaleY = isSliding ? 0.50 : 1.0;
  const targetScaleX = isSliding ? 1.14 : 1.0;
  playerGroup.scale.y += (targetScaleY - playerGroup.scale.y) * Math.min(1, dt * 18);
  playerGroup.scale.x += (targetScaleX - playerGroup.scale.x) * Math.min(1, dt * 18);

  playerGroup.position.set(playerX, playerY, 0);
  const pitch = isGrounded ? 0 : THREE.MathUtils.clamp(vy * 0.022, -0.26, 0.34);
  playerGroup.rotation.set(pitch, steerYaw, tilt);

  // Spin wheels & steer front wheels
  playerWheels.forEach((w) => {
    w.rotation.x -= moveZ * 1.45;
    if (w.name.startsWith('Wheel_F')) {
      w.rotation.y = THREE.MathUtils.clamp(-dx * 0.12, -0.45, 0.45);
    }
  });

  // Power-up visuals on player
  shieldBubble.visible = powerups.shield > 0;
  shieldBubble.rotation.y += dt * 2.2;
  magnetRing.visible = powerups.magnet > 0;
  magnetRing.scale.setScalar(1 + Math.sin(now * 0.012) * 0.08);
  nitroFlames.forEach((f) => {
    f.visible = nitroActive;
    if (nitroActive) {
      f.scale.set(1, 0.8 + Math.random() * 0.7, 1);
    }
  });

  // Invulnerability blink after shield break
  playerCarRoot.visible = flashTimer > 0 ? Math.floor(flashTimer * 18) % 2 === 0 : true;

  // Scroll asphalt texture & scenery
  roadTex.offset.y -= moveZ / (ROAD_SEG_LEN * 0.5);
  for (let i = sceneryItems.length - 1; i >= 0; i--) {
    const s = sceneryItems[i];
    s.obj.position.z += moveZ;
    if (s.obj.position.z > DESPAWN_Z) {
      scene.remove(s.obj);
      sceneryItems.splice(i, 1);
    }
  }
  sceneryDistAccum += moveZ;
  if (sceneryDistAccum >= 16) {
    sceneryDistAccum -= 16;
    spawnSceneryRow(SPAWN_Z);
  }

  // Spawn obstacle waves
  spawnDistAccum += moveZ;
  const waveGap = Math.max(30, 44 - diff * 13);
  if (spawnDistAccum >= waveGap) {
    spawnDistAccum = 0;
    spawnWave(SPAWN_Z, diff);
  }

  // Player collision box (forgiving arcade hitbox!)
  const pHW = 0.76;
  const pHL = 1.65;
  const pBottom = playerY;
  const pTop = playerY + (isSliding ? 0.74 : 1.32);

  // Update entities & collisions
  for (let i = entities.length - 1; i >= 0; i--) {
    const e = entities[i];
    if (!e.alive) {
      scene.remove(e.obj);
      entities.splice(i, 1);
      continue;
    }

    const stepZ = moveZ + (e.extraSpeed || 0) * dt;
    e.obj.position.z += stepZ;
    e.z = e.obj.position.z;

    if (e.kind === 'coin') {
      e.obj.rotation.y += dt * 4.2;
      e.obj.position.y = e.baseY + Math.sin(now * 0.006 + e.z * 0.25) * 0.16;

      // Magnet attraction!
      if (powerups.magnet > 0) {
        const distToP = Math.hypot(e.obj.position.x - playerX, e.obj.position.z);
        if (distToP < 16) {
          e.obj.position.x += (playerX - e.obj.position.x) * Math.min(1, dt * 11);
          e.obj.position.y += (playerY + 0.8 - e.obj.position.y) * Math.min(1, dt * 11);
          e.obj.position.z += (0 - e.obj.position.z) * Math.min(1, dt * 10);
          e.x = e.obj.position.x;
          e.z = e.obj.position.z;
        }
      }
    } else if (e.kind === 'powerup') {
      e.obj.rotation.y += dt * 2.8;
      e.obj.position.y = e.baseY + Math.sin(now * 0.005) * 0.22;
    }

    if (e.z > DESPAWN_Z) {
      scene.remove(e.obj);
      entities.splice(i, 1);
      continue;
    }

    // AABB overlap check in X-Z
    const hitX = Math.abs(e.x - playerX) < e.hw + pHW;
    const hitZ = Math.abs(e.z) < e.hl + pHL;

    if (e.kind === 'coin' && hitX && hitZ && Math.abs(e.obj.position.y - (playerY + 0.7)) < 2.2) {
      e.alive = false;
      coins += 1;
      score += 10 * multiplier;
      sfx.playCoin();
      spawnBurst(e.obj.position.clone(), 0xffd224, 5, 5, 4);
      continue;
    }

    if (e.kind === 'powerup' && hitX && hitZ && Math.abs(e.obj.position.y - (playerY + 0.9)) < 2.4) {
      e.alive = false;
      sfx.playPowerup();
      vibrate(45);
      if (e.ptype === 'magnet') {
        powerups.magnet = 10;
        showToast('🧲 MAGNET!', '#ff5566');
        spawnBurst(e.obj.position.clone(), 0xff4455, 14, 9, 6);
      } else if (e.ptype === 'nitro') {
        powerups.nitro = 6;
        showToast('🔥 NITRO BOOST!', '#20e7ff');
        spawnBurst(e.obj.position.clone(), 0x20e7ff, 18, 10, 7);
      } else if (e.ptype === 'shield') {
        powerups.shield = 14;
        showToast('🛡 PERISAI AKTIF!', '#22e59f');
        spawnBurst(e.obj.position.clone(), 0x22e59f, 16, 9, 6);
      }
      continue;
    }

    if (e.kind === 'ramp' && !e.triggered && hitX && Math.abs(e.z) < e.hl + 0.8 && playerY < 1.2) {
      e.triggered = true;
      vy = RAMP_VEL;
      isGrounded = false;
      sfx.playRamp();
      vibrate(35);
      score += 50 * multiplier;
      showToast('🚀 JUMP!', '#20e7ff');
      spawnBurst(new THREE.Vector3(playerX, 0.8, 0.5), 0x20e7ff, 12, 8, 5);
      continue;
    }

    if (e.kind === 'obstacle') {
      // Check near miss when just passing sideways
      if (!e.nearMissed && e.z > 0.5 && e.z < 3.6 && Math.abs(e.x - playerX) < e.hw + pHW + 2.3 && Math.abs(e.x - playerX) >= e.hw + pHW) {
        e.nearMissed = true;
        score += 50 * multiplier;
        sfx.playNearMiss();
        showToast(`⚡ NYARIS! +${50 * multiplier}`, '#ffcc24');
      }

      if (hitX && hitZ) {
        const obsMinY = e.minY || 0;
        const obsMaxY = e.hh;
        const overlapY = pBottom < obsMaxY && pTop > obsMinY;
        if (overlapY) {
          if (nitroActive) {
            // Blast right through during Nitro!
            e.alive = false;
            score += 75 * multiplier;
            shakeTime = 0.16;
            shakeMag = 0.35;
            spawnBurst(e.obj.position.clone().add(new THREE.Vector3(0, 1, 0)), 0x20e7ff, 14, 12, 8);
            sfx.playShieldBreak();
            vibrate(40);
          } else if (powerups.shield > 0 || flashTimer > 0) {
            if (flashTimer <= 0) {
              powerups.shield = 0;
              flashTimer = 1.6;
              sfx.playShieldBreak();
              vibrate(95);
              shakeTime = 0.25;
              shakeMag = 0.45;
              showToast('🛡 PERISAI PECAH!', '#22e59f');
              spawnBurst(new THREE.Vector3(playerX, playerY + 1.0, 0), 0x22e59f, 20, 12, 8);
            }
            e.alive = false;
          } else {
            triggerGameOver();
            return;
          }
        }
      }
    }
  }

  updateParticles(dt);

  // Dynamic juicy chase camera
  const targetFov = nitroActive ? 76 : 66 + ((speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED)) * 7;
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
  camera.updateProjectionMatrix();

  const camTargetX = playerX * 0.72;
  const camTargetY = 5.4 + playerY * 0.56;
  const camTargetZ = nitroActive ? 12.6 : 11.8;
  camera.position.x += (camTargetX - camera.position.x) * Math.min(1, dt * 9);
  camera.position.y += (camTargetY - camera.position.y) * Math.min(1, dt * 8);
  camera.position.z += (camTargetZ - camera.position.z) * Math.min(1, dt * 5);

  if (shakeTime > 0) {
    shakeTime = Math.max(0, shakeTime - dt);
    camera.position.x += (Math.random() - 0.5) * shakeMag * shakeTime * 3;
    camera.position.y += (Math.random() - 0.5) * shakeMag * shakeTime * 3;
  }

  camera.lookAt(playerX * 0.42, 1.35 + playerY * 0.35, -14);
  camRoll += (tilt * 0.14 - camRoll) * Math.min(1, dt * 8);
  camera.rotation.z += camRoll;

  updateHUD();
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------------------
// Resize Handler & Boot
// ---------------------------------------------------------------------------
function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
window.addEventListener('resize', handleResize);

async function boot() {
  try {
    await loadAllAssets();
    buildPlayer();
    buildColorPicker();
    initScenery();
    refreshMenuStats();
    state = 'menu';
    loadingScreen.classList.add('hidden');
    startScreen.classList.remove('hidden');
    lastTime = performance.now();
    requestAnimationFrame(step);
  } catch (err) {
    loaderText.textContent = 'Gagal memuat aset 3D: ' + (err.message || err);
  }
}

boot();
