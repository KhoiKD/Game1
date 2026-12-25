"""Collects the simplified scans into one scene: welds, makes far versions, keeps one UV set."""
import bpy, glob, os
bpy.ops.wm.read_factory_settings(use_empty=True)
for f in sorted(glob.glob('work/*.glb')): bpy.ops.import_scene.gltf(filepath=f)
obs={o.name:o for o in bpy.context.scene.objects if o.type=='MESH'}
def tris(o): return sum(len(p.vertices)-2 for p in o.data.polygons)
def pick(o): bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
def weld(o,d):
    pick(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=d); bpy.ops.object.mode_set(mode='OBJECT')
def cut(o,t):
    if tris(o)<=t: return
    pick(o); m=o.modifiers.new('d','DECIMATE'); m.ratio=t/tris(o); m.use_collapse_triangulate=True; bpy.ops.object.modifier_apply(modifier=m.name)
def copy(o,name): c=o.copy(); c.data=o.data.copy(); c.name=name; c.data.name=name; bpy.context.collection.objects.link(c); return c
size=lambda o: max(o.dimensions)
for n in ('limbs_near','limbs_far','trunk_near','trunk_far'): weld(obs[n],size(obs[n])*1e-5)
cut(obs['limbs_near'],7000); cut(obs['limbs_far'],1800); cut(obs['trunk_far'],900)
lo={'cliff':6000,'crag':4000,'fern_a':520,'fern_b':520,'fern_c':520,'fern_d':520,**{f'rock{i}':700 for i in range(1,7)}}
hi={'cliff':24000,'crag':14000,'roots':9000}
for n,t in lo.items(): c=copy(obs[n],n+'_lo'); weld(c,size(c)*1e-5); cut(c,t)
for n,t in hi.items(): weld(obs[n],size(obs[n])*1e-5); cut(obs[n],t)
# Far trees: a third of the leaves, each larger, and trunk only.
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
def thin(src,name,keep,grow):
    me=obs[src].data; n=len(me.vertices); co=np.empty(n*3); me.vertices.foreach_get('co',co); co=co.reshape(-1,3); me.calc_loop_triangles()
    m=len(me.loop_triangles); f=np.empty(m*3,np.int64); me.loop_triangles.foreach_get('vertices',f); f=f.reshape(-1,3); li=np.empty(m*3,np.int64); me.loop_triangles.foreach_get('loops',li)
    uv=np.empty(len(me.loops)*2); me.uv_layers[0].data.foreach_get('uv',uv); uv=uv.reshape(-1,2)[li]
    key=np.unique(co.round(5),axis=0,return_inverse=True)[1].ravel(); k=key[f]; N=key.max()+1
    lab=connected_components(coo_matrix((np.ones(m*2),(np.r_[k[:,0],k[:,1]],np.r_[k[:,1],k[:,2]])),shape=(N,N)),directed=False)[1]; comp=lab[k[:,0]]
    ids=np.unique(comp); pick=np.random.default_rng(2).choice(ids,int(len(ids)*keep),replace=False); s=np.isin(comp,pick); F=f[s]; U=uv.reshape(-1,3,2)[s]; C=comp[s]; P=co[F]
    for c in np.unique(C): i=C==c; cen=P[i].reshape(-1,3).mean(0); P[i]=(P[i]-cen)*grow+cen
    mesh=bpy.data.meshes.new(name); mesh.from_pydata(P.reshape(-1,3).tolist(),[],np.arange(len(F)*3).reshape(-1,3).tolist()); mesh.uv_layers.new(name='UVMap').data.foreach_set('uv',U.ravel()); mesh.shade_smooth()
    o=bpy.data.objects.new(name,mesh); bpy.context.collection.objects.link(o); o.matrix_world=obs[src].matrix_world.copy(); weld(o,1e-6)
thin('leaves_far','leaves_low',.36,1.62)
tot=0
for o in sorted(bpy.context.scene.objects,key=lambda o:o.name):
    if o.type=='MESH':
        while len(o.data.uv_layers)>1: o.data.uv_layers.remove(o.data.uv_layers[1])
        for c in list(o.data.color_attributes): o.data.color_attributes.remove(c)
        o.data.name=o.name; tot+=tris(o); print(o.name,tris(o),tuple(round(d,2) for d in o.dimensions))
print('total',tot)
bpy.ops.export_scene.gltf(filepath='scans_raw.glb',export_materials='NONE',export_yup=True,export_apply=True,export_animations=False)
