import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Collider, Poi, RoadEdge, RoadNode, TrafficLight } from './city';
import { assetUrl } from './city';

type Pt = [number, number];
interface Road { p: Pt[]; w: number; c: string; n: string; b: number; o: number; l?: number; junction?: string }
interface Building { p: Pt[]; h: number; t: string; n: string }
interface Data { roads: Road[]; buildings: Building[]; water: Pt[][]; pois: { n: string; x: number; z: number; k: string }[]; areas?: {p:Pt[];k:string;n:string}[]; lines?: {p:Pt[];k:string;n:string}[]; points?: {x:number;z:number;k:string;n:string}[]; addresses?: {x:number;z:number;n:string;s:string}[] }

const CHUNK = 650;
const palette = [0xe8dcc4, 0xdcc7a8, 0xcdb894, 0xe6e0d2, 0xd8b48f, 0xc9a689, 0xbfae96, 0xe3cfae, 0xd6c2b2, 0xc7b299];
function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h); }
function colored(geo: THREE.BufferGeometry, color: number) {
  const c = new THREE.Color(color); const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return geo;
}
function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: number, uvx = 1, uvy = 1) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z,a.x,a.y,a.z,c.x,c.y,c.z,d.x,d.y,d.z]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0,0,uvx,0,uvx,uvy,0,0,uvx,uvy,0,uvy]), 2));
  g.computeVertexNormals(); return colored(g, color);
}

