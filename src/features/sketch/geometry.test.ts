import {build} from "./solids";
import {describe,it,expect} from "vitest";
import {initial, projection, recognize, readDrawing, snap, type Shape} from "./geometry";
const pen:Shape={kind:"pen",points:[[10,10],[40,9],[70,10]],color:"#264672"};
const encode=(value:unknown)=>'<metadata id="nebula-sketch-v1">'+encodeURIComponent(JSON.stringify(value))+'</metadata>';

describe("Schizzi nelle note",()=>{
  it("ricostruisce le coordinate anche sui piani inclinati",()=>{
    for(const mode of ["2D","3D","Isometria"] as const){
      const {project,inverse}=projection({...initial,mode,yaw:-63,pitch:52});
      const [x,y]=inverse(project([105,312]));
      expect(x).toBeCloseTo(105); expect(y).toBeCloseTo(312);
    }
  });
  it("riconosce linee e rettangoli senza toccare il tratto originale",()=>{
    expect(recognize(pen).kind).toBe("line");
    expect(pen.points).toHaveLength(3);
    expect(recognize({...pen,points:[[0,0],[40,0],[40,30],[0,30],[1,1]]}).kind).toBe("rect");
    expect(snap([44,12],[pen],true)).toEqual([40,9]);
    expect(snap([101,52],[],true)).toEqual([100,60]);
  });
  it("legge solo metadati validi e impedisce risorse esterne",()=>{
    const drawing={...initial,shapes:[pen]};
    expect(readDrawing(encode(drawing))).toEqual(drawing);
    for(const unsafe of [{photo:"https://example.org/a.png"},{yaw:390},{shapes:[{...pen,color:"url(#test)"}]},{shapes:[{...pen,points:[]}]}]){
      expect(()=>readDrawing(encode({...drawing,...unsafe}))).toThrow();
    }
    expect(()=>readDrawing("<svg/>")).toThrow();
  });
});

it("raddrizza una U aperta e una L chiusa senza perdere il rientro",()=>{
  const u=recognize({...pen,points:[[0,1],[2,99],[101,100],[100,0]]});
  expect(u.kind).toBe("chain");
  expect(u.points[0][0]).toBeCloseTo(u.points[1][0]);
  expect(u.points[1][1]).toBeCloseTo(u.points[2][1]);
  const l=recognize({...pen,points:[[0,0],[32,1],[31,99],[140,101],[139,132],[1,131],[0,2]]});
  expect(l.kind).toBe("poly");
  expect(l.points).toHaveLength(6);
});
it("aggancia la direzione di un segmento obliquo esistente",()=>{
  const result=recognize({...pen,points:[[0,0],[100,37]]},[{...pen,kind:"line",points:[[0,0],[100,36]]}]);
  expect(result.points[1][1]/result.points[1][0]).toBeCloseTo(.36);
});

it("sottrae un foro passante nella mesh frontale",async()=>{
  const {build}=await import("./solids");
  const {planes}=await import("./space");
  const body:Shape={...pen,kind:"rect",points:[[350,140],[550,340]],depth:20};
  const hole:Shape={...pen,kind:"ellipse",frame:planes[0],points:[[420,210],[480,270]],cut:true,depth:30};
  const mesh=build([body,hole]);
  expect(mesh.length).toBeGreaterThan(12);
  const {Ray,Vector3}=await import("three");
  function hits(x:number){
    const ray=new Ray(new Vector3(x,0,10),new Vector3(0,0,-1));
    return mesh.some(f=>ray.intersectTriangle(f.a,f.b,f.c,false,new Vector3()));
  }
  expect(hits(0)).toBe(false);expect(hits(60)).toBe(true);
});

it("a linked pass-through cut affects only the selected body and follows depth changes",()=>{
  const front={o:[0,0,0],u:[1,0,0],v:[0,1,0]};
  const top={...front,o:[0,0,40]};
  const plate:Shape={id:"base",kind:"rect",points:[[330,120],[570,360]],depth:20,color:"#264672"};
  const boss:Shape={id:"boss",kind:"rect",points:[[370,160],[530,320]],depth:10,frame:front,color:"#264672",direction:"forward"};
  const hole:Shape={kind:"ellipse",points:[[425,215],[475,265]],frame:top,depth:5,cut:true,through:true,parent:"boss",support:40,direction:"backward",color:"#264672"};
  const original=build([plate,boss]);
  const result=build([plate,boss,hole]);
  expect(result.filter(f=>f.index===0)).toEqual(original.filter(f=>f.index===0));
  expect(result.filter(f=>f.index===1)).not.toEqual(original.filter(f=>f.index===1));
  const changed=build([plate,{...boss,depth:18},hole]);
  expect(Math.max(...changed.filter(f=>f.index===1).flatMap(f=>[f.a.z,f.b.z,f.c.z]))).toBeCloseTo(72);
  expect(changed.filter(f=>f.index===0)).toEqual(original.filter(f=>f.index===0));
});

