import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { City, assetUrl, type Poi } from './city';
import { PortSaidCity } from './portsaid';
import { VEHICLES, TRAFFIC_MODELS, loadVehicleTemplate, instantiateVehicle, tintVehicle, type VehicleDef, type VehicleInstance } from './vehicles';
import { Character, loadCharacters, randomCharacterFile } from './characters';
import { GameAudio } from './audio';

const BUILD = 'مشوار المحروسة r29 بورسعيد · 2026-12-31';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const angleLerp = (a: number, b: number, t: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};
const dist2d = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const fmt = (n: number) => Math.round(n).toLocaleString('ar-EG');

const logLines: string[] = [];
function logEvent(msg: string) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  logLines.push(line); if (logLines.length > 260) logLines.shift();
  console.log(line);
}
window.addEventListener('error', e => logEvent(`ERROR ${e.message} @ ${e.filename}:${e.lineno}`));
window.addEventListener('unhandledrejection', e => logEvent(`PROMISE ERROR ${String(e.reason)}`));

interface SaveData {
  money: number; xp: number; trips: number; vehicle: string; unlocked: string[]; color: number;
  fuel: number; damage: number; food: number; quality: string; sound: boolean; sensitivity: number; manual: boolean; weather: string; name: string; discovered: string[];
}
const defaultSave: SaveData = {
  money: 350, xp: 0, trips: 0, vehicle: 'hero-taxi', unlocked: ['hero-taxi'], color: 0xffffff,
  fuel: 82, damage: 0, food: 78, quality: 'auto', sound: true, sensitivity: 1, manual: false, weather: 'clear', name: 'سيف', discovered: [],
};
let save: SaveData = { ...defaultSave };
try { save = { ...defaultSave, ...JSON.parse(localStorage.getItem('mashwar-save') || '{}') }; } catch { /* fresh */ }
function persist() { localStorage.setItem('mashwar-save', JSON.stringify(save)); }
const levelOf = () => Math.floor(Math.sqrt(save.xp / 220)) + 1;

