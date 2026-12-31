import bpy, os, math
from mathutils import Vector
ROOT=os.path.abspath('assets-source/sketchfab-portsaid')
OUT=os.path.abspath('assets-source/processed-raw'); os.makedirs(OUT,exist_ok=True)
PREV=os.path.abspath('art/previews/egypt-cars'); os.makedirs(PREV,exist_ok=True)
CARS={'verna':4.25,'optra':4.5,'lanos':4.23,'fiat128':3.85,'cerato':4.64,'tiggo8':4.72,'corolla2020':4.63,'portsaid-hiace':5.38}
for name,length in CARS.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT,name,'scene.gltf'))
    # delete badges/logos/plates by name
    for o in list(bpy.data.objects):
        if any(k in o.name.lower() for k in ('logo','badge','emblem','plate','license')):
            bpy.data.objects.remove(o,do_unlink=True)
    meshes=[o for o in bpy.data.objects if o.type=='MESH']
    # world bbox
    pts=[]
    for o in meshes: pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn=Vector((min(p.x for p in pts),min(p.y for p in pts),min(p.z for p in pts)))
    mx=Vector((max(p.x for p in pts),max(p.y for p in pts),max(p.z for p in pts)))
    dims=mx-mn
    # rotate length to X if Y longest
    root=bpy.data.objects.new('root',None); bpy.context.collection.objects.link(root)
    for o in bpy.data.objects:
        if o.parent is None and o is not root:o.parent=root
    if dims.y>dims.x: root.rotation_euler.z=math.radians(90); dims=Vector((dims.y,dims.x,dims.z))
    scale=length/max(dims.x,0.001); root.scale=(scale,scale,scale)
    bpy.context.view_layer.update()
    pts=[]
    for o in meshes: pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn=Vector((min(p.x for p in pts),min(p.y for p in pts),min(p.z for p in pts)))
    mx=Vector((max(p.x for p in pts),max(p.y for p in pts),max(p.z for p in pts)))
    root.location.x-=(mn.x+mx.x)/2; root.location.y-=(mn.y+mx.y)/2; root.location.z-=mn.z
    bpy.context.view_layer.update()
    # remove studio props far from car centre (cerato balls/ring)
    for o in list(meshes):
        pts=[o.matrix_world @ Vector(corner) for corner in o.bound_box]
        c=sum(pts,Vector())/len(pts)
        if name!='tiggo8' and max(abs(c.x),abs(c.y))>length*0.75:
            bpy.data.objects.remove(o,do_unlink=True)
    meshes=[o for o in bpy.data.objects if o.type=='MESH']
    # original blank badge covers over manufacturer logos front/rear
    for sx in (1,-1):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.11,depth=0.035,location=(sx*(length/2+0.01),0,0.68 if name!='portsaid-hiace' else 0.95),rotation=(0,math.radians(90),0))
        cover=bpy.context.object;cover.name='egypt_badge_cover'
        mat=bpy.data.materials.new('badge_cover');mat.use_nodes=True;mat.node_tree.nodes['Principled BSDF'].inputs[0].default_value=(0.08,0.1,0.12,1);cover.data.materials.append(mat)
    meshes=[o for o in bpy.data.objects if o.type=='MESH']
    tris=sum(len(o.data.polygons) for o in meshes)
    target=26000 if name in ('tiggo8','corolla2020','portsaid-hiace') else 16000
    if tris>target:
        ratio=target/tris
        for o in meshes:
            if len(o.data.polygons)>800:
                mod=o.modifiers.new('dec','DECIMATE');mod.ratio=max(0.02,ratio)
                bpy.context.view_layer.objects.active=o
                try:bpy.ops.object.modifier_apply(modifier=mod.name)
                except:pass
    tris2=sum(len(o.data.polygons) for o in meshes)
    print(name,'dims',tuple(round(v,2) for v in dims),'tris',tris,'->',tris2,'objects',len(meshes))
    # render
    scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=16;scene.cycles.device='CPU'
    scene.render.resolution_x=640;scene.render.resolution_y=400;scene.render.filepath=os.path.join(PREV,name+'.png')
    cam=bpy.data.cameras.new('cam');cam.lens=45;co=bpy.data.objects.new('cam',cam);scene.collection.objects.link(co);scene.camera=co
    co.location=(length*0.95,-length*0.95,length*0.55)
    direction=Vector((0,0,0.7))-co.location;co.rotation_euler=direction.to_track_quat('-Z','Y').to_euler()
    sun=bpy.data.lights.new('sun','SUN');sun.energy=4;so=bpy.data.objects.new('sun',sun);scene.collection.objects.link(so);so.rotation_euler=(math.radians(50),0,math.radians(35))
    world=bpy.data.worlds.new('w');world.use_nodes=True;world.node_tree.nodes['Background'].inputs[0].default_value=(0.65,0.78,0.88,1);world.node_tree.nodes['Background'].inputs[1].default_value=0.7;scene.world=world
    bpy.ops.render.render(write_still=True)
    # remove camera/sun/root empties keep meshes
    for o in list(bpy.data.objects):
        if o.type!='MESH':bpy.data.objects.remove(o,do_unlink=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT,name+'.glb'),export_format='GLB',export_apply=True)
