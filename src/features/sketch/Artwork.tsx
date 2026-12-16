import {arcPath} from "./edges";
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
  const {project}=projection({...d,frame:s.frame});
  const front=vertices(s).map(p=>project(p)), loop=!!closed(s);
  const [a,b]=front;
  const circular=s.arcs?.some(Boolean);
  const [x,y]=project([0,0]),u=project([1,0]),v=project([0,1]);
  const matrix=circular?"matrix("+[u[0]-x,u[1]-y,v[0]-x,v[1]-y,x,y].join(" ")+")":undefined;
  const outline=circular?arcPath(s):s.curve&&s.kind==="line"?"M"+coords(a)+" Q"+coords(project(s.curve))+" "+coords(front.at(-1)!):stroke(front,loop,d.hand && s.kind!=="pen");
  const text=(p:Point,label:string,center=false)=><text x={p[0]} y={p[1]} textAnchor={center?"middle":"start"}
    fontFamily={d.hand?"MP_Hand, cursive":"sans-serif"} fontSize={d.hand?21:17} fill={s.color}
    stroke="white" strokeWidth="5" paintOrder="stroke" dominantBaseline="central">{label}</text>;
  if(s.kind==="text") return <g data-item={index}>{text(a,s.label||"Testo")}</g>;
  const arrow=(p:Point,q:Point)=>{
    const angle=Math.atan2(p[1]-q[1],p[0]-q[0]);
    const tip=(r:number):Point=>[p[0]-12*Math.cos(r),p[1]-12*Math.sin(r)];
    return <path d={stroke([tip(angle-.4),p,tip(angle+.4)],false,d.hand)} fill="none"/>;
  };
  return <g data-item={index} stroke={s.color} strokeWidth={d.hand?2.3:2} strokeLinejoin="round" strokeLinecap="round" fill="none">
    <path d={outline} transform={matrix} fill={loop?s.color:"none"} fillOpacity={loop?.09:0}/>
    {!circular && d.hand && s.kind!=="pen" && !s.curve && <path d={stroke(front,loop,false)} opacity=".4" strokeWidth="1" transform="translate(.8 -.6)"/>}
    {(s.kind==="dim" || s.kind==="arrow") && arrow(b,a)}
    {s.kind==="dim" && <>{arrow(a,b)}{text([(a[0]+b[0])/2,(a[1]+b[1])/2],s.label || measure(s),true)}</>}
  </g>;
}
export function measure(s:Shape){
  return +(distance(s.points[0],s.points[1])/4).toFixed(1)+" mm";
}
export const Artwork=memo(function Artwork({drawing:d,model}:{drawing:Drawing;model?:ReturnType<typeof import("./solids").renderModel>}) {
  return <>
    <g data-art="">
      {d.photo && <image href={d.photo} width="900" height="480"/>}
      {model&&<image href={model.url} x={model.x} y={model.y} width={model.width} height={model.height}/>}
      {d.shapes.map((shape,index)=>model&&closed(shape)&&shape.depth?null:<Item key={index} shape={shape} drawing={d} index={index}/>)}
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
