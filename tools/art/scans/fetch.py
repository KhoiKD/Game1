"""Downloads the Poly Haven scans (all CC0) this game uses into ./raw. Run it from an empty working folder; the other scripts here run from the same folder."""
import json,urllib.request,os,sys,concurrent.futures as cf
H={'User-Agent':'tamerunner-build'}
def j(u): return json.load(urllib.request.urlopen(urllib.request.Request(u,headers=H),timeout=40))
def dl(u,p):
    if os.path.exists(p): return
    os.makedirs(os.path.dirname(p),exist_ok=True)
    open(p,'wb').write(urllib.request.urlopen(urllib.request.Request(u,headers=H),timeout=200).read())
jobs=[]
MODELS={'namaqualand_cliff_02':'2k','coastal_cliff_02':'2k','rock_moss_set_01':'2k','fern_02':'1k','nettle_plant':'1k','weed_plant_02':'1k','root_cluster_01':'1k','dead_tree_trunk_02':'1k','tree_stump_01':'1k','jacaranda_tree':'1k','dry_branches_medium_01':'1k','namaqualand_stones_01':'1k'}
for m,r in MODELS.items():
    f=j(f'https://api.polyhaven.com/files/{m}'); g=f['gltf'][r]['gltf']
    d=f'raw/{m}/'; jobs.append((g['url'],d+m+'.gltf'))
    for k,v in g['include'].items(): jobs.append((v['url'],d+k))
TEX={'rock_face_03':'2k','forrest_ground_01':'2k','brown_mud_leaves_01':'2k','rocky_trail':'2k','bark_brown_02':'2k','mossy_rock':'2k'}
for t,r in TEX.items():
    f=j(f'https://api.polyhaven.com/files/{t}')
    for key,short in [('Diffuse','color'),('nor_gl','normal'),('Rough','rough'),('AO','ao'),('Displacement','height')]:
        if key in f: jobs.append((f[key][r]['jpg']['url'],f'raw/tex/{t}_{short}.jpg'))
        else: print(t,'has no',key,list(f)[:12])
f=j('https://api.polyhaven.com/files/kloofendal_38d_partly_cloudy_puresky'); jobs.append((f['hdri']['4k']['hdr']['url'],'raw/sky.hdr'))
with cf.ThreadPoolExecutor(8) as ex: list(ex.map(lambda a: dl(*a),jobs))
print(len(jobs),'files')
