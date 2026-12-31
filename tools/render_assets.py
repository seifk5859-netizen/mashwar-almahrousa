import bpy, os, math
from mathutils import Vector
root=os.path.expanduser('~/workspace/projects/mashwar-almahrousa/assets-source/sketchfab')
out=os.path.expanduser('~/workspace/projects/mashwar-almahrousa/art/previews')
os.makedirs(out,exist_ok=True)
for name in sorted(os.listdir(root)):
    path=os.path.join(root,name,'scene.gltf')
    if not os.path.isfile(path): continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    mins=Vector((1e9,1e9,1e9)); maxs=Vector((-1e9,-1e9,-1e9))
    for ob in bpy.context.scene.objects:
        if ob.type=='MESH':
            for c in ob.bound_box:
                v=ob.matrix_world @ Vector(c)
                mins=Vector(map(min,mins,v)); maxs=Vector(map(max,maxs,v))
    center=(mins+maxs)/2; size=maxs-mins; radius=max(size.length/2,0.1)
    # ground
    bpy.ops.mesh.primitive_plane_add(size=radius*4,location=(center.x,center.y,mins.z-0.01))
    ground=bpy.context.object
    mat=bpy.data.materials.new('ground'); mat.diffuse_color=(0.32,0.34,0.36,1); ground.data.materials.append(mat)
    # sun
    bpy.ops.object.light_add(type='SUN',location=center+Vector((radius,radius,radius*2)))
    sun=bpy.context.object; sun.data.energy=4; sun.rotation_euler=(math.radians(45),0,math.radians(35))
    bpy.ops.object.light_add(type='AREA',location=center+Vector((-radius*1.5,-radius*1.5,radius*1.5)))
    area=bpy.context.object; area.data.energy=800; area.data.size=radius*2
    area.rotation_euler=(Vector((center.x,center.y,center.z))-area.location).to_track_quat('-Z','Y').to_euler()
    bpy.ops.object.camera_add(location=center+Vector((radius*1.7,-radius*1.7,radius*1.05)))
    cam=bpy.context.object; bpy.context.scene.camera=cam
    cam.rotation_euler=(Vector((center.x,center.y,center.z))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.lens=42; cam.data.clip_end=radius*20
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.samples=12
    scene.cycles.device='CPU'
    scene.cycles.use_denoising=True
    scene.render.resolution_x=720; scene.render.resolution_y=450
    scene.render.filepath=os.path.join(out,name+'.png')
    scene.world=bpy.data.worlds.new('world'); scene.world.color=(0.62,0.72,0.82)
    bpy.ops.render.render(write_still=True)
    print('RENDERED',name,scene.render.filepath)
