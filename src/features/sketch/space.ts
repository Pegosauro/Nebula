import {Vector3 as V} from "three";
import type {Drawing,Point} from "./geometry";
export type Frame={o:number[];u:number[];v:number[]};
export const planes:Frame[]=[
  {o:[0,0,0],u:[1,0,0],v:[0,1,0]},
  {o:[0,0,0],u:[1,0,0],v:[0,0,1]},
  {o:[0,0,0],u:[0,0,1],v:[0,1,0]}
];
export function axes(f=planes[0]){
  const o=new V().fromArray(f.o),u=new V().fromArray(f.u),v=new V().fromArray(f.v);
  return {o,u,v,n:u.clone().cross(v)};
}
export function camera(d:Drawing){
  const a=d.yaw*Math.PI/180,b=d.pitch*Math.PI/180;
  const r=new V(Math.cos(a),0,-Math.sin(a));
  const down=new V(Math.sin(a)*Math.sin(b),Math.cos(b),Math.cos(a)*Math.sin(b));
  const eye=r.clone().cross(down);
  const view=(p:V):Point=>[450+.72*r.dot(p),240+.72*down.dot(p)];
  return {r,down,eye,view};
}
export function planeProjection(d:Drawing,f=d.frame??planes[0]){
  const {o,u,v,n}=axes(f),{view,eye,r,down}=camera(d);
  return {
    project:([x,y]:Point,z=0):Point=>view(o.clone().addScaledVector(u,x-450).addScaledVector(v,y-240).addScaledVector(n,-z)),
    inverse:([x,y]:Point):Point=>{
      const p=r.clone().multiplyScalar((x-450)/.72).addScaledVector(down,(y-240)/.72).sub(o);
      const den=eye.dot(n);
      p.addScaledVector(eye,-p.dot(n)/(Math.abs(den)<.01?.01:den));
      return [450+p.dot(u),240+p.dot(v)];
    }
  };
}
export function validFrame(f?:Frame){
  if(f===undefined)return true;
  if(!f||![f.o,f.u,f.v].every(a=>Array.isArray(a)&&a.length===3&&a.every(k=>Number.isFinite(k)&&Math.abs(k)<1e6)))return false;
  const {u,v}=axes(f);
  return Math.abs(u.length()-1)+Math.abs(v.length()-1)+Math.abs(u.dot(v))<.001;
}
