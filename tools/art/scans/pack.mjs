// Packs ./scans_raw.glb into one quantized file for the game. Needs @gltf-transform/{core,extensions,functions} and meshoptimizer, installed outside this repo.
import { NodeIO } from '@gltf-transform/core'; import { KHRMeshQuantization, EXTMeshoptCompression } from '@gltf-transform/extensions'; import { quantize, weld, reorder, prune, dedup } from '@gltf-transform/functions'; import { MeshoptEncoder } from 'meshoptimizer'; import fs from 'fs';
const OUT = process.env.ART_OUT ?? new URL('../../../fps/public/art/', import.meta.url).pathname;
await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions([KHRMeshQuantization]); const doc=await io.read('scans_raw.glb');
await doc.transform(weld(), reorder({encoder:MeshoptEncoder}), quantize({quantizePosition:14,quantizeNormal:8,quantizeTexcoord:12,quantizationVolume:'mesh'}), prune());
const out=await io.writeBinary(doc); fs.writeFileSync(OUT + 'scans.glb.bin', out); console.log((out.length/1e6).toFixed(2),'MB', doc.getRoot().listMeshes().length);
