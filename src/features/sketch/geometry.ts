export type Point = [number, number];
export const kinds = ["pen","line","arrow","rect","ellipse","poly","text","dim"] as const;
export type Kind = typeof kinds[number];
export type Shape = { kind: Kind; points: Point[]; color: string; label?: string; depth?: number };
export type Drawing = { mode: "2D" | "Isometria" | "3D"; hand: boolean; yaw: number; pitch: number; shapes: Shape[]; photo?: string };
export const initial: Drawing = { mode: "2D", hand: true, yaw: 45, pitch: 35.264, shapes: [] };
export const distance = (a: Point, b: Point) => Math.hypot(a[0]-b[0], a[1]-b[1]);
export const closed = (s?: Shape) => s && ["rect","ellipse","poly"].includes(s.kind);
export const limit = (v:number, min:number, max:number) => Math.max(min, Math.min(max,v));

export function vertices(s: Shape): Point[] {
  if (s.kind !== "rect" && s.kind !== "ellipse") return s.points;
  const [[x,y],[u,v]] = s.points;
  if (s.kind === "rect") return [[x,y],[u,y],[u,v],[x,v]];
  return Array.from({length:64},(_,i) => [(x+u+(u-x)*Math.cos(i*Math.PI/32))/2,(y+v+(v-y)*Math.sin(i*Math.PI/32))/2]);
}

export function projection(d: Drawing) {
  const flat = d.mode === "2D";
  const {yaw,pitch} = d.mode === "Isometria" ? initial : d;
  const a = yaw*Math.PI/180, b = pitch*Math.PI/180;
  const scale = flat ? 1 : .72;
  const xx = flat ? 1 : Math.cos(a)*scale, xy = flat ? 0 : Math.sin(a)*Math.sin(b)*scale;
  const yy = flat ? 1 : Math.cos(b)*scale;
  const zx = flat ? 0 : Math.sin(a)*scale, zy = flat ? 0 : -Math.cos(a)*Math.sin(b)*scale;
  const project = ([x,y]: Point,z=0):Point => [450+(x-450)*xx+zx*z,240+(x-450)*xy+(y-240)*yy+zy*z];
  const inverse = ([x,y]: Point):Point => {
    const dx = (x-450)/xx;
    return [450+dx,240+(y-240-dx*xy)/yy];
  };
  return {project,inverse};
}

export function snap(p: Point, shapes: Shape[], grid: boolean): Point {
  let nearest = p, best = 9;
  for (const shape of shapes) {
    const points = shape.kind === "rect" ? vertices(shape) : shape.points;
    for (const q of points) {
      const gap = distance(q,p);
      if (gap < best) { best = gap; nearest = q; }
    }
  }
  if (best < 9 || !grid) return nearest;
  return [Math.round(p[0]/20)*20,Math.round(p[1]/20)*20];
}

export function recognize(s: Shape): Shape {
  const p = s.points, a = p[0], b = p.at(-1)!;
  const len = distance(a,b);
  if (len>15 && p.every(([x,y])=> Math.abs((x-a[0])*(b[1]-a[1])-(y-a[1])*(b[0]-a[0]))/len < 6))
    return {...s,kind:"line",points:[a,b]};
  const xs=p.map(q=>q[0]),ys=p.map(q=>q[1]);
  const x=Math.min(...xs),y=Math.min(...ys),u=Math.max(...xs),v=Math.max(...ys);
  if (Math.min(u-x,v-y)<20 || len>Math.max(18,Math.min(u-x,v-y)*.25)) return s;
  const corners = vertices({...s,kind:"rect",points:[[x,y],[u,v]]});
  const rect = corners.every(c=>p.some(q=>distance(c,q)<Math.min(u-x,v-y)*.12));
  if (!rect && !p.every(([i,j])=>Math.abs(Math.hypot((2*i-x-u)/(u-x),(2*j-y-v)/(v-y))-1)<.28)) return s;
  return {...s,kind:rect?"rect":"ellipse",points:[[x,y],[u,v]]};
}

// Read only our data. Never mount markup supplied by a Vault file.
export function readDrawing(xml: string): Drawing {
  const match=xml.match(/<metadata id="nebula-sketch-v1">([^<]+)<\/metadata>/);
  if (!match || xml.length>21_000_000) throw Error("Schizzo non riconosciuto o troppo grande.");
  const d:Drawing=JSON.parse(decodeURIComponent(match[1]));
  const validPoint=(p:Point)=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<100000);
  if (!d || !["2D","3D","Isometria"].includes(d.mode) || typeof d.hand!=="boolean" ||
    !Number.isFinite(d.yaw)||Math.abs(d.yaw)>80||!Number.isFinite(d.pitch)||Math.abs(d.pitch)>75||
    (d.photo!==undefined && (typeof d.photo!=="string" || !/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(d.photo))) ||
    !Array.isArray(d.shapes) || d.shapes.length>2000 || !d.shapes.every(s=>s && kinds.includes(s.kind) &&
      typeof s.color==="string" && /^#[\da-f]{6}$/i.test(s.color) &&
      (s.label===undefined || typeof s.label==="string" && s.label.length<=180) &&
      (s.depth===undefined || Number.isFinite(s.depth)&&s.depth>=0&&s.depth<=150) &&
      Array.isArray(s.points)&&s.points.length>=(s.kind==="text"?1:s.kind==="poly"?3:2) && s.points.length<=12000 && s.points.every(validPoint)))
    throw Error("Dati dello schizzo non validi.");
  return d;
}
