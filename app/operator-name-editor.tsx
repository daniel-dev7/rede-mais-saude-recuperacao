"use client";
import {useEffect,useId,useRef,useState} from "react";

export default function OperatorNameEditor({name,onSave}:{name:string;onSave:(name:string)=>Promise<void>}){
 const [editing,setEditing]=useState(false),[draft,setDraft]=useState(name),[saving,setSaving]=useState(false),[error,setError]=useState("");
 const id=useId(),input=useRef<HTMLInputElement>(null),button=useRef<HTMLButtonElement>(null),pending=useRef(false),restoreFocus=useRef(false);
 useEffect(()=>{if(editing)input.current?.focus();else if(restoreFocus.current){restoreFocus.current=false;button.current?.focus()}},[editing]);
 function close(){restoreFocus.current=true;setEditing(false);setError("")}
 async function save(){
  if(pending.current)return;
  const value=draft.trim();if(value.length<2||value.length>120){setError("Informe um nome de 2 a 120 caracteres.");input.current?.focus();return}
  pending.current=true;setSaving(true);setError("");
  try{await onSave(value);close()}catch(e){setError(e instanceof Error?e.message:"Não foi possível salvar o nome. Tente novamente.")}finally{pending.current=false;setSaving(false)}
 }
 return <div className="operator-name-editor">{editing?<form aria-label={"Editar nome de "+name} noValidate onSubmit={e=>{e.preventDefault();void save()}} onKeyDown={e=>{if(e.key==="Escape"&&!saving){e.preventDefault();close()}}}>
  <label htmlFor={id}>Nome completo</label><input id={id} ref={input} value={draft} maxLength={120} disabled={saving} aria-invalid={Boolean(error)} aria-describedby={error?id+"-error":id+"-help"} onChange={e=>setDraft(e.target.value)}/>
  <p id={id+"-help"} className="panel-description">Nome exibido no histórico desta conta.</p>
  {error&&<p id={id+"-error"} role="alert">{error}</p>}
  <div className="operator-name-actions"><button className="primary-btn" disabled={saving} aria-busy={saving}>Salvar nome</button><button type="button" className="icon-button" disabled={saving} onClick={close}>Cancelar</button></div>
 </form>:<><strong>{name}</strong><button ref={button} type="button" className="icon-button" aria-label={"Editar nome de "+name} onClick={()=>{setDraft(name);setEditing(true)}}>Editar nome</button></>}</div>;
}
