// Adds a simple version (fewer triangles over the same points) to each sculpted model.
import fs from 'fs'; import { MeshoptSimplifier } from 'meshoptimizer'; await MeshoptSimplifier.ready;
const A=process.env.ART_OUT ?? new URL('../../../fps/public/art/', import.meta.url).pathname; const T={u8:Uint8Array,i8:Int8Array,u16:Uint16Array,u32:Uint32Array};
for (const [n,ratio] of Object.entries({stones:.11,ant:.16,twiglet:.16,snapsprout:.16,acornet:.16,quercor:.2,komodrake:.18})) {
  const f=fs.readFileSync(A+n+'.bin'); const b=f.buffer.slice(f.byteOffset,f.byteOffset+f.length); const L=new Uint32Array(b,0,1)[0]; const h=JSON.parse(new TextDecoder().decode(new Uint8Array(b,4,L))); const base=4+L;
  h.parts=h.parts.filter(p=>p[0]!=='far'); const get=k=>{const p=h.parts.find(p=>p[0]===k); return new T[p[1]](b.slice(base+p[3],base+p[3]+p[4]*T[p[1]].BYTES_PER_ELEMENT))};
  const q=get('position'); const pos=new Float32Array(q.length); for(let i=0;i<q.length;i++) pos[i]=h.min[i%3]+q[i]/65535*(h.max[i%3]-h.min[i%3]);
  const idx=new Uint32Array(get('index')); const uv=get('uv'); const nrm=get('normal'); const ns=h.parts.find(p=>p[0]==='normal')[2]; const at=new Float32Array(h.count*5); for(let i=0;i<h.count;i++){at[i*5]=uv[i*2]/65535;at[i*5+1]=uv[i*2+1]/65535;for(let k=0;k<3;k++)at[i*5+2+k]=nrm[i*ns+k]/127;}
  const [out,err]=MeshoptSimplifier.simplifyWithAttributes(idx,pos,3,at,5,[.6,.6,.25,.25,.25],null,Math.floor(idx.length*ratio/3)*3,.2,[]);
  const far=h.count<65536?new Uint16Array(out):out; console.log(n,idx.length/3,'->',out.length/3,'err',err.toFixed(4));
  // repack: old payload, then the new part, 4-byte aligned
  const end=Math.max(...h.parts.map(p=>p[3]+p[4]*T[p[1]].BYTES_PER_ELEMENT)); const off=(end+3)&~3; h.parts.push(['far',h.count<65536?'u16':'u32',1,off,far.length]);
  let head=Buffer.from(JSON.stringify(h)); const pad=(4-(4+head.length)%4)%4; head=Buffer.concat([head,Buffer.alloc(pad,32)]); const len=Buffer.alloc(4); len.writeUInt32LE(head.length); const body=Buffer.alloc(off+far.byteLength); Buffer.from(b,base,end).copy(body); Buffer.from(far.buffer,far.byteOffset,far.byteLength).copy(body,off); fs.writeFileSync(A+n+'.bin',Buffer.concat([len,head,body]));
}
