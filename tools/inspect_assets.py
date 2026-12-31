import bpy, os, sys
from mathutils import Vector
root=os.path.expanduser('~/workspace/projects/mashwar-almahrousa/assets-source/sketchfab')
for name in sorted(os.listdir(root)):
    path=os.path.join(root,name,'scene.gltf')
    if not os.path.isfile(path): continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    mins=Vector((1e9,1e9,1e9)); maxs=Vector((-1e9,-1e9,-1e9)); tris=0
    tops=[]
    for ob in bpy.context.scene.objects:
        if ob.parent is None: tops.append(ob.name)
        if ob.type=='MESH':
            tris += sum(len(p.vertices)-2 for p in ob.data.polygons)
            for c in ob.bound_box:
                v=ob.matrix_world @ Vector(c)
                mins.x=min(mins.x,v.x); mins.y=min(mins.y,v.y); mins.z=min(mins.z,v.z)
                maxs.x=max(maxs.x,v.x); maxs.y=max(maxs.y,v.y); maxs.z=max(maxs.z,v.z)
    dims=maxs-mins
    print(f"ASSET {name} objects={len(bpy.context.scene.objects)} tris={tris} dims={dims.x:.2f}x{dims.y:.2f}x{dims.z:.2f} min={mins.x:.2f},{mins.y:.2f},{mins.z:.2f} max={maxs.x:.2f},{maxs.y:.2f},{maxs.z:.2f} tops={tops}")
    # meaningful named objects, excluding generic Object_
    names=[]
    for ob in bpy.context.scene.objects:
        if not ob.name.startswith('Object_') and ob.name not in ('Sketchfab_model','RootNode') and not ob.name.endswith('.fbx'):
            names.append(ob.name)
    print(' NAMES', ' | '.join(names[:80]))
