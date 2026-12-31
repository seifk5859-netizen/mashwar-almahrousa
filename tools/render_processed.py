import bpy,os,math
from mathutils import Vector
root=os.path.expanduser('~/workspace/projects/mashwar-almahrousa/public/assets/models/raw')
out=os.path.expanduser('~/workspace/projects/mashwar-almahrousa/art/previews/processed')
os.makedirs(out,exist_ok=True)
for fn in sorted(os.listdir(root)):
 if not fn.endswith('.glb') or fn=='distant-city.glb': continue
 bpy.ops.wm.read_factory_settings(use_empty=True)
 bpy.ops.import_scene.gltf(filepath=os.path.join(root,fn))
 mins=Vector((1e9,1e9,1e9)); maxs=Vector((-1e9,-1e9,-1e9))
 for ob in bpy.context.scene.objects:
  if ob.type=='MESH':
   for c in ob.bound_box:
    v=ob.matrix_world@Vector(c); mins=Vector(map(min,mins,v)); maxs=Vector(map(max,maxs,v))
 center=(mins+maxs)/2; radius=max((maxs-mins).length/2,0.5)
 bpy.ops.mesh.primitive_plane_add(size=radius*4,location=(center.x,center.y,mins.z-0.01))
 g=bpy.context.object; m=bpy.data.materials.new('g'); m.diffuse_color=(0.35,0.37,0.39,1); g.data.materials.append(m)
 # red arrow toward +X (intended front)
 bpy.ops.mesh.primitive_cone_add(radius1=0.12,depth=0.55,location=(maxs.x+0.45,center.y,0.25),rotation=(0,math.radians(90),0))
 a=bpy.context.object; am=bpy.data.materials.new('red'); am.diffuse_color=(1,0,0,1); a.data.materials.append(am)
 bpy.ops.object.light_add(type='SUN',location=center+Vector((radius,radius,radius*2)))
 sun=bpy.context.object; sun.data.energy=4; sun.rotation_euler=(math.radians(45),0,math.radians(35))
 bpy.ops.object.camera_add(location=center+Vector((radius*1.55,-radius*1.55,radius*0.95)))
 cam=bpy.context.object; bpy.context.scene.camera=cam
 cam.rotation_euler=(Vector((center.x,center.y,center.z))-cam.location).to_track_quat('-Z','Y').to_euler(); cam.data.lens=42; cam.data.clip_end=radius*20
 sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=10; sc.cycles.device='CPU'; sc.cycles.use_denoising=True
 sc.render.resolution_x=640; sc.render.resolution_y=400; sc.render.filepath=os.path.join(out,fn[:-4]+'.png')
 sc.world=bpy.data.worlds.new('w'); sc.world.color=(0.62,0.72,0.82)
 bpy.ops.render.render(write_still=True); print('RENDERED',fn)
