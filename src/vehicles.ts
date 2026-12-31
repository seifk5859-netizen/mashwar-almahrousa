import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assetUrl } from './city';

export interface VehicleDef {
  id: string; name: string; emoji: string; file: string; price: number; topSpeed: number; accel: number;
  length: number; width: number; desc: string; flip?: boolean;
}
export const VEHICLES: VehicleDef[] = [
  { id: 'hero-taxi', name: 'تاكسي المحروسة', emoji: '🚕', file: 'hero-taxi.glb', price: 0, topSpeed: 42, accel: 11, length: 4.34, width: 1.78, desc: 'عربيتك الأساسية، بيضاء بعلامة أجرة وصالون كامل.' },
  { id: 'classic-taxi', name: 'الكلاسيك الأسود', emoji: '🚖', file: 'classic-taxi.glb', price: 2500, topSpeed: 38, accel: 9.5, length: 4.7, width: 1.88, desc: 'تاكسي زمان، هيبة وصوت محرك تقيل.' },
  { id: 'riverside-sedan', name: 'سيدان النيل', emoji: '🚗', file: 'riverside-sedan.glb', price: 4200, topSpeed: 48, accel: 12.5, length: 5.1, width: 1.99, desc: 'واسعة ومريحة للمشاوير الطويلة.' },
  { id: 'pickup', name: 'بيك أب الشغل', emoji: '🛻', file: 'pickup.glb', price: 6000, topSpeed: 44, accel: 11.5, length: 4.93, width: 2.14, desc: 'للطلبات والتوصيل والحمولة.' },
  { id: 'tuk-tuk', name: 'توك توك الحارة', emoji: '🛺', file: 'tuk-tuk.glb', price: 1200, topSpeed: 27, accel: 8, length: 2.47, width: 1.3, desc: 'خفيف وبيعدي من الزحمة والحارات.' },
  { id: 'county-minibus', name: 'ميكروباص الخط', emoji: '🚐', file: 'county-minibus.glb', price: 9000, topSpeed: 38, accel: 8.2, length: 7.38, width: 2.43, desc: 'ميكروباص كبير لخطوط المدينة والمشاوير الجماعية.', flip: true },
  { id: 'city-bus', name: 'أتوبيس المدينة', emoji: '🚌', file: 'city-bus.glb', price: 15000, topSpeed: 34, accel: 7.2, length: 9.95, width: 2.54, desc: 'أتوبيس نقل عام، تقيل ومهيب في الشارع.', flip: true },
];
export const TRAFFIC_MODELS = [
  'egypt-verna','egypt-optra','egypt-lanos','egypt-cerato','egypt-tiggo8','egypt-corolla2020','traffic-sedan','traffic-hatchback','traffic-compact','traffic-wagon','traffic-minivan','traffic-suv',
  'traffic-offroad','traffic-pickup','traffic-sport','civil-taxi','police-sedan','post-van','service-truck',
  'city-bus','county-minibus','ambulance','garbage-truck','tow-truck','school-bus','tuk-tuk','pickup','riverside-sedan'
];

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, THREE.Group>();

