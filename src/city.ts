import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface RoadNode { id: number; x: number; z: number }
export interface RoadEdge { a: number; b: number; width: number; kind: string }
export interface Collider { x: number; z: number; hw: number; hd: number; rot: number }
export interface Poi { name: string; x: number; z: number; icon: string; kind: string }
export interface TrafficLight { x: number; z: number; axis: 'x' | 'z'; phase: number }

const BASE = import.meta.env.BASE_URL || './';
export const assetUrl = (p: string) => `${BASE}${p.replace(/^\//, '')}`;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261231);
const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const SHOP_NAMES = [
  'قهوة المحروسة','كشري النيل','مخبز البلد','صيدلية الشفا','سوبر ماركت البركة','حلواني السلام',
  'مطعم أبو علي','عصير قصب','مكتبة النور','محل هدوم','ورشة الأسطى','بقالة الحاج محمود',
  'كافيه الكورنيش','فول وطعمية','محل موبايلات','جزارة الأمانة','خضار وفاكهة','صالون النجوم',
  'مقهى الشباب','أسماك البحر','حلاقة الملك','مطعم المشويات','عطارة الحسين','محل أحذية'
];
const SHOP_COLORS = ['#0d5c68','#b42318','#175cd3','#027a48','#b54708','#6941c6','#c11574','#363f72','#067647','#93370d'];

export class City {
  group = new THREE.Group();
  nodes: RoadNode[] = [];
  edges: RoadEdge[] = [];
  adjacency = new Map<number, number[]>();
  colliders: Collider[] = [];
  pois: Poi[] = [];
  trafficLights: TrafficLight[] = [];
  private geoChunks = new Map<string, THREE.BufferGeometry[]>();
  private materials = new Map<string, THREE.Material>();
  private waterMat!: THREE.MeshStandardMaterial;
  private train!: THREE.Group;
  private boats: THREE.Group[] = [];
  private lightMats: Record<string, THREE.MeshStandardMaterial> = {};
  private signAtlas!: THREE.Texture;
  private loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

  constructor() {
    this.makeMaterials();
    this.makeRoadGraph();
    this.makeGroundAndNile();
    this.makeRoads();
    this.makeBridge();
    this.makeBuildings();
    this.makeLandmarks();
    this.makeStreetFurniture();
    this.makeEgyptianDetails();
    this.flushGeometry();
  }

  async loadModels(onProgress: (label: string) => void) {
    onProgress('نخل الكورنيش والأكشاك');
    await this.makePalmsAndKiosks();
    onProgress('أفق المدينة');
    void this.makeDistantCity();
  }

