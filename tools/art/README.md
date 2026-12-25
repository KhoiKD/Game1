# Making the art for the rebuilt first area

Nothing here runs when the game is built. The results are committed in `fps/public/art/`; these are the sources.

**Sculpts** (creatures, carbine, hands, cut stone) are original and described in code as solids that are blended, carved, and given a surface. `sculpt.c` fills a volume from them and bakes colour, bumps, shade, roughness, and metal straight from it; `sculpt.py` meshes, unwraps, and packs the result with its bones.

```
gcc -O3 -march=native -ffast-math -shared -fPIC -o libsculpt.so sculpt.c -lm -lpthread
pip install numpy scipy pillow scikit-image xatlas fast_simplification
python ant.py            # or twiglet, snapsprout, carbine, stones; one to two minutes each
node scans/lod.mjs       # adds the simple versions used at a distance; run it after any sculpt
```

**Scans** (cliffs, rocks, plants, bark, soil, sky) come from Poly Haven under CC0; `ASSETS.md` lists each one. From an empty folder outside the repo, run in order: `fetch.py`, `process.py`, `pack.py`, `pack.mjs`, `textures.py`, `sky.py`.

Set `ART_OUT` to write somewhere other than `fps/public/art/`.
