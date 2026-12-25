"""Turns downloaded scans into light game meshes: joins, splits variants, decimates, re-centres, exports GLB without textures."""
import bpy, sys, math, json, random
from mathutils import Vector, Matrix
def reset(): bpy.ops.wm.read_factory_settings(use_empty=True)
def load(name):
    reset(); bpy.ops.import_scene.gltf(filepath=f'raw/{name}/{name}.gltf')
    return [o for o in bpy.context.scene.objects if o.type=='MESH']
def tris(o): return sum(len(p.vertices)-2 for p in o.data.polygons)
