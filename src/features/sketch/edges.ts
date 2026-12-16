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
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy),half=length/2;
    const nx=-dy/(length||1),ny=dx/(length||1);
    const arc=s.arcs?.[i];
    const radius=arc?Math.abs(arc.radius):0;
    const points:Point[]=[a];
    let center:Point=off?[m[0]+off[0],m[1]+off[1]]:s.curve?mid(m,s.curve):m;
    if(arc&&length){
      // Signed radius selects the side of the chord. Use the stable form
      // of the sagitta for shallow arcs and preserve the original endpoints.
      const sign=Math.sign(arc.radius),r=Math.max(radius,half);
      const h=Math.sqrt((r-half)*(r+half));
      const sag=sign*(arc.large?r+h:half*half/(r+h));
      center=[m[0]+nx*sag,m[1]+ny*sag];
      const alpha=Math.asin(half/r),sweep=2*(arc.large?Math.PI-alpha:alpha);
      // Sample only for mesh construction and picking, with <= 0.01 mm chord error.
      const steps=2*Math.min(512,Math.max(4,Math.ceil(sweep/(4*Math.acos(Math.max(0,1-.04/r))))));
      for(let k=1;k<steps;k++){
        const angle=(k/steps-.5)*sweep;
        const along=r*Math.sin(angle),normal=-sign*2*r*Math.sin(angle/2)**2;
        points.push([center[0]+ny*along+nx*normal,center[1]-nx*along+ny*normal]);
      }
    }else if(off||s.curve)for(let k=1;k<24;k++){
      // Existing quadratic curves keep their appearance until edited.
      const t=k/24;
      points.push([a[0]+t*dx+4*t*(1-t)*(center[0]-m[0]),a[1]+t*dy+4*t*(1-t)*(center[1]-m[1])]);
    }
    points.push(b);
    return {i,a,b,center,points,arc,half};
  });
}
export function fitsRadii(s:Shape){
  if(!s.arcs)return true;
  const p=nodes(s);
  return s.arcs.every((arc,i)=>{
    if(!arc)return true;
    const a=p[i],b=p[(i+1)%p.length];
    if(!a||!b)return false;
    const chord=Math.hypot(a[0]-b[0],a[1]-b[1]);
    return chord>1e-6&&chord<=2*Math.abs(arc.radius)+1e-7;
  });
}
export function withArc(s:Shape,i:number,radius:number,large=false):Shape{
  const bends=s.bends?.slice(),arcs=s.arcs?.slice()??[];
  if(bends)bends[i]=null;
  while(arcs.length<=i)arcs.push(null);
  arcs[i]=radius?{radius,large}:null;
  return {...s,curve:undefined,bends,arcs};
}
export function bend(s:Shape,i:number,p:Point):Shape{
  const {a,b,half}=edges(s)[i],m=mid(a,b);
  if(!half)return s;
  const sag=((b[0]-a[0])*(p[1]-m[1])-(b[1]-a[1])*(p[0]-m[0]))/(2*half);
  if(Math.abs(sag)<2)return withArc(s,i,0);
  return withArc(s,i,(half*half+sag*sag)/(2*sag),Math.abs(sag)>half);
}

// Native circular SVG commands in plane coordinates. Projection is applied
// to the complete path so tilted planar circles also print correctly.
export function arcPath(s:Shape){
  return "M"+s.points[0].join(",")+edges(s).map(({a,b,i,arc})=>{
    if(arc){
      const r=Math.abs(arc.radius);
      return " A"+r+" "+r+" 0 "+Number(arc.large)+" "+Number(arc.radius<0)+" "+b.join(",");
    }
    const off=s.bends?.[i],m=mid(a,b);
    return (off?" Q"+[m[0]+2*off[0],m[1]+2*off[1]].join(","):" L")+" "+b.join(",");
  }).join("")+(s.kind==="rect"||s.kind==="poly"?" Z":"");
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
      run={kind:"chain",points:[a],color:s.color,frame:s.frame,bends:[],arcs:[]};
      result.push(run);
    }
    run.points.push(b);run.arcs!.push(s.arcs?.[i]??null);run.bends!.push(s.bends?.[i]??null);
  }
  return result;
}
