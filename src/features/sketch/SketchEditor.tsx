import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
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
  ["select","Seleziona e sposta",MousePointer2],["pen","Matita",Pencil],["line","Linea",Minus],
  ["arrow","Freccia",ArrowUpRight],["rect","Rettangolo",Square],["ellipse","Ellisse",Circle],
  ["poly","Profilo",VectorSquare],["text","Testo",Type],["dim","Quota",Ruler],["erase","Gomma",Eraser],
  ["rotate","Ruota vista",Orbit]
] as const;
type Tool=typeof tools[number][0];
type Props={path:string;source?:string;close:()=>void;save:(svg:string)=>Promise<void>};
type Drag={base:Drawing;start:Point;screen:Point;index:number;last:Drawing;handle?:number;pointer:number};
const colors=["#264672","#7657d6","#147866","#c24142","#202633"];
const errorText=(e:unknown)=>e instanceof Error?e.message:"Operazione non riuscita.";
const offset=(s:Shape,dx:number,dy:number):Shape=>({...s,points:s.points.map(([x,y])=>[x+dx,y+dy])});

export default function SketchEditor({path,source,close,save}:Props){
  const dialog=useRef<HTMLDialogElement>(null), canvas=useRef<SVGSVGElement>(null);
  const original=useRef(initial),drag=useRef<Drag|null>(null);
  const past=useRef<Drawing[]>([]),future=useRef<Drawing[]>([]);
  const [d,set]=useState(initial), [tool,setTool]=useState<Tool>(source?"select":"pen");
  const [color,setColor]=useState(colors[0]),[selected,select]=useState(-1);
  const [poly,setPoly]=useState<Point[]>([]),[hover,point]=useState<Point>();
  const [grid,toggle]=useState(true),[full,expand]=useState(false);
  const [busy,wait]=useState(!!source),[error,fail]=useState("");
  const [ready,loaded]=useState(!source);
  const label=useRef<HTMLInputElement>(null),file=useRef<HTMLInputElement>(null);
  const timer=useRef<number>(0);
  const [library,showLibrary]=useState(false);
  const current=d.shapes[selected],{project,inverse}=projection(d);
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
    past.current=[...past.current.slice(-59),base];future.current=[];
    set(next);fail("");
  }
  function changeTool(t:Tool){
    setPoly([]);point(undefined);setTool(t);
    if(t!=="select")select(-1);
  }
  function history(redo=false){
    if(poly.length){setPoly(poly.slice(0,-1));return;}
    const next=(redo?future:past).current.pop();if(!next)return;
    (redo?past:future).current.push(d);set(next);select(-1);changeTool("select");
  }
  function patch(changes:Partial<Shape>){
    commit({...d,shapes:d.shapes.map((s,i)=>i===selected?{...s,...changes}:s)});
  }
  function add(shape:Shape){
    commit({...d,shapes:[...d.shapes,shape]});changeTool("select");select(d.shapes.length);
    if(shape.kind==="text") requestAnimationFrame(()=>label.current?.select());
  }
  function remove(i:number){
    if(i<0)return;
    commit({...d,shapes:d.shapes.filter((_,k)=>k!==i)});select(-1);
  }
  function finishProfile(){
    if(poly.length>=3)add({kind:"poly",points:poly,color});
  }
  function mode(m:Drawing["mode"],extrude=false){
    const target=closed(current)?selected:d.shapes.findLastIndex(s=>closed(s));
    const shapes=d.shapes.map((s,i)=>i===target && m==="3D" && (!s.depth || extrude) ? {...s,depth:s.depth||50}:s);
    commit({...d,mode:m,shapes});
    changeTool(m==="3D"?"rotate":m==="Isometria"?"poly":"select");
    if(m==="3D")select(target);
  }
  const screen=(e:PointerEvent<SVGSVGElement>):Point=>{
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(canvas.current!.getScreenCTM()!.inverse());
    return [p.x,p.y];
  };
  const position=(e:PointerEvent<SVGSVGElement>)=>{
    const p=inverse(screen(e));
    if(tool==="pen"||tool==="select"||e.altKey)return p;
    return snap(p,d.shapes,grid);
  };
  function down(e:PointerEvent<SVGSVGElement>){
    if(!e.isPrimary||e.button!==0||busy||drag.current)return;
    e.preventDefault();canvas.current!.focus();
    const p=position(e),target=e.target as Element;
    const hit=Number(target.closest("[data-item]")?.getAttribute("data-item")??-1);
    if(tool==="erase"){remove(hit);return;}
    if(tool==="text"){add({kind:"text",points:[p],label:"Testo",color});return;}
    if(tool==="poly"){
      if(poly.length>=3 && (distance(p,poly[0])<14 || e.detail>=2))finishProfile();
      else if(!poly.length||distance(p,poly.at(-1)!)>2)setPoly([...poly,p]);
      return;
    }
    const handle=target.getAttribute("data-handle");
    let index=d.shapes.length;
    if(tool==="select"){
      index=handle===null?hit:selected;
      select(index);if(index<0)return;
      setColor(d.shapes[index].color);
    }
    canvas.current!.setPointerCapture(e.pointerId);
    drag.current={base:d,last:d,start:p,screen:screen(e),index,handle:handle===null?undefined:Number(handle),pointer:e.pointerId};
  }
  function move(e:PointerEvent<SVGSVGElement>){
    const g=drag.current;
    if(!g){if(tool==="poly")point(position(e));return;}
    if(g.pointer!==e.pointerId)return;
    const {base,start,index}=g,shapes=base.shapes.slice();
    const [sx,sy]=screen(e);
    if(tool==="rotate"){
      g.last={...base,yaw:limit(base.yaw+(sx-g.screen[0])*.4,-80,80),pitch:limit(base.pitch-(sy-g.screen[1])*.4,-75,75)};
      set(g.last);return;
    }
    let p=position(e);
    if(tool==="select"){
      if(g.handle!==undefined){
        const points=shapes[index].points.slice();
        points[g.handle]=snap(p,[],grid&&!e.altKey);shapes[index]={...shapes[index],points};
      }else shapes[index]=offset(shapes[index],p[0]-start[0],p[1]-start[1]);
    }else if(tool==="pen"){
      const prev=g.last.shapes[index]?.points??[start];
      if(distance(p,prev.at(-1)!)<1.6 || prev.length>=12000)return;
      shapes[index]={kind:"pen",points:[...prev,p],color};
      clearTimeout(timer.current);
      timer.current=window.setTimeout(()=>{
        if(drag.current!==g)return;
        const shape=recognize(shapes[index]);
        if(shape.kind!=="pen"){g.last={...base,shapes:[...base.shapes,shape]};set(g.last);}
      },500);
    }else if(tool!=="text"&&tool!=="erase"&&tool!=="poly"){
      p=e.altKey?inverse([sx,sy]):snap(inverse([sx,sy]),base.shapes,grid);
      const dx=p[0]-start[0],dy=p[1]-start[1];
      if(e.shiftKey){
        if(tool==="rect"||tool==="ellipse")p=[p[0],start[1]+Math.sign(dy||1)*Math.abs(dx)];
        else p=Math.abs(dx)>Math.abs(dy)?[p[0],start[1]]:[start[0],p[1]];
      }
      shapes[index]={kind:tool,points:[start,p],color};
    }
    g.last={...base,shapes};set(g.last);
  }
  function end(e:PointerEvent<SVGSVGElement>){
    const g=drag.current;if(!g||g.pointer!==e.pointerId)return;
    clearTimeout(timer.current);drag.current=null;
    const shape=g.last.shapes[g.index];
    if(e.type!=="pointerup"||g.last===g.base|| (tool!=="rotate"&&tool!=="select"&&
      (!shape||shape.points.length===2 && distance(...shape.points as [Point,Point])<2))){
      set(g.base);return;
    }
    commit(g.last,g.base);
    if(tool!=="rotate" && tool!=="pen"){
      changeTool("select");select(g.index);
    }
  }
  async function finish(){
    if(busy||drag.current)return;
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
        commit(empty?other:{...d,shapes:[...d.shapes,...other.shapes],photo:d.photo??other.photo});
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
  const hint=tool==="poly"?"Clic sui vertici · Invio per chiudere · Esc per annullare":
    tool==="pen"?"Disegna liberamente · Tieni fermo il tratto per ½ secondo per regolarizzarlo":
    tool==="rotate"?"Trascina per ruotare · Seleziona un profilo per estruderlo":
    tool==="select"?"Trascina per spostare · Canc per eliminare":
    tool==="erase"?"Tocca un elemento per eliminarlo":tool==="text"?"Clicca dove vuoi scrivere":"Trascina · Maiusc per vincolare · Alt per ignorare la griglia";
  return <dialog ref={dialog} className={"sketch"+(full?" expanded":"")} aria-label="Schizzo" {...backdrop}
    onPaste={e=>{const f=e.clipboardData.files[0];if(f){e.preventDefault();void insert(f);}}}
    onCancel={e=>{e.preventDefault();if(poly.length)changeTool("select");else cancel();}}
    onKeyDown={e=>{
      e.stopPropagation();
      if(busy||drag.current)return;
      const ctrl=e.ctrlKey||e.metaKey;
      if(ctrl&&e.key.toLowerCase()==="s"){e.preventDefault();void finish();return;}
      if(e.target instanceof HTMLInputElement){if(e.key==="Enter")canvas.current?.focus();return;}
      if(ctrl&&e.key.toLowerCase()==="z"){e.preventDefault();history(e.shiftKey);}
      if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();remove(selected);}
      if(poly.length&&e.key==="Enter"){e.preventDefault();finishProfile();}
      if(!ctrl&&e.key.toLowerCase()==="e"&&closed(current))mode("3D",true);
    }}>
    <fieldset disabled={busy||!ready}>
      <div className="sk-row sk-header">
        {(["2D","Isometria","3D"] as const).map(m=><button key={m} aria-pressed={d.mode===m} onClick={()=>mode(m)}>{m}</button>)}
        <i/>
        {[true,false].map(hand=><button key={String(hand)} aria-pressed={d.hand===hand} onClick={()=>commit({...d,hand})}>{hand?"A mano":"Preciso"}</button>)}
        <span/>
        <button title="Annulla" disabled={!past.current.length&&!poly.length} onClick={()=>history()}><Undo2/></button>
        <button title="Ripristina" disabled={!future.current.length} onClick={()=>history(true)}><Redo2/></button>
        <button title="Espandi o riduci" onClick={()=>expand(!full)}>{full?<Shrink/>:<Expand/>}</button>
        <button className="sk-done" onClick={()=>void finish()}><Check/>Fine</button>
        <button title="Esci senza salvare" onClick={cancel}><X/></button>
      </div>
      <div className="sk-body">
        <div className="sk-tools">
          {tools.map(([key,name,Icon])=>key==="rotate"&&d.mode!=="3D"?null:
            <button key={key} aria-label={name} title={name} aria-pressed={tool===key} onClick={()=>changeTool(key)}><Icon/></button>)}
        </div>
        <svg ref={canvas} className={"sk-paper sk-"+tool} tabIndex={0} aria-label="Foglio di disegno" viewBox="0 0 900 480"
          onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
          {grid&&<g data-ui="" pointerEvents="none">
            {d.mode==="2D"?<><defs><pattern id="sk-dots" width="20" height="20" patternUnits="userSpaceOnUse" x="-2" y="-2"><circle cx="2" cy="2" r="1.2" fill="#c6ccdb"/></pattern></defs>
              <rect width="900" height="480" fill="url(#sk-dots)"/></>:
              d.mode==="3D"?null:Array.from({length:101},(_,i)=>{
                const x=(i-50)*20;
                return <g key={i} stroke="#e0e5ef" strokeWidth=".8">
                  <polyline fill="none" points={[project([440,x],-2000),project([440,x],2000)].join(" ")}/>
                  <line x1={project([x,0])[0]} x2={project([x,0])[0]} y1="0" y2="480"/>
                  <polyline fill="none" points={[[...project([-2000,x])],[...project([3000,x])]].join(" ")}/>
                </g>;
              })}
          </g>}
          <Artwork drawing={d}/>
          {poly.length>0&&<g data-ui="" stroke={color} fill="none" strokeWidth="2">
            <polyline points={poly.map(p=>project(p)).join(" ")}/>
            {hover&&<polyline strokeDasharray="5 4" points={[project(poly.at(-1)!),project(hover)].join(" ")}/>}
            <circle cx={project(poly[0])[0]} cy={project(poly[0])[1]} r="6" fill="white"/>
          </g>}
          {current&&tool==="select"&&<g data-ui="" fill="white" stroke="#7657d6" strokeWidth="2">
            {current.points.map((p,i)=>current.kind==="pen"&&i>0?null:<circle key={i} data-handle={current.kind==="pen"||current.kind==="text"?undefined:i} data-item={selected} cx={project(p)[0]} cy={project(p)[1]} r="5"/>)}
          </g>}
        </svg>
      </div>
      <div className="sk-row sk-options">
        {colors.map(c=><button key={c} title={"Colore "+c} aria-pressed={(current?.color??color)===c} onClick={()=>{setColor(c);if(current)patch({color:c});}}><b style={{background:c}}/></button>)}
        <button title="Aggancio alla griglia da 5 mm" aria-pressed={grid} onClick={()=>toggle(!grid)}><Magnet/>5 mm</button>
        <i/>
        {current&&(current.kind==="text"||current.kind==="dim")&&<input aria-label="Etichetta" ref={label} maxLength={180} placeholder={current.kind==="dim"?measure(current):"Testo"} value={current.label??""} onChange={e=>patch({label:e.target.value})}/>}
        {closed(current)&&d.mode==="2D"&&<button onClick={()=>mode("3D",true)} title="Estrudi (E)"><Box/>Estrudi</button>}
        {closed(current)&&d.mode!=="2D"&&<label>Profondità <input type="number" aria-label="Profondità" min={0} max={150} value={current.depth??0} onChange={e=>patch({depth:limit(Number(e.target.value),0,150)})}/> mm</label>}
        {current&&<><button title="Duplica" onClick={()=>add(offset(current,20,20))}><Copy/></button><button title="Elimina" onClick={()=>remove(selected)}><Trash2/></button></>}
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
    <div className="sk-status" role={error?"alert":"status"}>{busy?"Operazione in corso…":error||hint}
      {!busy&&!ready&&<button onClick={close}>Chiudi</button>}
    </div>
  </dialog>;
}