const canvas = $('game') as unknown as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc7d8df, 220, 1500);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.08, 2400);
camera.position.set(-92, 8, 62);
const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x8a6f4d, 1.45); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe3b3, 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -95; sun.shadow.camera.right = 95; sun.shadow.camera.top = 95; sun.shadow.camera.bottom = -95;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 420; sun.shadow.bias = -0.00035;
scene.add(sun); scene.add(sun.target);
const skyUniforms = {
  top: { value: new THREE.Color(0x2f7fc4) }, bottom: { value: new THREE.Color(0xf6d9a8) },
  sunDir: { value: new THREE.Vector3(0.4, 0.7, 0.2) }, sunColor: { value: new THREE.Color(0xffe0a3) },
};
const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
  vertexShader: 'varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `varying vec3 vDir; uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor;
    void main(){ float h=clamp(vDir.y*1.7+0.22,0.0,1.0); vec3 c=mix(bottom,top,pow(h,0.72));
    float s=max(dot(normalize(vDir),normalize(sunDir)),0.0); c+=sunColor*(pow(s,420.0)*1.8+pow(s,18.0)*0.28);
    gl_FragColor=vec4(c,1.0); }`,
}));
scene.add(sky);

let city: PortSaidCity;
const audio = new GameAudio(); audio.enabled = save.sound;
let started = false, paused = false, panelOpen = false;
let clockMinutes = 16 * 60 + 32;
let quality = save.quality;
let dynamicPixelRatio = 1;

const input = { gas: 0, brake: 0, steer: 0, handbrake: false, left: false, right: false, up: false, down: false };
const player = {
  pos: new THREE.Vector3(457, 0, 346), heading: -0.58, speed: 0, steerAngle: 0, wheelAngle: 0,
  mode: 'drive' as 'drive' | 'walk', walkPos: new THREE.Vector3(-121, 0, 34), walkHeading: Math.PI,
  gear: 'D', gearIndex: 1, rpm: 0.16, roll: 0, pitch: 0, bump: 0,
};
let vehicleDef: VehicleDef = VEHICLES.find(v => v.id === save.vehicle) || VEHICLES[0];
let vehicle: VehicleInstance | null = null;
let hero: Character | null = null;
let cameraMode = 0;
const mirrorCamera = new THREE.PerspectiveCamera(55, 3.4, 0.1, 280);
const cameraNames = ['خلف العربية', 'من الكابينة', 'من الكبوت', 'من فوق', 'سينمائية'];
let headlights: THREE.SpotLight[] = [];
let indicator = 0; let indicatorTimer = 0; let indicatorLights: THREE.Mesh[] = [];
let weatherPoints: THREE.Points | null = null; let clouds: THREE.Sprite[] = []; let birds: THREE.Group | null = null;

interface TrafficCar {
  inst: VehicleInstance; from: number; to: number; t: number; speed: number; maxSpeed: number;
  pos: THREE.Vector3; heading: number; wheel: number; length: number; honkCooldown: number; parked?: boolean;
}
const traffic: TrafficCar[] = [];
interface Ped { char: Character; from: number; to: number; t: number; speed: number; side: number; pos: THREE.Vector3; heading: number; wait: number }
const peds: Ped[] = [];

type JobState = 'none' | 'toPickup' | 'boarding' | 'toDropoff' | 'leaving';
const job = {
  state: 'none' as JobState, kind: 'taxi' as 'taxi' | 'delivery', pickup: null as Poi | null, dropoff: null as Poi | null,
  passenger: null as Character | null, fare: 0, distance: 0, timer: 0.8, boardT: 0, name: '', patience: 100,
};
const passengers: { name: string; gender: 'male' | 'female' }[] = [
  { name: 'الحاج محمود', gender: 'male' }, { name: 'أستاذة سارة', gender: 'female' },
  { name: 'عم حسن', gender: 'male' }, { name: 'كابتن وليد', gender: 'male' },
  { name: 'مدام نادية', gender: 'female' }, { name: 'الشاب كريم', gender: 'male' },
  { name: 'الحاجة فاطمة', gender: 'female' }, { name: 'دكتور عمر', gender: 'male' },
];
let marker: THREE.Group;
let routeLine: THREE.Line;
let routeTimer = 0;

function setProgress(pct: number, label: string) {
  ($('progress-bar') as HTMLElement).style.width = `${clamp(pct, 0, 100)}%`;
  $('loading-detail').textContent = label;
  logEvent(`LOAD ${Math.round(pct)}% ${label}`);
}
function toast(msg: string, ms = 2600) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  window.setTimeout(() => el.classList.add('hidden'), ms);
}
function objective(msg: string) { $('objective').textContent = msg; }

async function init() {
  $('build-label').textContent = BUILD;
  logEvent(`${BUILD} boot ua=${navigator.userAgent} screen=${innerWidth}x${innerHeight} dpr=${devicePixelRatio}`);
  resize(); applyQuality(true);
  setProgress(6, 'بنبني المدينة والكورنيش والكوبري');
  city = new PortSaidCity(); scene.add(city.group);
  setProgress(24, 'إضاءة الشمس والسماء');
  void (async () => {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const hdr = await new RGBELoader().loadAsync(assetUrl('assets/textures/sky-sunrise.hdr'));
      scene.environment = pmrem.fromEquirectangular(hdr).texture;
      scene.environmentIntensity = 0.55;
      hdr.dispose(); pmrem.dispose(); logEvent('HDRI streamed');
    } catch (err) { logEvent(`HDRI failed ${String(err)}`); }
  })();
  await city.loadModels(label => setProgress(34, label));
  setProgress(44, 'عربيات الشارع والمرور');
  const initialTraffic = TRAFFIC_MODELS.slice(0, 13);
  const trafficFiles = [...new Set(initialTraffic.map(m => `${m}.glb`))];
  await Promise.all(trafficFiles.map(f => loadVehicleTemplate(f).catch(err => { logEvent(`vehicle ${f} failed ${String(err)}`); return null; })));
  setProgress(62, 'عربيات الجراج');
  await loadVehicleTemplate(vehicleDef.file);
  void Promise.all(VEHICLES.filter(v => v.id !== vehicleDef.id).map(v => loadVehicleTemplate(v.file).catch(() => null))).then(() => logEvent('garage vehicles streamed'));
  await loadCharacters(label => setProgress(76, label));
  setProgress(86, 'بنركب عربيتك والسواق');
  await setPlayerVehicle(vehicleDef, false);
  hero = new Character('Male_Adult_17');
  hero.group.position.set(-0.05, 0.02, -0.34); hero.group.scale.setScalar(0.94); hero.group.rotation.y = Math.PI / 2; hero.play('sit_chair_idle');
  vehicle!.group.add(hero.group);
  makeMarkerAndRoute(); makeAtmosphere();
  setProgress(92, 'مرور ومشاة في الشارع');
  await spawnTrafficAndPeds();
  void Promise.all(TRAFFIC_MODELS.slice(13).map(m => loadVehicleTemplate(`${m}.glb`).catch(() => null))).then(() => logEvent('extra traffic models streamed'));
  setProgress(100, 'المدينة جاهزة');
  $('loading-title').textContent = 'يلا بينا على المشوار؟';
  $('start-btn').classList.remove('hidden');
  updateHud(); updateMenuStats();
  logEvent(`READY drawCalls=${renderer.info.render.calls} triangles=${renderer.info.render.triangles}`);
  requestAnimationFrame(loop);
}
function makeMarkerAndRoute() {
  marker = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.72, 15, 18, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffbe40, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = 9; marker.add(beam);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.14, 10, 40), new THREE.MeshBasicMaterial({ color: 0xffbe40 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.25; marker.add(ring);
  marker.visible = false; scene.add(marker);
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  routeLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffbe40, transparent: true, opacity: 0.9 }));
  routeLine.visible = false; routeLine.frustumCulled = false; scene.add(routeLine);
}
function plateTexture() {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#075985'; ctx.fillRect(0, 0, 512, 72);
  ctx.fillStyle = '#fff'; ctx.font = '900 44px Tahoma, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('مصر', 256, 38);
  ctx.fillStyle = '#111827'; ctx.font = '900 82px Tahoma, Arial';
  ctx.fillText(save.name || 'سيف', 256, 132, 470);
  ctx.font = '900 58px Tahoma, Arial'; ctx.fillText('١٢٣٤', 256, 212);
  ctx.strokeStyle = '#111827'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, 502, 246);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}
async function setPlayerVehicle(def: VehicleDef, announce = true) {
  vehicleDef = def; save.vehicle = def.id;
  const template = await loadVehicleTemplate(def.file);
  if (vehicle) scene.remove(vehicle.group);
  vehicle = instantiateVehicle(template, def.flip);
  if (save.color !== 0xffffff) tintVehicle(vehicle, save.color);
  vehicle.group.position.copy(player.pos);
  vehicle.group.rotation.y = player.heading - Math.PI / 2;
  scene.add(vehicle.group);
  headlights = [];
  for (const side of [-0.62, 0.62]) {
    const spot = new THREE.SpotLight(0xffe8b0, 0, 55, 0.48, 0.55, 1.4);
    spot.position.set(def.length / 2 - 0.1, 0.72, side);
    spot.target.position.set(def.length / 2 + 24, 0, side * 1.7);
    vehicle.group.add(spot); vehicle.group.add(spot.target); headlights.push(spot);
  }
  indicatorLights = [];
  for (const [lx, lz] of [[def.length / 2 - 0.05, -def.width / 2 + 0.12], [def.length / 2 - 0.05, def.width / 2 - 0.12], [-def.length / 2 + 0.05, -def.width / 2 + 0.12], [-def.length / 2 + 0.05, def.width / 2 - 0.12]] as const) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshStandardMaterial({ color: 0x442200, emissive: 0xff9500, emissiveIntensity: 0 }));
    bulb.position.set(lx, 0.68, lz); bulb.userData.side = lz < 0 ? 1 : -1; bulb.visible = false;
    vehicle.group.add(bulb); indicatorLights.push(bulb);
  }
  if (hero) {
    hero.group.position.set(-0.05, def.id === 'tuk-tuk' ? 0.18 : 0.02, def.id === 'tuk-tuk' ? 0 : -0.34); hero.group.scale.setScalar(0.94);
    hero.group.rotation.y = Math.PI / 2; hero.play('sit_chair_idle');
    vehicle.group.add(hero.group);
  }
  if (job.passenger && job.state === 'toDropoff') seatPassenger();
  persist();
  if (announce) toast(`${def.emoji} ركبت ${def.name}`);
  logEvent(`VEHICLE ${def.id}`);
}
async function spawnTrafficAndPeds() {
  const counts = qualityCounts();
  const nearEdges = city.edges.filter(e => Math.hypot(city.nodes[e.a].x - player.pos.x, city.nodes[e.a].z - player.pos.z) < 1800);
  const models = TRAFFIC_MODELS.slice(0, 13);
  for (let i = 0; i < counts.traffic + 10; i++) {
    const parked = i >= counts.traffic;
    const model = models[Math.floor(Math.random() * models.length)];
    try {
      const template = await loadVehicleTemplate(`${model}.glb`);
      const flipModels = new Set(['city-bus','county-minibus','police-sedan','school-bus','tow-truck','traffic-offroad','traffic-pickup','traffic-sport','traffic-suv','traffic-wagon','egypt-verna','egypt-optra','egypt-lanos']);
      const inst = instantiateVehicle(template, flipModels.has(model));
      scene.add(inst.group);
      const edge = nearEdges[Math.floor(Math.random() * nearEdges.length)];
      const from = Math.random() < 0.5 ? edge.a : edge.b;
      const to = from === edge.a ? edge.b : edge.a;
      const car: TrafficCar = {
        inst, from, to, t: Math.random(), speed: parked ? 0 : 5 + Math.random() * 6,
        maxSpeed: model.includes('bus') || model.includes('truck') ? 8 : 10 + Math.random() * 6,
        pos: new THREE.Vector3(), heading: 0, wheel: 0, length: model.includes('bus') ? 9.5 : 4.6,
        honkCooldown: Math.random() * 8, parked,
      };
      traffic.push(car); placeTraffic(car, 0, true);
      if (parked) {
        const a = city.nodes[from], b = city.nodes[to];
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
        car.pos.x += (-dz / len) * (edge.width / 2 - 1.5);
        car.pos.z += (dx / len) * (edge.width / 2 - 1.5);
        car.inst.group.position.copy(car.pos);
        city.colliders.push({ x: car.pos.x, z: car.pos.z, hw: car.length / 2, hd: 1, rot: Math.atan2(dx, dz) - Math.PI / 2 });
      }
    } catch (err) { logEvent(`traffic spawn failed ${model} ${String(err)}`); }
  }
  for (let i = 0; i < counts.peds; i++) {
    const char = new Character(randomCharacterFile());
    scene.add(char.group);
    const edge = nearEdges[Math.floor(Math.random() * nearEdges.length)];
    const ped: Ped = {
      char, from: edge.a, to: edge.b, t: Math.random(), speed: 0.9 + Math.random() * 0.8,
      side: Math.random() < 0.5 ? -1 : 1, pos: new THREE.Vector3(), heading: 0, wait: 0,
    };
    peds.push(ped); placePed(ped);
  }
}
function qualityCounts() {
  const q = resolvedQuality();
  return q === 'low' ? { traffic: 8, peds: 10 } : q === 'high' ? { traffic: 20, peds: 26 } : { traffic: 14, peds: 18 };
}
function resolvedQuality() {
  if (quality !== 'auto') return quality;
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  return mobile ? 'low' : 'medium';
}
function applyQuality(first = false) {
  const q = resolvedQuality();
  const base = q === 'low' ? 1 : q === 'high' ? 1.75 : 1.35;
  dynamicPixelRatio = Math.min(devicePixelRatio || 1, base);
  renderer.setPixelRatio(dynamicPixelRatio);
  const shadow = q === 'low' ? 512 : 2048;
  if (sun.shadow.mapSize.x !== shadow) {
    sun.shadow.mapSize.set(shadow, shadow);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  if (!first) logEvent(`QUALITY ${quality} resolved=${q} dpr=${dynamicPixelRatio}`);
  resize();
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  $('rotate').classList.toggle('hidden', !(innerHeight > innerWidth && innerWidth < 820));
}
addEventListener('resize', resize);

function edgeLanePos(from: number, to: number, t: number, laneOffset: number) {
  const a = city.nodes[from], b = city.nodes[to];
  const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
  const rightX = -dz / len, rightZ = dx / len;
  const x = a.x + dx * t + rightX * laneOffset;
  const z = a.z + dz * t + rightZ * laneOffset;
  return { x, z, heading: Math.atan2(dx, dz), len, dx: dx / len, dz: dz / len };
}
function placeTraffic(car: TrafficCar, dt: number, snap = false) {
  const edge = city.edges.find(e => (e.a === car.from && e.b === car.to) || (e.a === car.to && e.b === car.from));
  const width = edge?.width || 13;
  const p = edgeLanePos(car.from, car.to, car.t, width * 0.24);
  car.pos.set(p.x, city.groundHeight(p.x, p.z), p.z);
  car.heading = snap ? p.heading : angleLerp(car.heading, p.heading, clamp(dt * 5, 0, 1));
  car.inst.group.position.copy(car.pos);
  car.inst.group.rotation.y = car.heading - Math.PI / 2;
  car.wheel += car.speed * dt / 0.34;
  car.inst.setWheels(car.wheel, 0);
}
function updateTraffic(dt: number, time: number) {
  const light = city.trafficLightState(time);
  for (const car of traffic) {
    if (car.parked) continue;
    const a = city.nodes[car.from], b = city.nodes[car.to];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    let desired = car.maxSpeed;
    const distToNode = (1 - car.t) * len;
    const degree = city.adjacency.get(car.to)?.length || 0;
    if (degree >= 4 && light !== 'green' && distToNode < 15) desired = Math.min(desired, Math.max(0, (distToNode - 7) * 0.7));
    const toPlayer = dist2d(car.pos.x, car.pos.z, player.pos.x, player.pos.z);
    const forwardX = Math.sin(car.heading), forwardZ = Math.cos(car.heading);
    const ahead = (player.pos.x - car.pos.x) * forwardX + (player.pos.z - car.pos.z) * forwardZ;
    const lateral = Math.abs((player.pos.x - car.pos.x) * forwardZ - (player.pos.z - car.pos.z) * forwardX);
    if (ahead > 0 && ahead < 13 && lateral < 2.6) {
      desired = Math.min(desired, Math.max(0, (ahead - 6) * 0.8));
      car.honkCooldown -= dt;
      if (car.honkCooldown <= 0 && toPlayer < 24 && Math.abs(player.speed) < 1) { audio.horn(false); car.honkCooldown = 5 + Math.random() * 7; }
    }
    for (const other of traffic) {
      if (other === car || other.parked) continue;
      const d = dist2d(car.pos.x, car.pos.z, other.pos.x, other.pos.z);
      if (d < 11) {
        const ah = (other.pos.x - car.pos.x) * forwardX + (other.pos.z - car.pos.z) * forwardZ;
        const lat = Math.abs((other.pos.x - car.pos.x) * forwardZ - (other.pos.z - car.pos.z) * forwardX);
        if (ah > 0 && lat < 2.4) desired = Math.min(desired, Math.max(0, (ah - 6.5) * 0.75));
      }
    }
    car.speed = lerp(car.speed, desired, clamp(dt * (desired < car.speed ? 2.4 : 0.75), 0, 1));
    car.t += (car.speed * dt) / len;
    if (car.t >= 1) {
      const options = (city.adjacency.get(car.to) || []).filter(id => id !== car.from);
      const next = options.length ? options[Math.floor(Math.random() * options.length)] : car.from;
      car.from = car.to; car.to = next; car.t = 0;
    }
    placeTraffic(car, dt);
  }
}
function placePed(ped: Ped) {
  const edge = city.edges.find(e => (e.a === ped.from && e.b === ped.to) || (e.a === ped.to && e.b === ped.from));
  const width = edge?.width || 13;
  const p = edgeLanePos(ped.from, ped.to, ped.t, ped.side * (width / 2 + 2.2));
  ped.pos.set(p.x, 0, p.z); ped.heading = p.heading;
  ped.char.group.position.copy(ped.pos);
  ped.char.group.rotation.y = ped.heading;
}
function updatePeds(dt: number) {
  for (const ped of peds) {
    const dPlayer = dist2d(ped.pos.x, ped.pos.z, player.pos.x, player.pos.z);
    if (dPlayer < 3.2 && Math.abs(player.speed) > 3) {
      ped.char.play('walk');
      ped.pos.x += (ped.pos.x - player.pos.x) * dt * 1.6;
      ped.pos.z += (ped.pos.z - player.pos.z) * dt * 1.6;
      ped.char.group.position.copy(ped.pos); ped.char.update(dt); continue;
    }
    if (ped.wait > 0) { ped.wait -= dt; ped.char.play(Math.random() < 0.5 ? 'phone_text' : 'idle_look_around'); ped.char.update(dt); continue; }
    const a = city.nodes[ped.from], b = city.nodes[ped.to];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    ped.t += (ped.speed * dt) / len;
    if (ped.t >= 1) {
      const options = (city.adjacency.get(ped.to) || []).filter(id => id !== ped.from);
      ped.from = ped.to;
      ped.to = options.length ? options[Math.floor(Math.random() * options.length)] : ped.from;
      ped.t = 0; ped.side = Math.random() < 0.5 ? -1 : 1;
      if (Math.random() < 0.16) ped.wait = 2 + Math.random() * 5;
    }
    ped.char.play(ped.speed > 1.35 ? 'walk' : 'stroll');
    placePed(ped); ped.char.update(dt);
  }
}

function collideCircle(pos: THREE.Vector3, radius: number, prev: THREE.Vector3) {
  let hit = 0;
  for (const c of city.collidersNear(player.pos.x, player.pos.z)) {
    const dx = pos.x - c.x, dz = pos.z - c.z;
    if (Math.abs(dx) > c.hw + c.hd + radius + 2 || Math.abs(dz) > c.hw + c.hd + radius + 2) continue;
    const cos = Math.cos(c.rot), sin = Math.sin(c.rot);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const px = c.hw + radius - Math.abs(lx);
    const pz = c.hd + radius - Math.abs(lz);
    if (px > 0 && pz > 0) {
      let nlx = 0, nlz = 0, push = 0;
      if (px < pz) { nlx = Math.sign(lx || 1); push = px; } else { nlz = Math.sign(lz || 1); push = pz; }
      const nx = nlx * cos + nlz * sin;
      const nz = -nlx * sin + nlz * cos;
      pos.x += nx * push; pos.z += nz * push;
      hit = Math.max(hit, push);
    }
  }
  pos.x = clamp(pos.x, -9200, 7600); pos.z = clamp(pos.z, -3200, 13200);
  return hit;
}
const speedBumps: [number, number][] = [];
function updateDriving(dt: number) {
  const prev = player.pos.clone();
  const steerInput = clamp(input.steer + (input.left ? 1 : 0) - (input.right ? 1 : 0), -1, 1) * save.sensitivity;
  const maxSteer = lerp(0.62, 0.16, clamp(Math.abs(player.speed) / vehicleDef.topSpeed, 0, 1));
  player.steerAngle = lerp(player.steerAngle, steerInput * maxSteer, clamp(dt * 7, 0, 1));
  const gas = input.gas || (input.up ? 1 : 0);
  const brake = input.brake || (input.down ? 1 : 0);
  const gears = ['R', 'N', '1', '2', '3', '4', '5'];
  if (!save.manual) {
    player.gear = player.speed < -0.4 ? 'R' : gas > 0 || player.speed >= 0 ? 'D' : 'N';
    const ratio = clamp(Math.abs(player.speed) / vehicleDef.topSpeed, 0, 1);
    player.rpm = clamp(0.16 + (ratio * 5 % 1) * 0.68 + gas * 0.14, 0.12, 1);
  } else {
    player.gear = gears[player.gearIndex];
    const gearTop = [8, 0, 11, 19, 28, 38, vehicleDef.topSpeed][player.gearIndex];
    player.rpm = clamp(0.15 + (gearTop ? Math.abs(player.speed) / gearTop : gas) * 0.78 + gas * 0.08, 0.12, 1);
  }
  let accel = 0;
  const fuelFactor = save.fuel > 0 ? 1 : 0.12;
  if (save.manual) {
    const gearPower = [0.55, 0, 1, 0.82, 0.66, 0.52, 0.4][player.gearIndex];
    const gearTop = [8, 0, 11, 19, 28, 38, vehicleDef.topSpeed][player.gearIndex];
    if (player.gearIndex === 0) accel -= gas * vehicleDef.accel * 0.55 * fuelFactor;
    else if (player.gearIndex > 1 && player.speed < gearTop) accel += gas * vehicleDef.accel * gearPower * fuelFactor;
    if (brake > 0) accel -= brake * (player.speed > 0.5 ? 17 : 5);
  } else {
    if (gas > 0) accel += gas * vehicleDef.accel * (1 - clamp(player.speed / vehicleDef.topSpeed, 0, 1) * 0.72) * fuelFactor;
    if (brake > 0) {
      if (player.speed > 0.6) accel -= brake * 18;
      else accel -= brake * 6.5 * fuelFactor;
    }
  }
  accel -= player.speed * (input.handbrake ? 0.85 : 0.16);
  accel -= Math.sign(player.speed) * Math.min(Math.abs(player.speed), dt * 1.1);
  player.speed = clamp(player.speed + accel * dt, -11, vehicleDef.topSpeed);
  if (Math.abs(player.speed) < 0.04 && gas === 0 && brake === 0) player.speed = 0;
  const wheelbase = vehicleDef.length * 0.62;
  const yawRate = (player.speed / wheelbase) * Math.tan(player.steerAngle) * (input.handbrake ? 1.45 : 1);
  player.heading += yawRate * dt;
  player.pos.x += Math.sin(player.heading) * player.speed * dt;
  player.pos.z += Math.cos(player.heading) * player.speed * dt;
  // speed bumps
  player.bump = lerp(player.bump, 0, clamp(dt * 8, 0, 1));
  for (const [bx, bz] of speedBumps) {
    if (dist2d(player.pos.x, player.pos.z, bx, bz) < 3.4 && Math.abs(player.speed) > 2) {
      const strength = clamp(Math.abs(player.speed) / 22, 0.15, 1);
      if (player.bump < strength * 0.09) { player.bump = strength * 0.09; audio.bump(); }
      player.speed *= 1 - dt * strength * 0.55;
    }
  }
  const hit = collideCircle(player.pos, Math.max(0.82, vehicleDef.width * 0.58), prev);
  let trafficHit = 0;
  for (const car of traffic) {
    const d = dist2d(player.pos.x, player.pos.z, car.pos.x, car.pos.z);
    const minD = (vehicleDef.length + car.length) * 0.36;
    if (d > 0.01 && d < minD) {
      const push = minD - d;
      player.pos.x += (player.pos.x - car.pos.x) / d * push;
      player.pos.z += (player.pos.z - car.pos.z) / d * push;
      trafficHit = Math.max(trafficHit, push);
    }
  }
  const impact = Math.max(hit, trafficHit);
  if (impact > 0.08 && Math.abs(player.speed) > 2.5) {
    const dmg = clamp(Math.abs(player.speed) * impact * 0.55, 0.4, 9);
    save.damage = clamp(save.damage + dmg, 0, 100);
    audio.crash(clamp(Math.abs(player.speed) / 14, 0.4, 2));
    toast('💥 خبطة! العربية اتأثرت');
    player.speed *= 0.32;
    logEvent(`COLLISION speed=${player.speed.toFixed(1)} damage=${save.damage.toFixed(1)}`);
  } else if (impact > 0.02) player.speed *= 0.82;
  player.pos.y = city.groundHeight(player.pos.x, player.pos.z) + player.bump;
  player.roll = lerp(player.roll, -player.steerAngle * clamp(Math.abs(player.speed) / 28, 0, 1) * 0.16, clamp(dt * 6, 0, 1));
  player.pitch = lerp(player.pitch, clamp(-accel * 0.006, -0.045, 0.045), clamp(dt * 5, 0, 1));
  player.wheelAngle += player.speed * dt / 0.34;
  if (vehicle) {
    vehicle.group.position.copy(player.pos);
    vehicle.group.rotation.set(player.pitch, player.heading - Math.PI / 2, player.roll, 'YXZ');
    vehicle.setWheels(player.wheelAngle, player.steerAngle);
  }
  if (Math.abs(player.speed) > 0.5) {
    save.fuel = clamp(save.fuel - dt * (0.025 + gas * 0.075 + Math.abs(player.speed) / vehicleDef.topSpeed * 0.035), 0, 100);
    save.food = clamp(save.food - dt * 0.012, 0, 100);
  }
  speedCameraCooldown = Math.max(0, speedCameraCooldown - dt);
  if (speedCameraCooldown === 0 && Math.abs(player.speed) * 3.6 > 82) {
    for (const [cx, cz] of [[54, -4], [-125, 39], [102, 52], [8, -58]] as const) {
      if (dist2d(player.pos.x, player.pos.z, cx, cz) < 18) {
        speedCameraCooldown = 20;
        const fine = Math.min(save.money, 60);
        save.money -= fine;
        toast(`📸 رادار! سرعة ${fmt(Math.abs(player.speed) * 3.6)} كم/س، غرامة ${fmt(fine)} جنيه`, 3400);
        audio.crash(0.35); persist(); updateHud();
        logEvent(`SPEED CAMERA fine=${fine}`);
        break;
      }
    }
  }
  audio.updateEngine(player.rpm, gas, clamp(Math.abs(player.speed) / vehicleDef.topSpeed, 0, 1), true);
}
function updateWalking(dt: number) {
  const prev = player.walkPos.clone();
  const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0) + input.steer;
  player.walkHeading += steer * dt * 2.4;
  const move = (input.up || input.gas ? 1 : 0) - (input.down || input.brake ? 1 : 0);
  const speed = move * (input.handbrake ? 5.2 : 2.7);
  player.walkPos.x += Math.sin(player.walkHeading) * speed * dt;
  player.walkPos.z += Math.cos(player.walkHeading) * speed * dt;
  collideCircle(player.walkPos, 0.42, prev);
  player.walkPos.y = city.groundHeight(player.walkPos.x, player.walkPos.z);
  if (hero) {
    if (hero.group.parent !== scene) scene.add(hero.group);
    hero.group.position.copy(player.walkPos);
    hero.group.rotation.y = player.walkHeading;
    hero.play(Math.abs(speed) > 0.2 ? (Math.abs(speed) > 4 ? 'walk' : 'stroll') : 'idle');
    hero.update(dt);
  }
  audio.updateEngine(0, 0, 0, false);
}

function poseHeroHands() {
  if (!hero || !vehicle?.steering || vehicleDef.id === 'tuk-tuk') return;
  vehicle.group.updateWorldMatrix(true, true);
  const left = vehicle.steering.localToWorld(new THREE.Vector3(-0.02, 0.14, 0.17));
  const right = vehicle.steering.localToWorld(new THREE.Vector3(-0.02, 0.14, -0.17));
  const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(vehicle.group.getWorldQuaternion(new THREE.Quaternion()));
  hero.poseHandsOnWheel(left, right, forward);
}
function randomPoi(exclude?: Poi | null) {
  const options = city.pois.filter(p => p !== exclude);
  return options[Math.floor(Math.random() * options.length)];
}
function newJob() {
  job.kind = save.trips > 0 && save.trips % 3 === 2 ? 'delivery' : 'taxi';
  job.pickup = randomPoi();
  job.dropoff = randomPoi(job.pickup);
  job.distance = dist2d(job.pickup.x, job.pickup.z, job.dropoff.x, job.dropoff.z);
  job.fare = Math.round((18 + job.distance * 0.035 + Math.random() * 14) / 5) * 5;
  job.state = 'toPickup'; job.patience = 100; const passenger = passengers[Math.floor(Math.random() * passengers.length)]; job.name = passenger.name;
  if (job.passenger) { scene.remove(job.passenger.group); job.passenger = null; }
  if (job.kind === 'taxi') {
    job.passenger = new Character(randomCharacterFile(passenger.gender));
    job.passenger.group.position.set(job.pickup.x, 0, job.pickup.z);
    job.passenger.play('wave');
    scene.add(job.passenger.group);
    objective(`🚕 ${job.name} مستنيك عند ${job.pickup.icon} ${job.pickup.name}`);
    toast(`زبون جديد: ${job.name}`);
  } else {
    objective(`📦 استلم طلب من ${job.pickup.icon} ${job.pickup.name}`);
    toast('طلب توصيل جديد');
  }
  marker.position.set(job.pickup.x, city.groundHeight(job.pickup.x, job.pickup.z), job.pickup.z);
  marker.visible = true; routeLine.visible = true; routeTimer = 0;
  logEvent(`JOB ${job.kind} ${job.pickup.name} -> ${job.dropoff.name} fare=${job.fare}`);
}
function seatPassenger() {
  if (!job.passenger || !vehicle) return;
  job.passenger.group.position.set(-0.08, 0.02, 0.36); job.passenger.group.scale.setScalar(0.94);
  job.passenger.group.rotation.y = Math.PI / 2;
  job.passenger.play('sit_chair_idle');
  vehicle.group.add(job.passenger.group);
}
function startBoarding() {
  if (!job.pickup || !job.dropoff) return;
  audio.door();
  if (job.kind === 'delivery') {
    job.state = 'toDropoff';
    objective(`📦 وصّل الطلب إلى ${job.dropoff.icon} ${job.dropoff.name}`);
    marker.position.set(job.dropoff.x, 0, job.dropoff.z);
    $('fare').classList.remove('hidden');
    audio.pickup(); return;
  }
  job.state = 'boarding'; job.boardT = 0;
  objective(`🚪 ${job.name} بيركب…`);
}
function finishJob() {
  if (!job.dropoff) return;
  audio.door();
  const tip = job.patience > 72 ? Math.round(job.fare * 0.22 / 5) * 5 : job.patience > 45 ? Math.round(job.fare * 0.1 / 5) * 5 : 0;
  job.fare = Math.round(job.fare); const total = job.fare + tip;
  save.money += total; save.trips += 1; save.xp += 55 + Math.round(job.distance * 0.22);
  save.food = clamp(save.food - 2.5, 0, 100);
  audio.cash(); window.setTimeout(() => audio.success(), 260);
  toast(`✅ وصلت! +${fmt(total)} جنيه${tip ? ` (منها بقشيش ${fmt(tip)})` : ''}`, 3600);
  if (job.kind === 'taxi') window.setTimeout(() => toast(`💬 ${job.name}: تسلم إيدك يا أسطى، سواقة نضيفة`), 900);
  objective('🎉 مشوار خلص، استنى اللي بعده');
  logEvent(`JOB DONE total=${total} money=${save.money} trips=${save.trips}`);
  if (job.passenger) {
    scene.add(job.passenger.group);
    job.passenger.group.position.set(player.pos.x + Math.cos(player.heading) * 2.4, 0, player.pos.z - Math.sin(player.heading) * 2.4);
    job.passenger.group.rotation.y = player.heading + Math.PI / 2;
    job.passenger.play('wave');
    const leaving = job.passenger;
    window.setTimeout(() => scene.remove(leaving.group), 5200);
    job.passenger = null;
  }
  job.state = 'none'; job.timer = 5; job.fare = 0;
  marker.visible = false; routeLine.visible = false; $('fare').classList.add('hidden');
  persist(); updateHud(); updateMenuStats();
}
function updateJob(dt: number) {
  if (job.state === 'none') {
    job.timer -= dt;
    if (job.timer <= 0 && started) newJob();
    return;
  }
  job.patience = clamp(job.patience - dt * 0.16, 0, 100);
  if (job.passenger && job.state !== 'toDropoff') job.passenger.update(dt);
  if (job.passenger && job.state === 'toDropoff') job.passenger.update(dt);
  if (job.state === 'boarding' && job.passenger) {
    job.boardT += dt;
    job.passenger.play('walk');
    const target = new THREE.Vector3(player.pos.x + Math.cos(player.heading) * 1.7, 0, player.pos.z - Math.sin(player.heading) * 1.7);
    job.passenger.group.position.lerp(target, clamp(dt * 2.4, 0, 1));
    job.passenger.group.lookAt(player.pos.x, 0, player.pos.z);
    if (job.boardT > 1.45) {
      seatPassenger(); job.state = 'toDropoff';
      objective(`📍 وصّل ${job.name} إلى ${job.dropoff!.icon} ${job.dropoff!.name}`);
      marker.position.set(job.dropoff!.x, city.groundHeight(job.dropoff!.x, job.dropoff!.z), job.dropoff!.z);
      $('fare').classList.remove('hidden'); audio.door();
      toast(`💬 ${job.name}: ${['على مهلك يا أسطى، أنا مستعجل شوية', 'الدنيا زحمة النهاردة، ربنا يستر', 'شغّل الراديو لو سمحت', 'أنا حافظ الطريق، هقولك على المختصر'][Math.floor(Math.random() * 4)]}`);
    }
  }
  if (job.state === 'toDropoff') {
    job.fare += dt * (0.32 + Math.abs(player.speed) * 0.018);
    $('fare-value').textContent = fmt(job.fare);
  }
  const target = job.state === 'toPickup' ? job.pickup : job.dropoff;
  if (target && marker.visible) {
    marker.rotation.y += dt * 1.4;
    marker.children[0].position.y = 9 + Math.sin(performance.now() * 0.003) * 0.7;
    routeTimer -= dt;
    if (routeTimer <= 0) {
      routeTimer = 0.65;
      const pts = city.route(player.pos.x, player.pos.z, target.x, target.z);
      pts.forEach(p => p.y = city.groundHeight(p.x, p.z) + 0.45);
      routeLine.geometry.dispose();
      routeLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    }
    const d = dist2d(player.pos.x, player.pos.z, target.x, target.z);
    const bearing = Math.atan2(target.x - player.pos.x, target.z - player.pos.z);
    let rel = bearing - player.heading;
    $('nav-arrow').style.transform = `rotate(${(-rel * 180 / Math.PI).toFixed(0)}deg)`;
    $('nav-arrow').textContent = d < 18 ? '⬇' : '⬆';
  }
}
function nearestPoi(kind?: string) {
  let best: Poi | null = null, bd = Infinity;
  for (const poi of city.pois) {
    if (kind && poi.kind !== kind) continue;
    const d = dist2d(player.pos.x, player.pos.z, poi.x, poi.z);
    if (d < bd) { bd = d; best = poi; }
  }
  return { poi: best, distance: bd };
}
function actionPrompt() {
  if (!started || paused || panelOpen) return '';
  if (player.mode === 'walk') {
    return dist2d(player.walkPos.x, player.walkPos.z, player.pos.x, player.pos.z) < 4.5 ? '🚕 اضغط 🚪 / F عشان تركب العربية' : '🚶 اتمشى، واضغط F جنب العربية عشان تركب';
  }
  if (job.state === 'toPickup' && job.pickup && dist2d(player.pos.x, player.pos.z, job.pickup.x, job.pickup.z) < 9) {
    return Math.abs(player.speed) < 1.2 ? (job.kind === 'taxi' ? '🚪 اضغط 🚪 / F عشان الزبون يركب' : '📦 اضغط 🚪 / F عشان تستلم الطلب') : '🛑 وقّف هنا عشان تستلم';
  }
  if (job.state === 'toDropoff' && job.dropoff && dist2d(player.pos.x, player.pos.z, job.dropoff.x, job.dropoff.z) < 10) {
    return Math.abs(player.speed) < 1.2 ? '✅ اضغط 🚪 / F عشان تنهي المشوار' : '🛑 وقّف هنا عشان تنزّل';
  }
  const fuel = nearestPoi('fuel');
  if (fuel.poi && fuel.distance < 15 && Math.abs(player.speed) < 1) return '⛽ اضغط F للتفويل والتصليح';
  const food = nearestPoi('food');
  const ahwa = nearestPoi('ahwa');
  if (((food.poi && food.distance < 13) || (ahwa.poi && ahwa.distance < 13)) && Math.abs(player.speed) < 1) return '🍽️ اضغط F عشان تاكل وتشرب شاي (٢٥ ج)';
  return '';
}
function doAction() {
  if (!started || paused || panelOpen) return;
  audio.init(); audio.ui();
  if (player.mode === 'walk') {
    if (dist2d(player.walkPos.x, player.walkPos.z, player.pos.x, player.pos.z) < 4.5) enterCar();
    return;
  }
  if (job.state === 'toPickup' && job.pickup && dist2d(player.pos.x, player.pos.z, job.pickup.x, job.pickup.z) < 9 && Math.abs(player.speed) < 1.2) { startBoarding(); return; }
  if (job.state === 'toDropoff' && job.dropoff && dist2d(player.pos.x, player.pos.z, job.dropoff.x, job.dropoff.z) < 10 && Math.abs(player.speed) < 1.2) { finishJob(); return; }
  const fuel = nearestPoi('fuel');
  if (fuel.poi && fuel.distance < 15 && Math.abs(player.speed) < 1) {
    const cost = Math.round((100 - save.fuel) * 1.1 + save.damage * 2.2);
    if (save.money < cost) { toast(`💸 محتاج ${fmt(cost)} جنيه للتفويل والتصليح`); return; }
    save.money -= cost; save.fuel = 100; save.damage = 0; audio.cash();
    toast(`⛽ فوّلت وصلّحت بـ${fmt(cost)} جنيه`); persist(); updateHud(); return;
  }
  const food = nearestPoi('food'); const ahwa = nearestPoi('ahwa');
  if (((food.poi && food.distance < 13) || (ahwa.poi && ahwa.distance < 13)) && Math.abs(player.speed) < 1) {
    if (save.money < 25) { toast('💸 محتاج ٢٥ جنيه للأكل والشاي'); return; }
    save.money -= 25; save.food = 100; audio.cash(); toast('🍽️ أكلت وشربت شاي، رجعتلك الطاقة'); persist(); updateHud(); return;
  }
  exitCar();
}
function exitCar() {
  if (Math.abs(player.speed) > 1.5) { toast('🛑 وقّف العربية الأول قبل ما تنزل'); return; }
  player.mode = 'walk';
  player.walkPos.set(player.pos.x + Math.cos(player.heading) * 2.2, 0, player.pos.z - Math.sin(player.heading) * 2.2);
  player.walkHeading = player.heading;
  audio.door(); audio.updateEngine(0, 0, 0, false);
  $('touch-controls').classList.add('hidden'); $('walk-controls').classList.remove('hidden');
  toast('🚶 نزلت من العربية');
}
function enterCar() {
  player.mode = 'drive';
  if (hero && vehicle) {
    hero.group.position.set(-0.05, vehicleDef.id === 'tuk-tuk' ? 0.18 : 0.02, vehicleDef.id === 'tuk-tuk' ? 0 : -0.34); hero.group.scale.setScalar(0.94);
    hero.group.rotation.y = Math.PI / 2; hero.play('sit_chair_idle'); vehicle.group.add(hero.group);
  }
  audio.door();
  $('touch-controls').classList.remove('hidden'); $('walk-controls').classList.add('hidden');
  toast('🚕 ركبت العربية، يلا بينا');
}

function updateHud() {
  $('money').textContent = fmt(save.money);
  $('level').textContent = fmt(levelOf());
  const xpInLevel = save.xp - Math.pow(levelOf() - 1, 2) * 220;
  const xpNeed = (Math.pow(levelOf(), 2) - Math.pow(levelOf() - 1, 2)) * 220;
  ($('xpfill') as HTMLElement).style.width = `${clamp(xpInLevel / xpNeed * 100, 0, 100)}%`;
  ($('fuel-fill') as HTMLElement).style.width = `${save.fuel}%`;
  ($('damage-fill') as HTMLElement).style.width = `${100 - save.damage}%`;
  ($('food-fill') as HTMLElement).style.width = `${save.food}%`;
  $('speed').textContent = fmt(Math.abs(player.speed) * 3.6);
  $('gear').textContent = player.mode === 'walk' ? '🚶' : player.gear;
  const hh = Math.floor(clockMinutes / 60) % 24, mm = Math.floor(clockMinutes % 60);
  $('clock').textContent = `${hh.toLocaleString('ar-EG', { minimumIntegerDigits: 2 })}:${mm.toLocaleString('ar-EG', { minimumIntegerDigits: 2 })}`;
  const prompt = actionPrompt();
  $('action-prompt').textContent = prompt;
  $('action-prompt').classList.toggle('hidden', !prompt);
}
function updateMenuStats() {
  $('menu-money').textContent = fmt(save.money);
  $('menu-level').textContent = fmt(levelOf());
  $('menu-trips').textContent = fmt(save.trips);
}
function openPanel(title: string, html: string) {
  panelOpen = true; paused = started;
  $('panel-title').textContent = title; $('panel-body').innerHTML = html;
  $('panel').classList.remove('hidden');
}
function closePanel() {
  panelOpen = false; paused = false; $('panel').classList.add('hidden');
}
function garagePanel() {
  const cards = VEHICLES.map(v => {
    const unlocked = save.unlocked.includes(v.id);
    const selected = vehicleDef.id === v.id;
    return `<div class="garage-card ${selected ? 'selected' : ''}">
      <div class="emoji">${v.emoji}</div><h3>${v.name}</h3><p>${v.desc}</p>
      <p>سرعة قصوى ${fmt(v.topSpeed * 3.6)} كم/س</p>
      <button data-vehicle="${v.id}" class="${selected ? 'primary' : ''}">${selected ? '✅ دي عربيتك' : unlocked ? 'اركبها' : `اشتري بـ${fmt(v.price)} ج`}</button>
    </div>`;
  }).join('');
  const colors = [0xffffff, 0x111111, 0xc1272d, 0x175cd3, 0x027a48, 0xf2b705, 0x7dd3fc, 0xf59e0b];
  openPanel('🚖 الجراج', `<div class="garage-grid">${cards}</div>
    <h3 style="text-align:center">لون العربية</h3>
    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">${colors.map(c => `<button data-color="${c}" style="width:52px;height:52px;border-radius:50%;background:#${c.toString(16).padStart(6, '0')}"></button>`).join('')}</div>
    <p style="text-align:center">فلوسك: <b>${fmt(save.money)}</b> جنيه</p>`);
  document.querySelectorAll<HTMLButtonElement>('[data-vehicle]').forEach(btn => btn.onclick = async () => {
    const def = VEHICLES.find(v => v.id === btn.dataset.vehicle)!;
    if (!save.unlocked.includes(def.id)) {
      if (save.money < def.price) { toast(`💸 محتاج ${fmt(def.price - save.money)} جنيه كمان`); return; }
      save.money -= def.price; save.unlocked.push(def.id); audio.cash();
      toast(`🎉 اشتريت ${def.name}`);
    }
    await setPlayerVehicle(def); persist(); updateHud(); updateMenuStats(); garagePanel();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-color]').forEach(btn => btn.onclick = async () => {
    save.color = Number(btn.dataset.color); persist();
    await setPlayerVehicle(vehicleDef, false); toast('🎨 اتغير لون العربية');
  });
}
function settingsPanel() {
  openPanel('⚙️ الإعدادات', `
    <div class="setting-row"><span>اسمك على النمرة</span><input id="set-name" type="text" maxlength="12" value="${save.name}"></div>
    <div class="setting-row"><span>الجودة</span><select id="set-quality">
      ${['auto', 'low', 'medium', 'high'].map(q => `<option value="${q}" ${quality === q ? 'selected' : ''}>${({ auto: 'تلقائي', low: 'خفيفة', medium: 'متوسطة', high: 'عالية' } as Record<string, string>)[q]}</option>`).join('')}
    </select></div>
    <div class="setting-row"><span>الصوت</span><input id="set-sound" type="checkbox" ${save.sound ? 'checked' : ''}></div>
    <div class="setting-row"><span>حساسية الدركسيون</span><input id="set-sens" type="range" min="0.55" max="1.6" step="0.05" value="${save.sensitivity}"></div>
    <div class="setting-row"><span>فتيس مانيوال (Q/E)</span><input id="set-manual" type="checkbox" ${save.manual ? 'checked' : ''}></div>
    <div class="setting-row"><span>وقت اليوم</span><select id="set-time">
      <option value="480">🌅 الصبح</option><option value="780">☀️ الضهر</option><option value="1050" selected>🌇 العصر</option><option value="1200">🌆 المغرب</option><option value="1320">🌙 بالليل</option>
    </select></div>
    <div class="setting-row"><span>الجو</span><select id="set-weather">
      ${['clear', 'dust', 'rain'].map(w => `<option value="${w}" ${save.weather === w ? 'selected' : ''}>${({ clear: '☀️ صافي', dust: '🌫️ تراب خفيف', rain: '🌧️ مطر' } as Record<string, string>)[w]}</option>`).join('')}
    </select></div>
    <div class="setting-row"><span>الكاميرا</span><button id="set-camera">${cameraNames[cameraMode]}</button></div>
    <p>التحكم: WASD أو الأسهم للسواقة، مسافة فرامل يد، F ركوب/نزول وتفاعل، C كاميرا، H كلاكس، Q/E غيارات المانيوال، Z/X إشارات.</p>
    <button id="reset-save" style="background:#7a1d16">تصفير التقدم</button>`);
  ($('set-name') as HTMLInputElement).onchange = e => { save.name = (e.target as HTMLInputElement).value.trim() || 'سيف'; persist(); void setPlayerVehicle(vehicleDef, false); toast('🚕 اتكتب اسمك على النمرة'); };
  ($('set-quality') as HTMLSelectElement).onchange = e => { quality = (e.target as HTMLSelectElement).value; save.quality = quality; persist(); applyQuality(); };
  ($('set-sound') as HTMLInputElement).onchange = e => { save.sound = (e.target as HTMLInputElement).checked; audio.init(); audio.setEnabled(save.sound); persist(); $('sound-btn').textContent = save.sound ? '🔊' : '🔇'; };
  ($('set-sens') as HTMLInputElement).oninput = e => { save.sensitivity = Number((e.target as HTMLInputElement).value); persist(); };
  ($('set-manual') as HTMLInputElement).onchange = e => { save.manual = (e.target as HTMLInputElement).checked; player.gearIndex = 2; persist(); };
  ($('set-time') as HTMLSelectElement).onchange = e => { clockMinutes = Number((e.target as HTMLSelectElement).value); };
  ($('set-weather') as HTMLSelectElement).onchange = e => { save.weather = (e.target as HTMLSelectElement).value; persist(); applyWeather(); };
  $('set-camera').onclick = () => { cycleCamera(); settingsPanel(); };
  $('reset-save').onclick = () => { if (confirm('متأكد؟ هيتمسح تقدمك وفلوسك وعربياتك.')) { localStorage.removeItem('mashwar-save'); location.reload(); } };
}
function creditsPanel() {
  openPanel('🏆 الحقوق والمصادر', `<div class="credits">
    <p><b>مشوار المحروسة</b> لعبة أصلية اتعملت لسيف. المدينة والواجهات والهوية واللوجو أصلية.</p>
    <p>العربيات: نماذج مرخصة من Daniel Zhabotinsky وComrade1280 وbhagathartworks وasian3dmodel وYadroGames وHatemDev وakselmot على Sketchfab، برخص CC BY / Free Standard، واتعدلت واتشالت شعارات المصنعين واتحطت نمر مصرية أصلية.</p>
    <p>الشخصيات: Microsoft Rocketbox برخصة MIT، وتحويلات Rocketbox Three.js برخصة MIT.</p>
    <p>الخامات والسماء: Poly Haven برخصة CC0. شكرًا Poly Haven.</p>
    <p>المحرك: Three.js. الصوت متولد برمجيًا داخل اللعبة.</p>
    <p>${BUILD}</p></div>`);
}
function logPanel() {
  const info = [
    BUILD, `quality=${quality}/${resolvedQuality()} dpr=${dynamicPixelRatio.toFixed(2)}`,
    `fps=${fpsAvg.toFixed(1)} drawCalls=${renderer.info.render.calls} triangles=${renderer.info.render.triangles}`,
    `pos=${player.pos.x.toFixed(1)},${player.pos.z.toFixed(1)} speed=${(player.speed * 3.6).toFixed(1)}km/h vehicle=${vehicleDef.id}`,
    `money=${save.money} trips=${save.trips} fuel=${save.fuel.toFixed(1)} damage=${save.damage.toFixed(1)}`,
    '', ...logLines.slice(-90),
  ].join('\n');
  openPanel('🧾 سجل التشخيص', `<pre class="log">${info.replace(/</g, '&lt;')}</pre>
    <button id="copy-log" class="primary">انسخ السجل كله</button>`);
  $('copy-log').onclick = async () => {
    try { await navigator.clipboard.writeText(info); toast('✅ اتنسخ السجل'); }
    catch { toast('انسخه يدويًا من الشاشة'); }
  };
}
function phonePanel() {
  const target = job.state === 'toPickup' ? job.pickup : job.state === 'toDropoff' ? job.dropoff : null;
  openPanel('📱 موبايل الأسطى', `
    <div style="display:grid;gap:12px;text-align:right">
      <div class="garage-card"><h3>${job.state === 'none' ? 'مفيش مشوار دلوقتي' : job.kind === 'taxi' ? `مشوار ${job.name}` : 'طلب توصيل'}</h3>
      <p>${target ? `الوجهة: ${target.icon} ${target.name}` : 'استنى زبون أو اختار مكان من الخريطة.'}</p>
      <p>💰 ${fmt(save.money)} جنيه · ⭐ مستوى ${fmt(levelOf())} · 🚕 ${fmt(save.trips)} مشوار</p></div>
      <button id="phone-radio" class="primary">${audio.radioOn ? '📻 اقفل الراديو' : '📻 شغّل راديو المحروسة'}</button>
      <button id="phone-map">🗺️ الخريطة الكبيرة</button>
      <button id="phone-garage">🚖 الجراج</button>
      <button id="phone-settings">⚙️ الإعدادات</button>
      <button id="phone-photo">📸 صورة للذكرى</button>
      <div class="garage-card"><h3>🏅 إنجازات</h3>
      <p>${save.trips >= 1 ? '✅' : '⬜'} أول مشوار · ${save.trips >= 10 ? '✅' : '⬜'} ١٠ مشاوير · ${save.trips >= 30 ? '✅' : '⬜'} أسطورة الشارع</p>
      <p>${save.money >= 1000 ? '✅' : '⬜'} أول ألف · ${save.money >= 6000 ? '✅' : '⬜'} صاحب البيك أب · ${levelOf() >= 5 ? '✅' : '⬜'} مستوى ٥</p></div>
      <div class="garage-card"><h3>📩 رسايل</h3><p>القهوة: الشاي جاهز يا أسطى ☕</p><p>الورشة: عدّي علينا لو العربية محتاجة صيانة 🔧</p></div>
    </div>`);
  $('phone-radio').onclick = () => { const on = audio.toggleRadio(); toast(on ? '📻 راديو المحروسة شغال' : '📻 قفلت الراديو'); phonePanel(); };
  $('phone-map').onclick = mapPanel;
  $('phone-garage').onclick = garagePanel;
  $('phone-settings').onclick = settingsPanel;
  $('phone-photo').onclick = () => {
    closePanel();
    window.setTimeout(() => {
      renderer.render(scene, camera);
      const a = document.createElement('a');
      a.download = 'mashwar-almahrousa.png';
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast('📸 اتحفظت الصورة');
      logEvent('PHOTO saved');
    }, 120);
  };
}
function mapPanel() {
  openPanel('🗺️ خريطة المحروسة', `<canvas id="big-map" width="860" height="620" style="width:100%;border-radius:18px;background:#12384a"></canvas>
    <p style="text-align:center">النقطة الصفرا هي وجهتك، والسهم هو عربيتك.</p>`);
  const c = $('big-map') as unknown as HTMLCanvasElement;
  const ctx = c.getContext('2d')!;
  const mapX = (x: number) => (x + 290) / 580 * c.width;
  const mapY = (z: number) => (z + 240) / 480 * c.height;
  ctx.fillStyle = '#146b7a'; ctx.fillRect(mapX(-198), 0, 70 / 580 * c.width, c.height);
  ctx.strokeStyle = 'rgba(255,255,255,.82)'; ctx.lineCap = 'round';
  for (const e of city.edges) {
    const a = city.nodes[e.a], b = city.nodes[e.b];
    ctx.lineWidth = Math.max(2, e.width * 0.55);
    ctx.beginPath(); ctx.moveTo(mapX(a.x), mapY(a.z)); ctx.lineTo(mapX(b.x), mapY(b.z)); ctx.stroke();
  }
  ctx.textAlign = 'center';
  for (const poi of city.pois) {
    ctx.font = '24px Arial'; ctx.fillText(poi.icon, mapX(poi.x), mapY(poi.z));
    ctx.font = '700 15px Tahoma, Arial'; ctx.fillStyle = '#fff'; ctx.fillText(poi.name, mapX(poi.x), mapY(poi.z) + 24);
  }
  const target = job.state === 'toPickup' ? job.pickup : job.state === 'toDropoff' ? job.dropoff : null;
  if (target) { ctx.fillStyle = '#ffbe40'; ctx.beginPath(); ctx.arc(mapX(target.x), mapY(target.z), 13, 0, Math.PI * 2); ctx.fill(); }
  ctx.save(); ctx.translate(mapX(player.pos.x), mapY(player.pos.z)); ctx.rotate(-player.heading + Math.PI);
  ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(10, 12); ctx.lineTo(0, 6); ctx.lineTo(-10, 12); ctx.closePath(); ctx.fill(); ctx.restore();
}
function resetVehicleToRoad() {
  if (!city || player.mode !== 'drive') return;
  let best: { x: number; z: number; heading: number; d: number } | null = null;
  for (const e of city.edges) {
    const a = city.nodes[e.a], b = city.nodes[e.b];
    const abx = b.x - a.x, abz = b.z - a.z;
    const len2 = abx * abx + abz * abz || 1;
    const t = clamp(((player.pos.x - a.x) * abx + (player.pos.z - a.z) * abz) / len2, 0, 1);
    const x = a.x + abx * t, z = a.z + abz * t;
    const d = dist2d(player.pos.x, player.pos.z, x, z);
    if (!best || d < best.d) best = { x, z, heading: Math.atan2(abx, abz), d };
  }
  if (!best) return;
  const lane = 2.6;
  player.pos.set(best.x + Math.cos(best.heading) * lane, city.groundHeight(best.x, best.z), best.z - Math.sin(best.heading) * lane);
  player.heading = best.heading; player.speed = 0; player.steerAngle = 0;
  closePanel(); toast('↩️ رجعناك على الطريق'); logEvent('RESET TO ROAD');
}
function pausePanel() {
  openPanel('⏸️ استراحة', `<div style="display:grid;gap:12px">
    <button id="resume-btn" class="primary big">▶ كمّل المشوار</button>
    <button id="pause-reset">↩️ ارجع للطريق لو علقت</button>
    <button id="pause-garage">🚖 الجراج</button>
    <button id="pause-settings">⚙️ الإعدادات</button>
    <button id="pause-menu">🏠 القائمة الرئيسية</button></div>`);
  $('resume-btn').onclick = closePanel;
  $('pause-reset').onclick = resetVehicleToRoad;
  $('pause-garage').onclick = garagePanel;
  $('pause-settings').onclick = settingsPanel;
  $('pause-menu').onclick = () => { closePanel(); started = false; $('hud').classList.add('hidden'); $('menu').classList.remove('hidden'); updateMenuStats(); };
}
function cycleCamera() {
  cameraMode = (cameraMode + 1) % cameraNames.length;
  toast(`🎥 الكاميرا: ${cameraNames[cameraMode]}`);
  if (hero) hero.group.visible = true;
  $('mirror-frame').classList.toggle('hidden', cameraMode !== 1);
  logEvent(`CAMERA ${cameraNames[cameraMode]}`);
}

function bindHold(id: string, on: () => void, off: () => void) {
  const el = $(id);
  const start = (e: Event) => { e.preventDefault(); el.classList.add('pressed'); audio.init(); on(); };
  const end = (e: Event) => { e.preventDefault(); el.classList.remove('pressed'); off(); };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('pointerleave', end);
  el.addEventListener('contextmenu', e => e.preventDefault());
}
function bindInput() {
  bindHold('gas-btn', () => input.gas = 1, () => input.gas = 0);
  bindHold('brake-btn', () => input.brake = 1, () => input.brake = 0);
  bindHold('steer-left', () => input.left = true, () => input.left = false);
  bindHold('steer-right', () => input.right = true, () => input.right = false);
  bindHold('handbrake-btn', () => input.handbrake = true, () => input.handbrake = false);
  bindHold('walk-forward', () => input.up = true, () => input.up = false);
  bindHold('walk-left', () => input.left = true, () => input.left = false);
  bindHold('walk-right', () => input.right = true, () => input.right = false);
  $('horn-btn').onclick = () => { audio.init(); audio.horn(false); };
  $('action-btn').onclick = doAction;
  $('walk-action').onclick = doAction;
  $('phone-btn').onclick = phonePanel;
  $('camera-btn').onclick = cycleCamera;
  $('pause-btn').onclick = pausePanel;
  $('log-btn').onclick = logPanel;
  $('sound-btn').textContent = save.sound ? '🔊' : '🔇';
  $('sound-btn').onclick = () => { save.sound = !save.sound; audio.init(); audio.setEnabled(save.sound); $('sound-btn').textContent = save.sound ? '🔊' : '🔇'; persist(); };
  $('panel-close').onclick = closePanel;
  $('garage-btn').onclick = garagePanel;
  $('settings-btn').onclick = settingsPanel;
  $('credits-btn').onclick = creditsPanel;
  $('loading-log-btn').onclick = logPanel;
  $('start-btn').onclick = () => { audio.init(); audio.ui(); $('loading').classList.add('hidden'); $('menu').classList.remove('hidden'); updateMenuStats(); };
  $('play-btn').onclick = () => {
    audio.init(); audio.ui(); started = true; paused = false;
    $('menu').classList.add('hidden'); $('hud').classList.remove('hidden');
    if (job.state === 'none') newJob();
    toast('🚕 يلا بينا! امشي ورا العلامة الصفرا');
    logEvent('PLAY');
  };
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (k === 'w' || k === 'arrowup') input.up = true;
    if (k === 's' || k === 'arrowdown') input.down = true;
    if (k === 'a' || k === 'arrowleft') input.left = true;
    if (k === 'd' || k === 'arrowright') input.right = true;
    if (k === ' ') input.handbrake = true;
    if (k === 'f' || k === 'enter') doAction();
    if (k === 'c') cycleCamera();
    if (k === 'p') phonePanel();
    if (k === 'm') mapPanel();
    if (k === 'r') { const on = audio.toggleRadio(); toast(on ? '📻 راديو المحروسة شغال' : '📻 قفلت الراديو'); }
    if (k === 'h') { audio.init(); audio.horn(e.shiftKey); }
    if (k === 'q') player.gearIndex = clamp(player.gearIndex - 1, 0, 6);
    if (k === 'e') player.gearIndex = clamp(player.gearIndex + 1, 0, 6);
    if (k === 'escape') panelOpen ? closePanel() : pausePanel();
    if (k === 'l') logPanel();
    if (k === 't') resetVehicleToRoad();
    if (k === 'z') indicator = indicator === 1 ? 0 : 1;
    if (k === 'x') indicator = indicator === -1 ? 0 : -1;
  });
  addEventListener('keyup', e => {
    const k = e.key.toLowerCase();
    if (k === 'w' || k === 'arrowup') input.up = false;
    if (k === 's' || k === 'arrowdown') input.down = false;
    if (k === 'a' || k === 'arrowleft') input.left = false;
    if (k === 'd' || k === 'arrowright') input.right = false;
    if (k === ' ') input.handbrake = false;
  });
  // swipe steering on canvas
  let touchX: number | null = null;
  canvas.addEventListener('pointerdown', e => { touchX = e.clientX; });
  canvas.addEventListener('pointermove', e => {
    if (touchX === null) return;
    input.steer = clamp((touchX - e.clientX) / 90, -1, 1);
  });
  const clearTouch = () => { touchX = null; input.steer = 0; };
  canvas.addEventListener('pointerup', clearTouch); canvas.addEventListener('pointercancel', clearTouch);
}

let deferredInstall: Event | null = null;
let speedCameraCooldown = 0;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferredInstall = e; $('install-btn').classList.remove('hidden');
});
$('install-btn').onclick = async () => {
  const promptEvent = deferredInstall as unknown as { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> } | null;
  if (!promptEvent) return;
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  logEvent(`INSTALL ${choice.outcome}`);
  if (choice.outcome === 'accepted') $('install-btn').classList.add('hidden');
};
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => logEvent('SW registered')).catch(err => logEvent(`SW failed ${String(err)}`));
}

function makeAtmosphere() {
  const cloudCanvas = document.createElement('canvas'); cloudCanvas.width = cloudCanvas.height = 256;
  const ctx = cloudCanvas.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const x = 45 + Math.random() * 166, y = 95 + Math.random() * 65, r = 22 + Math.random() * 48;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,.72)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  const cloudTex = new THREE.CanvasTexture(cloudCanvas);
  for (let i = 0; i < 34; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.22 + Math.random() * 0.2, depthWrite: false, fog: false }));
    sprite.position.set(-520 + Math.random() * 1040, 125 + Math.random() * 95, -520 + Math.random() * 1040);
    sprite.scale.set(150 + Math.random() * 180, 26 + Math.random() * 26, 1);
    clouds.push(sprite); scene.add(sprite);
  }
  birds = new THREE.Group();
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x1c2b33, side: THREE.DoubleSide });
  for (let i = 0; i < 26; i++) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.85, 0, 0, 0, 0.18, 0.22, 0, 0, -0.28, 0.85, 0, 0, 0, 0, -0.28, 0, 0.18, 0.22], 3));
    geo.computeVertexNormals();
    const bird = new THREE.Mesh(geo, birdMat);
    bird.position.set((i % 7 - 3) * 3.2, Math.sin(i) * 2.2, Math.floor(i / 7) * 3.4);
    birds.add(bird);
  }
  birds.position.set(-165, 42, -80); scene.add(birds);
  const count = 2600;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 130;
    positions[i * 3 + 1] = Math.random() * 55;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 130;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  weatherPoints = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xcfe8ff, size: 0.16, transparent: true, opacity: 0.72, depthWrite: false }));
  weatherPoints.frustumCulled = false; scene.add(weatherPoints);
  applyWeather();
}
function applyWeather() {
  if (!weatherPoints) return;
  const mat = weatherPoints.material as THREE.PointsMaterial;
  weatherPoints.visible = save.weather !== 'clear';
  if (save.weather === 'rain') { mat.color.set(0xcfe8ff); mat.size = 0.15; mat.opacity = 0.78; }
  if (save.weather === 'dust') { mat.color.set(0xe8c48a); mat.size = 0.22; mat.opacity = 0.5; }
  city?.setWet(save.weather === 'rain');
  logEvent(`WEATHER ${save.weather}`);
}
function updateAtmosphere(dt: number, time: number) {
  for (const cloud of clouds) {
    cloud.position.x += dt * 1.15;
    if (cloud.position.x > 560) cloud.position.x = -560;
  }
  if (birds) {
    const t = time * 0.045;
    birds.position.set(-165 + Math.sin(t) * 95, 40 + Math.sin(time * 0.35) * 4, Math.cos(t * 0.83) * 150);
    birds.rotation.y = -t + Math.PI / 2;
    birds.children.forEach((bird, i) => { bird.rotation.z = Math.sin(time * 7 + i) * 0.42; });
  }
  if (weatherPoints?.visible) {
    const focus = player.mode === 'walk' ? player.walkPos : player.pos;
    weatherPoints.position.set(focus.x, 0, focus.z);
    const pos = weatherPoints.geometry.attributes.position as THREE.BufferAttribute;
    const fall = save.weather === 'rain' ? 34 : 2.2;
    const drift = save.weather === 'rain' ? 4 : 9;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) - fall * dt;
      let x = pos.getX(i) + drift * dt;
      if (y < 0) y = 55;
      if (x > 65) x = -65;
      pos.setXY(i, x, y);
    }
    pos.needsUpdate = true;
  }
  if (indicator !== 0) {
    indicatorTimer += dt;
    const on = Math.floor(indicatorTimer / 0.42) % 2 === 0;
    if (on && Math.floor((indicatorTimer - dt) / 0.42) % 2 !== 0) audio.indicator(true);
    for (const bulb of indicatorLights) {
      bulb.visible = on && bulb.userData.side === indicator;
      (bulb.material as THREE.MeshStandardMaterial).emissiveIntensity = bulb.visible ? 3.2 : 0;
    }
    if (Math.abs(player.steerAngle) > 0.34) indicator = 0;
  } else {
    for (const bulb of indicatorLights) { bulb.visible = false; (bulb.material as THREE.MeshStandardMaterial).emissiveIntensity = 0; }
  }
}
function updateDay(dt: number) {
  clockMinutes = (clockMinutes + dt * 0.55) % (24 * 60);
  const hour = clockMinutes / 60;
  const sunAngle = ((hour - 6) / 12) * Math.PI;
  const elevation = Math.sin(sunAngle);
  const azimuth = Math.cos(sunAngle);
  const focus = player.mode === 'walk' ? player.walkPos : player.pos;
  const sunDir = new THREE.Vector3(azimuth * 0.75, Math.max(elevation, -0.25), 0.42).normalize();
  sun.position.copy(focus).addScaledVector(sunDir, 210);
  sun.target.position.copy(focus);
  const day = clamp(elevation * 1.6 + 0.25, 0, 1);
  const dusk = clamp(1 - Math.abs(elevation) * 2.6, 0, 1);
  sun.intensity = 0.12 + day * 3.1;
  sun.color.setHSL(0.09 + day * 0.035, 0.72 - day * 0.28, 0.62 + day * 0.12);
  hemi.intensity = 0.28 + day * 1.05;
  scene.fog!.color.setRGB(lerp(0.05, 0.78, day) + dusk * 0.12, lerp(0.09, 0.85, day), lerp(0.16, 0.88, day));
  skyUniforms.top.value.setRGB(lerp(0.015, 0.16, day), lerp(0.04, 0.46, day), lerp(0.11, 0.78, day));
  skyUniforms.bottom.value.setRGB(lerp(0.05, 0.96, day) + dusk * 0.25, lerp(0.08, 0.84, day) + dusk * 0.05, lerp(0.14, 0.66, day));
  skyUniforms.sunDir.value.copy(sunDir);
  sky.position.copy(camera.position);
  const night = 1 - day;
  headlights.forEach(h => h.intensity = night > 0.42 ? 85 : 0);
  if (save.weather === 'rain') { (scene.fog as THREE.Fog).near = 120; (scene.fog as THREE.Fog).far = 850; renderer.toneMappingExposure = 0.92; }
  else if (save.weather === 'dust') { (scene.fog as THREE.Fog).near = 140; (scene.fog as THREE.Fog).far = 950; renderer.toneMappingExposure = 1.0; }
  else { (scene.fog as THREE.Fog).near = 220; (scene.fog as THREE.Fog).far = 1500; renderer.toneMappingExposure = 1.18; }
  return night;
}
const camPos = new THREE.Vector3(-92, 8, 62);
const camTarget = new THREE.Vector3();
function updateCamera(dt: number) {
  const focus = player.mode === 'walk' ? player.walkPos : player.pos;
  const heading = player.mode === 'walk' ? player.walkHeading : player.heading;
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  let desired = new THREE.Vector3();
  let look = focus.clone().add(new THREE.Vector3(0, 1.35, 0)).addScaledVector(forward, 5);
  let fov = 62 + clamp(Math.abs(player.speed) / vehicleDef.topSpeed, 0, 1) * 9;
  if (player.mode === 'walk') {
    desired.copy(focus).addScaledVector(forward, -6.5).add(new THREE.Vector3(0, 3.1, 0));
  } else if (cameraMode === 0) {
    desired.copy(focus).addScaledVector(forward, -9.2 - Math.abs(player.speed) * 0.055).add(new THREE.Vector3(0, 3.65, 0));
  } else if (cameraMode === 1 && vehicle) {
    desired.set(-0.02, 1.28, vehicleDef.id === 'tuk-tuk' ? 0 : -0.34);
    vehicle.group.localToWorld(desired);
    look.set(2.4, 0.52, vehicleDef.id === 'tuk-tuk' ? 0 : -0.2); vehicle.group.localToWorld(look);
    fov = 70;
  } else if (cameraMode === 2 && vehicle) {
    desired.set(vehicleDef.length * 0.34, 1.12, 0); vehicle.group.localToWorld(desired);
    look.set(30, 0.7, 0); vehicle.group.localToWorld(look); fov = 70;
  } else if (cameraMode === 3) {
    desired.copy(focus).add(new THREE.Vector3(0, 42, -0.01));
    look.copy(focus).addScaledVector(forward, 7); fov = 55;
  } else {
    const side = new THREE.Vector3(forward.z, 0, -forward.x);
    desired.copy(focus).addScaledVector(side, 10.5).addScaledVector(forward, -3).add(new THREE.Vector3(0, 2.4, 0));
    look.copy(focus).add(new THREE.Vector3(0, 0.9, 0));
  }
  const snap = cameraMode === 1 || cameraMode === 2;
  camPos.lerp(desired, snap ? 1 : clamp(dt * 4.2, 0, 1));
  if (camPos.y < city.groundHeight(camPos.x, camPos.z) + 0.65) camPos.y = city.groundHeight(camPos.x, camPos.z) + 0.65;
  camera.position.copy(camPos);
  camTarget.lerp(look, snap ? 1 : clamp(dt * 7, 0, 1));
  camera.lookAt(camTarget);
  if (Math.abs(camera.fov - fov) > 0.1) { camera.fov = lerp(camera.fov, fov, clamp(dt * 3, 0, 1)); camera.updateProjectionMatrix(); }
}
function drawMinimap() {
  const c = $('minimap') as unknown as HTMLCanvasElement;
  const ctx = c.getContext('2d')!;
  const w = c.width, h = c.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#12384a'; ctx.fillRect(0, 0, w, h);
  const scale = 0.62;
  const px = player.pos.x, pz = player.pos.z;
  const mapX = (x: number) => w / 2 + (x - px) * scale;
  const mapY = (z: number) => h / 2 + (z - pz) * scale;
  ctx.fillStyle = '#146b7a';
  ctx.fillRect(mapX(-198), 0, 70 * scale, h);
  ctx.strokeStyle = 'rgba(255,255,255,.72)'; ctx.lineCap = 'round';
  for (const e of city.edges) {
    const a = city.nodes[e.a], b = city.nodes[e.b];
    if (Math.abs(a.x - px) > 210 && Math.abs(b.x - px) > 210) continue;
    ctx.lineWidth = Math.max(2, e.width * scale * 0.42);
    ctx.beginPath(); ctx.moveTo(mapX(a.x), mapY(a.z)); ctx.lineTo(mapX(b.x), mapY(b.z)); ctx.stroke();
  }
  for (const poi of city.pois) {
    ctx.font = '15px Arial'; ctx.textAlign = 'center';
    ctx.fillText(poi.icon, mapX(poi.x), mapY(poi.z));
  }
  const target = job.state === 'toPickup' ? job.pickup : job.state === 'toDropoff' ? job.dropoff : null;
  if (target) {
    ctx.fillStyle = '#ffbe40'; ctx.beginPath(); ctx.arc(mapX(target.x), mapY(target.z), 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#201405'; ctx.font = '900 12px Arial'; ctx.fillText('!', mapX(target.x), mapY(target.z) + 4);
  }
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(-player.heading + Math.PI);
  ctx.fillStyle = '#ffbe40'; ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(8, 10); ctx.lineTo(0, 5); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill();
  ctx.restore();
}

let last = performance.now(), fpsAvg = 60, frameCount = 0, saveTimer = 0, hudTimer = 0, mapTimer = 0, qualityTimer = 0;
function loop(now: number) {
  requestAnimationFrame(loop);
  const rawDt = Math.min((now - last) / 1000, 0.12); last = now;
  const dt = paused || panelOpen ? 0 : rawDt;
  fpsAvg = lerp(fpsAvg, 1 / Math.max(rawDt, 0.001), 0.04);
  frameCount++;
  if (dt > 0 && started) {
    const steps = Math.max(1, Math.ceil(dt / 0.033));
    const stepDt = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (player.mode === 'drive') updateDriving(stepDt); else updateWalking(stepDt);
      updateTraffic(stepDt, now / 1000);
      updatePeds(stepDt);
      updateJob(stepDt);
    }
    if (hero && player.mode === 'drive') { hero.update(dt); poseHeroHands(); }
    saveTimer += dt;
    if (saveTimer > 6) { saveTimer = 0; persist(); }
  } else if (dt > 0) {
    updateTraffic(dt, now / 1000); updatePeds(dt);
    if (hero) { hero.update(dt); poseHeroHands(); }
    // menu orbit
    const t = now * 0.00008;
    camera.position.set(player.pos.x + Math.sin(t) * 13, 5.2, player.pos.z + Math.cos(t) * 13);
    camera.lookAt(player.pos.x, 1, player.pos.z);
    camPos.copy(camera.position); camTarget.set(player.pos.x, 1, player.pos.z);
  }
  const night = updateDay(dt || rawDt * 0.2);
  city.focus.copy(player.pos); city.update(dt || rawDt * 0.2, now / 1000, night);
  updateAtmosphere(dt || rawDt, now / 1000);
  if (started && !panelOpen) updateCamera(rawDt);
  hudTimer += rawDt;
  if (hudTimer > 0.12) { hudTimer = 0; updateHud(); }
  mapTimer += rawDt;
  if (mapTimer > 0.18 && started) { mapTimer = 0; drawMinimap(); }
  qualityTimer += rawDt;
  if (qualityTimer > 4 && started) {
    qualityTimer = 0;
    if (fpsAvg < 24 && dynamicPixelRatio > 0.85) {
      dynamicPixelRatio = Math.max(0.85, dynamicPixelRatio - 0.18);
      renderer.setPixelRatio(dynamicPixelRatio); resize();
      logEvent(`DYNAMIC DPR down ${dynamicPixelRatio.toFixed(2)} fps=${fpsAvg.toFixed(1)}`);
    } else if (fpsAvg > 52 && dynamicPixelRatio < Math.min(devicePixelRatio || 1, resolvedQuality() === 'high' ? 1.75 : 1.35)) {
      dynamicPixelRatio = Math.min(dynamicPixelRatio + 0.12, devicePixelRatio || 1);
      renderer.setPixelRatio(dynamicPixelRatio); resize();
    }
    logEvent(`PERF fps=${fpsAvg.toFixed(1)} calls=${renderer.info.render.calls} tris=${renderer.info.render.triangles} pos=${player.pos.x.toFixed(0)},${player.pos.z.toFixed(0)}`);
    if (started && city) {
      for (const poi of city.pois) {
        if (!save.discovered.includes(poi.name) && dist2d(player.pos.x, player.pos.z, poi.x, poi.z) < 24) {
          save.discovered.push(poi.name); save.money += 50; save.xp += 12;
          toast(`🗺️ اكتشفت ${poi.icon} ${poi.name} (${save.discovered.length}/${city.pois.length}) +٥٠ جنيه`, 3400);
          audio.success(); persist(); updateHud(); logEvent(`DISCOVERED ${poi.name}`);
        }
      }
    }
  }
  renderer.render(scene, camera);
  if (started && player.mode === 'drive' && cameraMode === 1 && vehicle && frameCount % (resolvedQuality() === 'low' ? 4 : 3) === 0) {
    const frame = $('mirror-frame').getBoundingClientRect();
    if (frame.width > 40 && frame.height > 30) {
      vehicle.group.updateWorldMatrix(true, true);
      mirrorCamera.position.copy(vehicle.group.localToWorld(new THREE.Vector3(0.28, 1.28, -0.08)));
      mirrorCamera.lookAt(vehicle.group.localToWorld(new THREE.Vector3(-14, 1.02, -0.08)));
      mirrorCamera.aspect = frame.width / frame.height;
      mirrorCamera.updateProjectionMatrix();
      mirrorCamera.projectionMatrix.elements[0] *= -1;
      const dpr = renderer.getPixelRatio();
      const x = Math.round(frame.left * dpr);
      const y = Math.round((innerHeight - frame.bottom) * dpr);
      const w = Math.round(frame.width * dpr), h = Math.round(frame.height * dpr);
      renderer.setScissorTest(true);
      renderer.setScissor(x, y, w, h);
      renderer.setViewport(x, y, w, h);
      renderer.render(scene, mirrorCamera);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, innerWidth, innerHeight);
    }
  }
}

(window as unknown as { __mashwar: unknown }).__mashwar = { renderer, scene, camera, player, logLines, job, save, newJob, doAction, get city() { return city; }, get vehicle() { return vehicle; }, get hero() { return hero; } };
bindInput();
init().catch(err => {
  console.error(err);
  logEvent(`INIT FAILED ${String(err)}`);
  $('loading-title').textContent = 'حصلت مشكلة في التحميل';
  $('loading-detail').textContent = 'افتح سجل التشخيص وابعته لرفاعي، أو حدّث الصفحة.';
  $('start-btn').classList.remove('hidden');
  $('start-btn').textContent = 'حاول تاني';
  $('start-btn').onclick = () => location.reload();
});
