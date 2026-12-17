import {ExtrudeGeometry,Matrix4,Shape as Contour,Vector3 as V} from "three";
import {Brush,computeMeshVolume,Evaluator,SUBTRACTION} from "three-bvh-csg";
import {closed,vertices,type Drawing,type Point,type Shape} from "./geometry";
import {axes,camera,type Frame} from "./space";

const cache=new WeakMap<Shape,Brush>();
function extent(s:Shape):[number,number]{
  const d=4*(s.depth??0);
  if(!s.direction)return s.frame&&!s.cut?[0,d]:[-d,0]; // Legacy SVGs.
  if(s.direction==="backward")return [-d,0];
  if(s.direction==="symmetric")return [-d/2,d/2];
  return [s.direction==="both"?-4*(s.reverse??s.depth??0):0,d];
}
export function faceSupport(s:Shape,f:Frame){
  const n=axes(f).n,{o,u,v,n:axis}=axes(s.frame);
  const [a,b]=extent(s);
  return Math.max(...vertices(s).map(([x,y])=>o.dot(n)+u.dot(n)*(x-450)+v.dot(n)*(y-240)))+
    Math.max(axis.dot(n)*a,axis.dot(n)*b);
}
export function resolveShapes(shapes:Shape[]){
  const resolved=new Map<string,Shape>();
  return shapes.map(s=>{
    const f=s.frame,parent=s.parent&&resolved.get(s.parent);
    if(f&&parent&&s.support!==undefined){
      const offset=faceSupport(parent,f)-s.support;
      const o=axes(f).o.addScaledVector(axes(f).n,offset).toArray();
      if(Math.abs(offset)>1e-8)s={...s,frame:{...f,o}};
    }
    if(s.id)resolved.set(s.id,s);
    return s;
  });
}
function mesh(s:Shape){
  const cached=cache.get(s);if(cached)return cached;
  const path=new Contour();
  vertices(s).forEach(([x,y],i)=>i?path.lineTo(x-450,y-240):path.moveTo(x-450,y-240));
  const {o,u,v,n}=axes(s.frame);
  const [low,high]=extent(s);
  const geo=new ExtrudeGeometry(path,{depth:high-low+(s.cut?.4:0),bevelEnabled:false});
  geo.translate(0,0,low-(s.cut?.2:0));
  geo.applyMatrix4(new Matrix4().makeBasis(u,v,n).setPosition(o));
  const brush=new Brush(geo);cache.set(s,brush);return brush;
}

type Face={a:V;b:V;c:V;n:V;index:number;color:string};
const evaluator=new Evaluator();
evaluator.useGroups=false;
export function build(source:Shape[], ineffectiveCuts?:Set<number>){
  ineffectiveCuts?.clear();
  const shapes=resolveShapes(source);
  const faces:Face[]=[];
  if(ineffectiveCuts)shapes.forEach((s,i)=>{
    if(s.parent&&s.cut&&s.depth&&closed(s))ineffectiveCuts.add(i);
  });
  const volume=(brush:Brush)=>brush.geometry.drawRange.count===0?0:computeMeshVolume(brush.geometry);
  shapes.forEach((s,index)=>{
    if(!closed(s)||!s.depth||s.cut)return;
    let solid=mesh(s);
    for(let i=index+1;i<shapes.length;i++){
      const cut=shapes[i];
      if(!cut.cut||!cut.depth||!closed(cut)||cut.parent&&cut.parent!==s.id)continue;
      const cutter=cut.through?{...cut,direction:"backward" as const,depth:Math.max(cut.depth,Math.abs(faceSupport(s,cut.frame!)+faceSupport(s,{...cut.frame!,v:cut.frame!.v.map(n=>-n)}))/4+1)}:cut;
      const result=evaluator.evaluate(solid,mesh(cutter),SUBTRACTION);
      if(ineffectiveCuts&&cut.parent){
        const before=volume(solid),after=volume(result);
        // A linked cutter can miss the remaining solid after a profile edit
        // or fall inside a previous cut. Compare actual removed material.
        if(before-after<=Math.max(1e-7,before*1e-8))continue;
        ineffectiveCuts.delete(i);
      }
      solid=result;
    }
    const geo=solid.geometry,pos=geo.getAttribute("position");
    const vertex=(i:number)=>new V().fromBufferAttribute(pos,geo.index?geo.index.getX(i):i);
    for(let i=0;i<(geo.index?.count??pos.count);i+=3){
      const a=vertex(i),b=vertex(i+1),c=vertex(i+2);
      const n=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      faces.push({a,b,c,n,index,color:s.color});
    }
  });
  return faces;
}

