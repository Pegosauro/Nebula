import type {Point, Shape} from "./geometry";

export function nodes(s:Shape):Point[]{
  if(s.kind!=="rect")return s.points;
  const [[x,y],[u,v]]=s.points;
  return [[x,y],[u,y],[u,v],[x,v]];
}
export function mid(a:Point,b:Point):Point{return [(a[0]+b[0])/2,(a[1]+b[1])/2];}
export function edges(s:Shape){
  if(!["line","chain","poly","rect","arrow","dim"].includes(s.kind))return [];
  const p=nodes(s);
  return p.slice(0,["poly","rect"].includes(s.kind)?p.length:p.length-1).map((a,i)=>{
    const b=p[(i+1)%p.length],m=mid(a,b),off=s.bends?.[i];
    const center:Point=off?[m[0]+off[0],m[1]+off[1]]:s.curve?mid(m,s.curve):m;
    const points:Point[]=[a];
    if(off||s.curve)for(let k=1;k<24;k++){
      const t=k/24;
      points.push([a[0]+t*(b[0]-a[0])+4*t*(1-t)*(center[0]-m[0]),a[1]+t*(b[1]-a[1])+4*t*(1-t)*(center[1]-m[1])]);
    }
    points.push(b);
    return {i,a,b,center,points};
  });
}
export function bend(s:Shape,i:number,p:Point):Shape{
  const side=edges(s)[i],m=mid(side.a,side.b);
  const bends=(s.bends??[]).slice();
  while(bends.length<=i)bends.push(null);
  bends[i]=Math.hypot(p[0]-m[0],p[1]-m[1])<2?null:[p[0]-m[0],p[1]-m[1]];
  return {...s,curve:undefined,bends};
}
export function insideBox(points:Point[],a:Point,b:Point){
  const lo=[Math.min(a[0],b[0]),Math.min(a[1],b[1])],hi=[Math.max(a[0],b[0]),Math.max(a[1],b[1])];
  if(a[0]<=b[0])return points.every(p=>p.every((v,i)=>v>=lo[i]&&v<=hi[i]));
  // Clip each polyline span against both slabs, including boundary contact.
  return points.some((p,k)=>{
    if(!k)return false;
    const q=points[k-1];
    let start=0,end=1;
    for(let i=0;i<2;i++){
      const delta=p[i]-q[i];
      if(!delta){if(p[i]<lo[i]||p[i]>hi[i])return false;continue;}
      const u=(lo[i]-q[i])/delta,v=(hi[i]-q[i])/delta;
      start=Math.max(start,Math.min(u,v));end=Math.min(end,Math.max(u,v));
    }
    return start<=end;
  });
}
export function moveSides(s:Shape,ids:number[],delta:Point):Shape{
  const p=nodes(s);
  const move=(v:Point):Point=>[v[0]+delta[0],v[1]+delta[1]];
  const keys=new Set(ids.flatMap(i=>[i,(i+1)%p.length]));
  return {...s,curve:s.curve&&move(s.curve),kind:s.kind==="rect"&&keys.size<p.length?"poly":s.kind,
    points:(s.kind==="rect"&&keys.size===p.length?s.points:p).map((v,i)=>keys.has(i)?move(v):v)};
}
export function omitSides(s:Shape,ids:number[]):Shape[]{
  if(!ids.length)return [s];
  const list=edges(s),result:Shape[]=[];
  if(s.kind==="poly"||s.kind==="rect")list.push(...list.splice(0,ids[0]));
  let run:Shape|undefined;
  for(const {a,b,i} of list){
    if(ids.includes(i)){run=undefined;continue;}
    if(!run){
      run={kind:"chain",points:[a],color:s.color,frame:s.frame,bends:[]};
      result.push(run);
    }
    run.points.push(b);run.bends!.push(s.bends?.[i]??null);
  }
  return result;
}
