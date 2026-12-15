import { memo } from "react";
import { closed, distance, projection, vertices, type Drawing, type Point, type Shape } from "./geometry";
import handFont from "../../fonts/MP_Hand.ttf?inline";

const coords = (p:Point) => p.map(n=>+n.toFixed(2)).join(",");
function stroke(points: Point[], loop: boolean, rough: boolean) {
  let path="M"+coords(points[0]);
  for(let i=1;i<points.length+Number(loop);i++){
    const [x,y]=points[i-1], p=points[i%points.length];
    const wiggle=Math.min(3,distance([x,y],p)*.04);
    path+=rough ? " Q"+coords([(x+p[0])/2+Math.cos(i*13)*wiggle,(y+p[1])/2+Math.sin(i*9)*wiggle])+" "+coords(p) : " L"+coords(p);
  }
  return path+(loop?" Z":"");
}

function Item({shape:s, drawing:d, index}:{shape:Shape; drawing:Drawing; index:number}) {
  const {project}=projection(d);
  const front=vertices(s).map(p=>project(p)), loop=!!closed(s);
  const depth=loop && d.mode!=="2D" ? (s.depth??0)*4 : 0;
  const back=vertices(s).map(p=>project(p,depth));
  const [a,b]=front;
  const outline=stroke(front,loop,d.hand && s.kind!=="pen");
  const text=(p:Point,label:string,center=false)=><text x={p[0]} y={p[1]} textAnchor={center?"middle":"start"}
    fontFamily={d.hand?"MP_Hand, cursive":"sans-serif"} fontSize={d.hand?21:17} fill={s.color}
    stroke="white" strokeWidth="5" paintOrder="stroke" dominantBaseline="central">{label}</text>;
  if(s.kind==="text") return <g data-item={index}>{text(a,s.label||"Testo")}</g>;
  const arrow=(p:Point,q:Point)=>{
    const angle=Math.atan2(p[1]-q[1],p[0]-q[0]);
    const tip=(r:number):Point=>[p[0]-12*Math.cos(r),p[1]-12*Math.sin(r)];
    return <path d={stroke([tip(angle-.4),p,tip(angle+.4)],false,d.hand)} fill="none"/>;
  };
  // Only draw the walls facing the viewer, independent of contour winding.
  const winding=Math.sign(front.reduce((sum,[x,y],i)=>{
    const [u,v]=front[(i+1)%front.length];return sum+x*v-y*u;
  },0));
  const sides=depth ? front.map(([x,y],i)=>{
    const j=(i+1)%front.length, [u,v]=front[j];
    const visible=winding*((u-x)*(back[i][1]-y)-(v-y)*(back[i][0]-x))<0;
    return {i,j,visible,order:(x+u)*Math.sin(d.mode==="Isometria"?Math.PI/4:d.yaw*Math.PI/180)+(y+v)*Math.sin(d.pitch*Math.PI/180)};
  }).filter(side=>side.visible).sort((a,b)=>a.order-b.order) : [];
  return <g data-item={index} stroke={s.color} strokeWidth={d.hand?2.3:2} strokeLinejoin="round" strokeLinecap="round" fill="none">
    {sides.map(({i,j})=>{
      const wall=stroke([front[i],front[j],back[j],back[i]],true,d.hand);
      return <g key={i}><path d={wall} fill="white"/><path d={wall} fill={s.color} fillOpacity={Math.abs(front[i][0]-front[j][0])<1?.32:.14}/></g>;
    })}
    {loop && depth>0 && <path d={outline} fill="white"/>}
    <path d={outline} fill={loop?s.color:"none"} fillOpacity={loop?.09:0}/>
    {loop && d.hand && <path d={outline} fill="url(#hatch)" stroke="none"/>}
    {d.hand && s.kind!=="pen" && <path d={stroke(front,loop,false)} opacity=".4" strokeWidth="1" transform="translate(.8 -.6)"/>}
    {(s.kind==="dim" || s.kind==="arrow") && arrow(b,a)}
    {s.kind==="dim" && <>{arrow(a,b)}{text([(a[0]+b[0])/2,(a[1]+b[1])/2],s.label || measure(s),true)}</>}
  </g>;
}
export function measure(s:Shape){
  return +(distance(s.points[0],s.points[1])/4).toFixed(1)+" mm";
}
export const Artwork=memo(function Artwork({drawing:d}:{drawing:Drawing}) {
  return <>
    <defs>
      <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8L8 0" stroke="#6981a2" strokeWidth=".8" opacity=".55"/></pattern>
    </defs>
    <g data-art="">
      {d.photo && <image href={d.photo} width="900" height="480"/>}
      {d.shapes.map((shape,index)=><Item key={index} shape={shape} drawing={d} index={index}/>)}
    </g>
  </>;
});

export function serialize(svg:SVGSVGElement,drawing:Drawing) {
  const {x,y,width,height}=svg.querySelector<SVGGElement>("[data-art]")!.getBBox();
  const copy=svg.cloneNode(true) as SVGSVGElement;
  copy.querySelectorAll("[data-ui]").forEach(el=>el.remove());
  copy.removeAttribute("class");
  copy.removeAttribute("style");
  copy.setAttribute("viewBox",[x-18,y-18,width+36,height+36].join(" "));
  copy.setAttribute("width",String(Math.round(width+36)));
  copy.setAttribute("height",String(Math.round(height+36)));
  if(drawing.hand && copy.querySelector("text")){
    const style=document.createElementNS(svg.namespaceURI,"style");
    style.textContent='@font-face{font-family:MP_Hand;src:url("'+handFont+'")}';
    copy.prepend(style);
  }
  const metadata=document.createElementNS(svg.namespaceURI,"metadata");
  metadata.id="nebula-sketch-v1";
  metadata.textContent=encodeURIComponent(JSON.stringify(drawing));
  copy.prepend(metadata);
  return new XMLSerializer().serializeToString(copy);
}
