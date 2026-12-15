import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { vaultService } from "../vault/vaultService";

function Thumbnail({path,choose}:{path:string;choose:(file:File)=>void}){
  const [preview,set]=useState<{file:File;url:string}>();
  const [failed,fail]=useState(false);
  useEffect(()=>{
    let live=true,url="";
    vaultService.readImage(path).then(blob=>{
      if(!live)return;
      url=URL.createObjectURL(blob);
      set({file:new File([blob],"Schizzo.svg"),url});
    }).catch(()=>{if(live)fail(true);});
    return ()=>{live=false;if(url)URL.revokeObjectURL(url);};
  },[path]);
  return <button disabled={!preview} title="Inserisci una copia" onClick={()=>preview&&choose(preview.file)}>
    {preview?<img src={preview.url} alt="Schizzo del Vault"/>:failed?"Errore":"…"}
  </button>;
}

export function Library({choose}:{choose:(file:File)=>void}){
  const [paths,set]=useState<string[]>(),[page,show]=useState(0),[error,fail]=useState(false);
  useEffect(()=>{
    let live=true;
    vaultService.listSketches().then(list=>{if(live)set(list);}).catch(()=>{if(live)fail(true);});
    return ()=>{live=false;};
  },[]);
  return <div className="sk-row sk-library">
    {error?"Libreria non disponibile":!paths?"Apertura…":!paths.length?"Qui troverai gli schizzi salvati nel Vault.":<>
      <strong>Inserisci copia</strong>
      <button title="Precedenti" disabled={!page} onClick={()=>show(page-1)}><ChevronLeft/></button>
      {paths.slice(page*6,page*6+6).map(path=><Thumbnail key={path} path={path} choose={choose}/>)}
      <button title="Successivi" disabled={page*6+6>=paths.length} onClick={()=>show(page+1)}><ChevronRight/></button>
    </>}
  </div>;
}
