// Sculpting by volume. A model is a list of simple solids that blend, crease, or carve
// each other, with bark, shell, or flesh detail pressed into the surface. This file
// measures the distance to that surface, and bakes what a texture needs from it.
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <pthread.h>
typedef struct { float x,y,z; } V;
enum { CONE, BOX, ELL, DOME, POLY, CYL, TORUS };
typedef struct {
  int type, op, group, mat, bone, poly0, polyn; // op: 0 add, 1 carve from its group, 2 carve from everything before
  float k;            // blend width within the group
  float R[9], t[3];   // world to local
  float s[2];         // cross-section stretch for cones
  float p[6];
  float ringN, ringA; // plates along the length
  float detail;       // multiplies the material's detail
} Prim;
typedef struct { float k; } Group;
typedef struct { float a[3], b[3], rough, metal, glow, dtype, damp, dfreq, mott, edge; } Mat;
typedef struct { int np, ng, nm, nb; const Prim* P; const Group* G; const Mat* M; const float* poly; } Scene;
static inline float clampf(float x,float a,float b){return x<a?a:x>b?b:x;}
static inline float mixf(float a,float b,float t){return a+(b-a)*t;}
static inline V sub(V a,V b){return (V){a.x-b.x,a.y-b.y,a.z-b.z};}
static inline V add(V a,V b,float s){return (V){a.x+b.x*s,a.y+b.y*s,a.z+b.z*s};}
static inline float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
static inline V norm(V a){float l=sqrtf(dot(a,a))+1e-12f;return (V){a.x/l,a.y/l,a.z/l};}
static inline V cross(V a,V b){return (V){a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
static inline float hash(int x,int y,int z){unsigned h=x*374761393u+y*668265263u+z*2147483647u*3u; h=(h^(h>>13))*1274126177u; return ((h^(h>>16))&0xffffff)/16777216.f;}
static float noise(V p){int x=floorf(p.x),y=floorf(p.y),z=floorf(p.z);float u=p.x-x,v=p.y-y,w=p.z-z;u=u*u*(3-2*u);v=v*v*(3-2*v);w=w*w*(3-2*w);
  #define H(a,b,c) hash(x+a,y+b,z+c)
  return mixf(mixf(mixf(H(0,0,0),H(1,0,0),u),mixf(H(0,1,0),H(1,1,0),u),v),mixf(mixf(H(0,0,1),H(1,0,1),u),mixf(H(0,1,1),H(1,1,1),u),v),w);}
static float fbm(V p,int o){float s=0,a=.5f,n=0;for(int i=0;i<o;i++){s+=a*noise(p);n+=a;a*=.5f;p=(V){p.x*2.03f+7.1f,p.y*2.03f+3.3f,p.z*2.03f+1.7f};}return s/n;}
static float cells(V p,float*f2){int x=floorf(p.x),y=floorf(p.y),z=floorf(p.z);float a=9,b=9;for(int i=-1;i<2;i++)for(int j=-1;j<2;j++)for(int k=-1;k<2;k++){
  float dx=x+i+hash(x+i,y+j,z+k)-p.x,dy=y+j+hash(x+i+31,y+j,z+k+7)-p.y,dz=z+k+hash(x+i,y+j+17,z+k+53)-p.z,d=dx*dx+dy*dy+dz*dz;if(d<a){b=a;a=d;}else if(d<b)b=d;}*f2=sqrtf(b);return sqrtf(a);}
// Height of the surface detail, about -1 to 1. q is local to the solid, with z along its length.
static float detail(int type,V q,float f){float f2;V a;
  switch(type){
    case 1: return (fbm((V){q.x*f,q.y*f,q.z*f},4)-.5f)*2;                                   // stone, lumps
    case 2: {a=(V){q.x*f,q.y*f,q.z*f};float d=cells(a,&f2);float pore=clampf(d*2.4f,0,1);return .55f*pore+.6f*(fbm((V){a.x*.35f,a.y*.35f,a.z*.35f},3)-.5f)-.3f;} // shell with pits
    case 3: {float w=fbm((V){q.x*f*.4f,q.y*f*.4f,q.z*f*.12f},2)*2.2f;a=(V){q.x*f+w,q.y*f+w,q.z*f*.16f};float d=cells(a,&f2);float r=clampf((f2-d)*1.7f,0,1);return r*1.25f-.7f+.5f*(fbm((V){a.x*3,a.y*3,a.z*6},2)-.5f);} // bark
    case 4: {a=(V){q.x*f,q.y*f,q.z*f};float d=cells(a,&f2);return .35f*(fbm(a,3)-.5f)+.5f*expf(-(f2-d)*(f2-d)*60)-.1f;}  // flesh with veins
    case 5: {float w=fbm((V){q.x*f*.3f,q.y*f*.3f,q.z*f*.3f},2);return .8f*sinf((q.z*f+w*5))*.5f+.3f*(fbm((V){q.x*f,q.y*f,q.z*f},2)-.5f);} // wrinkles across
    case 6: {a=(V){q.x*f,q.y*f,q.z*f};return .5f*(fbm(a,2)-.5f)-.5f*powf(clampf(fbm((V){a.x*.23f,a.y*2.1f,a.z*.31f},3)*2-1.05f,0,1),.5f);} // worn metal: dents and scores
    case 7: {float x=q.x*f,z=q.z*f;return .5f*(cosf(x*6.283f)*cosf(z*6.283f));}             // woven grip
    case 8: {float w=fbm((V){q.x*f*.21f,q.y*f*.21f,q.z*f*.21f},2)*1.6f;a=(V){q.x*f+w,q.y*f+w,q.z*f*.82f};float d=cells(a,&f2);float r=clampf((f2-d)*2.1f,0,1);return sqrtf(r)*1.15f-.75f+.22f*(fbm((V){a.x*3,a.y*3,a.z*3},2)-.5f)-.25f*expf(-d*d*30);} // reptile scales, each a small dome with a pit
  } return 0;}
static float cone(V q,float h,float r1,float r2){float x=sqrtf(q.x*q.x+q.y*q.y),y=q.z,b=(r1-r2)/h;b=clampf(b,-.98f,.98f);float a=sqrtf(1-b*b),k=y*a-x*b; // along the slant
  float kk=-x*b+y*a;(void)k; if(kk<0)return sqrtf(x*x+y*y)-r1; if(kk>a*h)return sqrtf(x*x+(y-h)*(y-h))-r2; return x*a+y*b-r1;}
static float poly2(const float*v,int n,float px,float py){float d=1e9f,s=1;for(int i=0,j=n-1;i<n;j=i,i++){float ex=v[2*j]-v[2*i],ey=v[2*j+1]-v[2*i+1],wx=px-v[2*i],wy=py-v[2*i+1];float t=clampf((wx*ex+wy*ey)/(ex*ex+ey*ey+1e-12f),0,1);float bx=wx-ex*t,by=wy-ey*t;d=fminf(d,bx*bx+by*by);
    int c1=py>=v[2*i+1],c2=py<v[2*j+1],c3=ex*wy>ey*wx;if((c1&&c2&&c3)||(!c1&&!c2&&!c3))s=-s;}return s*sqrtf(d);}
// How far a cut's own colour reaches from its edge, and how softly two materials meet, in metres. Small models need finer lines.
static float CUT=.012f,BLEND=.0022f;
void tune(float cut,float blend){CUT=cut;BLEND=blend;}
static float smin(float a,float b,float k){if(k<=1e-6f)return fminf(a,b);float h=fmaxf(k-fabsf(a-b),0)/k;return fminf(a,b)-h*h*k*.25f;}
static V local(const Prim*q,V p){p.x-=q->t[0];p.y-=q->t[1];p.z-=q->t[2];const float*R=q->R;return (V){R[0]*p.x+R[1]*p.y+R[2]*p.z,R[3]*p.x+R[4]*p.y+R[5]*p.z,R[6]*p.x+R[7]*p.y+R[8]*p.z};}
static float shape(const Scene*S,const Prim*q,V l){float d;const float*p=q->p;
  switch(q->type){
    case CONE:{float m=fminf(q->s[0],q->s[1]);V a={l.x/q->s[0],l.y/q->s[1],l.z};float ring=0;if(q->ringN>0){float t=clampf(l.z/p[0],0,1)*q->ringN;float f=t-floorf(t);ring=q->ringA*(powf(f,.7f)*(1-powf(f,14))-.5f);}
      // Bend: a gentle sideways curve along the length.
      if(p[3]!=0){float t=clampf(l.z/p[0],0,1);a.y-=p[3]*4*t*(1-t)/q->s[1];}
      d=(cone(a,p[0],p[1],p[2])-ring)*m;break;}
    case BOX:{float x=fabsf(l.x)-p[0]+p[3],y=fabsf(l.y)-p[1]+p[3],z=fabsf(l.z)-p[2]+p[3];d=sqrtf(fmaxf(x,0)*fmaxf(x,0)+fmaxf(y,0)*fmaxf(y,0)+fmaxf(z,0)*fmaxf(z,0))+fminf(fmaxf(x,fmaxf(y,z)),0)-p[3];break;}
    case ELL:{V a={l.x/p[0],l.y/p[1],l.z/p[2]};V b={a.x/p[0],a.y/p[1],a.z/p[2]};float k0=sqrtf(dot(a,a)),k1=sqrtf(dot(b,b));float ring=0;if(q->ringN>0){float t=(a.z*.5f+.5f)*q->ringN,f=t-floorf(t);ring=q->ringA*(powf(clampf(f,0,1),.7f)*(1-powf(clampf(f,0,1),14))-.5f);}d=k1<1e-6f?-fminf(p[0],fminf(p[1],p[2])):k0*(k0-1)/k1;d-=ring;break;}
    case DOME:{V a={l.x/p[0],l.y/p[1],l.z/p[2]};V b={a.x/p[0],a.y/p[1],a.z/p[2]};float k0=sqrtf(dot(a,a)),k1=sqrtf(dot(b,b))+1e-9f;float e=k0*(k0-1)/k1;float th=p[3]*(1-.55f*clampf(l.y/p[1],0,1)*0);float s=fabsf(e)-th;float cut=p[4]-l.y;d=-smin(-s,-cut,p[5]);break;}
    case POLY:{float dd=poly2(S->poly+2*q->poly0,q->polyn,l.z,l.y)+p[1];float w=fabsf(l.x)-p[0]+p[1];d=fminf(fmaxf(dd,w),0)+sqrtf(fmaxf(dd,0)*fmaxf(dd,0)+fmaxf(w,0)*fmaxf(w,0))-p[1];break;}
    case CYL:{float x=sqrtf(l.x*l.x+l.y*l.y)-p[0]+p[2],w=fabsf(l.z)-p[1]+p[2];if(p[3]>2){float n=p[3],a=atan2f(l.y,l.x),s=6.28318f/n;a=a-s*floorf(a/s+.5f);x=sqrtf(l.x*l.x+l.y*l.y)*cosf(a)-p[0]+p[2];}d=fminf(fmaxf(x,w),0)+sqrtf(fmaxf(x,0)*fmaxf(x,0)+fmaxf(w,0)*fmaxf(w,0))-p[2];break;}
    default:{float x=sqrtf(l.x*l.x+l.y*l.y)-p[0];d=sqrtf(x*x+l.z*l.z)-p[1];}
  } return d;}
// Distance at p using only the listed solids. Optionally records distance per bone and per material.
static float eval(const Scene*S,const int*list,int n,V p,int fine,float*bone,float*mat){
  float D=1e3f;int g=-1;float d=1e3f,gm[32];if(mat)for(int i=0;i<S->nm;i++)gm[i]=1e3f;
  if(bone)for(int i=0;i<S->nb;i++)bone[i]=1e3f; if(mat)for(int i=0;i<S->nm;i++)mat[i]=1e3f;
  for(int i=0;i<=n;i++){const Prim*q=i<n?S->P+list[i]:0;
    if(!q||q->group!=g){ if(g>=0)D=smin(D,d,S->G[g].k); if(mat)for(int b=0;b<S->nm;b++){mat[b]=fminf(mat[b],gm[b]);gm[b]=1e3f;} if(!q)break; g=q->group;d=1e3f; }
    V l=local(q,p);float e=shape(S,q,l);
    if(fine&&e<.12f&&q->op==0){const Mat*m=S->M+q->mat;if(m->damp>0&&q->detail>0)e-=m->damp*q->detail*detail((int)m->dtype,(V){l.x+q->t[0]*3.1f,l.y+q->t[2]*1.7f,l.z},m->dfreq);}
    if(q->op==0){d=smin(d,e,q->k);if(bone&&e<bone[q->bone])bone[q->bone]=e;if(mat&&e<gm[q->mat])gm[q->mat]=e;}
    // Where a solid has been cut away its colour goes with it: the cut shows its own, or whatever lies underneath.
    else if(q->op==1){float c=-e;d=-smin(-d,-c,q->k);if(mat&&e<CUT*1.7f){float t=clampf(1.25f-e/CUT,0,1);if(t>0)for(int b=0;b<S->nm;b++)if(gm[b]<900)gm[b]=fmaxf(gm[b],0)+t*.05f;float m=fabsf(e);if(m<CUT*1.7f&&m<gm[q->mat])gm[q->mat]=m;}}
    else {D=smin(D,d,S->G[g].k);d=1e3f;float c=-e;D=-smin(-D,-c,q->k);if(mat&&fabsf(e)<mat[q->mat])mat[q->mat]=fabsf(e);}
  } return D;}
typedef struct{const Scene*S;int nx,ny,nz;float o[3],h;float*out;int fine;int next;pthread_mutex_t mu;}Job;
#define B 8
static void*fillT(void*a){Job*J=a;const Scene*S=J->S;int*list=malloc(S->np*sizeof(int));int all=S->np;int*idx=malloc(all*sizeof(int));for(int i=0;i<all;i++)idx[i]=i;
  for(;;){pthread_mutex_lock(&J->mu);int bz=J->next;J->next+=B;pthread_mutex_unlock(&J->mu);if(bz>=J->nz)break;
    for(int by=0;by<J->ny;by+=B)for(int bx=0;bx<J->nx;bx+=B){V c={J->o[0]+(bx+B/2)*J->h,J->o[1]+(by+B/2)*J->h,J->o[2]+(bz+B/2)*J->h};float r=J->h*B*.9f;float D=eval(S,idx,all,c,0,0,0);
      int far=fabsf(D)>r*2.6f+.05f;int n=0;if(!far)for(int i=0;i<all;i++){const Prim*q=S->P+i;float e=shape(S,q,local(q,c));if(e<r*2.4f+.06f+q->k)list[n++]=i;}
      for(int z=bz;z<bz+B&&z<J->nz;z++)for(int y=by;y<by+B&&y<J->ny;y++)for(int x=bx;x<bx+B&&x<J->nx;x++){float v=D;if(!far){V p={J->o[0]+x*J->h,J->o[1]+y*J->h,J->o[2]+z*J->h};v=eval(S,list,n,p,J->fine,0,0);}J->out[((size_t)z*J->ny+y)*J->nx+x]=v;}}}
  free(list);free(idx);return 0;}
void fill(const Prim*P,int np,const Group*G,int ng,const Mat*M,int nm,int nb,const float*poly,int nx,int ny,int nz,const float*o,float h,int fine,float*out){
  Scene S={np,ng,nm,nb,P,G,M,poly};Job J={&S,nx,ny,nz,{o[0],o[1],o[2]},h,out,fine,0};pthread_mutex_init(&J.mu,0);pthread_t t[4];for(int i=0;i<2;i++)pthread_create(t+i,0,fillT,&J);for(int i=0;i<2;i++)pthread_join(t[i],0);}
static int near(const Scene*S,V p,float r,int*list){int n=0;for(int i=0;i<S->np;i++){const Prim*q=S->P+i;if(shape(S,q,local(q,p))<r+q->k)list[n++]=i;}return n;}
static V grad(const Scene*S,const int*l,int n,V p,float e,int fine){
  float a=eval(S,l,n,(V){p.x+e,p.y-e,p.z-e},fine,0,0),b=eval(S,l,n,(V){p.x-e,p.y-e,p.z+e},fine,0,0),c=eval(S,l,n,(V){p.x-e,p.y+e,p.z-e},fine,0,0),d=eval(S,l,n,(V){p.x+e,p.y+e,p.z+e},fine,0,0);
  return norm((V){a-b-c+d,-a-b+c+d,-a+b-c+d});}
typedef struct{const Scene*S;int n;float*P,*N,*BW;const float*T;unsigned char*C,*NM,*OR;int mode;float eps,sigma;int next;pthread_mutex_t mu;}Pts;
static void*ptsT(void*a){Pts*J=a;const Scene*S=J->S;int*list=malloc(S->np*sizeof(int));float bone[64],mat[32];
  for(;;){pthread_mutex_lock(&J->mu);int s=J->next;J->next+=512;pthread_mutex_unlock(&J->mu);if(s>=J->n)break;
    for(int i=s;i<s+512&&i<J->n;i++){V p={J->P[3*i],J->P[3*i+1],J->P[3*i+2]};if(J->mode&&J->T[7*i+3]==0)continue;
      int n=near(S,p,.09f,list);
      if(J->mode==0){ // Settle a vertex onto the surface; smooth normal; bone weights.
        for(int k=0;k<3;k++){float d=eval(S,list,n,p,0,0,0);V g=grad(S,list,n,p,J->eps,0);if(fabsf(d)>.03f)break;p=add(p,g,-d*.8f);}
        V g=grad(S,list,n,p,J->eps*2.5f,0);J->P[3*i]=p.x;J->P[3*i+1]=p.y;J->P[3*i+2]=p.z;J->N[3*i]=g.x;J->N[3*i+1]=g.y;J->N[3*i+2]=g.z;
        n=near(S,p,.4f,list);eval(S,list,n,p,0,bone,0);float m=1e3f;for(int b=0;b<S->nb;b++)m=fminf(m,bone[b]);for(int b=0;b<S->nb;b++)J->BW[i*S->nb+b]=bone[b]>900?0:expf(-(bone[b]-m)/J->sigma);
      } else { // Bake one texel.
        V nrm=norm((V){J->N[3*i],J->N[3*i+1],J->N[3*i+2]});float best=eval(S,list,n,p,1,0,0);p=add(p,nrm,-clampf(best,-.02f,.02f));best=eval(S,list,n,p,1,0,0);p=add(p,nrm,-clampf(best,-.02f,.02f));
        V g=grad(S,list,n,p,J->eps,1);
        V tn=norm((V){J->T[7*i],J->T[7*i+1],J->T[7*i+2]});V bt=norm((V){J->T[7*i+4],J->T[7*i+5],J->T[7*i+6]});
        // Solve for the normal in the (nearly square) tangent frame.
        float tx=dot(g,tn),ty=dot(g,bt),tz=dot(g,nrm);V q=norm((V){tx,ty,fmaxf(tz,.12f)});
        J->NM[3*i]=clampf(q.x*127.5f+127.5f,0,255);J->NM[3*i+1]=clampf(q.y*127.5f+127.5f,0,255);J->NM[3*i+2]=clampf(q.z*127.5f+127.5f,0,255);
        // Hollows and edges at two sizes.
        float cv=0;for(int k=0;k<2;k++){float e=k?J->eps*14:J->eps*5;float s6=0;for(int m=0;m<6;m++){V o={0,0,0};((float*)&o)[m/2]=m&1?-e:e;s6+=eval(S,list,n,add(p,o,1),1,0,0);}cv+=clampf(s6/6/e*(k?2.2f:2.6f),-1,1)*(k?.55f:.45f);}
        // Shade from nearby surfaces: a few directions round the normal.
        int m2=near(S,p,.34f,list);V up=fabsf(nrm.y)<.9f?(V){0,1,0}:(V){1,0,0};V a1=norm(cross(up,nrm)),a2=cross(nrm,a1);float occ=0;for(int r=0;r<9;r++){float an=r*2.399f,ra=r?sqrtf((r-.5f)/8)*.86f:0;V dir=norm(add(add(add((V){0,0,0},nrm,sqrtf(1-ra*ra)),a1,ra*cosf(an)),a2,ra*sinf(an)));float o=1;for(int k=1;k<6;k++){float h=.006f*powf(2.1f,k-1);float e=eval(S,list,m2,add(p,dir,h+.002f),0,0,0);o=fminf(o,clampf(.12f+e/h*1.15f,0,1));}occ+=o;}occ/=9;
        n=near(S,p,.09f,list);eval(S,list,n,p,0,0,mat);float m=1e3f;for(int b=0;b<S->nm;b++)m=fminf(m,mat[b]);
        float col[3]={0},ro=0,me=0,gl=0,ws=0,ed=0;V l=p;
        for(int b=0;b<S->nm;b++){float w=mat[b]>900?0:expf(-(mat[b]-m)/BLEND);if(w<.004f)continue;const Mat*M=S->M+b;float mo=fbm((V){l.x*M->mott+b*9,l.y*M->mott,l.z*M->mott},4);float t=clampf((mo-.5f)*2.4f+.5f,0,1);
          float hollow=clampf(-cv*1.5f,0,1);t=clampf(t+hollow*.6f,0,1);for(int c=0;c<3;c++)col[c]+=w*mixf(M->a[c],M->b[c],t);ro+=w*clampf(M->rough+(mo-.5f)*.25f+hollow*.15f,0.05f,1);me+=w*M->metal;gl+=w*M->glow;ed+=w*M->edge;ws+=w;}
        for(int c=0;c<3;c++)col[c]/=ws;ro/=ws;me/=ws;gl/=ws;ed/=ws;
        float wear=clampf(cv*1.7f-.12f,0,1)*ed*clampf(fbm((V){p.x*60,p.y*60,p.z*60},3)*2.6f-.6f,0,1);for(int c=0;c<3;c++){col[c]*=1-clampf(-cv,0,1)*.5f;col[c]=mixf(col[c],fminf(1,col[c]*1.6f+.16f),wear);}
        if(me>.3f)ro=mixf(ro,ro*.6f,wear);else if(ed>1.2f){me=mixf(me,.9f,clampf(wear*1.3f-.3f,0,1));}
        for(int c=0;c<3;c++)J->C[4*i+c]=clampf(powf(clampf(col[c],0,1),1/2.2f)*255,0,255);J->C[4*i+3]=clampf(gl*255,0,255);
        J->OR[3*i]=clampf(occ*255,0,255);J->OR[3*i+1]=clampf(ro*255,0,255);J->OR[3*i+2]=clampf(me*255,0,255);
      }}}
  free(list);return 0;}
static void run(Pts*J){pthread_mutex_init(&J->mu,0);pthread_t t[2];for(int i=0;i<2;i++)pthread_create(t+i,0,ptsT,J);for(int i=0;i<2;i++)pthread_join(t[i],0);}
void settle(const Prim*P,int np,const Group*G,int ng,const Mat*M,int nm,int nb,const float*poly,int n,float*pos,float*nrm,float*bw,float eps,float sigma){Scene S={np,ng,nm,nb,P,G,M,poly};Pts J={&S,n,pos,nrm,bw,0,0,0,0,0,eps,sigma,0};run(&J);}
void bake(const Prim*P,int np,const Group*G,int ng,const Mat*M,int nm,int nb,const float*poly,int n,float*pos,float*nrm,const float*tan,unsigned char*C,unsigned char*NM,unsigned char*OR,float eps){Scene S={np,ng,nm,nb,P,G,M,poly};Pts J={&S,n,pos,nrm,0,tan,C,NM,OR,1,eps,0,0};run(&J);}
// Spreads per-vertex values over the texture of a flat-unwrapped mesh.
void raster(int size,int nt,const int*tri,const float*uv,int nc,const float*attr,float*out,unsigned char*hit){
  for(int t=0;t<nt;t++){const int*T=tri+3*t;float x[3],y[3];for(int i=0;i<3;i++){x[i]=uv[2*T[i]]*size-.5f;y[i]=uv[2*T[i]+1]*size-.5f;}
    float A=(x[1]-x[0])*(y[2]-y[0])-(x[2]-x[0])*(y[1]-y[0]);if(fabsf(A)<1e-9f)continue;
    int x0=fmaxf(0,floorf(fminf(x[0],fminf(x[1],x[2]))-1)),x1=fminf(size-1,ceilf(fmaxf(x[0],fmaxf(x[1],x[2]))+1)),y0=fmaxf(0,floorf(fminf(y[0],fminf(y[1],y[2]))-1)),y1=fminf(size-1,ceilf(fmaxf(y[0],fmaxf(y[1],y[2]))+1));
    for(int j=y0;j<=y1;j++)for(int i=x0;i<=x1;i++){float b=((i-x[0])*(y[2]-y[0])-(x[2]-x[0])*(j-y[0]))/A,c=((x[1]-x[0])*(j-y[0])-(i-x[0])*(y[1]-y[0]))/A,a=1-b-c;float lo=fminf(a,fminf(b,c));size_t k=(size_t)j*size+i;
      float pad=.75f/sqrtf(fabsf(A)+.01f)+.02f;if(lo<-pad)continue;unsigned char q=lo>=0?2:1;if(hit[k]>=q)continue;hit[k]=q;for(int n=0;n<nc;n++)out[k*nc+n]=a*attr[T[0]*nc+n]+b*attr[T[1]*nc+n]+c*attr[T[2]*nc+n];}}}