import {bend,edges,insideBox,moveSides,omitSides} from "./edges";
import {vertices} from "./geometry";

it("keeps the closing curve through SVG metadata, translation and extrusion",()=>{
  const shape=bend({...pen,kind:"rect",points:[[0,0],[100,80]],depth:20},3,[-20,40]);
  const copy=readDrawing(encode({...initial,shapes:[shape]})).shapes[0];
  expect(vertices(copy)).toContainEqual([-20,40]);
  expect(edges(moveSides(copy,[3],[10,10]))[3].center).toEqual([-10,50]);
  expect(build([copy]).length).toBeGreaterThan(12);
  expect(omitSides(copy,[0])[0].kind).toBe("chain");
});
it("distinguishes a window from a crossing, including a curve outside its chord",()=>{
  const side=edges(bend({...pen,kind:"line",points:[[0,0],[100,0]]},0,[50,40]))[0];
  expect(insideBox(side.points,[0,-1],[100,30])).toBe(false);
  expect(insideBox(side.points,[52,39],[48,41])).toBe(true);
  expect(insideBox(side.points,[52,0],[48,5])).toBe(false);
});

import {arcPath,fitsRadii,withArc} from "./edges";
it("preserves a circular radius for minor, semicircular and major arcs on either side",()=>{
  for(const height of [-80,-50,-15,15,50,80]){
    const s=bend({...pen,kind:"line",points:[[0,0],[100,0]]},0,[67,height]);
    const edge=edges(s)[0];
    const radius=(2500+height*height)/(2*height);
    expect(edge.arc?.radius).toBeCloseTo(radius);
    expect(edge.arc?.large).toBe(Math.abs(height)>50);
    expect(edge.center[1]).toBeCloseTo(height);
    for(const [x,y] of edge.points)
      expect(Math.hypot(x-50,y-(height-radius))).toBeCloseTo(Math.abs(radius),8);
    expect(arcPath(s)).toContain(" A");
  }
});
it("retains the chosen radius when moving an endpoint and rejects a chord longer than the diameter",()=>{
  const arc=withArc({...pen,kind:"rect",points:[[0,0],[100,80]]},0,60);
  const moved=moveSides(arc,[1],[10,10]);
  expect(fitsRadii(moved)).toBe(true);
  expect(edges(moved)[0].arc?.radius).toBe(60);
  expect(fitsRadii(moveSides(arc,[1],[21,0]))).toBe(false);
  expect(readDrawing(encode({...initial,shapes:[arc]})).shapes[0].arcs).toEqual(arc.arcs);
});

it("reports a linked cut that removes no material and recomputes when the body changes",()=>{
  const front={o:[0,0,0],u:[1,0,0],v:[0,1,0]};
  const body:Shape={id:"base",kind:"rect",points:[[330,120],[570,360]],depth:20,
    frame:front,direction:"forward",color:"#264672"};
  const cut:Shape={kind:"ellipse",points:[[480,215],[520,265]],frame:{...front,o:[0,0,80]},
    depth:5,cut:true,through:true,parent:"base",support:80,direction:"backward",color:"#264672"};
  const warnings=new Set<number>();
  const reduced:Shape={...body,points:[[330,120],[450,360]]};
  expect(build([reduced,cut],warnings)).toEqual(build([reduced]));
  expect([...warnings]).toEqual([1]);
  expect(build([body,cut],warnings)).not.toEqual(build([body]));
  expect([...warnings]).toEqual([]);
  build([body,cut,{...cut}],warnings);
  expect([...warnings]).toEqual([2]);
  const partial:Shape={...body,points:[[330,120],[500,360]]};
  build([partial,cut],warnings);
  expect([...warnings]).toEqual([]);
});
