import bpy, os, math, json
from mathutils import Vector, Matrix

BASE=os.path.expanduser('~/workspace/projects/mashwar-almahrousa')
SRC=os.path.join(BASE,'assets-source/sketchfab')
OUT=os.path.join(BASE,'public/assets/models/raw')
os.makedirs(OUT,exist_ok=True)
manifest=[]

def reset_import(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC,name,'scene.gltf'))

def descendants(ob):
    out=[ob]
    for c in ob.children: out.extend(descendants(c))
    return out

def bbox(objects):
    mins=Vector((1e9,1e9,1e9)); maxs=Vector((-1e9,-1e9,-1e9))
    for ob in objects:
        if ob.type!='MESH': continue
        for c in ob.bound_box:
            v=ob.matrix_world@Vector(c)
            mins=Vector(map(min,mins,v)); maxs=Vector(map(max,maxs,v))
    return mins,maxs

def set_material_color(mat,color,roughness=None,metallic=None,remove_texture=True):
    if not mat or not mat.use_nodes: return
    for node in mat.node_tree.nodes:
        if node.type=='BSDF_PRINCIPLED':
            inp=node.inputs.get('Base Color')
            if inp:
                if remove_texture:
                    for link in list(inp.links): mat.node_tree.links.remove(link)
                inp.default_value=(*color,1)
            if roughness is not None and node.inputs.get('Roughness'): node.inputs['Roughness'].default_value=roughness
            if metallic is not None and node.inputs.get('Metallic'): node.inputs['Metallic'].default_value=metallic

