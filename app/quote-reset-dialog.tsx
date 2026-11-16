"use client";
import {useEffect,useRef,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {Quote} from "../lib/quotes";
type Preview={received:number;contacts:number;token:string};
export default function QuoteResetDialog({client,quote,onClose,onReset}:{client:SupabaseClient;quote:Quote;onClose:()=>void;onReset:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),pending=useRef(false),request=useRef<{reason:string;id:string}|null>(null);
 const [preview,setPreview]=useState<Preview|null>(null),[reason,setReason]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[revision,setRevision]=useState(0);
 useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close()},[]);
 useEffect(()=>{let active=true;setPreview(null);setConfirmed(false);setError("");
  void(async()=>{const {data,error}=await client.rpc("quote_reset_preview",{p_unit_id:quote.unitId,p_quote_id:quote.id});
   if(!active)return;
   if(error||!data||!Number.isFinite(data.received)||!Number.isInteger(data.contacts)||typeof data.token!=="string"){setError(error?.code==="42501"?"Somente o administrador principal pode excluir atendimentos.":"Não foi possível consultar o atendimento. Tente novamente.");return}
   setPreview(data);
  })().catch(()=>{if(active)setError("Falha de conexão. Tente novamente.")});return()=>{active=false};
 },[client,quote.unitId,quote.id,revision]);
 function close(){if(!pending.current)onClose()}
 async function reset(){
  const value=reason.trim();if(pending.current||!preview||!confirmed||value.length<3||value.length>500)return;
  pending.current=true;setBusy(true);setError("");
  if(request.current?.reason!==value)request.current={reason:value,id:crypto.randomUUID()};
  try{
   const {data,error}=await client.rpc("reset_quote_contact",{p_unit_id:quote.unitId,p_quote_id:quote.id,p_token:preview.token,p_request_id:request.current.id,p_reason:value});
   if(error||data!==true){
    if(error?.code==="40001"){setPreview(null);setConfirmed(false);throw Error("O atendimento mudou. Recarregue os dados antes de confirmar novamente.")}
    throw Error(error?.code==="42501"?"Somente o administrador principal pode excluir atendimentos.":"Não foi possível excluir. Tente novamente; o mesmo envio não duplica a operação.");
   }
   onReset();onClose();
  }catch(cause){setError(cause instanceof Error?cause.message:"Falha de conexão. Tente novamente.")}
  finally{pending.current=false;setBusy(false)}
 }
 return <dialog ref={dialog} className="quote-settlement-dialog quote-reset-dialog" aria-labelledby="quote-reset-title" onCancel={event=>{event.preventDefault();close()}}>
  <header className="settlement-header"><div><span className="settlement-eyebrow">ADMINISTRADOR PRINCIPAL</span><h2 id="quote-reset-title">Excluir atendimento / reiniciar</h2><p>Orçamento {quote.code} · {quote.unitName}</p></div><button type="button" className="settlement-close" aria-label="Fechar" disabled={busy} onClick={close}>×</button></header>
  <form className="settlement-body" onSubmit={event=>{event.preventDefault();void reset()}}>
   <p>O orçamento original será mantido e voltará a <strong>Pendente</strong>. Os contatos deste orçamento serão retirados do histórico operacional e os recebimentos serão anulados nos indicadores.</p>
   <p className="panel-description">O motivo, os contatos anteriores e os valores anulados ficam preservados na auditoria. Depois, você poderá registrar novamente o atendimento correto.</p>
   {error&&<div className="notice" role="alert">{error}<button type="button" disabled={busy} onClick={()=>setRevision(v=>v+1)}>Recarregar</button></div>}
   {!preview&&!error&&<p role="status">Consultando atendimento...</p>}
   {preview&&<div className="quote-reset-summary"><span>{preview.contacts} registros de contato</span><strong>{preview.received.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})} a anular</strong></div>}
   <label className="quote-reset-reason">Motivo obrigatório<textarea value={reason} onChange={event=>setReason(event.target.value)} minLength={3} maxLength={500} required disabled={busy} placeholder="Ex.: atendimento realizado apenas para teste"/></label>
   <label className="quote-reset-confirm"><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)} disabled={busy||!preview}/>Confirmo a exclusão operacional dos contatos e a anulação dos recebimentos deste orçamento.</label>
   <div className="quote-reset-actions"><button type="button" className="settlement-button settlement-button-secondary" disabled={busy} onClick={close}>Cancelar</button><button className="settlement-button quote-reset-submit" disabled={busy||!preview||!confirmed||reason.trim().length<3} aria-busy={busy}>{busy?"Excluindo...":"Excluir atendimento e reiniciar"}</button></div>
  </form>
 </dialog>;
}
