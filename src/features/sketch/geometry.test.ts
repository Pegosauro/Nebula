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
    for(const unsafe of [{photo:"https://example.org/a.png"},{yaw:90},{shapes:[{...pen,color:"url(#test)"}]},{shapes:[{...pen,points:[]}]}]){
      expect(()=>readDrawing(encode({...drawing,...unsafe}))).toThrow();
    }
    expect(()=>readDrawing("<svg/>")).toThrow();
  });
});
