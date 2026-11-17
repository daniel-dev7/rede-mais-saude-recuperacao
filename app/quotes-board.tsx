"use client";
import {useState} from "react";
import {quoteContactOptions,type Quote} from "../lib/quotes";
import {quoteBand,quoteLane} from "../lib/quote-mac";
import {receiptStatuses} from "../lib/quote-settlement";
import QuoteHistory from "./quote-history";
import type {PatientAssignment} from "../lib/patient-assignments";
export default function QuotesBoard({quotes,financial,saving,operatorId,assignmentFor,interactionBlocked,onStatus,onWhatsapp,onFinish,onSettlement,onReset}:{quotes:Quote[];financial:boolean;saving:boolean;operatorId:string;assignmentFor:(quote:Quote)=>PatientAssignment|null;interactionBlocked:(quote:Quote)=>boolean;onStatus:(quote:Quote,status:string)=>void;onWhatsapp:(quote:Quote)=>void;onFinish:(quote:Quote)=>void;onSettlement:(quote:Quote)=>void;onReset?:(quote:Quote)=>void}){
 const [pages,setPages]=useState<Record<string,number>>({});
 const pageSize=6;
 const lanes=[{id:"active",name:"A recuperar"},{id:"in_progress",name:"Em atendimento"},{id:"recovered",name:"Recuperados"},{id:"not_recovered",name:"Não recuperados"}];
 return <div className="mac-board" aria-label="Kanban de orçamentos do período">{lanes.map(lane=>{
  const items=quotes.filter(q=>quoteLane(q.contactStatus,Boolean(assignmentFor(q)))===lane.id);
  const totalPages=Math.max(1,Math.ceil(items.length/pageSize));
  const page=Math.min(pages[lane.id]||1,totalPages);
  const visible=items.slice((page-1)*pageSize,page*pageSize);
  return <section className={"mac-lane mac-lane-"+lane.id} key={lane.id}><header><h3>{lane.name}</h3><span>{items.length} no período</span></header><div className="mac-lane-body">
   {visible.map(quote=><article className="mac-card" key={(quote.unitName||"")+quote.id}>
    <h4>{quote.patientName}</h4><p className="mac-meta">{quote.unitName} · {quote.code}</p>
    {assignmentFor(quote)&&<p className="mac-meta">Em atendimento por {assignmentFor(quote)?.operator_name||"operador não identificado"}</p>}
    {financial&&<p className="mac-meta">{quote.amount?.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})} · {quoteBand(quote.amount)}</p>}
    <label className="mac-stage">Resultado do contato<select className={"status-select status-"+quote.contactStatus} aria-label={"Resultado do contato de "+quote.patientName} value={quote.recoveryOutcome==="discount"?"with_discount":quote.contactStatus==="partial_closed"?"partially_recovered":quote.contactStatus} disabled={saving||interactionBlocked(quote)||receiptStatuses.includes(quote.contactStatus)} onChange={e=>onStatus(quote,e.target.value)}>{!Object.hasOwn(quoteContactOptions,quote.recoveryOutcome==="discount"?"with_discount":quote.contactStatus==="partial_closed"?"partially_recovered":quote.contactStatus)&&<option value={quote.contactStatus}>{quote.contactStatus==="recovered"?"Pagamento concluído":"Pendente"}</option>}{Object.entries(quoteContactOptions).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    <p className="mac-meta">{quote.contactedAt?<>Último contato: {quote.contactOperatorName||"Usuário não disponível"} · <time dateTime={quote.contactedAt}>{new Date(quote.contactedAt).toLocaleString("pt-BR",{timeZone:"America/Belem",dateStyle:"short",timeStyle:"short"})}</time></>:"Sem contato registrado"}</p>
    <button type="button" className="icon-button" disabled={saving||interactionBlocked(quote)} onClick={()=>onSettlement(quote)}>Recebimentos e recuperação</button><p>Recebido: {(quote.receivedAmount??0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
    <button type="button" className="whatsapp-btn" disabled={saving||!quote.phone||quote.contactBlocked||interactionBlocked(quote)} title={quote.contactBlocked?"Contato bloqueado por solicitação do paciente":!quote.phone?"Telefone não informado":undefined} onClick={()=>onWhatsapp(quote)}>WhatsApp</button>
    {assignmentFor(quote)&&<button type="button" className="icon-button" disabled={saving||!(assignmentFor(quote)?.operator_id===operatorId||financial)} onClick={()=>onFinish(quote)}>Finalizar atendimento</button>}
    {onReset&&<button type="button" className="quote-reset-button" disabled={saving} onClick={()=>onReset(quote)}>Excluir atendimento / reiniciar</button>}
    <QuoteHistory events={quote.contactHistory||[]}/>
   </article>)}
   {!items.length&&<p className="mac-empty">Nenhum orçamento nesta coluna.</p>}
  </div>{items.length>0&&<nav className="mac-pagination" aria-label={"Paginação de "+lane.name}>
   <span role="status">Página {page} de {totalPages} · {(page-1)*pageSize+1}–{Math.min(page*pageSize,items.length)} de {items.length}</span>
   <div className="quote-pagination"><button type="button" className="icon-button" disabled={saving||page<=1} onClick={()=>setPages(old=>({...old,[lane.id]:page-1}))}>Anterior</button><button type="button" className="icon-button" disabled={saving||page>=totalPages} onClick={()=>setPages(old=>({...old,[lane.id]:page+1}))}>Próxima</button></div>
  </nav>}</section>;
 })}</div>;
}