function ancestorName(obj: THREE.Object3D, word: string) {
  let cur: THREE.Object3D | null = obj;
  while (cur) { if (cur.name.toLowerCase().includes(word)) return cur; cur = cur.parent; }
  return null;
}
function prepare(scene: THREE.Group) {
  scene.updateMatrixWorld(true);
  const root = new THREE.Group();
  const byMaterial = new Map<string, { material: THREE.Material; geos: THREE.BufferGeometry[] }>();
  const keep: THREE.Object3D[] = [];
  scene.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const wheel = ancestorName(mesh, 'wheel');
    const steering = ancestorName(mesh, 'steering');
    if (wheel || steering) { keep.push(mesh); return; }
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
    const key = mat.uuid;
    if (!byMaterial.has(key)) byMaterial.set(key, { material: mat, geos: [] });
    let geo = mesh.geometry.clone();
    if (geo.index) geo = geo.toNonIndexed();
    for (const name of Object.keys(geo.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    }
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    }
    if (!geo.attributes.normal) geo.computeVertexNormals();
    for (const name of ['position', 'normal', 'uv']) {
      const attr = geo.attributes[name] as THREE.BufferAttribute;
      const values = new Float32Array(attr.count * attr.itemSize);
      for (let i = 0; i < attr.count; i++) {
        values[i * attr.itemSize] = attr.getX(i);
        if (attr.itemSize > 1) values[i * attr.itemSize + 1] = attr.getY(i);
        if (attr.itemSize > 2) values[i * attr.itemSize + 2] = attr.getZ(i);
        if (attr.itemSize > 3) values[i * attr.itemSize + 3] = attr.getW(i);
      }
      geo.setAttribute(name, new THREE.Float32BufferAttribute(values, attr.itemSize));
    }
    const determinant = mesh.matrixWorld.determinant();
    geo.applyMatrix4(mesh.matrixWorld);
    if (determinant < 0) {
      for (const name of ['position', 'normal', 'uv']) {
        const attr = geo.attributes[name] as THREE.BufferAttribute;
        const itemSize = attr.itemSize;
        for (let i = 0; i < attr.count; i += 3) {
          for (let k = 0; k < itemSize; k++) {
            const a = attr.getComponent(i + 1, k);
            attr.setComponent(i + 1, k, attr.getComponent(i + 2, k));
            attr.setComponent(i + 2, k, a);
          }
        }
        attr.needsUpdate = true;
      }
    }
    byMaterial.get(key)!.geos.push(geo);
  });
  for (const { material, geos } of byMaterial.values()) {
    const merged = BufferGeometryUtils.mergeGeometries(geos, false);
    geos.forEach(g => g.dispose());
    if (!merged) continue;
    const mat = (material as THREE.MeshStandardMaterial).clone();
    mat.side = THREE.DoubleSide;
    const lowName = (mat.name || '').toLowerCase();
    if (lowName.includes('glass') || lowName.includes('transperent') || lowName.includes('transparent')) {
      mat.transparent = true; mat.opacity = Math.min(mat.opacity || 1, 0.42); mat.depthWrite = false;
    }
    if ('envMapIntensity' in mat) mat.envMapIntensity = 1.0;
    if (lowName.includes('bodymat') || lowName === 'body' || lowName.endsWith('_body')) {
      mat.metalness = Math.min(mat.metalness ?? 0, 0.16);
      mat.roughness = Math.max(mat.roughness ?? 0.3, 0.34);
      mat.aoMap = null; mat.metalnessMap = null;
      const physical = mat as THREE.MeshPhysicalMaterial;
      if ('clearcoat' in physical) physical.clearcoat = Math.min(physical.clearcoat || 0, 0.35);
    }
    if (lowName.includes('interior') || lowName.includes('bottom') || lowName.includes('tire')) {
      mat.metalness = 0; mat.roughness = Math.max(mat.roughness ?? 0.8, 0.82);
      mat.aoMap = null; mat.metalnessMap = null;
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = !mat.transparent; mesh.receiveShadow = true;
    if (mat.transparent) mesh.renderOrder = 3;
    root.add(mesh);
  }
  // Re-parent kept wheel/steering meshes under named pivots at their world centres
  const pivots = new Map<string, THREE.Group>();
  for (const obj of keep) {
    const mesh = obj as THREE.Mesh;
    const wheel = ancestorName(mesh, 'wheel');
    const steering = ancestorName(mesh, 'steering');
    const owner = (wheel || steering)!;
    const key = owner.name;
    if (!pivots.has(key)) {
      const pivot = new THREE.Group(); pivot.name = key;
      const box = new THREE.Box3().setFromObject(owner);
      box.getCenter(pivot.position);
      pivot.userData.baseY = pivot.position.y;
      root.add(pivot); pivots.set(key, pivot);
    }
    const pivot = pivots.get(key)!;
    const wheelMat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const clone = new THREE.Mesh(mesh.geometry, wheelMat.clone());
    (clone.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    clone.castShadow = true; clone.receiveShadow = true;
    const m = new THREE.Matrix4().makeTranslation(-pivot.position.x, -pivot.position.y, -pivot.position.z).multiply(mesh.matrixWorld);
    m.decompose(clone.position, clone.quaternion, clone.scale);
    pivot.add(clone);
  }
  return root;
}
export async function loadVehicleTemplate(file: string) {
  if (cache.has(file)) return cache.get(file)!;
  const gltf = await loader.loadAsync(assetUrl(`assets/models/${file}`));
  const prepared = prepare(gltf.scene);
  cache.set(file, prepared);
  return prepared;
}
export interface VehicleInstance {
  group: THREE.Group; wheels: THREE.Group[]; frontWheels: THREE.Group[]; steering?: THREE.Group;
  setWheels(angle: number, steer: number): void;
}
export function instantiateVehicle(template: THREE.Group, flip = false): VehicleInstance {
  const inner = template.clone(true);
  if (flip) inner.rotation.y = Math.PI;
  const group = new THREE.Group(); group.add(inner);
  const wheels: THREE.Group[] = []; const frontWheels: THREE.Group[] = []; let steering: THREE.Group | undefined;
  inner.traverse(obj => {
    const low = obj.name.toLowerCase();
    if (obj.type === 'Group' && low.includes('wheel')) {
      obj.rotation.order = 'YZX'; wheels.push(obj as THREE.Group);
      if (low.includes('_fl') || low.includes('_fr') || obj.position.x > 0.7) frontWheels.push(obj as THREE.Group);
    }
    if (obj.type === 'Group' && low.includes('steering')) steering = obj as THREE.Group;
  });
  return {
    group, wheels, frontWheels, steering,
    setWheels(angle: number, steer: number) {
      for (const w of wheels) {
        w.rotation.z = flip ? angle : -angle;
        w.rotation.y = frontWheels.includes(w) ? (flip ? steer : -steer) : 0;
      }
      if (steering) steering.rotation.x = -steer * 2.4;
    }
  };
}
export function tintVehicle(instance: VehicleInstance, color: number) {
  instance.group.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat?.name?.toLowerCase().includes('bodymat')) {
      mesh.material = mat.clone();
      (mesh.material as THREE.MeshStandardMaterial).color.set(color);
    }
  });
}
