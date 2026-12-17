import {withArc,fitsRadii,bend,edges,insideBox,moveSides,nodes,omitSides} from "./edges";
import { guide } from "./smart";
import { planes, axes, camera } from "./space";
import { build, faceSupport, renderModel, resolveShapes } from "./solids";
import { useMemo, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { ArrowUpRight, Box, Check, Circle, Copy, Download, Eraser, Expand, ImagePlus, Magnet, Minus, MousePointer2, Orbit, Pencil, Redo2, Ruler, Shrink, Square, Trash2, Type, Undo2, VectorSquare, X, FolderOpen } from "lucide-react";
import { useBackdropDismiss } from "../../components/ui/popupDismissal";
import { resolveImagePath } from "../../infrastructure/filesystem/vaultImages";
import { vaultService } from "../vault/vaultService";
import { Library } from "./Library";
import { Artwork, measure, serialize } from "./Artwork";
import { closed, distance, initial, limit, projection, readDrawing, recognize, snap, type Drawing, type Point, type Shape } from "./geometry";
import "../../fonts/pdfFonts.css";
import "./sketch.css";

const tools=[
  ["select","Seleziona e sposta",MousePointer2],["guided","Matita guidata",Pencil],["pen","Matita libera",Pencil],["line","Linea",Minus],
  ["arrow","Freccia",ArrowUpRight],["rect","Rettangolo",Square],["ellipse","Ellisse",Circle],
  ["poly","Profilo",VectorSquare],["text","Testo",Type],["dim","Quota",Ruler],["erase","Gomma",Eraser],
  ["rotate","Ruota vista",Orbit]
] as const;
type Tool=typeof tools[number][0];
type Props={path:string;source?:string;close:()=>void;save:(svg:string)=>Promise<void>};
type Drag={box?:boolean;group?:boolean;side?:number;orbit?:boolean;raw?:Drawing;fixed?:Shape;anchor?:Point;base:Drawing;start:Point;screen:Point;index:number;last:Drawing;handle?:number;pointer:number};
const colors=["#264672","#7657d6","#147866","#c24142","#202633"];
const errorText=(e:unknown)=>e instanceof Error?e.message:"Operazione non riuscita.";
const offset=(s:Shape,dx:number,dy:number):Shape=>({...s,curve:s.curve?[s.curve[0]+dx,s.curve[1]+dy]:undefined,points:s.points.map(([x,y])=>[x+dx,y+dy])});

export default function SketchEditor({path,source,close,save}:Props){
  const dialog=useRef<HTMLDialogElement>(null), canvas=useRef<SVGSVGElement>(null);
  const original=useRef(initial),drag=useRef<Drag|null>(null);
  const past=useRef<Drawing[]>([]),future=useRef<Drawing[]>([]);
  const [d,set]=useState(initial), [tool,setTool]=useState<Tool>(source?"select":"guided");
  const [color,setColor]=useState(colors[0]),[selected,select]=useState(-1);
  const [poly,setPoly]=useState<Point[]>([]),[hover,point]=useState<Point>();
  const [grid,toggle]=useState(true),[full,expand]=useState(false);
  const [busy,wait]=useState(!!source),[error,fail]=useState("");
  const [ready,loaded]=useState(!source);
  const label=useRef<HTMLInputElement>(null),file=useRef<HTMLInputElement>(null);
  const timer=useRef<number>(0);
  const [library,showLibrary]=useState(false);
  const [sideIndex,chooseSide]=useState<number>();
  const current=d.shapes[selected],{project,inverse}=projection(d);
  const side=current&&sideIndex!==undefined?edges(current)[sideIndex]:undefined;
  function setRadius(input:HTMLInputElement){
    if(!side||!current)return;
    const value=Number(input.value.trim().replace(",", "."))*4;
    if(!Number.isFinite(value)||value<side.half||value<=0||value>1e10){
      input.value=side.arc?String(Math.abs(side.arc.radius)/4):"";
      fail("Raggio minimo "+Math.ceil(side.half*250)/1000+" mm (metà della distanza tra i vertici).");
      return;
    }
    const sign=Math.sign(side.arc?.radius??1);
    patch(withArc(current,side.i,sign*value,side.arc?.large));
  }
  const [choosePlane,pickPlane]=useState<"model"|"extrude"|null>(null);
  const [faceMode,chooseFace]=useState(false);
  const [hoverFace,markFace]=useState<string>();
  const [windowBox,box]=useState<[Point,Point]>();
  const [group,groupTo]=useState<Map<number,number[]>>(new Map());
  const count=Array.from(group.values()).reduce((a,b)=>a+b.length,0);
  function clearGroup(){box(undefined);groupTo(new Map());}
  function deleteSides(){
    if(d.shapes.some((s,i)=>group.has(i)&&(s.depth||s.id&&d.shapes.some(t=>t.parent===s.id)))){
      fail("Non puoi aprire il profilo di un solido. Modifica i vertici o curva i lati.");return;
    }
    commit({...d,shapes:d.shapes.flatMap((s,i)=>omitSides(s,group.get(i)??[]))});
    select(-1);
  }
  const [attachment,setAttachment]=useState<Pick<Shape,"parent"|"support">>({});
  const [editProfile,edit]=useState(false);
  const resolved=useMemo(()=>resolveShapes(d.shapes),[d.shapes]);
  const [view,viewTo]=useState([0,0,900,480]);
  const pan=useRef<number[]|undefined>(undefined);
  const [assist,show]=useState("");
  const [angle,tolerance]=useState(6);
  const model=d.mode!=="2D";
  const active=model?d.frame:undefined;
  const nearby=d.shapes.filter(s=>JSON.stringify(s.frame)===JSON.stringify(active));
  const {solids,ineffectiveCuts}=useMemo(()=>{
    const ineffectiveCuts=new Set<number>();
    if(!model)return {solids:[],ineffectiveCuts};
    try{return {solids:build(d.shapes,ineffectiveCuts),ineffectiveCuts};}
    catch{return {solids:null,ineffectiveCuts:new Set<number>()};}
  },[model,d.shapes]);
  const rendered=useMemo(()=>solids?.length?renderModel(d,solids,drag.current?1:2):undefined,[solids,d.yaw,d.pitch,d.hand]);
  function resetView(){
    const bounds=canvas.current?.querySelector<SVGGElement>("[data-art]")?.getBBox();
    if(!bounds||(!bounds.width&&!bounds.height)){viewTo([0,0,900,480]);return;}
    const w=Math.max(bounds.width+100,(bounds.height+60)*900/480,150),h=w*480/900;
    viewTo([bounds.x+(bounds.width-w)/2,bounds.y+(bounds.height-h)/2,w,h]);
  }
  function plane(i:number){
    const frame=planes[i];
    const action=choosePlane;
    const target=closed(current)?selected:d.shapes.findLastIndex(s=>closed(s)&&!s.depth);
    let shapes=d.shapes.map(s=>s.frame?s:{...s,frame});
    if(action==="extrude"&&target>=0)shapes=shapes.map((s,k)=>k===target?{...s,id:s.id??crypto.randomUUID(),depth:s.depth||50,direction:"forward"}:s);
    commit({...d,mode:"3D",frame,yaw:45,pitch:35.264,shapes});
    pickPlane(null);setAttachment({});changeTool(action==="extrude"?"rotate":"guided");
    if(action==="extrude")select(target);
  }
  function face(p:Point){
    const hit=rendered?.pick(p);if(!hit){show("Scegli una faccia visibile del solido.");return;}
    const {frame,yaw,pitch,index}=hit;
    const body=resolved[index];
    const id=body.id??crypto.randomUUID();
    const n=axes(frame).n;
    const support=faceSupport(body,frame);
    if(Math.abs(support-n.dot(axes(frame).o))>.8){show("Questa faccia non è ancora supportata. Scegli una faccia esterna del solido.");return;}
    const shapes=d.shapes.map((s,i)=>i===index?{...s,id}:s);
    commit({...d,frame,yaw,pitch,shapes});chooseFace(false);markFace(undefined);
    setAttachment({parent:id,support});changeTool("guided");
    show("Faccia attiva · Disegna un contorno da estrudere o tagliare");
  }
  function toolClick(t:Tool){
    changeTool(t);
    if((t==="guided"||t==="pen")&&model&&solids?.length){chooseFace(true);show("Su quale faccia vuoi disegnare? Clicca la faccia evidenziata.");}
    else chooseFace(false);
  }
  const empty=!d.photo&&!d.shapes.length;
  const dirty=d!==original.current||!!poly.length;
  useLayoutEffect(()=>{
    const el=dialog.current!;el.showModal();
    return ()=>{el.close();clearTimeout(timer.current);};
  },[]);
  useEffect(()=>{
    if(!source)return;
    let live=true;
    (async()=>{
      const blob=await vaultService.readImage(resolveImagePath(path,source));
      const data=readDrawing(await blob.text());
      if(live){original.current=data;set(data);loaded(true);}
    })().catch(e=>{if(live)fail(errorText(e));}).finally(()=>{if(live)wait(false);});
    return ()=>{live=false;};
  },[source,path]);
  useEffect(()=>{
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);

  function commit(next:Drawing,base=d){
    clearGroup();past.current=[...past.current.slice(-59),base];future.current=[];
    set(next);fail("");
  }
  function changeTool(t:Tool){
    chooseSide(undefined);clearGroup();show("");setPoly([]);point(undefined);setTool(t);markFace(undefined);
    if(t!=="select")select(-1);
  }
  function history(redo=false){
    canvas.current?.focus();
    if(poly.length){setPoly(poly.slice(0,-1));return;}
    const next=(redo?future:past).current.pop();if(!next)return;
    (redo?past:future).current.push(d);set(next);select(-1);chooseFace(false);edit(false);setAttachment({});changeTool("select");
  }
  function patch(changes:Partial<Shape>){
    commit({...d,shapes:d.shapes.map((s,i)=>i===selected?{...s,...changes}:s)});
  }
  function add(shape:Shape){
    commit({...d,shapes:[...d.shapes,{...attachment,...shape}]});changeTool("select");select(d.shapes.length);
    if(shape.kind==="text") requestAnimationFrame(()=>label.current?.select());
  }
  function remove(i:number){
    if(i<0)return;
    const id=d.shapes[i]?.id;if(id&&d.shapes.some(s=>s.parent===id)){fail("Rimuovi prima le operazioni collegate a questo corpo.");return;}
    commit({...d,shapes:d.shapes.filter((_,k)=>k!==i)});select(-1);
  }
  function finishProfile(){
    if(poly.length>=3)add({kind:"poly",points:poly,color,frame:active});
  }
  function mode(m:Drawing["mode"],extrude=false){
    edit(false);chooseFace(false);
    if(m==="2D"){
      pickPlane(null);setAttachment({});commit({...d,mode:"2D"});changeTool("guided");return;
    }
    const target=closed(current)?selected:d.shapes.findLastIndex(s=>closed(s));
    if(!d.frame&&!d.shapes.some(s=>s.depth)){pickPlane(extrude?"extrude":"model");return;}
    const shapes=extrude&&target>=0?d.shapes.map((s,i)=>i===target?{...s,frame:s.frame??d.frame,id:s.id??crypto.randomUUID(),depth:s.depth||50,direction:s.cut?"forward":s.direction??"forward",cut:false,through:false}:s):d.shapes;
    commit({...d,mode:"3D",shapes,...(m==="Isometria"||extrude?{yaw:45,pitch:35.264}:{})});
    changeTool("rotate");select(target);
  }
  function editSelected(){
    if(!current)return;
    const f=resolved[selected].frame;
    const n=axes(f).n;
    if(model)set({...d,frame:f,yaw:Math.atan2(n.x,n.z)*180/Math.PI,pitch:-Math.asin(Math.max(-1,Math.min(1,n.y)))*180/Math.PI});
    chooseFace(false);changeTool("select");select(selected);edit(true);
  }
  const screen=(e:PointerEvent<SVGSVGElement>):Point=>{
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(canvas.current!.getScreenCTM()!.inverse());
    return [p.x,p.y];
  };
  const position=(e:PointerEvent<SVGSVGElement>)=>{
    const p=inverse(screen(e));
    if(tool==="pen"||tool==="select"||e.altKey)return p;
    return snap(p,nearby,grid);
  };
  function down(e:PointerEvent<SVGSVGElement>){
    if(!e.isPrimary||busy||drag.current)return;
    if(e.button===1){
      e.preventDefault();canvas.current!.setPointerCapture(e.pointerId);
      pan.current=[e.clientX,e.clientY,...view];return;
    }
    if(faceMode&&e.button===0){face(screen(e));return;}
    const orbit=model&&(e.button===2||tool==="rotate");
    if(!orbit&&e.button!==0)return;
    e.preventDefault();canvas.current!.focus();
    const p=position(e),target=e.target as Element;
    if(orbit){
      markFace(undefined);
      canvas.current!.setPointerCapture(e.pointerId);
      drag.current={base:d,last:d,start:p,screen:screen(e),index:-1,pointer:e.pointerId,orbit:true};return;
    }
    if(model&&tool!=="select"&&tool!=="erase"&&Math.abs(axes(active).n.dot(camera(d).eye))<.08){
      fail("Piano visto di taglio. Ruota la vista o scegli un altro piano.");return;
    }
    const hit=Number(target.closest("[data-item]")?.getAttribute("data-item")??rendered?.pick(screen(e))?.index??-1);
    if(tool==="pen"){select(-1);show("");}
    if(tool==="erase"){remove(hit);return;}
    if(tool==="text"){add({kind:"text",points:[p],frame:active,label:"Testo",color});return;}
    if(tool==="poly"){
      if(poly.length>=3 && (distance(p,poly[0])<14 || e.detail>=2))finishProfile();
      else if(!poly.length||distance(p,poly.at(-1)!)>2)setPoly([...poly,p]);
      return;
    }
    const handle=target.getAttribute("data-handle"),side=target.getAttribute("data-bend");
    const groupHit=target.hasAttribute("data-group");
    if(tool==="select"&&!groupHit){
      chooseSide(side===null?undefined:Number(side));
      clearGroup();
      if(hit<0){
        const q=screen(e);box([q,q]);if(!editProfile)select(-1);
        canvas.current!.setPointerCapture(e.pointerId);
        drag.current={base:d,last:d,box:true,start:p,screen:q,index:-1,pointer:e.pointerId};
        return;
      }
    }
    let index=d.shapes.length;
    if(tool==="select"){
      index=groupHit?Array.from(group.keys())[0]:handle===null?hit:selected;
      if(!groupHit)select(index);if(index<0)return;
      setColor(d.shapes[index].color);
      if(model&&d.shapes[index].depth&&!editProfile)return;
    }
    canvas.current!.setPointerCapture(e.pointerId);
    drag.current={base:d,last:d,start:p,screen:screen(e),index,group:groupHit,side:side===null?undefined:Number(side),handle:handle===null?undefined:Number(handle),pointer:e.pointerId};
  }
  function move(e:PointerEvent<SVGSVGElement>){
    const g=drag.current;
    if(pan.current){
      const [x,y,a,b,w,h]=pan.current,k=canvas.current!.getScreenCTM()!.a;
      viewTo([a-(e.clientX-x)/k,b-(e.clientY-y)/k,w,h]);return;
    }
    if(!g){if(faceMode)markFace(rendered?.highlight(screen(e)));if(tool==="poly")point(position(e));return;}
    if(g.pointer!==e.pointerId)return;
    const {base,start,index}=g,shapes=base.shapes.slice();
    const [sx,sy]=screen(e);
    if(g.box){box([g.screen,[sx,sy]]);return;}
    if(g.orbit){
      g.last={...base,yaw:(base.yaw+(sx-g.screen[0])*.4)%360,pitch:limit(base.pitch-(sy-g.screen[1])*.4,-90,90)};
      set(g.last);return;
    }
    let p=position(e);
    if(tool==="select"){
      if(g.group){
        for(const [k,ids] of group){
          const inv=projection({...base,frame:resolved[k].frame}).inverse;
          const a=inv(g.screen),b=inv([sx,sy]);
          shapes[k]=moveSides(shapes[k],ids,[b[0]-a[0],b[1]-a[1]]);
        }
      }else{
        const inv=projection({...base,frame:resolved[index].frame}).inverse;
        p=inv([sx,sy]);const a=inv(g.screen);
        if(g.side!==undefined)shapes[index]=bend(shapes[index],g.side,p);
        else if(g.handle!==undefined){
          const points=nodes(shapes[index]).slice();
          points[g.handle]=snap(p,[],grid&&!e.altKey);
          shapes[index]={...shapes[index],kind:shapes[index].kind==="rect"?"poly":shapes[index].kind,points};
        }else shapes[index]=offset(shapes[index],p[0]-a[0],p[1]-a[1]);
      }
      if(shapes.some((s,k)=>s!==base.shapes[k]&&!fitsRadii(s))){
        show("Con questo raggio la distanza tra i vertici non può superare il diametro.");return;
      }
      show("");
    }else if(tool==="pen"){
      if(g.fixed&&g.anchor){
        const a=closed(g.fixed)?g.fixed.points.reduce((far,v)=>distance(v,g.anchor!)>distance(far,g.anchor!)?v:far,g.fixed.points[0]):g.fixed.points[0];
        const k=limit(distance(p,a)/Math.max(1,distance(g.anchor,a)),.1,8);
        const points:Point[]=g.fixed.kind==="line"?[a,snap(guide(a,p,nearby,angle).point,nearby,false)]:
          g.fixed.points.map(([x,y])=>[a[0]+(x-a[0])*k,a[1]+(y-a[1])*k]);
        shapes[index]={...g.fixed,points};g.last={...base,shapes};set(g.last);return;
      }
      const prev=g.last.shapes[index]?.points??[start];
      if(distance(p,prev.at(-1)!)<1.6 || prev.length>=12000)return;
      shapes[index]={kind:"pen",points:[...prev,p],color,frame:active};
      clearTimeout(timer.current);
      timer.current=window.setTimeout(()=>{
        if(drag.current!==g)return;
        const shape=recognize(shapes[index],nearby,angle);
        if(shape.kind!=="pen"){
          g.raw=g.last;g.fixed=shape;g.anchor=p;
          show(shape.kind==="line"?"Linea · "+guide(start,p,nearby,angle).label:closed(shape)?"Profilo chiuso · E per estrudere":"Segmenti raddrizzati · Esc per il tratto originale");
        }
        if(shape.kind!=="pen"){g.last={...base,shapes:[...base.shapes,shape]};set(g.last);}
      },400);
    }else if(tool!=="text"&&tool!=="erase"&&tool!=="poly"&&tool!=="rotate"){
      p=e.altKey?inverse([sx,sy]):snap(inverse([sx,sy]),nearby,grid);
      if((tool==="guided"||tool==="line"||tool==="arrow")&&!e.altKey&&!e.shiftKey){
        const guided=guide(start,p,nearby,angle);p=snap(guided.point,nearby,false);show(guided.label);
      }
      const dx=p[0]-start[0],dy=p[1]-start[1];
      if(e.shiftKey){
        if(tool==="rect"||tool==="ellipse")p=[p[0],start[1]+Math.sign(dy||1)*Math.abs(dx)];
        else p=Math.abs(dx)>Math.abs(dy)?[p[0],start[1]]:[start[0],p[1]];
      }
      shapes[index]={kind:tool==="guided"?"line":tool,points:[start,p],color,frame:active,...attachment};
    }
    g.last={...base,shapes};set(g.last);
  }
  function end(e:PointerEvent<SVGSVGElement>){
    pan.current=undefined;const g=drag.current;if(!g||g.pointer!==e.pointerId)return;
    clearTimeout(timer.current);drag.current=null;
    if(g.box){
      box(undefined);const to=screen(e);
      if(e.type!=="pointerup"||distance(to,g.screen)<3)return;
      const selection=new Map<number,number[]>();
      resolved.forEach((s,i)=>{
        if(model&&s.depth&&(!editProfile||selected!==i))return;
        const {project}=projection({...d,frame:s.frame});
        const list=edges(s).filter(edge=>insideBox(edge.points.map(p=>project(p)),g.screen,to)).map(edge=>edge.i);
        if(list.length)selection.set(i,list);
      });
      groupTo(selection);return;
    }
    const shape=g.last.shapes[g.index];
    if(e.type!=="pointerup"||g.last===g.base|| (!g.orbit&&tool!=="select"&&
      (!shape||shape.points.length===2 && distance(...shape.points as [Point,Point])<2))){
      set(g.base);return;
    }
    if(tool==="guided"&&!g.orbit&&shape){
      const last=g.base.shapes.at(-1),[start,end]=shape.points;
      if(last&&(last.kind==="line"||last.kind==="chain")&&!last.curve&&!last.arcs?.some(Boolean)&&!last.bends?.some(Boolean)&&JSON.stringify(last.frame)===JSON.stringify(shape.frame)&&distance(last.points.at(-1)!,start)<12){
        const points=[...last.points,end],loop=points.length>=4&&distance(points[0],end)<12;
        const joined:Shape={...last,kind:loop?"poly":"chain",points:loop?points.slice(0,-1):points};
        commit({...g.base,shapes:[...g.base.shapes.slice(0,-1),joined]},g.base);if(loop)changeTool("select");select(g.index-1);
        show(loop?"Profilo chiuso · E per estrudere":"Segmenti collegati");return;
      }
      commit(g.last,g.base);select(g.index);return;
    }
    commit(g.last,g.base);
    if(!g.orbit && (tool!=="pen"||g.fixed)){
      changeTool(g.fixed&&!closed(shape)?"pen":"select");select(g.index);chooseSide(g.side);
      if(g.fixed)show(closed(shape)?"Profilo chiuso · E per estrudere":"Tratto corretto · Ctrl Z per annullare");
    }
  }
  async function finish(){
    if(busy||drag.current)return;
    if(editProfile){show("Concludi la modifica del profilo prima di salvare.");return;}
    if(!solids){fail("Geometria non valida. Annulla l’ultima modifica.");return;}
    if(poly.length){fail("Chiudi il profilo oppure premi Esc per annullarlo.");return;}
    if(!dirty||empty&&!source){close();return;}
    if(empty){fail("Per eliminare lo schizzo, selezionalo nella nota e premi Canc.");return;}
    wait(true);
    try{
      await document.fonts.ready;
      const xml=serialize(canvas.current!,d);
      readDrawing(xml);
      await save(xml);close();
    }catch(e){fail(errorText(e));wait(false);}
  }
  const backdrop=useBackdropDismiss(dialog,()=>void finish());
  function cancel(){
    if(!busy && (!dirty||window.confirm("Uscire senza salvare le modifiche allo schizzo?")))close();
  }
  function download(){
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([serialize(canvas.current!,d)],{type:"image/svg+xml"}));
    a.download="Schizzo.svg";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  }
  async function insert(f?:File){
    if(!f||busy)return;
    showLibrary(false);wait(true);
    try{
      if(f.size>20*1024*1024)throw Error("File oltre 20 MB.");
      if(f.name.toLowerCase().endsWith(".svg")){
        const other=readDrawing(await f.text());
        const ids=new Map(other.shapes.flatMap(s=>s.id?[[s.id,crypto.randomUUID()] as const]:[]));
        const shapes=other.shapes.map(s=>({...s,id:s.id?ids.get(s.id):undefined,parent:s.parent?ids.get(s.parent):undefined}));
        commit(empty?other:{...d,shapes:[...d.shapes,...shapes],photo:d.photo??other.photo});
      }else{
        if(!["image/jpeg","image/png","image/webp"].includes(f.type)||f.size>6*1024*1024)throw Error("Usa PNG, JPEG o WebP fino a 6 MB.");
        const reader=new FileReader();
        const photo=await new Promise<string>((resolve,reject)=>{
          reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(f);
        });
        const image=new Image();image.src=photo;await image.decode();
        commit({...d,photo});
      }
      changeTool("select");select(-1);
    }catch(e){fail(errorText(e));}finally{wait(false);}
  }
  const hint=tool==="guided"?"Trascina per un segmento dritto · Riparti dall’estremo per collegare più segmenti":tool==="poly"?"Clic sui vertici · Invio per chiudere · Esc per annullare":
    tool==="pen"?"Disegna liberamente · Tieni fermo il tratto per 0,4 secondi per regolarizzarlo":
    tool==="rotate"?"Trascina per ruotare · Doppio clic sulla faccia per disegnare":
    tool==="select"?(windowBox?(windowBox[1][0]<windowBox[0][0]?"Intersezione · Include i segmenti attraversati":"Finestra · Solo segmenti interamente contenuti"):count?count+" segmenti selezionati · Trascina per spostare · Canc per eliminare":"Trascina sul vuoto · Verso destra per contenere, verso sinistra per intersecare"):
    tool==="erase"?"Tocca un elemento per eliminarlo":tool==="text"?"Clicca dove vuoi scrivere":"Trascina · Maiusc per vincolare · Alt per ignorare la griglia";
  return <dialog ref={dialog} className={"sketch"+(full?" expanded":"")} aria-label="Schizzo" {...backdrop}
    onPaste={e=>{const f=e.clipboardData.files[0];if(f){e.preventDefault();void insert(f);}}}
    onCancel={e=>{e.preventDefault();if(count)clearGroup();else if(choosePlane)pickPlane(null);else if(faceMode){chooseFace(false);markFace(undefined);show("");}else if(poly.length)changeTool("select");else cancel();}}
    onKeyDown={e=>{
      e.stopPropagation();
      if(e.key==="Escape"&&drag.current){
        e.preventDefault();clearGroup();const g=drag.current;clearTimeout(timer.current);
        if(g.raw){g.last=g.raw;g.fixed=undefined;set(g.raw);show("");}else{set(g.base);drag.current=null;}return;
      }
      if(busy||drag.current)return;
      const ctrl=e.ctrlKey||e.metaKey;
      if(ctrl&&e.key.toLowerCase()==="s"){e.preventDefault();void finish();return;}
      if(e.target instanceof HTMLInputElement){if(e.key==="Enter")canvas.current?.focus();return;}

      if(!ctrl&&e.key.toLowerCase()==="f")resetView();
      if(ctrl&&e.key.toLowerCase()==="z"){e.preventDefault();history(e.shiftKey);}
      if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();if(count)deleteSides();else remove(selected);}
      if(poly.length&&e.key==="Enter"){e.preventDefault();finishProfile();}
      if(!ctrl&&e.key.toLowerCase()==="e"&&closed(current))mode("3D",true);
    }}>
    <fieldset disabled={busy||!ready}>
      <div className="sk-row sk-header">
        <button aria-pressed={!model} onClick={()=>mode("2D")}>Schizzo</button>
        <button aria-pressed={model} onClick={()=>mode("3D")}>Modello</button>
        <button title="Vista isometrica" onClick={()=>mode("Isometria")}>Isometria</button>
        {model&&["Frontale","Sopra","Lato"].map((name,i)=><button key={name} aria-pressed={JSON.stringify(active??planes[0])===JSON.stringify(planes[i])} onClick={()=>plane(i)}>{name}</button>)}
        <button title="Ripristina zoom (F)" onClick={resetView}>{Math.round(90000/view[2])}%</button>
        <i/>
        {[true,false].map(hand=><button key={String(hand)} aria-pressed={d.hand===hand} onClick={()=>commit({...d,hand})}>{hand?"A mano":"Preciso"}</button>)}
        <span/>
        <button title="Annulla" disabled={!past.current.length&&!poly.length} onClick={()=>history()}><Undo2/></button>
        <button title="Ripristina" disabled={!future.current.length} onClick={()=>history(true)}><Redo2/></button>
        <button title="Espandi o riduci" onClick={()=>expand(!full)}>{full?<Shrink/>:<Expand/>}</button>
        <button className="sk-done" onClick={()=>void finish()}><Check/>Fine</button>
        <button title="Esci senza salvare" onClick={cancel}><X/></button>
      </div>
      {choosePlane&&<div className="sk-plane" aria-label="Scegli un piano per il 3D">
        <svg viewBox="0 0 100 90" aria-hidden="true">
          <path onClick={()=>plane(1)} d="M50 4 94 27 50 51 6 27Z" fill="#78add4"><title>Superiore</title></path>
          <path onClick={()=>plane(0)} d="M6 27 50 51V86L6 62Z" fill="#5379ba"><title>Frontale</title></path>
          <path onClick={()=>plane(2)} d="M50 51 94 27V62L50 86Z" fill="#47728b"><title>Destro</title></path>
        </svg>
        <div><strong>Su quale piano vuoi posare lo schizzo?</strong><div className="sk-row">{["Superiore","Frontale","Destro"].map((n,i)=><button key={n} onClick={()=>plane([1,0,2][i])}>{n}</button>)}<button onClick={()=>pickPlane(null)}>Annulla scelta</button></div></div>
      </div>}
      <div className="sk-body">
        <div className="sk-tools">
          {tools.map(([key,name,Icon])=>key==="rotate"&&d.mode!=="3D"?null:
            <button key={key} aria-label={name} title={name} aria-pressed={tool===key} onClick={()=>toolClick(key)}><Icon/></button>)}
        </div>
        {model&&d.shapes.length>0&&<aside className="sk-operations" aria-label="Albero delle operazioni">
          <strong>Operazioni</strong>
          {d.shapes.map((s,i)=>!closed(s)?null:<div key={s.id??i}>
            <button aria-pressed={selected===i} onClick={()=>{chooseFace(false);changeTool("select");select(i);}}>Schizzo {i+1}</button>
            {!!s.depth&&<button className="sk-op" aria-pressed={selected===i}
              aria-describedby={ineffectiveCuts.has(i)?"sk-cut-warning-"+i:undefined}
              onClick={()=>{chooseFace(false);changeTool("select");select(i);}}>{s.cut?"Taglio":"Estrusione"} {i+1}</button>}
            {ineffectiveCuts.has(i)&&<p className="sk-cut-warning" id={"sk-cut-warning-"+i}>Non asporta materiale</p>}
          </div>)}
        </aside>}
        <svg ref={canvas} className={"sk-paper sk-"+tool} tabIndex={0} aria-label="Foglio di disegno" viewBox={view.join(" ")} onContextMenu={e=>e.preventDefault()}
          onDoubleClick={e=>{if(model&&(tool==="rotate"||tool==="select"))face(screen(e as PointerEvent<SVGSVGElement>));}}
          onWheel={e=>{
            if(drag.current)return;
            const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(canvas.current!.getScreenCTM()!.inverse());
            const k=limit(view[2]*(e.deltaY>0?1.15:1/1.15),90,3600)/view[2];
            viewTo([p.x+(view[0]-p.x)*k,p.y+(view[1]-p.y)*k,view[2]*k,view[3]*k]);
          }}
          onPointerLeave={()=>markFace(undefined)} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
          {grid&&<g data-ui="" pointerEvents="none">
            {d.mode==="2D"?<><defs><pattern id="sk-dots" width="20" height="20" patternUnits="userSpaceOnUse" x="-2" y="-2"><circle cx="2" cy="2" r="1.2" fill="#c6ccdb"/></pattern></defs>
              <rect width="900" height="480" fill="url(#sk-dots)"/></>:
              tool==="rotate"?null:Array.from({length:101},(_,i)=>{
                const x=(i-50)*20;
                return <g key={i} stroke="#e0e5ef" strokeWidth=".8">
                  <polyline fill="none" points={[project([x,-2000]),project([x,3000])].join(" ")}/>
                  <polyline fill="none" points={[[...project([-2000,x])],[...project([3000,x])]].join(" ")}/>
                </g>;
              })}
          </g>}
          <Artwork drawing={editProfile?{...d,shapes:d.shapes.map((s,i)=>i===selected?{...resolved[i],depth:undefined}:s)}:{...d,shapes:resolved}} model={rendered}/>
          {faceMode&&hoverFace&&rendered&&<image data-ui="" pointerEvents="none" href={hoverFace} x={rendered.x} y={rendered.y} width={rendered.width} height={rendered.height}/>}
          {windowBox&&<rect data-ui="" pointerEvents="none" x={Math.min(windowBox[0][0],windowBox[1][0])} y={Math.min(windowBox[0][1],windowBox[1][1])}
            width={Math.abs(windowBox[0][0]-windowBox[1][0])} height={Math.abs(windowBox[0][1]-windowBox[1][1])}
            fill={windowBox[1][0]<windowBox[0][0]?"#059669":"#2563eb"} fillOpacity=".14"
            stroke={windowBox[1][0]<windowBox[0][0]?"#059669":"#2563eb"} strokeDasharray={windowBox[1][0]<windowBox[0][0]?"6 3":undefined}/>}
          {Array.from(group,([i,list])=>{
            const shape=resolved[i];if(!shape)return null;
            const {project}=projection({...d,frame:shape.frame});
            return <g key={i} data-ui="" fill="none" stroke="#226ee8" strokeWidth="6" strokeLinecap="round" cursor="move">
              {edges(shape).filter(e=>list.includes(e.i)).map(e=><polyline key={e.i} data-group="" points={e.points.map(p=>project(p)).join(" ")}/>)}
            </g>;
          })}
          {poly.length>0&&<g data-ui="" stroke={color} fill="none" strokeWidth="2">
            <polyline points={poly.map(p=>project(p)).join(" ")}/>
            {hover&&<polyline strokeDasharray="5 4" points={[project(poly.at(-1)!),project(hover)].join(" ")}/>}
            <circle cx={project(poly[0])[0]} cy={project(poly[0])[1]} r="6" fill="white"/>
          </g>}
          {current&&!count&&(!model||!current.depth||editProfile)&&(tool==="select"||tool==="guided"||tool==="pen"&&!drag.current)&&(()=>{
            const {project}=projection({...d,frame:resolved[selected].frame});
            return <g data-ui="" fill="white" stroke="#7657d6" strokeWidth="2">
              {nodes(current).map((p,i)=>current.kind==="pen"&&i>0?null:<rect key={i} data-handle={current.kind==="pen"||current.kind==="text"?undefined:i} data-item={selected} x={project(p)[0]-5} y={project(p)[1]-5} width="10" height="10"/>)}
              {tool==="select"&&["rect","poly","line","chain"].includes(current.kind)&&edges(current).map(({center,i})=>{
                const q=project(center);
                return <circle key={i} data-bend={i} data-item={selected} cx={q[0]} cy={q[1]} r="5.5" stroke="#087e87"><title>Trascina per curvare o fai clic per impostare il raggio</title></circle>;
              })}
            </g>;
          })()}
        </svg>
      </div>
      <div className="sk-row sk-options">
        {colors.map(c=><button key={c} title={"Colore "+c} aria-pressed={(current?.color??color)===c} onClick={()=>{setColor(c);if(current)patch({color:c});}}><b style={{background:c}}/></button>)}
        <button title="Aggancio alla griglia da 5 mm" aria-pressed={grid} onClick={()=>toggle(!grid)}><Magnet/>5 mm</button>
        <i/>
        {side&&tool==="select"&&!count&&(!model||!current.depth||editProfile)&&<label>Raggio
          <input key={selected+"-"+side.i+"-"+side.arc?.radius} aria-label="Raggio in mm" inputMode="decimal"
            style={{width:94}} placeholder="mm" defaultValue={side.arc?String(+(Math.abs(side.arc.radius)/4).toFixed(5)):""}
            onBlur={e=>{if(e.currentTarget.value!==e.currentTarget.defaultValue)setRadius(e.currentTarget);}}
            onKeyDown={e=>{
              if(e.key==="Escape"){e.preventDefault();e.stopPropagation();e.currentTarget.value=e.currentTarget.defaultValue;canvas.current?.focus();}
              if(e.key==="Enter"){e.preventDefault();canvas.current?.focus();}
            }}/> mm</label>}
        {current&&(current.kind==="text"||current.kind==="dim")&&<input aria-label="Etichetta" ref={label} maxLength={180} placeholder={current.kind==="dim"?measure(current):"Testo"} value={current.label??""} onChange={e=>patch({label:e.target.value})}/>}
        {tool==="pen"&&<label>Angolo <input aria-label="Tolleranza angolare" type="number" min={1} max={15} value={angle} onChange={e=>tolerance(limit(+e.target.value,1,15))}/>°</label>}
        {closed(current)&&(!model||!current.depth||current.cut)&&<button onClick={()=>mode("3D",true)} title="Estrudi (E)"><Box/>Estrudi</button>}
        {model&&closed(current)&&current.parent&&<button aria-pressed={!!current.cut} onClick={()=>patch({cut:true,direction:"backward",depth:current.depth||20})}>Taglia</button>}
        {model&&closed(current)&&!current.parent&&current.frame&&d.shapes.slice(0,selected).some(s=>s.depth)&&<button aria-pressed={!!current.cut} onClick={()=>patch({cut:!current.cut,depth:current.depth||50})}>Foro</button>}
        {closed(current)&&model&&!!current.depth&&<>
          {!current.cut&&<label>Verso <select aria-label="Verso di estrusione" value={current.direction??(current.frame?"forward":"backward")} onChange={e=>patch({direction:e.target.value as Shape["direction"]})}><option value="forward">Davanti</option><option value="backward">Dietro</option><option value="both">Due lati</option><option value="symmetric">Simmetrica</option></select></label>}
          {current.cut&&current.parent&&<label><input type="checkbox" checked={!!current.through} onChange={e=>patch({through:e.target.checked})}/> Passante</label>}
          {!current.through&&<label>Profondità <input type="number" aria-label="Profondità" min={0.1} max={150} value={current.depth} onChange={e=>{if(e.target.value)patch({depth:limit(Number(e.target.value),.1,150)});}}/> mm</label>}
          {!current.cut&&current.direction==="both"&&<label>Secondo lato <input type="number" aria-label="Profondità secondo lato" min={0} max={150} value={current.reverse??current.depth} onChange={e=>patch({reverse:limit(Number(e.target.value),0,150)})}/> mm</label>}
          <button onClick={()=>{if(editProfile){edit(false);set({...d,yaw:45,pitch:35.264});}else editSelected();}}>{editProfile?"Fine modifica":"Modifica profilo"}</button>
        </>}
        {!!count&&<button title="Elimina segmenti" onClick={deleteSides}><Trash2/>{count}</button>}
        {current&&!count&&<><button title="Duplica" onClick={()=>add({...offset(current,20,20),id:current.id?crypto.randomUUID():undefined})}><Copy/></button><button title="Elimina" onClick={()=>remove(selected)}><Trash2/></button></>}
        {poly.length>=3&&<button onClick={finishProfile}>Chiudi profilo</button>}
        <span/>
        {empty&&!poly.length&&<button onClick={()=>add({kind:"poly",points:[[280,360],[600,360],[600,328],[312,328],[312,120],[280,120]],color})}>Staffa a L</button>}
        <input hidden ref={file} type="file" accept=".svg,image/png,image/jpeg,image/webp" onChange={e=>{void insert(e.target.files?.[0]);e.target.value="";}}/>
        {d.photo&&<button title="Rimuovi sfondo" onClick={()=>commit({...d,photo:undefined})}>Togli foto</button>}
        <button title="Riutilizza uno schizzo del Vault" aria-pressed={library} onClick={()=>showLibrary(!library)}><FolderOpen/>Libreria</button>
        <button title="Importa SVG Nebula o inserisci una foto" onClick={()=>file.current?.click()}><ImagePlus/></button>
        <button title="Scarica SVG modificabile" disabled={empty} onClick={download}><Download/></button>
      </div>
      {library&&<Library choose={f=>void insert(f)}/>}
    </fieldset>
    <div className="sk-status" role={error?"alert":"status"}>{busy?"Operazione in corso…":error||(!solids?"Geometria non valida. Annulla l’ultima modifica.":assist||hint)}
      {!busy&&!ready&&<button onClick={close}>Chiudi</button>}
    </div>
  </dialog>;
}
