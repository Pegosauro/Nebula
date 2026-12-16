import {edges} from "./edges";
import {planeProjection, validFrame,type Frame} from "./space";
export type Point = [number, number];
export const kinds = ["chain","pen","line","arrow","rect","ellipse","poly","text","dim"] as const;
export type Kind = typeof kinds[number];
export type Shape = { kind: Kind; points: Point[]; color: string; label?: string; frame?:Frame; cut?:boolean; depth?: number; reverse?: number; direction?: "forward"|"backward"|"both"|"symmetric"; through?:boolean; id?:string; parent?:string; support?:number; curve?:Point; bends?:(Point|null)[]; arcs?:({radius:number;large:boolean}|null)[] };
export type Drawing = { frame?:Frame; mode: "2D" | "Isometria" | "3D"; hand: boolean; yaw: number; pitch: number; shapes: Shape[]; photo?: string };
export const initial: Drawing = { mode: "2D", hand: true, yaw: 45, pitch: 35.264, shapes: [] };
export const distance = (a: Point, b: Point) => Math.hypot(a[0]-b[0], a[1]-b[1]);
export const closed = (s?: Shape) => s && ["rect","ellipse","poly"].includes(s.kind);
export const limit = (v:number, min:number, max:number) => Math.max(min, Math.min(max,v));

export function vertices(s: Shape): Point[] {
  if(s.arcs?.some(Boolean)||s.bends?.some(Boolean)||s.curve){
    const list=edges(s);
    if(list.length)return [...list.flatMap(e=>e.points.slice(0,-1)),...(closed(s)?[]:[list.at(-1)!.b])];
  }
  if (s.kind !== "rect" && s.kind !== "ellipse") return s.points;
  const [[x,y],[u,v]] = s.points;
  if (s.kind === "rect") return [[x,y],[u,y],[u,v],[x,v]];
  return Array.from({length:64},(_,i) => [(x+u+(u-x)*Math.cos(i*Math.PI/32))/2,(y+v+(v-y)*Math.sin(i*Math.PI/32))/2]);
}

export function projection(d: Drawing) {
  if(d.mode==="2D")return {project:(p:Point,_z=0)=>p,inverse:(p:Point)=>p};
  return planeProjection(d.mode==="Isometria"?{...d,yaw:45,pitch:35.264}:d);
}

export function snap(p: Point, shapes: Shape[], grid: boolean): Point {
  let nearest = p, best = 9;
  for (const shape of shapes) {
    const corners=vertices(shape);
    const points=corners.slice();
    if(shape.kind!=="pen")for(let i=1;i<corners.length+Number(!!closed(shape));i++){
      const a=corners[i-1],b=corners[i%corners.length];
      points.push([(a[0]+b[0])/2,(a[1]+b[1])/2]);
    }
    for (const q of points) {
      const gap = distance(q,p);
      if (gap < best) { best = gap; nearest = q; }
    }
  }
  if (best < 9 || !grid) return nearest;
  return [Math.round(p[0]/20)*20,Math.round(p[1]/20)*20];
}

export {regularize as recognize} from "./smart";

// Read only our data. Never mount markup supplied by a Vault file.
export function readDrawing(xml: string): Drawing {
  const match=xml.match(/<metadata id="nebula-sketch-v1">([^<]+)<\/metadata>/);
  if (!match || xml.length>21_000_000) throw Error("Schizzo non riconosciuto o troppo grande.");
  const d:Drawing=JSON.parse(decodeURIComponent(match[1]));
  const validPoint=(p:Point)=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<100000);
  if (!d || !validFrame(d.frame) || !["2D","3D","Isometria"].includes(d.mode) || typeof d.hand!=="boolean" ||
    !Number.isFinite(d.yaw)||Math.abs(d.yaw)>360||!Number.isFinite(d.pitch)||Math.abs(d.pitch)>90||
    (d.photo!==undefined && (typeof d.photo!=="string" || !/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(d.photo))) ||
    !Array.isArray(d.shapes) || d.shapes.length>2000 || !d.shapes.every(s=>s && validFrame(s.frame) && (s.cut===undefined||typeof s.cut==="boolean") && kinds.includes(s.kind) &&
      typeof s.color==="string" && /^#[\da-f]{6}$/i.test(s.color) &&
      (s.label===undefined || typeof s.label==="string" && s.label.length<=180) &&
      (s.id===undefined || typeof s.id==="string" && /^[\w-]{1,100}$/.test(s.id)) &&
      (s.parent===undefined || typeof s.parent==="string" && /^[\w-]{1,100}$/.test(s.parent)) &&
      (s.support===undefined || Number.isFinite(s.support)&&Math.abs(s.support)<1e6) &&
      (s.arcs===undefined || Array.isArray(s.arcs)&&s.arcs.length<=12000&&s.arcs.every(a=>a===null||
        a&&typeof a.large==="boolean"&&Number.isFinite(a.radius)&&Math.abs(a.radius)>0&&Math.abs(a.radius)<=1e10)) &&
      (s.bends===undefined || Array.isArray(s.bends)&&s.bends.length<=12000&&s.bends.every(p=>p===null||validPoint(p))) &&
      (s.curve===undefined || s.kind==="line"&&validPoint(s.curve)) &&
      (s.direction===undefined || ["forward","backward","both","symmetric"].includes(s.direction)) &&
      (s.reverse===undefined || Number.isFinite(s.reverse)&&s.reverse>=0&&s.reverse<=150) &&
      (s.through===undefined || typeof s.through==="boolean") &&
      (s.depth===undefined || Number.isFinite(s.depth)&&s.depth>=0&&s.depth<=150) &&
      Array.isArray(s.points)&&s.points.length>=(s.kind==="text"?1:s.kind==="poly"?3:2) && s.points.length<=12000 && s.points.every(validPoint)))
    throw Error("Dati dello schizzo non validi.");
  return d;
}