export class PortSaidCity {
  group = new THREE.Group();
  nodes: RoadNode[] = []; edges: RoadEdge[] = []; adjacency = new Map<number, number[]>();
  colliders: Collider[] = []; pois: Poi[] = []; trafficLights: TrafficLight[] = [];
  spawn = { x: 457, z: 346, heading: -0.58 };
  focus = new THREE.Vector3(this.spawn.x, 0, this.spawn.z);
  private chunks = new Map<string, THREE.Group>();
  private colliderGrid = new Map<string, Collider[]>();
  private ferry!: THREE.Group; private ship!: THREE.Group;
  private waterMat = new THREE.MeshStandardMaterial({ color: 0x116b86, roughness: 0.18, metalness: 0.05, envMapIntensity: 0.9 });
  private tex(file:string){const t=new THREE.TextureLoader().load(assetUrl('assets/textures/'+file));t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;}
  private asphaltMat = new THREE.MeshStandardMaterial({ map:this.tex('asphalt_02_diff.webp'), normalMap:this.tex('asphalt_02_nor.webp'), color:0x777d84, roughness:0.94, side:THREE.DoubleSide, envMapIntensity:0.25 });
  private lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffc766, emissiveIntensity: 0.2 });

  async loadModels(onProgress: (label: string) => void) {
    onProgress('بورسعيد وبورفؤاد من OpenStreetMap');
    const data = await (await fetch(assetUrl('assets/portsaid.json'))).json() as Data;
    this.buildGraph(data); this.buildGroundWater(data); this.buildAreasLinesPoints(data); this.buildRoads(data); this.buildBuildings(data);
    this.buildPois(data); this.buildLandmarks(data); this.buildFurniture(data);
    onProgress('معالم بورسعيد والمعدية وكوبري النصر');
  }
  private nodeId(x: number, z: number, map: Map<string, number>) {
    const key = `${Math.round(x / 2)},${Math.round(z / 2)}`;
    let id = map.get(key);
    if (id === undefined) { id = this.nodes.length; map.set(key, id); this.nodes.push({ id, x, z }); this.adjacency.set(id, []); }
    return id;
  }
  private buildGraph(data: Data) {
    const map = new Map<string, number>(); const seen = new Set<string>();
    for (const r of data.roads) { if(['footway','path','steps','cycleway','corridor'].includes(r.c)) continue; for (let i = 0; i < r.p.length - 1; i++) {
      const a = this.nodeId(r.p[i][0], r.p[i][1], map), b = this.nodeId(r.p[i + 1][0], r.p[i + 1][1], map);
      if (a === b) continue; const key = a < b ? `${a}-${b}` : `${b}-${a}`; if (seen.has(key)) continue; seen.add(key);
      this.edges.push({ a, b, width: r.w, kind: r.b ? 'bridge' : r.c });
      if(r.o===-1)this.adjacency.get(b)!.push(a); else {this.adjacency.get(a)!.push(b); if(!r.o)this.adjacency.get(b)!.push(a);}
    } }
  }
  private chunkGroup(x: number, z: number) {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let g = this.chunks.get(key);
    if (!g) { g = new THREE.Group(); g.userData.cx = (Math.floor(x / CHUNK) + 0.5) * CHUNK; g.userData.cz = (Math.floor(z / CHUNK) + 0.5) * CHUNK; this.chunks.set(key, g); this.group.add(g); }
    return g;
  }
  private addMerged(geos: Map<string, THREE.BufferGeometry[]>, x: number, z: number, geo: THREE.BufferGeometry) {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    if (!geos.has(key)) geos.set(key, []); geos.get(key)!.push(geo);
  }
  private flush(geos: Map<string, THREE.BufferGeometry[]>, mat: THREE.Material, shadow = false) {
    for (const [key, list] of geos) {
      if (!list.length) continue;
      const merged = mergeGeometries(list.map(g => g.index ? g.toNonIndexed() : g), false);
      list.forEach(g => g.dispose()); if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat); mesh.receiveShadow = true; mesh.castShadow = shadow;
      const [cx, cz] = key.split(',').map(Number);
      this.chunkGroup(cx * CHUNK + 1, cz * CHUNK + 1).add(mesh);
    }
  }
  private buildGroundWater(data: Data) {
    const gt=this.tex('dirt_floor_diff.webp');gt.repeat.set(900,900);const ground = new THREE.Mesh(new THREE.PlaneGeometry(24000, 24000), new THREE.MeshStandardMaterial({ map:gt, color:0xb8a888, roughness:1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(-500, -0.08, 3500); ground.receiveShadow = true; this.group.add(ground);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(24000, 5000), this.waterMat);
    sea.rotation.x = -Math.PI / 2; sea.position.set(-500, -0.25, -3300); this.group.add(sea);
    const geos = new Map<string, THREE.BufferGeometry[]>();
    for (const poly of data.water) {
      if (poly.length < 3) continue;
      const shape = new THREE.Shape(poly.map(p => new THREE.Vector2(p[0], -p[1])));
      const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2); g.translate(0, -0.18, 0);
      const c = poly[0]; this.addMerged(geos, c[0], c[1], colored(g, 0xffffff));
    }
    this.flush(geos, this.waterMat);
  }
  private ribbon(pts: Pt[], width: number, y: number, color: number) {
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz); if (len < 0.5) continue;
      const nx = -dz / len * width / 2, nz = dx / len * width / 2;
      geos.push(quad(new THREE.Vector3(x1 - nx, y, z1 - nz), new THREE.Vector3(x1 + nx, y, z1 + nz), new THREE.Vector3(x2 + nx, y, z2 + nz), new THREE.Vector3(x2 - nx, y, z2 - nz), color, width/7, len/7));
    }
    return geos;
  }
  private buildAreasLinesPoints(data:Data){
    const geos=new Map<string,THREE.BufferGeometry[]>();
    const colors:Record<string,number>={park:0x4d7d45,garden:0x5d8a4e,pitch:0x3f7d4e,grass:0x6f9455,residential:0xb7a888,industrial:0x9a958c,commercial:0xc2b49a,cemetery:0x8a9a7a,salt_pond:0xe8f2f2,water:0x116b86,beach:0xe4d29a,sand:0xe4d29a,farmland:0x7d9a55,aquaculture:0x3d7d8e,apron:0x8d9296,terminal:0xd8d2c4};
    for(const a of data.areas||[]){
      try{const shape=new THREE.Shape(a.p.map(p=>new THREE.Vector2(p[0],-p[1])));const g=new THREE.ShapeGeometry(shape);g.rotateX(-Math.PI/2);g.translate(0,0.005,0);
      const c=a.p[0];this.addMerged(geos,c[0],c[1],colored(g,colors[a.k]||0xa99f88));}catch{}
    }
    this.flush(geos,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide}));
    const lg=new Map<string,THREE.BufferGeometry[]>();
    for(const l of data.lines||[]){
      const w=l.k==='railway'?3.2:l.k.startsWith('aeroway:runway')?45:l.k.startsWith('aeroway')?16:l.k.startsWith('waterway')?18:l.k.startsWith('man_made')?5:0.7;
      const col=l.k==='railway'?0x4a4238:l.k.startsWith('waterway')?0x116b86:l.k.startsWith('barrier')?0xcbbfa5:l.k==='power'?0x333333:0x8d9296;
      for(let i=0;i<l.p.length-1;i++){const seg=[l.p[i],l.p[i+1]],mid=[(seg[0][0]+seg[1][0])/2,(seg[0][1]+seg[1][1])/2];
        for(const g of this.ribbon(seg,w,l.k.startsWith('barrier')?1.1:0.04,col))this.addMerged(lg,mid[0],mid[1],g);}
    }
    this.flush(lg,new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.9,side:THREE.DoubleSide}));
    const pg=new Map<string,THREE.BufferGeometry[]>();
    for(const pt of data.points||[]){
      let g:THREE.BufferGeometry;
      if(pt.k==='tree'){g=new THREE.ConeGeometry(2.2,6,7);g.translate(pt.x,5,pt.z);}
      else if(pt.k.includes('crane')){g=new THREE.BoxGeometry(3,42,3);g.translate(pt.x,21,pt.z);}
      else if(pt.k.includes('toll')){g=new THREE.BoxGeometry(3,4,3);g.translate(pt.x,2,pt.z);}
      else if(pt.k.includes('gate')){g=new THREE.BoxGeometry(0.4,3,5);g.translate(pt.x,1.5,pt.z);}
      else if(pt.k.includes('tower')||pt.k.includes('mast')){g=new THREE.CylinderGeometry(0.4,1.2,28,6);g.translate(pt.x,14,pt.z);}
      else if(pt.k.includes('storage_tank')||pt.k.includes('silo')){g=new THREE.CylinderGeometry(6,6,10,14);g.translate(pt.x,5,pt.z);}
      else continue;
      this.addMerged(pg,pt.x,pt.z,colored(g,pt.k==='tree'?0x3e7d44:0x9aa2a8));
    }
    this.flush(pg,new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.85}),true);
    // named service signs (shops/mosques/schools/services from OSM)
    let signs=0;
    for(const p of data.pois){if(p.n&&p.k&&signs<260&&!['neighbourhood','apartment','alpine_hut'].includes(p.k)){this.sign(p.n.slice(0,28),p.x,7,p.z,0.42);signs++;}}
  }
  private buildRoads(data: Data) {
    const side = new Map<string, THREE.BufferGeometry[]>(), road = new Map<string, THREE.BufferGeometry[]>(), line = new Map<string, THREE.BufferGeometry[]>();
    for (const r of data.roads) {
      for (let i=0;i<r.p.length-1;i++) {
        const seg=[r.p[i],r.p[i+1]], mid=[(seg[0][0]+seg[1][0])/2,(seg[0][1]+seg[1][1])/2];
        const y=r.b?0.55+Math.max(0,(r.l||0))*4.5:0.06; if (!r.b && !['footway','path','steps'].includes(r.c)) for (const g of this.ribbon(seg, r.w + 3.2, 0.015, 0xcfc4ae)) this.addMerged(side, mid[0], mid[1], g);
        for (const g of this.ribbon(seg, r.w, y, ['footway','path','steps'].includes(r.c)?0xb9ac94:0xffffff)) this.addMerged(road, mid[0], mid[1], g);
        if (r.w >= 9) for (const g of this.ribbon(seg, 0.22, y+0.07, 0xf5d76e)) this.addMerged(line, mid[0], mid[1], g);
      }
      if (r.b) { // floating bridge pontoons + rails
        for (let i = 0; i < r.p.length - 1; i++) {
          const [x1,z1]=r.p[i],[x2,z2]=r.p[i+1]; const len=Math.hypot(x2-x1,z2-z1);
          for (let d=4; d<len; d+=14) {
            const x=x1+(x2-x1)*d/len, z=z1+(z2-z1)*d/len;
            const pontoon=new THREE.BoxGeometry(3,1.1,r.w+2); pontoon.rotateY(Math.atan2(x2-x1,z2-z1)); pontoon.translate(x,-0.1,z);
            this.addMerged(line,x,z,colored(pontoon,0x315d6b));
          }
        }
      }
    }
    this.flush(side, new THREE.MeshStandardMaterial({ map:this.tex('concrete_pavement_02_diff.webp'), normalMap:this.tex('concrete_pavement_02_nor.webp'), vertexColors:true, roughness:0.96, side:THREE.DoubleSide }));
    this.flush(road, this.asphaltMat);
    this.flush(line, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }));
  }
  private buildBuildings(data: Data) {
    const walls = new Map<string, THREE.BufferGeometry[]>(), roofs = new Map<string, THREE.BufferGeometry[]>(), wins = new Map<string, THREE.BufferGeometry[]>();
    for (const b of data.buildings) {
      const cx = b.p.reduce((s,p)=>s+p[0],0)/b.p.length, cz = b.p.reduce((s,p)=>s+p[1],0)/b.p.length;
      const color = palette[hash(b.n || `${cx},${cz}`) % palette.length];
      for (let i=0;i<b.p.length;i++) {
        const [x1,z1]=b.p[i], [x2,z2]=b.p[(i+1)%b.p.length];
        const len=Math.hypot(x2-x1,z2-z1); if(len<1)continue;
        this.addMerged(walls,cx,cz,quad(new THREE.Vector3(x1,0,z1),new THREE.Vector3(x2,0,z2),new THREE.Vector3(x2,b.h,z2),new THREE.Vector3(x1,b.h,z1),color,len/9,b.h/9));
        // ground-floor shopfronts, sign band and awning on long facades
        if (len>10 && b.h>7) {
          const dx=(x2-x1)/len,dz=(z2-z1)/len,nx=-dz,nz=dx;
          const outward=(cx-(x1+x2)/2)*nx+(cz-(z1+z2)/2)*nz<0?1:-1;
          const ox=nx*outward,oz=nz*outward, shopColors=[0x0f6f6a,0xb33a2b,0x2456a6,0xd99000,0x5b3a8e,0x1d7a3a];
          const sc=shopColors[hash(`${cx},${cz},${i}`)%shopColors.length];
          this.addMerged(wins,cx,cz,quad(new THREE.Vector3(x1+dx*1+ox*0.09,0.25,z1+dz*1+oz*0.09),new THREE.Vector3(x2-dx*1+ox*0.09,0.25,z2-dz*1+oz*0.09),new THREE.Vector3(x2-dx*1+ox*0.09,3.1,z2-dz*1+oz*0.09),new THREE.Vector3(x1+dx*1+ox*0.09,3.1,z1+dz*1+oz*0.09),0x1d3038));
          this.addMerged(wins,cx,cz,quad(new THREE.Vector3(x1+dx*0.7+ox*0.12,3.15,z1+dz*0.7+oz*0.12),new THREE.Vector3(x2-dx*0.7+ox*0.12,3.15,z2-dz*0.7+oz*0.12),new THREE.Vector3(x2-dx*0.7+ox*0.12,4.05,z2-dz*0.7+oz*0.12),new THREE.Vector3(x1+dx*0.7+ox*0.12,4.05,z1+dz*0.7+oz*0.12),sc));
          this.addMerged(wins,cx,cz,quad(new THREE.Vector3(x1+dx*1+ox*0.1,3.05,z1+dz*1+oz*0.1),new THREE.Vector3(x2-dx*1+ox*0.1,3.05,z2-dz*1+oz*0.1),new THREE.Vector3(x2-dx*1+ox*1.5,2.55,z2-dz*1+oz*1.5),new THREE.Vector3(x1+dx*1+ox*1.5,2.55,z1+dz*1+oz*1.5),sc));
        }
        // window strips per floor on longer facades
        if (len>7) {
          const dx=(x2-x1)/len,dz=(z2-z1)/len,nx=-dz,nz=dx;
          const outward = (cx-(x1+x2)/2)*nx+(cz-(z1+z2)/2)*nz < 0 ? 1 : -1;
          for(let f=1;f*3<b.h-1;f++) for(let d=2;d<len-1;d+=3.2) {
            const wx=x1+dx*d+nx*outward*0.06, wz=z1+dz*d+nz*outward*0.06, y=f*3;
            this.addMerged(wins,cx,cz,quad(new THREE.Vector3(wx-dx*0.55,y,wz-dz*0.55),new THREE.Vector3(wx+dx*0.55,y,wz+dz*0.55),new THREE.Vector3(wx+dx*0.55,y+1.35,wz+dz*0.55),new THREE.Vector3(wx-dx*0.55,y+1.35,wz-dz*0.55),(f+d)%5<2?0x9fc6d8:0x24333d));
            if((hash(`${cx},${f},${d}`)%4)===0){ // balcony slab + rail
              const bx=wx+nx*outward*0.55,bz=wz+nz*outward*0.55;
              this.addMerged(wins,cx,cz,quad(new THREE.Vector3(wx-dx*0.95,y-0.08,wz-dz*0.95),new THREE.Vector3(wx+dx*0.95,y-0.08,wz+dz*0.95),new THREE.Vector3(bx+dx*0.95,y-0.08,bz+dz*0.95),new THREE.Vector3(bx-dx*0.95,y-0.08,bz-dz*0.95),0xb8a88e));
              this.addMerged(wins,cx,cz,quad(new THREE.Vector3(bx-dx*0.95,y-0.05,bz-dz*0.95),new THREE.Vector3(bx+dx*0.95,y-0.05,bz+dz*0.95),new THREE.Vector3(bx+dx*0.95,y+0.85,bz+dz*0.95),new THREE.Vector3(bx-dx*0.95,y+0.85,bz-dz*0.95),0x39434a));
            }
            if((hash(`${cz},${f},${d}`)%5)===0){const ac=new THREE.BoxGeometry(0.85,0.62,0.32);ac.rotateY(Math.atan2(dx,dz));ac.translate(wx+dx*0.95+nx*outward*0.22,y+0.35,wz+dz*0.95+nz*outward*0.22);this.addMerged(wins,cx,cz,colored(ac,0xd8d5cc));}
          }
        }
      }
      try {
        const shape=new THREE.Shape(b.p.map(p=>new THREE.Vector2(p[0],-p[1])));
        const g=new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI/2); g.translate(0,b.h+0.03,0);
        this.addMerged(roofs,cx,cz,colored(g,0x8a7a63));
      } catch {}
      let longest=0,ang=0;
      for(let i=0;i<b.p.length;i++){const [x1,z1]=b.p[i],[x2,z2]=b.p[(i+1)%b.p.length];const l=Math.hypot(x2-x1,z2-z1);if(l>longest){longest=l;ang=Math.atan2(x2-x1,z2-z1);}}
      const ux=Math.sin(ang),uz=Math.cos(ang),vx=uz,vz=-ux;
      const us=b.p.map(p=>(p[0]-cx)*ux+(p[1]-cz)*uz),vs=b.p.map(p=>(p[0]-cx)*vx+(p[1]-cz)*vz);
      const col={x:cx,z:cz,hw:Math.max(1,(Math.max(...vs)-Math.min(...vs))/2),hd:Math.max(1,(Math.max(...us)-Math.min(...us))/2),rot:ang};
      this.colliders.push(col);
      const key=`${Math.floor(cx/120)},${Math.floor(cz/120)}`;
      if(!this.colliderGrid.has(key))this.colliderGrid.set(key,[]); this.colliderGrid.get(key)!.push(col);
    }
    this.flush(walls,new THREE.MeshStandardMaterial({map:this.tex('beige_wall_001_diff.webp'),normalMap:this.tex('beige_wall_001_nor.webp'),vertexColors:true,roughness:0.92,side:THREE.DoubleSide}),true);
    this.flush(roofs,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide}));
    this.flush(wins,new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.35,metalness:0.1,envMapIntensity:0.7,side:THREE.DoubleSide}));
  }
  collidersNear(x:number,z:number){const out:Collider[]=[];for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)out.push(...(this.colliderGrid.get(`${Math.floor(x/120)+i},${Math.floor(z/120)+j}`)||[]));return out;}
  private buildPois(data: Data) {
    const wanted: [string,string,string][] = [
      ['معدية بورفؤاد','⛴️','ferry'],['حديقة فريال','🌴','park'],['ستاد النادي المصري','⚽','stadium'],
      ['جامعة بورسعيد','🎓','university'],['مساكن الصفا','🏘️','district'],['مساكن المروة','🏘️','district'],
      ['الجامع الكبير بورفؤاد','🕌','mosque'],['سوق بورفؤاد الكبير','🛒','market'],['متحف بور سعيد الحربي','🏛️','museum'],
      ['بنزينة التفريعة','⛽','fuel'],['بورفؤاد','🏙️','city'],['بورسعيد','🏙️','city']];
    for(const [name,icon,kind] of wanted){
      const p=data.pois.find(q=>q.n===name) || data.pois.find(q=>q.n.includes(name));
      if(p)this.pois.push({name,x:p.x,z:p.z,icon,kind});
    }
    this.pois.push(
      {name:'كوبري النصر العائم',x:-80,z:4035,icon:'🌉',kind:'bridge'},
      {name:'مبنى هيئة قناة السويس',x:560,z:250,icon:'🏛️',kind:'landmark'},
      {name:'فنار بورسعيد',x:250,z:-180,icon:'🗼',kind:'landmark'},
      {name:'ميدان الشهداء المسلة',x:-250,z:-80,icon:'🗽',kind:'square'},
      {name:'مطار بورسعيد الجميل',x:-6188,z:-1595,icon:'✈️',kind:'airport'},
      {name:'منفذ الرسوة',x:-500,z:3900,icon:'🛂',kind:'outlet'},
      {name:'منفذ النصر',x:200,z:4300,icon:'🛂',kind:'outlet'},
      {name:'ساحة مصر',x:650,z:-650,icon:'🇪🇬',kind:'square'});
  }
  private sign(text:string,x:number,y:number,z:number,scale=1){
    const c=document.createElement('canvas');c.width=1024;c.height=192;const ctx=c.getContext('2d')!;
    ctx.fillStyle='#073b4c';ctx.fillRect(0,0,1024,192);ctx.strokeStyle='#f4c95d';ctx.lineWidth=10;ctx.strokeRect(8,8,1008,176);
    ctx.fillStyle='#fff';ctx.font='900 82px Tahoma, Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,512,100);
    const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
    const m=new THREE.Mesh(new THREE.PlaneGeometry(18*scale,3.4*scale),new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide}));
    m.position.set(x,y,z);this.chunkGroup(x,z).add(m);return m;
  }
  private box(x:number,y:number,z:number,w:number,h:number,d:number,color:number,ry=0){
    const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshStandardMaterial({color,roughness:0.85}));
    m.position.set(x,y,z);m.rotation.y=ry;m.castShadow=true;m.receiveShadow=true;this.chunkGroup(x,z).add(m);return m;
  }
  private buildLandmarks(data:Data){
    // Lighthouse: octagonal tapered tower
    const lh=new THREE.Mesh(new THREE.CylinderGeometry(3.2,5,56,8),new THREE.MeshStandardMaterial({color:0xe8e2d4,roughness:0.9}));
    lh.position.set(250,28,-180);lh.castShadow=true;this.chunkGroup(250,-180).add(lh);
    this.box(250,58,-180,8,5,8,0x24404d);this.sign('فنار بورسعيد',250,8,-165,0.8);
    // Suez Canal Authority: long block + 3 green domes
    this.box(560,11,250,64,22,24,0xe9dfc9);
    for(const dx of [-20,0,20]){const dome=new THREE.Mesh(new THREE.SphereGeometry(8,20,12,0,Math.PI*2,0,Math.PI/2),new THREE.MeshStandardMaterial({color:0x2e7d6b,roughness:0.55}));dome.position.set(560+dx,22,250);this.chunkGroup(560,250).add(dome);}
    this.sign('هيئة قناة السويس',560,14,235,1.2);
    // Martyrs memorial obelisk + flame
    const ob=new THREE.Mesh(new THREE.CylinderGeometry(1.2,3.4,34,4),new THREE.MeshStandardMaterial({color:0x777d82,roughness:0.7}));
    ob.position.set(-250,17,-80);ob.rotation.y=Math.PI/4;this.chunkGroup(-250,-80).add(ob);
    const flame=new THREE.Mesh(new THREE.ConeGeometry(2,6,12),new THREE.MeshStandardMaterial({color:0xff8c42,emissive:0xff6b1a,emissiveIntensity:2}));
    flame.position.set(-250,37,-80);this.chunkGroup(-250,-80).add(flame);this.sign('ميدان الشهداء',-250,7,-62,0.9);
    // Ferry: moving vessel across canal at Port Fouad terminal latitude
    this.ferry=new THREE.Group();
    const hull=new THREE.Mesh(new THREE.BoxGeometry(42,4,16),new THREE.MeshStandardMaterial({color:0x24566b,roughness:0.6}));hull.position.y=1;this.ferry.add(hull);
    const deck=new THREE.Mesh(new THREE.BoxGeometry(36,5,12),new THREE.MeshStandardMaterial({color:0xf2f0e8,roughness:0.8}));deck.position.y=5.5;this.ferry.add(deck);
    const bridge=new THREE.Mesh(new THREE.BoxGeometry(10,5,10),new THREE.MeshStandardMaterial({color:0x173f52,roughness:0.6}));bridge.position.set(10,10,0);this.ferry.add(bridge);
    this.ferry.position.set(650,0,1145);this.group.add(this.ferry);
    this.sign('معدية بورفؤاد',760,10,1120,1);this.sign('معدية بورسعيد',520,10,1120,1);
    this.sign('كوبري النصر العائم',-80,12,3980,1.3);
    this.sign('جامعة بورسعيد',-2754,16,660,1.2);
    this.sign('ستاد النادي المصري',-1297,16,-690,1.2);
    this.sign('مساكن الصفا',-3641,14,1704,1);this.sign('مساكن المروة',-4005,14,1180,1);
    // Airport runway + terminal (El Gamil, west)
    const runway=new THREE.Mesh(new THREE.PlaneGeometry(2349,45),this.asphaltMat);
    runway.rotation.x=-Math.PI/2;runway.rotation.z=-0.275;runway.position.set(-6188,0.08,-1595);this.chunkGroup(-6188,-1595).add(runway);
    this.sign('مطار بورسعيد الجميل',-6188,18,-1450,1.4);
    // Big ship in canal
    this.ship=new THREE.Group();
    const sh=new THREE.Mesh(new THREE.BoxGeometry(34,12,260),new THREE.MeshStandardMaterial({color:0x7a2e2e,roughness:0.7}));sh.position.y=4;this.ship.add(sh);
    for(let i=0;i<7;i++){const cont=new THREE.Mesh(new THREE.BoxGeometry(28,10,30),new THREE.MeshStandardMaterial({color:[0x2e6f8e,0xc96f2e,0x3f7d4e,0x8e2e4f][i%4],roughness:0.8}));cont.position.set(0,15,-95+i*32);this.ship.add(cont);}
    const tower=new THREE.Mesh(new THREE.BoxGeometry(28,34,24),new THREE.MeshStandardMaterial({color:0xf0ede4,roughness:0.8}));tower.position.set(0,24,112);this.ship.add(tower);
    this.ship.position.set(760,0,-1800);this.group.add(this.ship);
  }
  private buildFurniture(data:Data){
    const poles=new Map<string,THREE.BufferGeometry[]>(),heads=new Map<string,THREE.BufferGeometry[]>(),palms=new Map<string,THREE.BufferGeometry[]>();
    let count=0;
    for(const r of data.roads){
      if(!['primary','secondary','tertiary','trunk'].includes(r.c))continue;
      for(let i=0;i<r.p.length-1;i++){
        const [x1,z1]=r.p[i],[x2,z2]=r.p[i+1],len=Math.hypot(x2-x1,z2-z1);
        for(let d=18;d<len;d+=42){
          const x=x1+(x2-x1)*d/len,z=z1+(z2-z1)*d/len,side=(count++%2?1:-1),nx=-(z2-z1)/len*side*(r.w/2+1.4),nz=(x2-x1)/len*side*(r.w/2+1.4);
          const pole=new THREE.CylinderGeometry(0.09,0.13,7.5,6);pole.translate(x+nx,3.75,z+nz);this.addMerged(poles,x,z,colored(pole,0x3d454c));
          const head=new THREE.BoxGeometry(1.7,0.22,0.5);head.rotateY(Math.atan2(x2-x1,z2-z1));head.translate(x+nx*0.82,7.55,z+nz*0.82);this.addMerged(heads,x,z,colored(head,0xffffff));
          if(count%3===0){const trunk=new THREE.CylinderGeometry(0.16,0.24,6.5,6);trunk.translate(x-nx,3.25,z-nz);this.addMerged(palms,x,z,colored(trunk,0x7a5c3e));
            for(let f=0;f<9;f++){const a=f/9*Math.PI*2;const frond=new THREE.ConeGeometry(0.42,3.4,4);frond.scale(1,1,0.18);frond.rotateZ(1.15);frond.rotateY(a);frond.translate(x-nx+Math.cos(a)*1.35,7.15,z-nz-Math.sin(a)*1.35);this.addMerged(palms,x,z,colored(frond,f%2?0x3e7d44:0x4c8a4a));}}
        }
      }
    }
    this.flush(poles,new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.7}));
    this.flush(heads,this.lampMat);
    this.flush(palms,new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.95}),true);
  }
  groundHeight(_x:number,_z:number){return 0;}
  route(fromX:number,fromZ:number,toX:number,toZ:number){
    const nearest=(x:number,z:number)=>{let best=0,bd=1e18;for(const n of this.nodes){const d=(n.x-x)**2+(n.z-z)**2;if(d<bd){bd=d;best=n.id;}}return best;};
    const start=nearest(fromX,fromZ),goal=nearest(toX,toZ);
    const dist=new Map<number,number>([[start,0]]),prev=new Map<number,number>(),seen=new Set<number>();
    const heap:[number,number][]=[[0,start]];
    while(heap.length){
      heap.sort((a,b)=>a[0]-b[0]);const [d,cur]=heap.shift()!;if(seen.has(cur))continue;seen.add(cur);if(cur===goal)break;
      for(const nb of this.adjacency.get(cur)||[]){const a=this.nodes[cur],b=this.nodes[nb];const nd=d+Math.hypot(a.x-b.x,a.z-b.z);
        if(nd<(dist.get(nb)??Infinity)){dist.set(nb,nd);prev.set(nb,cur);heap.push([nd,nb]);}}
    }
    const ids:number[]=[];let cur=goal;while(cur!==undefined){ids.unshift(cur);if(cur===start)break;cur=prev.get(cur)!;if(cur===undefined)break;}
    return [new THREE.Vector3(fromX,0.4,fromZ),...ids.map(id=>new THREE.Vector3(this.nodes[id].x,0.4,this.nodes[id].z)),new THREE.Vector3(toX,0.4,toZ)];
  }
  trafficLightState(time:number){const c=time%18;return c<7?'green':c<9?'yellow':'red';}
  setWet(wet:boolean){this.asphaltMat.roughness=wet?0.38:0.94;this.asphaltMat.envMapIntensity=wet?0.95:0.25;}
  update(dt:number,time:number,night:number){
    for(const g of this.chunks.values()){
      const d=Math.hypot(g.userData.cx-this.focus.x,g.userData.cz-this.focus.z);
      g.visible=d<1150;
    }
    if(this.ferry){const t=(Math.sin(time*0.045)+1)/2;this.ferry.position.x=560+t*300;this.ferry.position.y=Math.sin(time*0.9)*0.12;this.ferry.rotation.y=Math.cos(time*0.045)>0?0:Math.PI;}
    if(this.ship){this.ship.position.z=-2600+((time*9)%6200);this.ship.position.y=Math.sin(time*0.5)*0.15;}
    this.lampMat.emissiveIntensity=0.15+night*2.8;
  }
}