// Orthographic depth buffer shared by rendering and face picking. No GPU required.
export function renderModel(d:Drawing,faces:Face[],scale=1){
  const {view,eye}=camera(d);
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const f of faces)for(const v of [f.a,f.b,f.c]){
    const [x,y]=view(v);
    x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
  }
  x0=Math.floor(x0)-3;y0=Math.floor(y0)-3;
  const w=Math.ceil(x1)-x0+3,h=Math.ceil(y1)-y0+3;
  scale=Math.min(scale,1800/Math.max(w,h));
  const width=Math.ceil(w*scale),height=Math.ceil(h*scale);
  const stride=Math.max(1,Math.round(scale));
  const z=new Float32Array(width*height).fill(-Infinity),ids=new Int32Array(z.length).fill(-1);
  const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d")!,image=ctx.createImageData(width,height);
  const xy=(v:V)=>view(v).map((i,j)=>scale*(i-(j?y0:x0)));
  faces.forEach(({a,b,c,n},id)=>{
    if(n.dot(eye)<=0)return;
    const [x,y]=xy(a),[u,v]=xy(b),[q,r]=xy(c);
    const det=(u-x)*(r-y)-(v-y)*(q-x);
    if(Math.abs(det)<1e-7)return;
    const za=a.dot(eye),zb=b.dot(eye)-za,zc=c.dot(eye)-za;
    const left=Math.max(0,Math.floor(Math.min(x,u,q))),right=Math.min(width,Math.ceil(Math.max(x,u,q)));
    const bottom=Math.min(height,Math.ceil(Math.max(y,v,r)));
    for(let j=Math.max(0,Math.floor(Math.min(y,v,r)));j<bottom;j++)for(let i=left;i<right;i++){
      const l=((i+.5-x)*(r-y)-(j+.5-y)*(q-x))/det;
      const m=((u-x)*(j+.5-y)-(v-y)*(i+.5-x))/det;
      if(l< -1e-6||m< -1e-6||l+m>1.000001)continue;
      const depth=za+l*zb+m*zc,k=j*width+i;
      if(depth>z[k]){z[k]=depth;ids[k]=id;}
    }
  });
  const rgb=faces.map(f=>[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)));
  for(let k=0;k<ids.length;k++){
    const id=ids[k];if(id<0)continue;
    const f=faces[id];
    let edge=false;
    for(const j of [k-stride,k+stride,k-width*stride,k+width*stride]){
      const other=faces[ids[j]];
      if(!other||other.index!==f.index||other.n.dot(f.n)<.95||Math.abs(z[k]-z[j])>10){edge=true;break;}
    }
    const strength=edge?1:.24+.12*f.n.y+.09*f.n.x;
    for(let i=0;i<3;i++)image.data[4*k+i]=255-(255-rgb[id][i])*strength;
    image.data[4*k+3]=255;
  }
  ctx.putImageData(image,0,0);
  // The depth buffer already excludes hidden surfaces and holes. Flood the
  // connected visible portion on this plane, never the triangle outline.
  let previous: {mask:Uint8Array;url:string}|undefined;
  function highlight([x,y]:Point){
    if(x<x0||x>=x0+w||y<y0||y>=y0+h)return;
    const seed=Math.floor((y-y0)*scale)*width+Math.floor((x-x0)*scale);
    if(previous?.mask[seed])return previous.url;
    const face=faces[ids[seed]];
    if(!face)return;
    const same=faces.map(f=>f.index===face.index&&f.n.dot(face.n)>.999999&&Math.abs(f.a.dot(face.n)-face.a.dot(face.n))<.001);
    const mask=new Uint8Array(ids.length),queue=new Int32Array(ids.length);
    let tail=1;queue[0]=seed;mask[seed]=1;
    const layer=document.createElement("canvas");layer.width=width;layer.height=height;
    const brush=layer.getContext("2d")!,pixels=brush.createImageData(width,height);
    for(let i=0;i<tail;i++){
      const k=queue[i];let border=false;
      for(const j of [k-1,k+1,k-width,k+width]){
        if(!same[ids[j]]){border=true;continue;}
        if(!mask[j]){mask[j]=1;queue[tail++]=j;}
      }
      pixels.data.set(border?[38,106,177,255]:[75,213,201,125],4*k);
    }
    brush.putImageData(pixels,0,0);
    previous={mask,url:layer.toDataURL()};
    return previous.url;
  }
  function pick([x,y]:Point){
    if(x<x0||x>=x0+w||y<y0||y>=y0+h)return;
    const f=faces[ids[Math.floor((y-y0)*scale)*width+Math.floor((x-x0)*scale)]];
    if(!f)return;
    const n=f.n,u=Math.abs(n.y)>.99?new V(1,0,0):new V(0,1,0).cross(n).normalize();
    const v=n.clone().cross(u).normalize();
    const frame:Frame={o:n.clone().multiplyScalar(n.dot(f.a)).toArray(),u:u.toArray(),v:v.toArray()};
    return {frame,index:f.index,yaw:Math.atan2(n.x,n.z)*180/Math.PI,pitch:-Math.asin(Math.max(-1,Math.min(1,n.y)))*180/Math.PI};
  }
  return {url:canvas.toDataURL(),pick,highlight,x:x0,y:y0,width:w,height:h};
}
