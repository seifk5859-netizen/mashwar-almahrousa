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
}
export function randomCharacterFile(gender?: 'male' | 'female') {
  let loaded = [...templates.keys()].filter(f => f !== 'Male_Adult_17');
  if (gender) {
    const matching = loaded.filter(f => gender === 'female' ? /Female/.test(f) : /Male/.test(f) && !/Female/.test(f));
    if (matching.length) loaded = matching;
  }
  return loaded.length ? loaded[Math.floor(Math.random() * loaded.length)] : 'Male_Adult_03';
}
