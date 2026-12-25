"""Turns the downloaded scans into light meshes in ./work: decimated, re-centred, without textures. Needs `pip install bpy scipy`."""
import os; os.makedirs('work', exist_ok=True)
import bpy, numpy as np, random, sys
from scan import load,tris,reset
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
def decimate(o,target):
    t=tris(o)
    if t<=target: return
    bpy.context.view_layer.objects.active=o; o.select_set(True)
    m=o.modifiers.new('d','DECIMATE'); m.ratio=target/t; m.use_collapse_triangulate=True
    bpy.ops.object.modifier_apply(modifier=m.name)
def clean(o,name,origin='base'):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    co=np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co',co); co=co.reshape(-1,3)
    lo,hi=co.min(0),co.max(0); c=(lo+hi)/2
    if origin=='base': c[2]=lo[2]
    co-=c; o.data.vertices.foreach_set('co',co.ravel()); o.data.update(); o.name=name; o.data.name=name
    print(name,tris(o),'t', (hi-lo).round(2))
def export(obs,name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'work/{name}.glb',use_selection=True,export_materials='NONE',export_yup=True,export_apply=True,export_animations=False)
plan={
 'namaqualand_cliff_02':{'drone_rock_02_LOD0':('crag',22000)}, 'coastal_cliff_02':{'coastal_cliff_02_LOD0':('cliff',42000)},
 'rock_moss_set_01':{f'rock_moss_set_01_rock0{i}':(f'rock{i}',3600) for i in range(1,7)},
 'fern_02':{f'fern_02_{c}':(f'fern_{c}',2400) for c in 'abcd'},
 'nettle_plant':{'nettle_plant_medium_b_LOD0':('nettle_a',2200),'nettle_plant_small_a_LOD0':('nettle_b',1500)},
 'weed_plant_02':{f'weed_plant_02_{c}_LOD0':(f'weed_{c}',1300) for c in 'abd'},
 'root_cluster_01':{'root_cluster_01':('roots',12000)}, 'dead_tree_trunk_02':{'dead_tree_trunk_02':('log',7000)}, 'tree_stump_01':{'tree_stump_01':('stump',8000)},
 'dry_branches_medium_01':{f'dry_branches_medium_01_{c}':(f'branch_{c}',800) for c in 'abc'},
 'namaqualand_stones_01':{f'namaqualand_stones_01_{c}':(f'stone_{c}',500) for c in 'abe'},
}
for src,parts in plan.items():
    obs=load(src); keep=[]
    for o in obs:
        if o.name in parts: keep.append(o)
    for o in keep:
        name,t=parts[o.name]; decimate(o,t); clean(o,name)
    export(keep,src)
# The tree: trunk and limbs simplified, and a few leaves in every hundred kept and enlarged.
o=load('jacaranda_tree')[0]; me=o.data
bpy.context.view_layer.objects.active=o; o.select_set(True); bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
n=len(me.vertices); co=np.empty(n*3); me.vertices.foreach_get('co',co); co=co.reshape(-1,3)
f=np.empty(len(me.polygons)*3,np.int64); me.loops.foreach_get('vertex_index',f); f=f.reshape(-1,3)
mi=np.empty(len(me.polygons),np.int32); me.polygons.foreach_get('material_index',mi)
uv=np.empty(len(me.loops)*2); me.uv_layers[0].data.foreach_get('uv',uv); uv=uv.reshape(-1,3,2)
def islands(F):
    g=coo_matrix((np.ones(len(F)*2),(np.r_[F[:,0],F[:,1]],np.r_[F[:,1],F[:,2]])),shape=(n,n)); return connected_components(g,directed=False)[1]
def make(name,F,UV,co):
    used,inv=np.unique(F,return_inverse=True); m=bpy.data.meshes.new(name); m.from_pydata(co[used].tolist(),[],inv.reshape(-1,3).tolist()); l=m.uv_layers.new(name='UVMap'); l.data.foreach_set('uv',UV.ravel()); m.shade_smooth(); ob=bpy.data.objects.new(name,m); bpy.context.collection.objects.link(ob); return ob
rng=np.random.default_rng(4)
names=[m.name for m in me.materials]; print(names)
L=mi==names.index('jacaranda_tree_leaves'); FL,UL=f[L],uv[L]
# weld by position so each leaflet is one island
key=np.unique(co.round(5),axis=0,return_inverse=True)[1].ravel(); lab=islands(key[FL] if False else FL)
comp=lab[FL[:,0]]; ids,cnt=np.unique(comp,return_counts=True); print('leaf islands',len(ids),'tris each',np.median(cnt))
out={}
for tag,want in (('near',26000),('far',9000)):
    keepn=max(1,int(want/np.median(cnt))); pick=rng.choice(ids,min(keepn,len(ids)),replace=False); sel=np.isin(comp,pick)
    F2,U2=FL[sel],UL[sel]; c2=co.copy(); vs=np.unique(F2); lv=lab[vs]; order=np.argsort(lv); vs=vs[order]; lv=lv[order]
    st=np.r_[0,np.flatnonzero(np.diff(lv))+1]; num=np.diff(np.r_[st,len(vs)]); cen=np.add.reduceat(co[vs],st)/num[:,None]
    scale=np.sqrt(len(ids)/keepn)*0.62; c2[vs]=(co[vs]-np.repeat(cen,num,0))*scale+np.repeat(cen,num,0)
    leaves=make(f'leaves_{tag}',F2,U2,c2); print(tag,'leaf scale',round(scale,2),tris(leaves)); out[tag]=[leaves]
    W=mi==names.index('jacaranda_tree_trunk'); tr=make(f'trunk_{tag}',f[W],uv[W],co); decimate(tr,6000 if tag=='near' else 2200)
    B=mi==names.index('jacaranda_tree_branches'); FB,UB=f[B],uv[B]; lb=islands(FB); cb=lb[FB[:,0]]; bi,bc=np.unique(cb,return_counts=True)
    big=bi[np.argsort(-bc)][:int(len(bi)*0.1)]; s=np.isin(cb,big); br=make(f'limbs_{tag}',FB[s],UB[s],co); decimate(br,9000 if tag=='near' else 2600)
    out[tag]+= [tr,br]
allv=np.array([co.min(0),co.max(0)]); base=(allv[0]+allv[1])/2; base[2]=allv[0][2]
obs=[x for v in out.values() for x in v]
for x in obs:
    c=np.empty(len(x.data.vertices)*3); x.data.vertices.foreach_get('co',c); c=(c.reshape(-1,3)-base)/ (allv[1][2]-allv[0][2]); x.data.vertices.foreach_set('co',c.ravel()); x.data.update(); print(x.name,tris(x))
export(obs,'tree')
