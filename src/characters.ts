import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { assetUrl } from './city';

export const CHARACTER_FILES = [
  'Male_Adult_17','Male_Adult_03','Male_Adult_08','Male_Adult_12','Female_Adult_04','Female_Adult_09',
  'Female_Adult_13','Business_Male_02','Business_Female_02','Delivery_Male_01','Medical_Female_01','Construction_Male_03'
];
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const templates = new Map<string, THREE.Group>();
let maleClips: THREE.AnimationClip[] = [];
let femaleClips: THREE.AnimationClip[] = [];

export async function loadCharacters(onProgress: (label: string) => void) {
  onProgress('شخصيات مايكروسوفت Rocketbox');
  const male = await loader.loadAsync(assetUrl('assets/models/characters/rocketbox-anims-male.glb'));
  maleClips = male.animations; femaleClips = male.animations;
  void loader.loadAsync(assetUrl('assets/models/characters/rocketbox-anims-female.glb'))
    .then(female => { femaleClips = female.animations; })
    .catch(err => console.warn('female animations stream failed', err));
  const initial = CHARACTER_FILES.slice(0, 8);
  const loadOne = async (file: string) => {
    const gltf = await loader.loadAsync(assetUrl(`assets/models/characters/${file}.glb`));
    gltf.scene.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; }
    });
    templates.set(file, gltf.scene);
  };
  await Promise.all(initial.map(loadOne));
  // Remaining Rocketbox characters stream in after the game is playable.
  void Promise.all(CHARACTER_FILES.slice(8).map(loadOne)).catch(err => console.warn('character stream failed', err));
}
export class Character {
  group = new THREE.Group();
  mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current = '';
  file: string;
  constructor(file: string) {
    this.file = file;
    const template = templates.get(file) || templates.get('Male_Adult_17')!;
    const model = SkeletonUtils.clone(template);
    model.scale.setScalar(1.0);
    this.group.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    const clips = file.startsWith('Female') || file.includes('_Female') ? femaleClips : maleClips;
    for (const clip of clips) {
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      this.actions.set(clip.name, action);
    }
    this.play('idle');
  }
  play(name: string, fade = 0.22) {
    if (this.current === name) return;
    const next = this.actions.get(name) || this.actions.get('idle');
    if (!next) return;
    const prev = this.actions.get(this.current);
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (prev && prev !== next) prev.fadeOut(fade);
    this.current = name;
  }
  update(dt: number) { this.mixer.update(dt); }
  private aimBone(bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) {
    this.group.updateWorldMatrix(true, true);
    const bonePos = bone.getWorldPosition(new THREE.Vector3());
    const childPos = child.getWorldPosition(new THREE.Vector3());
    const current = childPos.sub(bonePos).normalize();
    const desired = target.clone().sub(bonePos).normalize();
    if (current.lengthSq() < 0.5 || desired.lengthSq() < 0.5) return;
    const delta = new THREE.Quaternion().setFromUnitVectors(current, desired);
    const worldQ = bone.getWorldQuaternion(new THREE.Quaternion());
    const parentQ = bone.parent ? bone.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    bone.quaternion.copy(parentQ.invert().multiply(delta).multiply(worldQ));
    this.group.updateWorldMatrix(true, true);
  }
  poseHandsOnWheel(leftTarget: THREE.Vector3, rightTarget: THREE.Vector3, forward: THREE.Vector3) {
    for (const [side, target] of [['L', leftTarget], ['R', rightTarget]] as const) {
      const upper = this.group.getObjectByName(`Bip01_${side}_UpperArm`);
      const fore = this.group.getObjectByName(`Bip01_${side}_Forearm`);
      const hand = this.group.getObjectByName(`Bip01_${side}_Hand`);
      if (!upper || !fore || !hand) continue;
      this.group.updateWorldMatrix(true, true);
      const shoulder = upper.getWorldPosition(new THREE.Vector3());
      const elbowNow = fore.getWorldPosition(new THREE.Vector3());
      const wristNow = hand.getWorldPosition(new THREE.Vector3());
      const l1 = shoulder.distanceTo(elbowNow), l2 = elbowNow.distanceTo(wristNow);
      const toTarget = target.clone().sub(shoulder);
      const maxReach = (l1 + l2) * 0.985;
      if (toTarget.length() > maxReach) toTarget.setLength(maxReach);
      const goal = shoulder.clone().add(toTarget);
      const d = Math.max(toTarget.length(), 0.001);
      const dir = toTarget.clone().normalize();
      const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
      const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
      const base = shoulder.clone().add(dir.clone().multiplyScalar(a));
      const pole = base.clone().add(new THREE.Vector3(0, -1, 0));
      const perp = pole.sub(base).add(dir.clone().multiplyScalar(-pole.clone().sub(base).dot(dir))).normalize();
      const elbowGoal = base.add(perp.multiplyScalar(h));
      this.aimBone(upper, fore, elbowGoal);
      this.aimBone(fore, hand, goal);
      const lateral = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      hand.rotateOnWorldAxis(lateral, -0.65);
      for (let f = 0; f < 5; f++) {
        for (const suffix of ['', '1', '2']) {
          const finger = this.group.getObjectByName(`Bip01_${side}_Finger${f}${suffix}`);
          if (finger) finger.rotateX(f === 0 ? -0.18 : -0.38);
        }
      }
      this.group.updateWorldMatrix(true, true);
    }
  }
}
export function randomCharacterFile(gender?: 'male' | 'female') {
  let loaded = [...templates.keys()].filter(f => f !== 'Male_Adult_17');
  if (gender) {
    const matching = loaded.filter(f => gender === 'female' ? /Female/.test(f) : /Male/.test(f) && !/Female/.test(f));
    if (matching.length) loaded = matching;
  }
  return loaded.length ? loaded[Math.floor(Math.random() * loaded.length)] : 'Male_Adult_03';
}
