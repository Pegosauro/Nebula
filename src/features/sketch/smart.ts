import {distance,limit,vertices,type Point,type Shape} from "./geometry";

const angle=(a:Point,b:Point)=>Math.atan2(b[1]-a[1],b[0]-a[0]);
const polar=(a:Point,theta:number,r:number):Point=>[a[0]+Math.cos(theta)*r,a[1]+Math.sin(theta)*r];
const step=Math.PI/12;
export function guide(a:Point,b:Point,others:Shape[],degrees=6){
  const raw=angle(a,b),length=distance(a,b);
  let best=degrees*Math.PI/180,theta=raw,label="",size=length;
  function tryAngle(t:number,name:string){
    const err=Math.abs(t-raw);
    if(err<=best+1e-6){best=err;theta=t;label=name;}
  }
  const multiple=Math.round(raw/step);
  tryAngle(multiple*step,Math.abs(multiple*15)+"°");
  for(const s of others){
    if(["pen","text","ellipse"].includes(s.kind))continue;
    const points=vertices(s);
    for(let i=1;i<points.length;i++){
      const p=points[i-1],q=points[i],v=angle(p,q),n=Math.round((raw-v)/(Math.PI/2));
      tryAngle(v+n*Math.PI/2,n%2?"⊥":"∥");
      const l=distance(p,q);
      if(Math.abs(l-length)<Math.min(5,length*.04)){size=l;}
    }
  }
  return {point:polar(a,theta,size),label:label+(size!==length?"  =":""),theta};
}

// Split at the most distant corner, keeping long straight runs intact.
function simplify(p:Point[],eps:number,level=0):Point[]{
  const a=p[0],b=p.at(-1)!,dx=b[0]-a[0],dy=b[1]-a[1];
  let at=0,max=eps;
  if(level<12)for(let i=1;i<p.length-1;i++){
    const [x,y]=p[i],u=limit(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
    const gap=Math.hypot(x-a[0]-u*dx,y-a[1]-u*dy);
    if(gap>max){at=i;max=gap;}
  }
  return at?[...simplify(p.slice(0,at+1),eps,level+1).slice(0,-1),...simplify(p.slice(at),eps,level+1)]:[a,b];
}
export function regularize(s:Shape,others:Shape[]=[],degrees=6):Shape{
  const p=s.points,first=p[0],last=p.at(-1)!;
  const xs=p.map(q=>q[0]),ys=p.map(q=>q[1]),x=Math.min(...xs),y=Math.min(...ys);
  const w=Math.max(...xs)-x,h=Math.max(...ys)-y,span=Math.max(w,h);
  if(span<12)return s;
  const loop=distance(first,last)<Math.max(10,span*.1)&&Math.min(w,h)>10;
  if(loop&&p.length>=10&&p.every(([i,j])=>Math.abs(Math.hypot((i-x)*2/w-1,(j-y)*2/h-1)-1)<.20)){
    const r=Math.abs(w-h)<span*.1?(w+h)/2:0;
    return {...s,kind:"ellipse",points:[[x,y],[x+(r||w),y+(r||h)]]};
  }
  // Circular arc through start, middle and end, only for a consistent radius.
  if(!loop&&p.length>=10){
    const mid=p[Math.floor(p.length/2)],a=mid[0]-first[0],b=mid[1]-first[1];
    const c=last[0]-first[0],d=last[1]-first[1],det=2*(a*d-b*c);
    if(Math.abs(det)>.15*span*span){
      const o:Point=[first[0]+((a*a+b*b)*d-(c*c+d*d)*b)/det,first[1]+((c*c+d*d)*a-(a*a+b*b)*c)/det];
      const radius=distance(first,o);
      if(p.every(v=>Math.abs(radius-distance(v,o))<Math.min(span*.04,radius*.08))){
        const start=angle(o,first);
        let sweep=angle(o,last)-start;
        if(sweep*det<0)sweep+=Math.sign(det)*2*Math.PI;
        return {...s,kind:"chain",points:Array.from({length:41},(_,i)=>polar(o,start+sweep*i/40,radius))};
      }
    }
  }
  const pts=simplify(loop?[...p.slice(0,-1),first]:p,Math.max(5,span*.022));
  if(loop)pts.pop();
  if(pts.length>32||pts.length<(loop?3:2))return s;
  const n=pts.length;
  const guides=others.slice();
  const edges=pts.slice(0,loop?n:n-1).map((a,i)=>{
    const b=pts[(i+1)%n],g=guide(a,b,guides,degrees);
    guides.push({...s,kind:"line",points:[a,g.point]});
    return {...g,mid:[(a[0]+b[0])/2,(a[1]+b[1])/2] as Point};
  });
  if(n===2)return {...s,kind:"line",points:[first,edges[0].point]};
  const result=pts.map((v,i):Point=>{
    if(!loop&&i===0)return polar(edges[0].mid,edges[0].theta,-distance(v,pts[1])/2);
    if(!loop&&i===n-1)return polar(edges[i-1].mid,edges[i-1].theta,distance(v,pts[i-1])/2);
    const a=edges[(i+n-1)%n],b=edges[i],det=Math.sin(b.theta-a.theta);
    if(Math.abs(det)<.1)return v;
    const t=((b.mid[0]-a.mid[0])*Math.sin(b.theta)-(b.mid[1]-a.mid[1])*Math.cos(b.theta))/det;
    const q=polar(a.mid,a.theta,t);
    return distance(q,v)<span*.15?q:v;
  });
  if(loop&&n===4&&edges.every(e=>Math.abs(Math.sin(2*e.theta))<.001))
    return {...s,kind:"rect",points:[result[0],result[2]]};
  return {...s,kind:loop?"poly":"chain",points:result};
}
