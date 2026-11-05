"use client";
import {useEffect,useRef,useState,type ComponentType} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {contactSources,contactOutcome,validContactedResult,type ContactedResult} from "../lib/contacted-patients";
import {isCalendarDate} from "../lib/drclick-validation";
type Picker=ComponentType<{label:string;value:string;onChange:(value:string)=>void;min?:string;max?:string}>;
const contactDate=(date:string)=>new Date(date).toLocaleString("pt-BR",{timeZone:"America/Belem",dateStyle:"short",timeStyle:"short"});
export default function ContactedPatientsPanel({client,units,DatePicker}:{client:SupabaseClient;units:string[];DatePicker:Picker}){
 const [draft,setDraft]=useState({unit:"Todas",start:"",end:"",source:"all",search:""}),[filters,setFilters]=useState(draft),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
 const [result,setResult]=useState<ContactedResult|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const pending=useRef(false),searchRef=useRef<HTMLInputElement>(null),hasUnits=units.length>0;
 useEffect(()=>{const previous=document.title;document.title="Pacientes | Rede Mais Saúde";return()=>{document.title=previous}},[]);
 useEffect(()=>{
  if(!hasUnits){setResult(null);setLoading(false);return}
  const controller=new AbortController();pending.current=true;setResult(null);setError("");setLoading(true);
  void(async()=>{try{
   const {data:{session}}=await client.auth.getSession();if(controller.signal.aborted)return;if(!session)throw Error("Sessão expirada. Entre novamente.");
   const query=new URLSearchParams({...filters,page:String(page)});
   const response=await fetch("/api/contacts?"+query,{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])});
   const body=await response.json();if(!response.ok)throw Error(body.error||"Não foi possível consultar os contatados.");
   if(!validContactedResult(body))throw Error("Resposta de contatos inválida. Tente novamente.");
   if(!controller.signal.aborted){
    const lastPage=Math.max(1,Math.ceil(body.total/20));
    if(page>lastPage){setPage(lastPage);return}
    setResult(body);
   }
  }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error&&!["TimeoutError","TypeError"].includes(cause.name)?cause.message:"Falha de conexão ou tempo limite. Tente novamente.")}
  finally{if(!controller.signal.aborted){pending.current=false;setLoading(false)}}})();
  return()=>{controller.abort();pending.current=false};
 },[client,filters,page,revision,hasUnits]);
 function refresh(){if(pending.current)return;pending.current=true;setLoading(true);setResult(null);setRevision(value=>value+1)}
 function changePage(next:number){if(pending.current)return;pending.current=true;setLoading(true);setResult(null);setPage(next)}
 const currentPage=result?.page??page,pages=Math.max(1,Math.ceil((result?.total??0)/20));
 return <>
  <div className="heading-row"><div><div className="eyebrow">ACOMPANHAMENTO DE PACIENTES</div><h2>Histórico de contatos</h2><p className="page-description">Faltosos, cancelados e orçamentos com abordagem registrada no painel.</p></div><button type="button" className="icon-button" disabled={loading||!hasUnits} onClick={refresh}>Atualizar contatos</button></div>
  <form className="filter-bar quotes-filters" noValidate onSubmit={event=>{
   event.preventDefault();if(pending.current||!hasUnits)return;
   if((draft.start&&!isCalendarDate(draft.start))||(draft.end&&!isCalendarDate(draft.end))||(draft.start&&draft.end&&draft.start>draft.end)||draft.search.trim().length>200){setResult(null);setError("Informe datas válidas e uma busca de até 200 caracteres.");return}
   pending.current=true;setLoading(true);setResult(null);setPage(1);setFilters({...draft,search:draft.search.trim()});setRevision(value=>value+1);
  }}>
   <label className="filter-select">Unidade<select value={draft.unit} onChange={event=>setDraft({...draft,unit:event.target.value})}><option value="Todas">Todas as unidades</option>{units.map(unit=><option key={unit}>{unit}</option>)}</select></label>
   <label className="filter-select">Origem<select value={draft.source} onChange={event=>setDraft({...draft,source:event.target.value})}><option value="all">Todas as origens</option>{Object.entries(contactSources).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   <DatePicker label="De" value={draft.start} max={draft.end||undefined} onChange={start=>setDraft({...draft,start})}/><DatePicker label="Até" value={draft.end} min={draft.start||undefined} onChange={end=>setDraft({...draft,end})}/>
   {(draft.start||draft.end)&&<button type="button" className="icon-button" aria-label="Limpar datas de contato" onClick={()=>setDraft({...draft,start:"",end:""})}>Limpar datas</button>}
   <div className="cancelled-search"><label htmlFor="contacted-search">Paciente ou unidade</label><div className="filter-search"><input id="contacted-search" ref={searchRef} value={draft.search} maxLength={200} placeholder="Buscar nos contatados" onChange={event=>setDraft({...draft,search:event.target.value})}/>{draft.search&&<button type="button" className="icon-button" aria-label="Limpar busca de contatados" onClick={()=>{setDraft({...draft,search:""});setFilters(previous=>({...previous,search:""}));setPage(1);searchRef.current?.focus()}}>×</button>}</div></div>
   <button className="primary-btn" disabled={loading||!hasUnits} aria-busy={loading}>{loading?"Consultando...":"Consultar contatos"}</button>
  </form>
  <p className="panel-description">Sem datas, a lista inclui todo o histórico disponível. O período se refere à data do contato, incluindo os registros feitos hoje. Abrir o WhatsApp ou comparecer automaticamente pelo DrClick não confirma contato da equipe. Tentativas registradas como Sem resposta também aparecem.</p>
  <section className="surface patient-panel contacted-panel" aria-label="Pacientes contatados" aria-busy={loading}>
   <div className="patient-head"><div><span className="eyebrow">HISTÓRICO UNIFICADO</span><h2>Contatados pela equipe</h2><p className="panel-description">O mesmo paciente é agrupado por identificação DrClick na mesma unidade. Sem identificação, os registros ficam separados; nomes e telefones não são usados para unir pessoas.</p></div><span className="count-pill" aria-live="polite">{result?`${result.total} ${result.total===1?"grupo":"grupos"} de contato`:"— grupos de contato"}</span></div>
   {loading?<div className="empty-state" role="status"><p>Consultando os contatos registrados...</p></div>:error?<div className="empty-state"><div className="notice" role="alert">{error}</div><button type="button" className="icon-button" onClick={refresh}>Tentar novamente</button></div>:!hasUnits?<div className="empty-state"><h3>Nenhuma unidade disponível</h3><p>Solicite ao administrador acesso a uma unidade.</p></div>:!result?.contacts.length?<div className="empty-state" role="status"><h3>Nenhum contato registrado encontrado</h3><p>Ajuste os filtros ou registre o contato na aba de origem após a abordagem.</p></div>:<div className="table-scroll"><table className="patient-table"><thead><tr><th>PACIENTE</th><th>UNIDADE / ORIGEM</th><th>ÚLTIMO CONTATO</th><th>REALIZADO POR</th><th>HISTÓRICO</th></tr></thead><tbody>{result.contacts.map(row=><tr key={row.id}><td><div className="patient-name"><div className="patient-avatar" aria-hidden="true">{row.patientName.charAt(0).toUpperCase()}</div><strong>{row.patientName}</strong></div></td><td><strong className="unit-name">{row.unitName}</strong><div className="contact-source-list">{row.sources.map(source=><span className="attendance-pill waiting" key={source}>{contactSources[source]}</span>)}</div></td><td className="nowrap">{contactDate(row.lastContactAt)}</td><td>{row.operatorName||"Responsável não identificado"}</td><td><details className="contacted-history"><summary>{row.contactCount} {row.contactCount===1?"registro de contato":"registros de contato"}</summary><ol>{row.history.map((contact,index)=><li key={index}><strong>{contactSources[contact.source]} · {contactOutcome(contact.outcome)}</strong><span>{contactDate(contact.at)}</span><span>Realizado por {contact.operatorName||"Responsável não identificado"}</span></li>)}</ol>{row.contactCount>10&&<p>Exibindo os 10 registros mais recentes nos filtros aplicados.</p>}</details></td></tr>)}</tbody></table></div>}
   <div className="table-footer"><span>{result?`Exibindo ${result.total?(currentPage-1)*20+1:0}–${Math.min(currentPage*20,result.total)} de ${result.total} ${result.total===1?"grupo":"grupos"}`:"Aguardando consulta"}</span><div className="cancelled-pagination"><button type="button" className="icon-button" disabled={loading||!result||currentPage<=1} onClick={()=>changePage(currentPage-1)}>Anterior</button><span>Página {result?currentPage:"—"} de {result?pages:"—"}</span><button type="button" className="icon-button" disabled={loading||!result||currentPage>=pages} onClick={()=>changePage(currentPage+1)}>Próxima</button></div></div>
  </section>
 </>;
}