def image_material(name,path,emission=0.0):
    mat=bpy.data.materials.new(name); mat.use_nodes=True
    bsdf=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    tex=mat.node_tree.nodes.new('ShaderNodeTexImage'); tex.image=bpy.data.images.load(path)
    mat.node_tree.links.new(tex.outputs['Color'],bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value=0.42
    if emission:
        # Blender 4/5 principled emission inputs
        if bsdf.inputs.get('Emission Color'):
            mat.node_tree.links.new(tex.outputs['Color'],bsdf.inputs['Emission Color'])
            bsdf.inputs['Emission Strength'].default_value=emission
    return mat

def add_box(name,loc,dims,mat,parent,rot=(0,0,0)):
    bpy.ops.mesh.primitive_cube_add(location=loc,rotation=rot)
    ob=bpy.context.object; ob.name=name; ob.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if mat: ob.data.materials.append(mat)
    ob.parent=parent; ob.matrix_parent_inverse=parent.matrix_world.inverted()
    return ob

def add_plane(name,loc,dims,mat,parent,rot):
    bpy.ops.mesh.primitive_plane_add(location=loc,rotation=rot)
    ob=bpy.context.object; ob.name=name; ob.dimensions=(dims[0],dims[1],0)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if mat: ob.data.materials.append(mat)
    ob.parent=parent; ob.matrix_parent_inverse=parent.matrix_world.inverted()
    return ob

def export_selected(out_name,objects,rotate_z=0.0,scale=1.0,extra=None):
    # remove duplicates, keep only roots among selected (descendants included by export selection)
    selected=[]
    seen=set()
    for ob in objects:
        if ob.name not in seen:
            selected.append(ob); seen.add(ob.name)
    # create export root and parent top selected preserving world transform
    root=bpy.data.objects.new(out_name+'_root',None)
    bpy.context.scene.collection.objects.link(root)
    top=[]
    selected_set=set(selected)
    for ob in selected:
        anc=[]; q=ob.parent
        while q:
            anc.append(q); q=q.parent
        if not any(parent in selected_set for parent in anc):
            top.append(ob)
    for ob in top:
        mw=ob.matrix_world.copy(); ob.parent=root; ob.matrix_parent_inverse=Matrix.Identity(4); ob.matrix_world=mw
    if extra: extra(root)
    allobs=descendants(root)
    mins,maxs=bbox(allobs); center=(mins+maxs)/2
    # rotate around center, scale around center/ground, then center x/y and ground z
    m=(Matrix.Translation(Vector((-center.x,-center.y,-mins.z))) @
       Matrix.Scale(scale,4) @
       Matrix.Rotation(rotate_z,4,'Z') @
       Matrix.Translation(Vector((-center.x,-center.y,-mins.z))))
    # The above double-translates when scale/rotate; build correctly:
    m=(Matrix.Translation(Vector((0,0,0))) @
       Matrix.Scale(scale,4) @ Matrix.Rotation(rotate_z,4,'Z') @
       Matrix.Translation(Vector((-center.x,-center.y,-mins.z))))
    root.matrix_world=m
    bpy.context.view_layer.update()
    mins,maxs=bbox(descendants(root)); dims=maxs-mins
    tris=sum(sum(len(p.vertices)-2 for p in ob.data.polygons) for ob in descendants(root) if ob.type=='MESH')
    bpy.ops.object.select_all(action='DESELECT')
    for ob in descendants(root): ob.select_set(True)
    bpy.context.view_layer.objects.active=root
    path=os.path.join(OUT,out_name+'.glb')
    bpy.ops.export_scene.gltf(filepath=path,export_format='GLB',use_selection=True,export_apply=False,export_yup=True)
    info={'name':out_name,'file':path,'tris':tris,'dims':[round(float(x),3) for x in dims],'bytes':os.path.getsize(path)}
    manifest.append(info); print('EXPORT',json.dumps(info))
    return info

def remove_matching(words):
    for ob in list(bpy.context.scene.objects):
        if any(w.lower() in ob.name.lower() for w in words):
            bpy.data.objects.remove(ob,do_unlink=True)

def rename_vehicle_parts():
    for ob in bpy.context.scene.objects:
        low=ob.name.lower()
        if 'steering_wheel' in low and ob.type=='EMPTY': ob.name='steering_wheel'
        if 'wheel' in low and ob.type=='EMPTY':
            for code in ['fl','fr','rl','rr']:
                if '_'+code in low or low.endswith(code): ob.name='wheel_'+code.upper()

def all_objects():
    return list(bpy.context.scene.objects)

def principal_angle(objects):
    pts=[]
    for ob in objects:
        if ob.type=='MESH':
            pts.extend([ob.matrix_world@Vector(c) for c in ob.bound_box])
    cx=sum(p.x for p in pts)/len(pts); cy=sum(p.y for p in pts)/len(pts)
    sxx=sum((p.x-cx)**2 for p in pts); syy=sum((p.y-cy)**2 for p in pts); sxy=sum((p.x-cx)*(p.y-cy) for p in pts)
    angle=0.5*math.atan2(2*sxy,sxx-syy)
    # principal axis angle; choose axis with larger variance
    var1=sxx*math.cos(angle)**2+2*sxy*math.sin(angle)*math.cos(angle)+syy*math.sin(angle)**2
    var2=sxx*math.sin(angle)**2-2*sxy*math.sin(angle)*math.cos(angle)+syy*math.cos(angle)**2
    if var2>var1: angle+=math.pi/2
    return -angle  # rotate axis to +X

# Hero Kiri -> white Egyptian taxi
reset_import('kiri-sedan'); remove_matching(['badges','numberplate']); rename_vehicle_parts()
for mat in bpy.data.materials:
    if 'kiri86_Bodymat' in mat.name: set_material_color(mat,(0.92,0.93,0.94),0.32,0.08)
def hero_extra(root):
    sign_mat=image_material('taxi_sign_mat',os.path.join(BASE,'assets-source/generated/taxi-sign.png'),0.55)
    plate_mat=image_material('egypt_plate_mat',os.path.join(BASE,'assets-source/generated/egypt-plate.png'),0)
    add_box('taxi_roof_sign',( -0.18,0,1.43),(0.16,0.62,0.20),sign_mat,root)
    add_plane('plate_front',(2.17,0,0.42),(0.52,0.16),plate_mat,root,(math.radians(90),0,math.radians(90)))
    add_plane('plate_rear',(-2.17,0,0.55),(0.52,0.16),plate_mat,root,(math.radians(90),0,math.radians(-90)))
export_selected('hero-taxi',all_objects(),extra=hero_extra)

# Canyon classic taxi, black Egyptian classic
reset_import('canyon-taxi'); remove_matching(['badges','numberplate']); rename_vehicle_parts()
for mat in bpy.data.materials:
    if 'Canyon75_Bodymat' in mat.name: set_material_color(mat,(0.035,0.04,0.045),0.30,0.12)
def canyon_extra(root):
    plate_mat=image_material('egypt_plate_mat',os.path.join(BASE,'assets-source/generated/egypt-plate.png'),0)
    add_plane('plate_front',(2.67,0,0.48),(0.52,0.16),plate_mat,root,(math.radians(90),0,math.radians(90)))
    add_plane('plate_rear',(-2.67,0,0.55),(0.52,0.16),plate_mat,root,(math.radians(90),0,math.radians(-90)))
export_selected('classic-taxi',all_objects(),scale=0.88,extra=canyon_extra)

# Riverside sedan traffic / unlockable
reset_import('riverside-sedan'); remove_matching(['badges','numberplate','bd002']); rename_vehicle_parts()
export_selected('riverside-sedan',all_objects(),scale=1.04)

# Pickup
reset_import('pickup'); remove_matching(['badges','numberplate']); rename_vehicle_parts()
export_selected('pickup',all_objects())

# Tuk tuk: front is? bbox length Y; rotate so length X. Trial orientation checked in render.
reset_import('autorickshaw')
export_selected('tuk-tuk',all_objects(),rotate_z=math.radians(-90))

# Generic passenger pack split
passenger_groups={
 'traffic-compact':['Compact Body','Wheel_C','Wheel_C001','Wheel_C002','Wheel_C003'],
 'traffic-coupe':['Coupe Body','Wheel_F','Wheel_F001','Wheel_F002','Wheel_F003'],
 'traffic-hatchback':['Hatchback Body','Wheel_B','Wheel_B001','Wheel_B002','Wheel_B003'],
 'traffic-minivan':['minivan body','Wheel_D','Wheel_D001','Wheel_D002','Wheel_D003'],
 'traffic-offroad':['Offroad Body','Wheel_G','Wheel_G001','Wheel_G001.001','Wheel_G002'],
 'traffic-pickup':['Pickup Body','Wheel_E','Wheel_E001','Wheel_E002','Wheel_E003'],
 'traffic-sedan':['Sedan Body','Wheel_A','Wheel_A001','Wheel_A002','Wheel_A003'],
 'traffic-sport':['Sport body','Wheel_H','Wheel_H001','Wheel_H002','Wheel_H003'],
 'traffic-suv':['SUV Body','Wheel_E.001','Wheel_E001.001','Wheel_E002.001','Wheel_E003.001'],
 'traffic-wagon':['Wagon Body','Wheel_A.001','Wheel_A001.001','Wheel_A002.001','Wheel_A003.001'],
}
for out,names in passenger_groups.items():
    reset_import('generic-passenger-pack')
    objs=[]
    for n in names:
        ob=bpy.data.objects.get(n)
        if ob: objs.extend(descendants(ob))
    for ob in objs:
        if ob.name.startswith('Wheel_') and ob.type=='EMPTY': ob.name='wheel_'+ob.name
    export_selected(out,objs,rotate_z=principal_angle(objs))

# Civil pack split
civil_groups={
 'city-bus':['citybus'],'ambulance':['ambulance'],'police-sedan':['police_sedan'],'civil-taxi':['taxi'],
 'post-van':['postvan'],'service-truck':['rdservtruck'],'garbage-truck':['garbage_truck'],
 'tow-truck':['towtruck'],'fire-truck':['fire_truck'],'school-bus':['school_bus']
}
# ambulance/school bus roots are generic Object_ parents; find by mesh prefix parent chain
for out,names in civil_groups.items():
    reset_import('generic-civil-pack'); objs=[]
    for n in names:
        ob=bpy.data.objects.get(n)
        if ob: objs.extend(descendants(ob))
        else:
            # collect meshes whose name starts with group prefix
            prefix=n.replace('-','_')
            for cand in bpy.context.scene.objects:
                if cand.name.startswith(prefix+'_'): objs.append(cand)
    export_selected(out,objs,rotate_z=principal_angle(objs))

# County minibus: scale 100, remove logos, decimate
reset_import('county-minibus'); remove_matching(['logo'])
for ob in bpy.context.scene.objects:
    if ob.type=='MESH':
        mod=ob.modifiers.new('decimate','DECIMATE'); mod.ratio=0.38
        bpy.context.view_layer.objects.active=ob
        try: bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception: pass
export_selected('county-minibus',all_objects(),rotate_z=math.radians(-90),scale=100)

# Palms split
for i in range(1,5):
    reset_import('palm-trees'); objs=[]
    for n in [f'Bark_{i}',f'Leaf_{i}']:
        ob=bpy.data.objects.get(n)
        if ob: objs.extend(descendants(ob))
    export_selected(f'palm-{i}',objs,scale=1.55)

# Kiosks variants (exclude base/ads panels)
for out,n in [('kiosk-small','ADS-Space_0'),('kiosk-wide','ADS-Space.001_1'),('kiosk-long','ADS-Space.002_2')]:
    reset_import('kiosk-pack'); ob=bpy.data.objects.get(n)
    export_selected(out,descendants(ob) if ob else [])

# Modern city distant skyline, cm -> m then shrink
reset_import('modern-city-block')
export_selected('distant-city',all_objects(),scale=0.004)

json.dump(manifest,open(os.path.join(BASE,'docs/model-manifest-raw.json'),'w'),indent=2)
print('DONE',len(manifest))