  private texture(name: string, repeat = 1, srgb = true) {
    const tex = new THREE.TextureLoader().load(assetUrl(`assets/textures/${name}.webp`));
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = 8;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  private pbr(name: string, color = 0xffffff, roughness = 0.92) {
    const detailed = name === 'asphalt_02' || name === 'concrete_pavement_02';
    return new THREE.MeshStandardMaterial({
      map: this.texture(`${name}_diff`), normalMap: this.texture(`${name}_nor`, 1, false),
      ...(detailed ? { roughnessMap: this.texture(`${name}_rough`, 1, false) } : {}),
      color, roughness, metalness: 0.0,
    });
  }
  private makeMaterials() {
    const M = this.materials;
    M.set('asphalt', this.pbr('asphalt_02', 0xd7dde2, 0.96));
    M.set('sidewalk', this.pbr('concrete_pavement_02', 0xb8b0a2, 0.95));
    M.set('dirt', this.pbr('dirt_floor', 0xa88a68, 1));
    M.set('grass', this.pbr('grass_ground', 0xa9c48a, 1));
    M.set('sand', this.pbr('sand_01', 0xd6bd8d, 1));
    M.set('plaster1', this.pbr('beige_wall_001', 0xf2dfc2));
    M.set('plaster2', this.pbr('beige_wall_002', 0xe8c9a8));
    M.set('plaster3', this.pbr('plastered_wall_03', 0xd9c6ae));
    M.set('plaster4', this.pbr('damaged_plaster', 0xcbb59a));
    M.set('brick', this.pbr('brick_wall_001', 0xb98a72));
    M.set('brickPatch', this.pbr('red_brick_plaster_patch_02', 0xc4a184));
    M.set('block', this.pbr('concrete_block_wall_02', 0xb9b2a6));
    M.set('stone', this.pbr('yellow_stone_wall', 0xd8bd8a));
    M.set('shutter', this.pbr('painted_metal_shutter', 0x9db8bd, 0.72));
    M.set('corrugated', this.pbr('rusty_corrugated_iron', 0xa88d7d, 0.82));
    M.set('wood', this.pbr('wood_planks_grey', 0xa68b72, 0.9));
    const std = (name: string, color: number, roughness = 0.85, metalness = 0) => {
      const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness }); mat.name = name; M.set(name, mat);
    };
    std('concrete', 0xb9b3a7, 0.95); std('darkConcrete', 0x6f6d68, 0.95);
    std('whitePaint', 0xf4f1e8, 0.8); std('cream', 0xe9dcc3, 0.9);
    std('glass', 0x16394d, 0.18, 0.35); std('glassWarm', 0x6b4a25, 0.25, 0.2);
    std('glassLight', 0x7fb6c4, 0.16, 0.3);
    std('blackMetal', 0x20262b, 0.55, 0.55); std('steel', 0x9aa3a8, 0.38, 0.75);
    std('railGreen', 0x14532d, 0.6, 0.35); std('tealPaint', 0x0d5c68, 0.65, 0.1);
    std('redPaint', 0xa61c14, 0.65); std('orangePaint', 0xd96c16, 0.7);
    std('yellowPaint', 0xf2b705, 0.7); std('bluePaint', 0x175cd3, 0.7);
    std('greenPaint', 0x027a48, 0.7); std('purplePaint', 0x6941c6, 0.7);
    std('pinkPaint', 0xc11574, 0.7); std('brownPaint', 0x7a4a21, 0.8);
    std('roofDark', 0x4b4038, 0.98); std('roofRed', 0x8c3b2e, 0.95);
    std('leaf', 0x3f7a35, 0.95); std('leafDark', 0x2d5c2a, 0.95); std('trunk', 0x6b4a2f, 1);
    std('curbBlack', 0x222222, 0.9); std('curbWhite', 0xf5f5f0, 0.9);
    std('lineWhite', 0xf7f7f2, 0.75); std('lineYellow', 0xffc61a, 0.75);
    std('mosqueGreen', 0x0f6b4f, 0.55, 0.15); std('gold', 0xd9a441, 0.35, 0.65);
    // sign atlas
    const canvas = document.createElement('canvas'); canvas.width = 2048; canvas.height = 1024;
    const ctx = canvas.getContext('2d')!;
    SHOP_NAMES.forEach((name, i) => {
      const col = i % 4, row = Math.floor(i / 4), x = col * 512, y = row * 170;
      ctx.fillStyle = SHOP_COLORS[i % SHOP_COLORS.length]; ctx.fillRect(x, y, 512, 170);
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 8; ctx.strokeRect(x + 8, y + 8, 496, 154);
      ctx.fillStyle = '#fff'; ctx.font = '900 62px Tahoma, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(name, x + 256, y + 88, 470);
    });
    this.signAtlas = new THREE.CanvasTexture(canvas);
    this.signAtlas.colorSpace = THREE.SRGBColorSpace; this.signAtlas.anisotropy = 8;
    M.set('signs', new THREE.MeshStandardMaterial({ map: this.signAtlas, roughness: 0.62, emissive: 0x222222, emissiveMap: this.signAtlas, emissiveIntensity: 0.35 }));
    // Window atlas: frame, glass, curtains and shutters in one plane per window
    const winCanvas = document.createElement('canvas'); winCanvas.width = 1024; winCanvas.height = 512;
    const wctx = winCanvas.getContext('2d')!;
    const shutterColors = ['#0f766e', '#7c4a21', '#3f6212', '#e7dcc3'];
    const glassColors = ['#17384a', '#5b4326', '#7fb6c4', '#243447'];
    for (let v = 0; v < 4; v++) {
      const x = v * 256;
      wctx.fillStyle = shutterColors[v]; wctx.fillRect(x, 0, 256, 512);
      for (let slat = 0; slat < 512; slat += 18) { wctx.fillStyle = 'rgba(0,0,0,.18)'; wctx.fillRect(x, slat, 256, 4); }
      wctx.fillStyle = '#f4f1e8'; wctx.fillRect(x + 42, 22, 172, 468);
      const grad = wctx.createLinearGradient(x + 58, 38, x + 198, 474);
      grad.addColorStop(0, glassColors[v]); grad.addColorStop(0.55, '#9fc6d1'); grad.addColorStop(1, glassColors[v]);
      wctx.fillStyle = grad; wctx.fillRect(x + 58, 38, 140, 436);
      if (v !== 2) {
        wctx.fillStyle = v === 1 ? 'rgba(255,214,150,.82)' : 'rgba(245,240,225,.78)';
        wctx.fillRect(x + 58, 38, 42, 436); wctx.fillRect(x + 156, 38, 42, 436);
        for (let fold = 0; fold < 42; fold += 9) {
          wctx.fillStyle = 'rgba(0,0,0,.13)';
          wctx.fillRect(x + 58 + fold, 38, 3, 436); wctx.fillRect(x + 156 + fold, 38, 3, 436);
        }
      }
      wctx.fillStyle = '#f4f1e8'; wctx.fillRect(x + 122, 38, 12, 436); wctx.fillRect(x + 58, 246, 140, 12);
      wctx.fillStyle = 'rgba(255,255,255,.28)';
      wctx.beginPath(); wctx.moveTo(x + 72, 474); wctx.lineTo(x + 150, 38); wctx.lineTo(x + 184, 38); wctx.lineTo(x + 106, 474); wctx.closePath(); wctx.fill();
    }
    const winTex = new THREE.CanvasTexture(winCanvas);
    winTex.colorSpace = THREE.SRGBColorSpace; winTex.anisotropy = 8;
    const winMat = new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.42, metalness: 0.08, emissive: 0x332211, emissiveMap: winTex, emissiveIntensity: 0.22 });
    winMat.name = 'windows'; M.set('windows', winMat);
    // Shopfront atlas: lit interior, shelves, posters and glass reflections
    const shopCanvas = document.createElement('canvas'); shopCanvas.width = 1024; shopCanvas.height = 256;
    const sctx = shopCanvas.getContext('2d')!;
    const shopBg = ['#3b2d20', '#20313a', '#33241f', '#263326'];
    const goods = ['#d97706', '#dc2626', '#16a34a', '#2563eb', '#eab308', '#f5f5f4'];
    for (let v = 0; v < 4; v++) {
      const x = v * 256;
      sctx.fillStyle = shopBg[v]; sctx.fillRect(x, 0, 256, 256);
      sctx.fillStyle = 'rgba(255,190,90,.2)'; sctx.fillRect(x, 0, 256, 52);
      for (let shelf = 0; shelf < 3; shelf++) {
        const y = 78 + shelf * 58;
        sctx.fillStyle = '#17120e'; sctx.fillRect(x + 18, y + 34, 220, 8);
        for (let item = 0; item < 11; item++) {
          sctx.fillStyle = goods[(item + shelf + v) % goods.length];
          const iw = 10 + ((item * 7 + v * 3) % 9), ih = 22 + ((item * 5 + shelf) % 13);
          sctx.fillRect(x + 24 + item * 20, y + 34 - ih, iw, ih);
        }
      }
      sctx.fillStyle = 'rgba(255,255,255,.86)'; sctx.fillRect(x + 196, 24, 42, 58);
      sctx.fillStyle = goods[v]; sctx.fillRect(x + 202, 32, 30, 26);
      sctx.fillStyle = '#111827'; sctx.font = '900 17px Tahoma, Arial'; sctx.textAlign = 'center';
      sctx.fillText('عرض', x + 217, 74);
      sctx.fillStyle = 'rgba(190,225,235,.2)';
      sctx.beginPath(); sctx.moveTo(x + 30, 256); sctx.lineTo(x + 118, 0); sctx.lineTo(x + 158, 0); sctx.lineTo(x + 70, 256); sctx.closePath(); sctx.fill();
      sctx.strokeStyle = 'rgba(20,20,20,.9)'; sctx.lineWidth = 10; sctx.strokeRect(x + 5, 5, 246, 246);
      sctx.fillStyle = 'rgba(20,20,20,.9)'; sctx.fillRect(x + 124, 0, 8, 256);
    }
    const shopTex = new THREE.CanvasTexture(shopCanvas);
    shopTex.colorSpace = THREE.SRGBColorSpace; shopTex.anisotropy = 8;
    const shopMat = new THREE.MeshStandardMaterial({ map: shopTex, roughness: 0.38, emissive: 0x442200, emissiveMap: shopTex, emissiveIntensity: 0.32 });
    shopMat.name = 'shopfronts'; M.set('shopfronts', shopMat);
    // Balcony railing as alpha-tested planes: same bars, ~50x fewer triangles than box rails
    const railCanvas = document.createElement('canvas'); railCanvas.width = 256; railCanvas.height = 96;
    const rctx = railCanvas.getContext('2d')!;
    rctx.clearRect(0, 0, 256, 96); rctx.fillStyle = '#20262b';
    for (const y of [4, 42, 80]) rctx.fillRect(0, y, 256, 7);
    for (let x = 4; x < 256; x += 28) rctx.fillRect(x, 0, 6, 96);
    const railTex = new THREE.CanvasTexture(railCanvas); railTex.colorSpace = THREE.SRGBColorSpace; railTex.anisotropy = 4;
    const railMat = new THREE.MeshStandardMaterial({ map: railTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.45 });
    railMat.name = 'railing'; M.set('railing', railMat);
    for (const [name, color] of [['lightRed', 0xff2a1a], ['lightYellow', 0xffb020], ['lightGreen', 0x22dd66], ['lampHead', 0xffe6a3]] as const) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: color, emissiveIntensity: 0.15, roughness: 0.4 });
      this.lightMats[name] = mat; M.set(name, mat);
    }
  }

  private addNode(x: number, z: number) {
    const id = this.nodes.length; this.nodes.push({ id, x, z }); this.adjacency.set(id, []); return id;
  }
  private addEdge(a: number, b: number, width = 13, kind = 'street') {
    if (a === b) return;
    if (this.edges.some(e => (e.a === a && e.b === b) || (e.a === b && e.b === a))) return;
    this.edges.push({ a, b, width, kind });
    this.adjacency.get(a)!.push(b); this.adjacency.get(b)!.push(a);
  }
  private makeRoadGraph() {
    // Corniche + bridge + west bank
    const corniche: number[] = [];
    for (let z = -195; z <= 195; z += 39) corniche.push(this.addNode(-125, z));
    for (let i = 0; i < corniche.length - 1; i++) this.addEdge(corniche[i], corniche[i + 1], 17, 'corniche');
    const west: number[] = [];
    for (let z = -156; z <= 156; z += 39) west.push(this.addNode(-228 + Math.sin(z * 0.02) * 7, z));
    for (let i = 0; i < west.length - 1; i++) this.addEdge(west[i], west[i + 1], 14, 'west');
    const bridgeWest = this.addNode(-228, -39), bridgeMid1 = this.addNode(-190, -39), bridgeMid2 = this.addNode(-158, -39), bridgeEast = this.addNode(-125, -39);
    this.addEdge(bridgeWest, bridgeMid1, 16, 'bridge'); this.addEdge(bridgeMid1, bridgeMid2, 16, 'bridge'); this.addEdge(bridgeMid2, bridgeEast, 16, 'bridge');
    // connect bridge nodes to nearest corniche/west nodes
    const nearest = (x: number, z: number, list: number[]) => list.reduce((best, id) => {
      const n = this.nodes[id]; return Math.hypot(n.x - x, n.z - z) < Math.hypot(this.nodes[best].x - x, this.nodes[best].z - z) ? id : best;
    }, list[0]);
    this.addEdge(bridgeWest, nearest(-228, -39, west), 14, 'west');
    this.addEdge(bridgeEast, nearest(-125, -39, corniche), 17, 'corniche');
    // Downtown irregular grid
    const xs = [-82, -38, 8, 54, 102, 150, 198];
    const zs = [-168, -112, -58, -4, 52, 108, 164];
    const grid: number[][] = [];
    xs.forEach((x, ix) => {
      grid[ix] = [];
      zs.forEach((z, iz) => {
        const jx = Math.sin(ix * 2.1 + iz * 1.3) * 5;
        const jz = Math.cos(ix * 1.4 + iz * 2.2) * 4;
        grid[ix][iz] = this.addNode(x + jx, z + jz);
      });
    });
    for (let ix = 0; ix < xs.length; ix++) for (let iz = 0; iz < zs.length; iz++) {
      if (iz < zs.length - 1) this.addEdge(grid[ix][iz], grid[ix][iz + 1], ix === 3 ? 18 : 13, ix === 3 ? 'avenue' : 'street');
      if (ix < xs.length - 1 && !(ix === 5 && iz === 2)) this.addEdge(grid[ix][iz], grid[ix + 1][iz], iz === 3 ? 18 : 13, iz === 3 ? 'avenue' : 'street');
    }
    // Diagonal avenue + corniche links
    const diagA = grid[0][6], diagB = grid[6][0];
    this.addEdge(diagA, grid[2][4], 16, 'avenue'); this.addEdge(grid[2][4], grid[4][2], 16, 'avenue'); this.addEdge(grid[4][2], diagB, 16, 'avenue');
    zs.forEach((z, iz) => this.addEdge(nearest(-125, z, corniche), grid[0][iz], 15, 'street'));
    this.addEdge(bridgeEast, grid[0][2], 16, 'bridge');
    // Old quarter narrow lanes east
    const old: number[] = [];
    for (let z = -140; z <= 150; z += 36) old.push(this.addNode(238 + Math.sin(z * 0.05) * 6, z));
    for (let i = 0; i < old.length - 1; i++) this.addEdge(old[i], old[i + 1], 9, 'old');
    zs.forEach((z, iz) => this.addEdge(grid[6][iz], nearest(238, z, old), 10, 'old'));
    // West side streets
    for (const z of [-117, -39, 39, 117]) {
      const a = nearest(-228, z, west); const b = this.addNode(-262, z + 6); this.addEdge(a, b, 11, 'west');
    }
    this.pois = [
      { name: 'كورنيش النيل', x: -119, z: 28, icon: '🌴', kind: 'poi' },
      { name: 'قهوة المحروسة', x: -76, z: 58, icon: '☕', kind: 'ahwa' },
      { name: 'سوق البلد', x: 58, z: 58, icon: '🧺', kind: 'market' },
      { name: 'محطة المترو', x: 14, z: -12, icon: '🚇', kind: 'metro' },
      { name: 'المستشفى العام', x: 104, z: -66, icon: '🏥', kind: 'hospital' },
      { name: 'الجامع الكبير', x: -34, z: -116, icon: '🕌', kind: 'mosque' },
      { name: 'بنزينة النيل', x: -76, z: -66, icon: '⛽', kind: 'fuel' },
      { name: 'موقف الميكروباص', x: 154, z: 112, icon: '🚐', kind: 'stop' },
      { name: 'الحي القديم', x: 232, z: 10, icon: '🏺', kind: 'old' },
      { name: 'الضفة التانية', x: -220, z: -30, icon: '🌉', kind: 'west' },
      { name: 'مدرسة النور', x: 100, z: 112, icon: '🏫', kind: 'school' },
      { name: 'كشري النيل', x: 6, z: 58, icon: '🍛', kind: 'food' },
    ];
  }

  groundHeight(x: number, z: number) {
    if (Math.abs(z + 39) < 10 && x > -235 && x < -68) {
      const t = clamp((x + 235) / 167, 0, 1);
      return Math.sin(t * Math.PI) * 5.2;
    }
    return 0;
  }
  nearestNode(x: number, z: number) {
    let best = 0, bd = Infinity;
    for (const n of this.nodes) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n.id; } }
    return best;
  }
  route(fromX: number, fromZ: number, toX: number, toZ: number): THREE.Vector3[] {
    const start = this.nearestNode(fromX, fromZ), goal = this.nearestNode(toX, toZ);
    const dist = new Map<number, number>([[start, 0]]); const prev = new Map<number, number>();
    const open = new Set([start]);
    while (open.size) {
      let cur = -1, best = Infinity;
      for (const id of open) { const d = dist.get(id) ?? Infinity; if (d < best) { best = d; cur = id; } }
      if (cur === goal) break; open.delete(cur);
      for (const nb of this.adjacency.get(cur) || []) {
        const a = this.nodes[cur], b = this.nodes[nb];
        const nd = best + Math.hypot(a.x - b.x, a.z - b.z);
        if (nd < (dist.get(nb) ?? Infinity)) { dist.set(nb, nd); prev.set(nb, cur); open.add(nb); }
      }
    }
    const ids = [goal]; let cur = goal;
    while (cur !== start && prev.has(cur)) { cur = prev.get(cur)!; ids.unshift(cur); }
    const pts = [new THREE.Vector3(fromX, 0.4, fromZ), ...ids.map(id => new THREE.Vector3(this.nodes[id].x, 0.4, this.nodes[id].z)), new THREE.Vector3(toX, 0.4, toZ)];
    return pts;
  }

  private chunkKey(mat: string, x: number, z: number) {
    return `${mat}|${Math.floor((x + 300) / 200)}|${Math.floor((z + 260) / 200)}`;
  }
  private pushGeo(mat: string, geo: THREE.BufferGeometry, x = 0, z = 0) {
    const key = this.chunkKey(mat, x, z);
    if (!this.geoChunks.has(key)) this.geoChunks.set(key, []);
    this.geoChunks.get(key)!.push(geo);
  }
  private scaleUV(geo: THREE.BufferGeometry, sx: number, sy: number) {
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
    return geo;
  }
  private box(mat: string, w: number, h: number, d: number, x: number, y: number, z: number, rot = 0, uv = 0.22) {
    const geo = new THREE.BoxGeometry(w, h, d);
    this.scaleUV(geo, Math.max(w, d) * uv, h * uv);
    geo.rotateY(rot); geo.translate(x, y, z); this.pushGeo(mat, geo, x, z);
  }
  private plane(mat: string, w: number, h: number, x: number, y: number, z: number, rotY = 0, rotX = 0, uvCell?: number) {
    const geo = new THREE.PlaneGeometry(w, h);
    if (uvCell !== undefined) {
      const col = uvCell % 4, row = Math.floor(uvCell / 4);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (col + uv.getX(i)) / 4, 1 - (row + (1 - uv.getY(i))) * (170 / 1024));
      }
    }
    if (rotX) geo.rotateX(rotX);
    geo.rotateY(rotY); geo.translate(x, y, z); this.pushGeo(mat, geo, x, z);
  }
  private planeAtlas(mat: string, w: number, h: number, x: number, y: number, z: number, rotY: number, cell: number, cols: number, rows: number) {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = cell % cols, row = Math.floor(cell / cols);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (col + uv.getX(i)) / cols, 1 - (row + (1 - uv.getY(i))) / rows);
    }
    geo.rotateY(rotY); geo.translate(x, y, z); this.pushGeo(mat, geo, x, z);
  }
  private cyl(mat: string, rTop: number, rBottom: number, h: number, x: number, y: number, z: number, seg = 10, rotZ = 0, rotX = 0) {
    const geo = new THREE.CylinderGeometry(rTop, rBottom, h, seg);
    if (rotX) geo.rotateX(rotX); if (rotZ) geo.rotateZ(rotZ);
    geo.translate(x, y, z); this.pushGeo(mat, geo, x, z);
  }
  private sphere(mat: string, r: number, x: number, y: number, z: number, sy = 1) {
    const geo = new THREE.SphereGeometry(r, 12, 9); geo.scale(1, sy, 1); geo.translate(x, y, z); this.pushGeo(mat, geo, x, z);
  }
  private beam(mat: string, a: THREE.Vector3, b: THREE.Vector3, r: number) {
    const dir = b.clone().sub(a); const len = dir.length();
    const geo = new THREE.CylinderGeometry(r, r, len, 8);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    geo.applyQuaternion(quat);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    geo.translate(mid.x, mid.y, mid.z);
    this.pushGeo(mat, geo, mid.x, mid.z);
  }
  private flushGeometry() {
    for (const [key, geos] of this.geoChunks) {
      const matName = key.split('|')[0];
      const merged = BufferGeometryUtils.mergeGeometries(geos, false);
      geos.forEach(g => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, this.materials.get(matName));
      mesh.castShadow = ['plaster1','plaster2','plaster3','plaster4','brick','brickPatch','block','stone','concrete','roofDark','roofRed','trunk','leaf','leafDark','tealPaint','mosqueGreen'].includes(matName);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.geoChunks.clear();
  }

  private ribbon(mat: string, a: RoadNode, b: RoadNode, width: number, y: number, uvScale = 0.16) {
    const dx = b.x - a.x, dz = b.z - a.z; const len = Math.hypot(dx, dz) || 1;
    const px = -dz / len * width / 2, pz = dx / len * width / 2;
    const segs = Math.max(1, Math.ceil(len / 14));
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, x = a.x + dx * t, z = a.z + dz * t;
      const h = this.groundHeight(x, z) + y;
      pos.push(x - px, h, z - pz, x + px, h, z + pz);
      uv.push(0, t * len * uvScale, width * uvScale, t * len * uvScale);
      if (i < segs) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    this.pushGeo(mat, geo, (a.x + b.x) / 2, (a.z + b.z) / 2);
  }

  private makeGroundAndNile() {
    const ground = (mat: string, w: number, d: number, x: number, z: number, y = -0.05) => {
      const geo = new THREE.PlaneGeometry(w, d); this.scaleUV(geo, w * 0.08, d * 0.08);
      geo.rotateX(-Math.PI / 2); geo.translate(x, y, z); this.pushGeo(mat, geo, x, z);
    };
    ground('dirt', 400, 520, 72, 0, -0.08);
    ground('dirt', 86, 520, -250, 0, -0.08);
    ground('sidewalk', 390, 400, 72, 0, -0.045);
    ground('sidewalk', 74, 400, -232, 0, -0.045);
    ground('grass', 38, 470, -223, 0, -0.03);
    ground('sand', 58, 470, -268, 0, -0.02);
    ground('grass', 11, 470, -139, 0, -0.02);
    // Nile
    const waterGeo = new THREE.PlaneGeometry(64, 540, 24, 80);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x0f6f86, roughness: 0.34, metalness: 0.0, envMapIntensity: 0.35, transparent: true, opacity: 0.94,
      normalMap: this.texture('asphalt_02_nor', 1, false), normalScale: new THREE.Vector2(0.18, 0.18),
    });
    this.waterMat.normalMap!.repeat.set(8, 60);
    const water = new THREE.Mesh(waterGeo, this.waterMat);
    water.position.set(-176, -0.55, 0); water.receiveShadow = true; this.group.add(water);
    // embankments + corniche railing
    this.box('stone', 2.2, 1.25, 500, -144.6, 0.18, 0); this.box('stone', 2.2, 1.25, 500, -207.4, 0.18, 0);
    for (let z = -235; z <= 235; z += 4) {
      if (Math.abs(z + 39) < 12) continue;
      this.cyl('railGreen', 0.045, 0.045, 1.05, -142.9, 0.85, z, 6);
    }
    this.box('railGreen', 0.08, 0.08, 470, -142.9, 1.38, 0);
    this.box('railGreen', 0.06, 0.06, 470, -142.9, 0.95, 0);
    // feluccas
    for (let i = 0; i < 7; i++) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.25, 7, 8), new THREE.MeshStandardMaterial({ color: pick([0xf4f1e8, 0x175cd3, 0xa61c14]), roughness: 0.7 }));
      hull.rotation.z = Math.PI / 2; hull.scale.set(1, 1, 0.55); hull.position.y = 0.25; boat.add(hull);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 6), new THREE.MeshStandardMaterial({ color: 0x6b4a2f }));
      mast.position.y = 3; boat.add(mast);
      const sailGeo = new THREE.BufferGeometry();
      sailGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.6, 0, 0, 5.7, 0, 3.4, 1.0, 0], 3));
      sailGeo.setIndex([0, 1, 2]); sailGeo.computeVertexNormals();
      const sail = new THREE.Mesh(sailGeo, new THREE.MeshStandardMaterial({ color: 0xfff7e0, side: THREE.DoubleSide, roughness: 0.9 }));
      boat.add(sail);
      boat.position.set(-176 + (rand() - 0.5) * 38, 0, -210 + i * 62 + rand() * 24);
      boat.rotation.y = rand() * Math.PI;
      boat.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      this.boats.push(boat); this.group.add(boat);
    }
  }

  private makeRoads() {
    for (const e of this.edges) {
      const a = this.nodes[e.a], b = this.nodes[e.b];
      if (e.kind !== 'bridge') this.ribbon('sidewalk', a, b, e.width + 5.5, 0.035, 0.22);
      this.ribbon('asphalt', a, b, e.width, e.kind === 'bridge' ? 0.18 : 0.075, 0.14);
      // centre dashes + edge lines
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), ang = Math.atan2(dx, dz);
      const dashes = Math.floor(len / 6);
      for (let i = 1; i < dashes; i++) {
        const t = i / dashes, x = a.x + dx * t, z = a.z + dz * t;
        const y = this.groundHeight(x, z) + (e.kind === 'bridge' ? 0.24 : 0.11);
        this.box(e.kind === 'avenue' || e.kind === 'corniche' ? 'lineYellow' : 'lineWhite', 0.18, 0.025, 2.4, x, y, z, ang);
      }
      // black/white curb blocks on main roads
      if (['avenue', 'corniche'].includes(e.kind)) {
        const px = -dz / len, pz = dx / len;
        for (let d = 2; d < len - 2; d += 4) {
          const t = d / len, x = a.x + dx * t, z = a.z + dz * t;
          for (const s of [-1, 1]) {
            this.box((Math.floor(d / 4) % 2 === 0) ? 'curbBlack' : 'curbWhite', 0.45, 0.22, 3.8,
              x + px * s * (e.width / 2 + 0.25), 0.16, z + pz * s * (e.width / 2 + 0.25), ang);
          }
        }
      }
    }
    // crosswalks + traffic lights at busy nodes
    for (const n of this.nodes) {
      const deg = this.adjacency.get(n.id)?.length || 0;
      if (deg < 3 || n.x < -140) continue;
      for (let i = -2; i <= 2; i++) this.box('lineWhite', 0.65, 0.025, 4.6, n.x + i * 1.5, 0.115, n.z + 8.5);
      if (deg >= 4 && Math.abs(n.x) % 46 < 24) {
        this.trafficLights.push({ x: n.x + 8, z: n.z + 8, axis: 'z', phase: rand() * 12 });
        this.cyl('blackMetal', 0.09, 0.11, 5.4, n.x + 8, 2.7, n.z + 8, 8);
        this.box('blackMetal', 0.55, 1.45, 0.42, n.x + 8, 5.15, n.z + 8);
        this.sphere('lightRed', 0.16, n.x + 8, 5.62, n.z + 7.76);
        this.sphere('lightYellow', 0.16, n.x + 8, 5.15, n.z + 7.76);
        this.sphere('lightGreen', 0.16, n.x + 8, 4.68, n.z + 7.76);
      }
    }
    // speed bumps on side streets
    for (const [x, z, rot] of [[-38, 24, 0], [54, -84, 0], [102, 78, 0], [8, 132, Math.PI / 2], [150, -30, 0], [-82, -86, 0]] as const) {
      for (let i = -3; i <= 3; i++) this.box(i % 2 ? 'yellowPaint' : 'curbBlack', 1.55, 0.16, 0.85, x + Math.cos(rot) * i * 1.6, 0.16, z - Math.sin(rot) * i * 1.6, rot);
    }
  }

  private makeBridge() {
    for (let x = -232; x <= -70; x += 8) {
      const y = this.groundHeight(x, -39);
      this.box('concrete', 8.4, 0.7, 18, x, y - 0.18, -39);
      for (const s of [-1, 1]) {
        this.box('railGreen', 8.4, 0.12, 0.12, x, y + 1.25, -39 + s * 8.6);
        this.box('railGreen', 8.4, 0.08, 0.08, x, y + 0.75, -39 + s * 8.6);
        this.cyl('railGreen', 0.05, 0.05, 1.25, x - 4, y + 0.62, -39 + s * 8.6, 6);
      }
      if (x % 24 === 0) this.cyl('lampHead', 0.22, 0.22, 0.18, x, y + 5.6, -39, 10);
      if (x % 24 === 0) this.cyl('blackMetal', 0.07, 0.09, 5.6, x, y + 2.8, -39, 8);
    }
    for (const x of [-205, -162, -120]) {
      this.box('stone', 5, 7, 15, x, 1.2, -39);
      this.colliders.push({ x, z: -39, hw: 2.5, hd: 7.5, rot: 0 });
    }
    // arch ribs
    for (const s of [-1, 1]) {
      let prev: THREE.Vector3 | null = null;
      for (let i = 0; i <= 22; i++) {
        const t = i / 22, x = -215 + t * 106, y = Math.sin(t * Math.PI) * 12 + 1.2;
        const point = new THREE.Vector3(x, y, -39 + s * 8.8);
        if (prev) this.beam('tealPaint', prev, point, 0.24);
        if (i % 2 === 0) this.beam('tealPaint', point, new THREE.Vector3(x, this.groundHeight(x, -39) + 0.4, -39 + s * 8.8), 0.07);
        prev = point;
      }
    }
  }

  private local(x: number, z: number, rot: number, lx: number, lz: number) {
    const c = Math.cos(rot), s = Math.sin(rot);
    return { x: x + lx * c + lz * s, z: z - lx * s + lz * c };
  }
  private building(x: number, z: number, w: number, d: number, floors: number, rot: number, style: string, shop: boolean) {
    const h = floors * 3.05 + 0.7;
    const facade = pick(['plaster1', 'plaster2', 'plaster3', 'plaster4', 'brick', 'brickPatch', 'block', 'stone']);
    this.box(facade, w, h, d, x, h / 2, z, rot, 0.3);
    this.box(pick(['roofDark', 'concrete', 'roofRed']), w + 0.35, 0.35, d + 0.35, x, h + 0.17, z, rot);
    // parapet
    for (const [lx, lz, bw, bd] of [[0, d / 2, w, 0.28], [0, -d / 2, w, 0.28], [w / 2, 0, 0.28, d], [-w / 2, 0, 0.28, d]] as const) {
      const p = this.local(x, z, rot, lx, lz); this.box('concrete', bw, 0.75, bd, p.x, h + 0.55, p.z, rot);
    }
    // roof clutter: tanks, dishes, pergola
    if (rand() < 0.8) { const p = this.local(x, z, rot, (rand() - 0.5) * w * 0.55, (rand() - 0.5) * d * 0.5); this.cyl(pick(['blackMetal', 'bluePaint', 'whitePaint']), 0.75, 0.75, 1.25, p.x, h + 0.95, p.z, 12); }
    if (rand() < 0.65) { const p = this.local(x, z, rot, (rand() - 0.5) * w * 0.7, (rand() - 0.5) * d * 0.7); this.cyl('steel', 0.05, 0.05, 1.1, p.x, h + 0.8, p.z, 6); this.cyl('whitePaint', 0.55, 0.12, 0.22, p.x, h + 1.45, p.z, 12, 0.5); }
    if (rand() < 0.35) { const p = this.local(x, z, rot, 0, 0); this.box('corrugated', w * 0.45, 0.12, d * 0.4, p.x, h + 1.5, p.z, rot + 0.12); }
    const faces = [
      { nx: 0, nz: 1, width: w, rotY: rot }, { nx: 0, nz: -1, width: w, rotY: rot + Math.PI },
      { nx: 1, nz: 0, width: d, rotY: rot + Math.PI / 2 }, { nx: -1, nz: 0, width: d, rotY: rot - Math.PI / 2 },
    ];
    faces.forEach((face, fi) => {
      const bays = Math.max(1, Math.floor(face.width / 2.5));
      for (let floor = 0; floor < floors; floor++) {
        if (fi >= 2 && floor % 2 === 1 && rand() < 0.55) continue;
        const y = 1.75 + floor * 3.05;
        for (let bay = 0; bay < bays; bay++) {
          const along = -face.width / 2 + (bay + 0.5) * (face.width / bays);
          const lx = face.nx !== 0 ? face.nx * (w / 2 + 0.06) : along;
          const lz = face.nz !== 0 ? face.nz * (d / 2 + 0.06) : along;
          const p = this.local(x, z, rot, lx, lz);
          if (floor === 0 && shop && fi === 0) continue;
          if (floor === 0 && bay === Math.floor(bays / 2) && fi === 0) {
            this.plane('brownPaint', 1.25, 2.35, p.x, 1.2, p.z, face.rotY);
            continue;
          }
          this.planeAtlas('windows', 1.42, 1.82, p.x, y, p.z, face.rotY, Math.floor(rand() * 4), 4, 1);
          if (fi === 0 && floor > 0 && rand() < 0.34) {
            const bx = lx + face.nx * 0.62, bz = lz + face.nz * 0.62;
            const bp = this.local(x, z, rot, bx, bz);
            this.box('concrete', face.nx !== 0 ? 1.25 : 2.0, 0.16, face.nz !== 0 ? 1.25 : 2.0, bp.x, y - 0.95, bp.z, rot);
            const rx = lx + face.nx * 1.18, rz = lz + face.nz * 1.18;
            const rp = this.local(x, z, rot, rx, rz);
            this.plane('railing', 2.0, 0.78, rp.x, y - 0.52, rp.z, face.rotY);
            if (rand() < 0.3) this.box(pick(['redPaint', 'bluePaint', 'yellowPaint', 'greenPaint']), 0.75, 0.55, 0.08, rp.x, y - 0.35, rp.z, rot);
          }
          if (fi < 2 && rand() < 0.16) {
            const ax = lx + face.nx * 0.32, az = lz + face.nz * 0.32;
            const ap = this.local(x, z, rot, ax, az);
            this.box('steel', face.nx !== 0 ? 0.55 : 0.9, 0.62, face.nz !== 0 ? 0.55 : 0.9, ap.x, y - 1.18, ap.z, rot);
          }
        }
      }
    });
    if (shop) {
      const signIdx = Math.floor(rand() * SHOP_NAMES.length);
      const sp = this.local(x, z, rot, 0, d / 2 + 0.14);
      this.plane('signs', Math.min(w * 0.92, 11), 1.15, sp.x, 3.55, sp.z, rot, 0, signIdx);
      const gp = this.local(x, z, rot, 0, d / 2 + 0.08);
      this.planeAtlas('shopfronts', w * 0.82, 2.45, gp.x, 1.35, gp.z, rot, Math.floor(rand() * 4), 4, 1);
      const ap = this.local(x, z, rot, 0, d / 2 + 0.95);
      this.box(pick(['redPaint', 'tealPaint', 'yellowPaint', 'greenPaint', 'orangePaint']), w * 0.88, 0.12, 1.9, ap.x, 2.95, ap.z, rot);
      for (let i = 0; i < Math.floor(w / 3); i++) {
        const cp = this.local(x, z, rot, -w / 2 + 1.4 + i * 2.7, d / 2 + 1.35);
        this.box(pick(['wood', 'wood', 'brownPaint', 'cream']), 0.85, 0.62, 0.85, cp.x, 0.36, cp.z, rot + rand() * 0.4);
        if (rand() < 0.6) this.cyl(pick(['bluePaint', 'redPaint', 'steel']), 0.32, 0.32, 0.9, cp.x + 0.65, 0.48, cp.z, 10);
      }
    }
    this.colliders.push({ x, z, hw: w / 2, hd: d / 2, rot });
  }

  private makeBuildings() {
    const xs = [-82, -38, 8, 54, 102, 150, 198];
    const zs = [-168, -112, -58, -4, 52, 108, 164];
    for (let ix = 0; ix < xs.length - 1; ix++) for (let iz = 0; iz < zs.length - 1; iz++) {
      if ((ix === 2 && iz === 2) || (ix === 4 && iz === 1) || (ix === 1 && iz === 4)) continue; // landmarks/plazas
      const x1 = xs[ix] + 11, x2 = xs[ix + 1] - 11, z1 = zs[iz] + 11, z2 = zs[iz + 1] - 11;
      const bw = x2 - x1, bd = z2 - z1;
      // perimeter buildings facing streets
      const cols = Math.max(1, Math.floor(bw / 15));
      for (let c = 0; c < cols; c++) {
        const x = x1 + (c + 0.5) * (bw / cols);
        const w = bw / cols - 1.6;
        this.building(x, z1 + 6.5, w, 13, 3 + Math.floor(rand() * 6), Math.PI, 'downtown', rand() < 0.72);
        this.building(x, z2 - 6.5, w, 13, 3 + Math.floor(rand() * 7), 0, 'downtown', rand() < 0.72);
      }
      const rows = Math.max(1, Math.floor((bd - 26) / 15));
      for (let r = 0; r < rows; r++) {
        const z = z1 + 13 + (r + 0.5) * ((bd - 26) / rows);
        this.building(x1 + 6.5, z, 13, Math.max(10, (bd - 26) / rows - 1.6), 3 + Math.floor(rand() * 6), -Math.PI / 2, 'downtown', rand() < 0.45);
        this.building(x2 - 6.5, z, 13, Math.max(10, (bd - 26) / rows - 1.6), 3 + Math.floor(rand() * 6), Math.PI / 2, 'downtown', rand() < 0.45);
      }
      // courtyard trees / parking
      if (rand() < 0.7) this.tree((x1 + x2) / 2 + (rand() - 0.5) * 8, (z1 + z2) / 2 + (rand() - 0.5) * 8, 0.9 + rand() * 0.5);
    }
    // Corniche towers facing Nile
    for (let z = -180; z <= 185; z += 27) {
      if (Math.abs(z + 39) < 24) continue;
      this.building(-98, z + rand() * 5, 17, 15, 7 + Math.floor(rand() * 7), -Math.PI / 2, 'corniche', rand() < 0.55);
    }
    // West bank
    for (let z = -150; z <= 150; z += 25) {
      if (Math.abs(z + 39) < 20) continue;
      this.building(-252, z, 16, 14, 3 + Math.floor(rand() * 5), Math.PI / 2, 'west', rand() < 0.5);
      if (rand() < 0.75) this.building(-205, z + 9, 14, 12, 3 + Math.floor(rand() * 4), -Math.PI / 2, 'west', rand() < 0.45);
    }
    // Old quarter dense lower buildings
    for (let z = -150; z <= 155; z += 17) {
      this.building(222, z + rand() * 4, 13, 12, 2 + Math.floor(rand() * 4), -Math.PI / 2, 'old', rand() < 0.8);
      if (rand() < 0.8) this.building(256, z + 7, 13, 12, 2 + Math.floor(rand() * 4), Math.PI / 2, 'old', rand() < 0.7);
    }
  }

  private tree(x: number, z: number, s = 1) {
    this.cyl('trunk', 0.16 * s, 0.24 * s, 2.6 * s, x, 1.3 * s, z, 8);
    this.sphere(pick(['leaf', 'leafDark']), 1.75 * s, x, 3.6 * s, z, 0.82);
    this.sphere(pick(['leaf', 'leafDark']), 1.25 * s, x + 0.9 * s, 3.0 * s, z + 0.35 * s, 0.8);
    this.sphere('leaf', 1.1 * s, x - 0.85 * s, 3.15 * s, z - 0.3 * s, 0.8);
    this.colliders.push({ x, z, hw: 0.35, hd: 0.35, rot: 0 });
  }

  private makeLandmarks() {
    // Mosque
    const mx = -30, mz = -132;
    this.box('stone', 24, 7, 20, mx, 3.5, mz); this.box('cream', 26, 0.7, 22, mx, 7.3, mz);
    this.sphere('mosqueGreen', 6.4, mx, 8.2, mz, 0.78);
    this.cyl('gold', 0.08, 0.08, 2.2, mx, 14.2, mz, 8);
    this.cyl('stone', 1.15, 1.45, 27, mx + 14, 13.5, mz - 7, 14);
    this.cyl('cream', 1.85, 1.85, 0.55, mx + 14, 20, mz - 7, 14);
    this.cyl('mosqueGreen', 0.15, 1.65, 5.2, mx + 14, 29.6, mz - 7, 14);
    for (let i = -3; i <= 3; i++) this.plane('glassWarm', 1.5, 3.2, mx + i * 3, 3.4, mz + 10.06, 0);
    this.colliders.push({ x: mx, z: mz, hw: 12, hd: 10, rot: 0 }, { x: mx + 14, z: mz - 7, hw: 1.5, hd: 1.5, rot: 0 });
    // Hospital
    this.building(112, -84, 28, 17, 6, 0, 'hospital', false);
    const hp = { x: 112, z: -75.2 };
    this.box('whitePaint', 10, 2.2, 0.25, hp.x, 16.5, hp.z);
    this.box('redPaint', 0.65, 1.7, 0.3, hp.x - 3.8, 16.5, hp.z + 0.05);
    this.box('redPaint', 1.7, 0.65, 0.3, hp.x - 3.8, 16.5, hp.z + 0.05);
    // Gas station
    const gx = -66, gz = -82;
    this.box('concrete', 26, 0.22, 20, gx, 0.16, gz);
    for (const [dx, dz] of [[-10, -7], [10, -7], [-10, 7], [10, 7]] as const) this.cyl('steel', 0.28, 0.28, 5.4, gx + dx, 2.7, gz + dz, 10);
    this.box('tealPaint', 25, 0.65, 19, gx, 5.7, gz); this.box('yellowPaint', 25.4, 0.35, 19.4, gx, 5.25, gz);
    for (let i = -1; i <= 1; i++) { this.box('redPaint', 1.1, 1.65, 0.75, gx + i * 6, 0.95, gz); this.plane('glassLight', 0.7, 0.55, gx + i * 6, 1.35, gz + 0.4, 0); }
    this.building(gx, gz - 16, 18, 10, 1, 0, 'fuelshop', true);
    // Market stalls
    for (let i = 0; i < 18; i++) {
      const x = 38 + (i % 6) * 8.5, z = 66 + Math.floor(i / 6) * 9;
      this.box('wood', 5.8, 1.05, 3.4, x, 0.62, z);
      for (const [dx, dz] of [[-2.7, -1.5], [2.7, -1.5], [-2.7, 1.5], [2.7, 1.5]] as const) this.cyl('wood', 0.07, 0.07, 3.1, x + dx, 1.55, z + dz, 6);
      this.box(pick(['redPaint', 'tealPaint', 'yellowPaint', 'greenPaint', 'orangePaint', 'purplePaint']), 6.6, 0.14, 4.4, x, 3.25, z, (rand() - 0.5) * 0.12);
      for (let c = 0; c < 7; c++) this.box(pick(['orangePaint', 'greenPaint', 'redPaint', 'yellowPaint', 'wood']), 0.78, 0.5, 0.78, x - 2.3 + c * 0.78, 1.38, z + (rand() - 0.5) * 2.2, rand() * 0.4);
      this.colliders.push({ x, z, hw: 3, hd: 1.8, rot: 0 });
    }
    // Ahwa outdoor chairs/tables
    for (let i = 0; i < 10; i++) {
      const x = -76 + (i % 5) * 4.2, z = 68 + Math.floor(i / 5) * 5;
      this.cyl('steel', 0.75, 0.75, 0.08, x, 0.78, z, 14); this.cyl('blackMetal', 0.06, 0.06, 0.78, x, 0.39, z, 6);
      for (let c = 0; c < 3; c++) { const a = c / 3 * Math.PI * 2; this.box('brownPaint', 0.55, 0.75, 0.55, x + Math.cos(a) * 1.15, 0.42, z + Math.sin(a) * 1.15, a); }
    }
    // Elevated metro along x=54
    for (let z = -190; z <= 190; z += 24) { this.cyl('concrete', 0.85, 1.05, 7.2, 54, 3.6, z, 12); this.box('concrete', 5.8, 0.8, 2.2, 54, 7.35, z); }
    this.box('concrete', 6.4, 0.65, 400, 54, 7.9, 0);
    this.box('steel', 0.18, 0.18, 400, 52.7, 8.35, 0); this.box('steel', 0.18, 0.18, 400, 55.3, 8.35, 0);
    this.train = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const car = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.1, 17), new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.35, metalness: 0.45 }));
      body.position.y = 1.85; body.castShadow = true; car.add(body);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.16, 0.55, 17.05), new THREE.MeshStandardMaterial({ color: 0xc1272d, roughness: 0.5 }));
      stripe.position.y = 1.25; car.add(stripe);
      const windows = new THREE.Mesh(new THREE.BoxGeometry(3.16, 0.95, 15.8), new THREE.MeshStandardMaterial({ color: 0x16394d, roughness: 0.18, metalness: 0.3 }));
      windows.position.y = 2.45; car.add(windows);
      car.position.z = i * 18; this.train.add(car);
    }
    this.train.position.set(54, 8.25, -170); this.group.add(this.train);
    // Cairo-like tower silhouette on west bank (original observation tower)
    const tx = -246, tz = 82;
    this.cyl('concrete', 2.2, 4.2, 46, tx, 23, tz, 16);
    this.cyl('stone', 6.2, 4.6, 5, tx, 48, tz, 18);
    this.cyl('glass', 5.4, 5.4, 2.2, tx, 51.5, tz, 18);
    this.cyl('concrete', 0.25, 3.8, 5, tx, 55, tz, 18);
    this.colliders.push({ x: tx, z: tz, hw: 4.5, hd: 4.5, rot: 0 });
  }

  private makeStreetFurniture() {
    // lamps along roads
    for (const e of this.edges) {
      const a = this.nodes[e.a], b = this.nodes[e.b];
      const len = Math.hypot(b.x - a.x, b.z - a.z); if (len < 28) continue;
      const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len, px = -dz, pz = dx;
      for (let d = 14; d < len - 6; d += 30) {
        const side = Math.floor(d / 30) % 2 ? 1 : -1;
        const x = a.x + dx * d + px * side * (e.width / 2 + 1.7);
        const z = a.z + dz * d + pz * side * (e.width / 2 + 1.7);
        const y = this.groundHeight(x, z);
        this.cyl('blackMetal', 0.07, 0.1, 6.2, x, y + 3.1, z, 7);
        this.box('blackMetal', 1.7, 0.09, 0.09, x - px * side * 0.8, y + 6.15, z - pz * side * 0.8, Math.atan2(px * side, pz * side));
        this.sphere('lampHead', 0.24, x - px * side * 1.55, y + 6.05, z - pz * side * 1.55, 0.65);
      }
    }
    // trees, benches, bins, bus stops, billboards, barriers
    for (let i = 0; i < 95; i++) {
      const e = pick(this.edges); if (e.kind === 'bridge') continue;
      const a = this.nodes[e.a], b = this.nodes[e.b], t = 0.12 + rand() * 0.76;
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
      const side = rand() < 0.5 ? -1 : 1;
      const x = a.x + dx * t + (-dz / len) * side * (e.width / 2 + 3.1);
      const z = a.z + dz * t + (dx / len) * side * (e.width / 2 + 3.1);
      if (x > -140 && x < -112) continue;
      this.tree(x, z, 0.75 + rand() * 0.65);
    }
    for (const poi of this.pois) {
      this.box('wood', 2.3, 0.14, 0.65, poi.x + 5.5, 0.62, poi.z + 5.5, rand());
      this.cyl('railGreen', 0.3, 0.26, 0.78, poi.x + 5.5, 0.42, poi.z + 4.2, 10);
    }
    for (const [x, z, rot] of [[-112, 52, Math.PI / 2], [62, -4, 0], [150, 108, 0], [-38, -112, 0], [198, 52, Math.PI / 2]] as const) {
      this.box('tealPaint', 7, 0.18, 2.2, x, 2.75, z, rot);
      this.plane('glassLight', 6.6, 1.9, x, 1.45, z, rot);
      for (const s of [-3.2, 3.2]) { const p = this.local(x, z, rot, s, 0.9); this.cyl('steel', 0.06, 0.06, 2.75, p.x, 1.37, p.z, 6); }
      this.box('wood', 5.8, 0.12, 0.55, x, 0.62, z, rot);
    }
    const billboardTexts = ['مشوارك علينا', 'كشري النيل', 'قهوة المحروسة', 'سوق البلد', 'عصير قصب طبيعي'];
    billboardTexts.forEach((text, i) => {
      const positions: [number, number, number][] = [[-108, -92, Math.PI / 2], [70, 34, 0], [128, -132, 0], [-58, 132, 0], [214, -72, Math.PI / 2]];
      const [x, z, rot] = positions[i];
      this.cyl('steel', 0.22, 0.28, 8, x, 4, z, 10);
      const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 384;
      const ctx = canvas.getContext('2d')!; ctx.fillStyle = SHOP_COLORS[i * 2]; ctx.fillRect(0, 0, 1024, 384);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 14; ctx.strokeRect(14, 14, 996, 356);
      ctx.fillStyle = '#fff'; ctx.font = '900 112px Tahoma, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, 512, 198, 930);
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(13, 4.9), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.28, side: THREE.DoubleSide }));
      mesh.position.set(x, 9.4, z); mesh.rotation.y = rot; mesh.castShadow = true; this.group.add(mesh);
      this.colliders.push({ x, z, hw: 0.4, hd: 0.4, rot: 0 });
    });
    // construction barriers + cones
    for (let i = 0; i < 16; i++) {
      const x = 118 + i * 2.2, z = 24 + Math.sin(i) * 0.4;
      this.box(i % 2 ? 'orangePaint' : 'whitePaint', 2, 0.75, 0.25, x, 0.65, z, 0.05);
      this.cyl('orangePaint', 0.06, 0.28, 0.72, x + 0.8, 0.42, z + 1.5, 10);
    }
  }

  private makeEgyptianDetails() {
    // Arabic directional road signs
    const signs: [string, number, number, number][] = [
      ['الكورنيش ←', -104, -18, Math.PI / 2], ['وسط البلد ↑', -58, 34, 0], ['السوق →', 34, 42, 0],
      ['الحي القديم →', 176, -18, 0], ['الضفة التانية ←', -96, -52, Math.PI / 2], ['المستشفى ↑', 86, -76, 0],
      ['موقف الميكروباص', 132, 96, 0], ['محطة المترو', 28, -22, 0],
    ];
    for (const [text, x, z, rot] of signs) {
      this.cyl('steel', 0.07, 0.09, 3.6, x, 1.8, z, 8);
      const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 256;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#075985'; ctx.fillRect(0, 0, 1024, 256);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 12; ctx.strokeRect(12, 12, 1000, 232);
      ctx.fillStyle = '#fff'; ctx.font = '900 104px Tahoma, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, 512, 132, 940);
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const signMat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22 });
      for (const side of [0, Math.PI]) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), signMat);
        const nx = Math.sin(rot + side), nz = Math.cos(rot + side);
        mesh.position.set(x + nx * 0.035, 3.65, z + nz * 0.035);
        mesh.rotation.y = rot + side; mesh.castShadow = true; this.group.add(mesh);
      }
      this.box('steel', 5.65, 1.45, 0.06, x, 3.65, z, rot);
      this.colliders.push({ x, z, hw: 0.25, hd: 0.25, rot: 0 });
    }
    // Laundry lines across alleys and balconies
    const cloth = ['whitePaint', 'redPaint', 'bluePaint', 'yellowPaint', 'greenPaint', 'pinkPaint', 'tealPaint'];
    for (let i = 0; i < 42; i++) {
      const x = -78 + rand() * 285, z = -160 + rand() * 325, y = 7 + rand() * 13, len = 5 + rand() * 7, rot = rand() * Math.PI;
      this.box('blackMetal', len, 0.025, 0.025, x, y, z, rot);
      const pieces = 3 + Math.floor(rand() * 4);
      for (let j = 0; j < pieces; j++) {
        const along = -len / 2 + (j + 0.5) * (len / pieces);
        const px = x + Math.cos(rot) * along, pz = z - Math.sin(rot) * along;
        this.plane(pick(cloth), 0.72, 0.95, px, y - 0.5, pz, rot + Math.PI / 2);
      }
    }
    // Street carts: ful, tea, juice, newspapers
    const carts: [number, number, number, number][] = [
      [-72, 48, 0.2, 13], [18, 64, -0.15, 7], [66, 44, 0.1, 1], [154, 102, 0, 8],
      [-108, 96, Math.PI / 2, 12], [214, 28, Math.PI / 2, 22], [-216, -8, Math.PI / 2, 12],
    ];
    for (const [x, z, rot, signIdx] of carts) {
      this.box('steel', 2.5, 1.05, 1.35, x, 0.82, z, rot);
      this.box('wood', 2.7, 0.12, 1.55, x, 1.42, z, rot);
      for (const s of [-0.95, 0.95]) {
        const p = this.local(x, z, rot, s, 0.72);
        this.cyl('blackMetal', 0.34, 0.34, 0.12, p.x, 0.34, p.z, 14, 0, Math.PI / 2);
      }
      for (const [lx, lz] of [[-1.15, -0.6], [1.15, -0.6], [-1.15, 0.6], [1.15, 0.6]] as const) {
        const p = this.local(x, z, rot, lx, lz); this.cyl('steel', 0.04, 0.04, 1.55, p.x, 2.1, p.z, 6);
      }
      this.box(pick(['redPaint', 'tealPaint', 'yellowPaint', 'greenPaint']), 3.0, 0.1, 1.9, x, 2.92, z, rot);
      const sp = this.local(x, z, rot, 0, 0.72);
      this.plane('signs', 2.35, 0.62, sp.x, 1.02, sp.z, rot, 0, signIdx);
      for (let i = 0; i < 6; i++) {
        const p = this.local(x, z, rot, -1 + i * 0.4, 0.25);
        this.cyl(pick(['orangePaint', 'yellowPaint', 'greenPaint', 'steel']), 0.13, 0.13, 0.34, p.x, 1.66, p.z, 10);
      }
      this.colliders.push({ x, z, hw: 1.45, hd: 0.85, rot });
    }
    // Gas cylinders, crates and sidewalk planters
    for (let i = 0; i < 55; i++) {
      const e = pick(this.edges); if (e.kind === 'bridge') continue;
      const a = this.nodes[e.a], b = this.nodes[e.b], t = 0.08 + rand() * 0.84;
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1, side = rand() < 0.5 ? -1 : 1;
      const x = a.x + dx * t + (-dz / len) * side * (e.width / 2 + 2.1);
      const z = a.z + dz * t + (dx / len) * side * (e.width / 2 + 2.1);
      if (rand() < 0.45) this.cyl('bluePaint', 0.24, 0.24, 0.95, x, 0.5, z, 12);
      else if (rand() < 0.55) this.box('wood', 0.9, 0.65, 0.9, x, 0.36, z, rand());
      else { this.box('concrete', 1.25, 0.55, 1.25, x, 0.3, z, rand()); this.sphere('leaf', 0.72, x, 0.95, z, 0.75); }
    }
    // Egyptian flags on corniche and bridge
    for (let z = -180; z <= 190; z += 46) {
      if (Math.abs(z + 39) < 16) continue;
      this.cyl('steel', 0.06, 0.08, 8.5, -119, 4.25, z, 8);
      this.box('redPaint', 2.5, 0.52, 0.05, -117.7, 7.85, z);
      this.box('whitePaint', 2.5, 0.52, 0.05, -117.7, 7.33, z);
      this.box('curbBlack', 2.5, 0.52, 0.05, -117.7, 6.81, z);
    }
  }

  private async makePalmsAndKiosks() {
    try {
      const palm = await this.loader.loadAsync(assetUrl('assets/models/palm-2.glb'));
      const positions: { x: number; z: number; s: number; r: number }[] = [];
      for (let z = -205; z <= 210; z += 17) {
        if (Math.abs(z + 39) > 14) positions.push({ x: -138.5, z, s: 0.9 + rand() * 0.35, r: rand() * Math.PI * 2 });
        if (z % 34 === 0) positions.push({ x: -213, z: z + 7, s: 0.85 + rand() * 0.3, r: rand() * Math.PI * 2 });
      }
      for (let i = 0; i < 18; i++) positions.push({ x: -70 + rand() * 250, z: -175 + rand() * 350, s: 0.75 + rand() * 0.3, r: rand() * Math.PI * 2 });
      palm.scene.updateMatrixWorld(true);
      palm.scene.traverse(obj => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, positions.length);
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
        positions.forEach((p, i) => {
          e.set(0, p.r, 0); q.setFromEuler(e); v.set(p.x, 0, p.z); sc.setScalar(p.s);
          const local = new THREE.Matrix4().compose(v, q, sc);
          m.multiplyMatrices(local, mesh.matrixWorld);
          inst.setMatrixAt(i, m);
        });
        inst.castShadow = true; inst.receiveShadow = true; this.group.add(inst);
      });
      positions.forEach(p => this.colliders.push({ x: p.x, z: p.z, hw: 0.35, hd: 0.35, rot: 0 }));
    } catch (err) { console.warn('palm load failed', err); }
    const kioskSpots: [string, number, number, number][] = [
      ['kiosk-small', -112, 82, Math.PI / 2], ['kiosk-wide', 36, 64, 0], ['kiosk-long', 164, 96, 0],
      ['kiosk-small', -214, 22, Math.PI / 2], ['kiosk-wide', 222, -34, Math.PI / 2],
    ];
    for (const [name, x, z, rot] of kioskSpots) {
      try {
        const gltf = await this.loader.loadAsync(assetUrl(`assets/models/${name}.glb`));
        gltf.scene.position.set(x, 0, z); gltf.scene.rotation.y = rot; gltf.scene.scale.setScalar(0.82);
        gltf.scene.traverse(o => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; } });
        this.group.add(gltf.scene);
        this.colliders.push({ x, z, hw: 2.6, hd: 2.2, rot });
      } catch (err) { console.warn('kiosk load failed', err); }
    }
  }
  private async makeDistantCity() {
    try {
      const gltf = await this.loader.loadAsync(assetUrl('assets/models/distant-city.glb'));
      const a = gltf.scene; a.position.set(330, 0, -80); a.rotation.y = 0.4; a.scale.setScalar(1.15);
      const b = gltf.scene.clone(true); b.position.set(-390, 0, 120); b.rotation.y = -0.7; b.scale.setScalar(1.3);
      const c = gltf.scene.clone(true); c.position.set(40, 0, -360); c.rotation.y = 1.2; c.scale.setScalar(1.45);
      for (const obj of [a, b, c]) {
        obj.traverse(o => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = false; mesh.receiveShadow = false; } });
        this.group.add(obj);
      }
    } catch (err) { console.warn('distant city failed', err); }
  }

  setWet(wet: boolean) {
    const asphalt = this.materials.get('asphalt') as THREE.MeshStandardMaterial | undefined;
    if (asphalt) { asphalt.roughness = wet ? 0.42 : 0.96; asphalt.envMapIntensity = wet ? 0.85 : 0.25; }
    const sidewalk = this.materials.get('sidewalk') as THREE.MeshStandardMaterial | undefined;
    if (sidewalk) { sidewalk.roughness = wet ? 0.55 : 0.95; sidewalk.envMapIntensity = wet ? 0.55 : 0.2; }
  }
  update(dt: number, time: number, nightFactor: number) {
    if (this.waterMat?.normalMap) {
      this.waterMat.normalMap.offset.y = (time * 0.018) % 1;
      this.waterMat.normalMap.offset.x = Math.sin(time * 0.07) * 0.03;
    }
    if (this.train) {
      this.train.position.z += dt * 17;
      if (this.train.position.z > 230) this.train.position.z = -300;
    }
    this.boats.forEach((boat, i) => {
      boat.position.y = Math.sin(time * 0.8 + i * 1.7) * 0.12;
      boat.rotation.z = Math.sin(time * 0.55 + i) * 0.035;
      boat.position.z += Math.sin(time * 0.05 + i) * dt * 0.35;
    });
    const cycle = time % 18;
    const green = cycle < 7, yellow = cycle >= 7 && cycle < 9;
    this.lightMats.lightGreen.emissiveIntensity = green ? 2.4 : 0.12;
    this.lightMats.lightYellow.emissiveIntensity = yellow ? 2.4 : 0.12;
    this.lightMats.lightRed.emissiveIntensity = !green && !yellow ? 2.4 : 0.12;
    this.lightMats.lampHead.emissiveIntensity = 0.15 + nightFactor * 2.6;
    const signMat = this.materials.get('signs') as THREE.MeshStandardMaterial;
    if (signMat) signMat.emissiveIntensity = 0.3 + nightFactor * 0.9;
  }
  trafficLightState(time: number) {
    const cycle = time % 18;
    return cycle < 7 ? 'green' : cycle < 9 ? 'yellow' : 'red';
  }
}
