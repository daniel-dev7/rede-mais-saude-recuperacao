"use client";
import {useEffect,useRef,useState,type ComponentType} from "react";
import {whatsappUrl} from "../lib/whatsapp";
import type {SupabaseClient} from "@supabase/supabase-js";
import {cancelledPeriod,initialCancelledPeriod,type CancelledAppointment} from "../lib/cancelled-appointments";
import {patientAssignmentFor} from "../lib/patient-assignments";
import {usePatientAssignments} from "./use-patient-assignments";

type Picker=ComponentType<{label:string;value:string;onChange:(value:string)=>void;min?:string;max?:string}>;
type Sync={completedUnits:number;totalUnits:number;through:string|null;updatedAt:string|null};
type Result={sync:Sync;appointments:CancelledAppointment[];total:number;page:number;pageSize:number};

export default function CancelledAppointmentsPanel({client,units,DatePicker,operatorId,isAdmin}:{client:SupabaseClient;units:string[];DatePicker:Picker;operatorId:string;isAdmin:boolean}){
 const [draft,setDraft]=useState(()=>({unit:"Todas",...initialCancelledPeriod(),search:""}));
 const [filters,setFilters]=useState(draft),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
 const [result,setResult]=useState<Result|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [saving,setSaving]=useState<string|null>(null),[notice,setNotice]=useState("");
 const savingRef=useRef(false),requests=useRef<Record<string,string>>({});
 const searchRef=useRef<HTMLInputElement>(null),pending=useRef(false);
 const hasUnits=units.length>0;
 const assignments=usePatientAssignments(client,result?.appointments.map(row=>row.unitId)??[],hasUnits);
 const assignmentFor=(row:CancelledAppointment)=>patientAssignmentFor(assignments.assignments,row.unitId,"cancelled",row.id.slice(row.id.indexOf(":")+1),row.patientId);
 const interactionBlocked=(row:CancelledAppointment)=>!isAdmin&&(!assignments.ready||Boolean(assignments.error)||Boolean(assignmentFor(row)&&assignmentFor(row)?.operator_id!==operatorId));
 useEffect(()=>{const previous=document.title;document.title="Pacientes cancelados | Rede Mais Saúde";return()=>{document.title=previous}},[]);
 useEffect(()=>{
  if(!hasUnits){setResult(null);setLoading(false);return}
  const controller=new AbortController();pending.current=true;setLoading(true);setError("");setResult(null);
  void(async()=>{
   try{
    const {data:{session}}=await client.auth.getSession();
    if(controller.signal.aborted)return;
    if(!session)throw Error("Sessão expirada. Entre novamente.");
    const query=new URLSearchParams({...filters,page:String(page)});
    const response=await fetch("/api/appointments/cancelled?"+query,{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(115000)])});
    const body=await response.json();
    if(!response.ok)throw Error(body.error||"Não foi possível consultar os cancelamentos.");
    if(!body.sync||!Number.isSafeInteger(body.sync.completedUnits)||!Number.isSafeInteger(body.sync.totalUnits)||body.sync.completedUnits<0||body.sync.completedUnits>body.sync.totalUnits||!Array.isArray(body.appointments)||!Number.isSafeInteger(body.total)||body.total<0||!Number.isSafeInteger(body.page)||body.page<1||body.pageSize!==20)throw Error("Resposta de cancelamentos inválida. Tente novamente.");
    if(!controller.signal.aborted)setResult(body);
   }catch(cause){
    if(!controller.signal.aborted)setError(cause instanceof Error&&cause.name!=="TimeoutError"&&cause.name!=="TypeError"?cause.message:"Falha de conexão ou tempo limite. Tente novamente.");
   }finally{if(!controller.signal.aborted){pending.current=false;setLoading(false)}}
  })();
  return()=>{controller.abort();pending.current=false};
 },[client,filters,page,revision,hasUnits]);
 function refresh(){if(pending.current)return;pending.current=true;setLoading(true);setResult(null);setRevision(value=>value+1)}
 function changePage(next:number){if(pending.current)return;pending.current=true;setLoading(true);setResult(null);setPage(next)}
 async function openWhatsapp(row:CancelledAppointment){
  if(row.contactBlocked||loading||interactionBlocked(row))return;
  const message=`Olá, ${row.patientName}! Tudo bem?\n\nAqui é da equipe da Rede Mais Saúde.\n\nIdentificamos que você possui uma oportunidade de atendimento conosco e gostaríamos de saber se deseja realizar um novo agendamento.\n\nPodemos ajudar você a encontrar o melhor dia e horário!\n\nEstamos à disposição. 😊`;
  const link=whatsappUrl(row.phone,message);
  if(!link)return;
  const popup=window.open("about:blank","_blank","noopener,noreferrer");
  if(!popup){setNotice("Permita a abertura de janelas para iniciar o contato.");return}
  try{
   const {error}=await client.rpc("claim_patient_contact",{p_unit_id:row.unitId,p_source_key:"cancelled",p_record_key:row.id.slice(row.id.indexOf(":")+1)});
   if(error)throw Error(error.code==="55P03"?"Este paciente está sendo atendido por outro operador.":"Não foi possível reservar o paciente para iniciar o contato.");
   assignments.refresh();popup.location.href=link;
  }catch(cause){popup.close();setNotice(cause instanceof Error?cause.message:"Não foi possível iniciar o contato.")}
 }
 async function recordContact(row:CancelledAppointment){
  if(row.contactBlocked||savingRef.current||loading||interactionBlocked(row))return;
  savingRef.current=true;setSaving(row.id);setNotice("");
  try{
   const requestId=requests.current[row.id]??crypto.randomUUID();requests.current[row.id]=requestId;
   const {data:{session}}=await client.auth.getSession();if(!session)throw Error("Sessão expirada. Entre novamente.");
   const response=await fetch("/api/appointments/cancelled",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({unit:row.unitName,externalId:row.id.slice(row.id.indexOf(":")+1),requestId}),signal:AbortSignal.timeout(45000)});
   const result=await response.json();if(!response.ok||result.saved!==true)throw Error(result.error||"Não foi possível confirmar o contato.");
   delete requests.current[row.id];assignments.refresh();setNotice("Contato confirmado. O paciente já pode ser consultado na aba Pacientes.");
  }catch(cause){setNotice(cause instanceof Error&&!["TypeError","TimeoutError"].includes(cause.name)?cause.message:"Falha de conexão. Tente registrar novamente; a mesma tentativa não será duplicada.")}
  finally{savingRef.current=false;setSaving(null)}
 }
 async function finishContact(row:CancelledAppointment){
  const assignment=assignmentFor(row);
  if(savingRef.current||interactionBlocked(row)||!assignment)return;
  savingRef.current=true;setSaving(row.id);setNotice("");
  try{
   const {data,error}=await client.rpc("release_patient_contact",{p_unit_id:row.unitId,p_identity_key:assignment.identity_key});
   if(error)throw Error(error.code==="55P03"?"Somente o operador responsável ou um administrador pode finalizar este atendimento.":"Não foi possível finalizar o atendimento.");
   if(data!==true){setNotice("A reserva já não está ativa.");return}
   assignments.refresh();setNotice("Atendimento finalizado. O paciente voltou a ficar disponível para a equipe.");
  }catch(cause){setNotice(cause instanceof Error?cause.message:"Não foi possível finalizar o atendimento.")}
  finally{savingRef.current=false;setSaving(null)}
 }
 const syncOverdue=Boolean(result?.sync.through&&result.sync.through<initialCancelledPeriod().end);
 const currentPage=result?.page??page,pages=Math.max(1,Math.ceil((result?.total??0)/20));
 return <>
  <div className="heading-row"><div><div className="eyebrow">ATUALIZAÇÃO DIÁRIA · D-1</div><h1>Pacientes cancelados</h1><p className="page-description">Consulte os cancelamentos salvos na plataforma, atualizados diariamente até o dia anterior.</p></div></div>
  <form className="filter-bar quotes-filters" noValidate onSubmit={event=>{
   event.preventDefault();if(pending.current||!hasUnits)return;
   if(!cancelledPeriod(draft.start,draft.end)||draft.search.trim().length>200){setResult(null);setError("Selecione um período de até 15 dias e uma busca de até 200 caracteres.");event.currentTarget.querySelector<HTMLButtonElement>('[aria-label="Data inicial"]')?.focus();return}
   pending.current=true;setLoading(true);setResult(null);setPage(1);setFilters({...draft,search:draft.search.trim()});setRevision(value=>value+1);
  }}>
   <label className="filter-select">Unidade<select value={draft.unit} onChange={event=>setDraft({...draft,unit:event.target.value})}>
    <option value="Todas">Todas as unidades</option>{units.map(unit=><option key={unit}>{unit}</option>)}
   </select></label>
   <DatePicker label="De" value={draft.start} max={draft.end} onChange={start=>setDraft({...draft,start})}/>
   <DatePicker label="Até" value={draft.end} min={draft.start} max={initialCancelledPeriod().end} onChange={end=>setDraft({...draft,end})}/>
   <div className="cancelled-search"><label htmlFor="cancelled-search">Paciente ou especialidade</label><div className="filter-search"><input id="cancelled-search" ref={searchRef} value={draft.search} maxLength={200} placeholder="Buscar nos cancelados" onChange={event=>setDraft({...draft,search:event.target.value})}/>
    {draft.search&&<button type="button" className="icon-button" aria-label="Limpar busca de cancelados" onClick={()=>{
     setDraft({...draft,search:""});searchRef.current?.focus();setPage(1);setFilters({...filters,search:""});
    }}>×</button>}
   </div></div>
   <button className="primary-btn cancelled-query-button" disabled={loading||!hasUnits} aria-busy={loading}>{loading?"Consultando...":"Consultar cancelados"}</button>
  </form>
  <p className="panel-description">Consultas, ultrassom e tomografia com valor maior que zero, em aberto e sem data de pagamento. Itens quitados, com data de pagamento ou valor zerado não são exibidos. Atualização diária às 01h (horário de Brasília), com dados até D-1. Consulte até 15 dias por vez nos registros salvos. As datas se referem ao agendamento, não ao momento do cancelamento. Cada linha representa um agendamento; um paciente pode aparecer mais de uma vez. Estes registros não alteram os indicadores de faltosos.</p>
  {result&&<p className="notice" role="status">{result.sync.completedUnits===0?"Nenhuma sincronização concluída. Os cancelados serão exibidos após a primeira importação diária.":result.sync.completedUnits<result.sync.totalUnits?`Sincronização parcial: ${result.sync.completedUnits} de ${result.sync.totalUnits} unidades. A lista pode estar incompleta.`:`Última atualização: ${result.sync.updatedAt?new Date(result.sync.updatedAt).toLocaleString("pt-BR",{timeZone:"America/Belem"}):"—"} · Dados até ${result.sync.through?.split("-").reverse().join("/")??"—"}${syncOverdue?" · A sincronização D-1 está atrasada.":" (D-1)."}`}</p>}
  {assignments.error&&<div className="notice" role="alert">{assignments.error}<button type="button" className="icon-button" onClick={assignments.refresh}>Tentar novamente</button>{isAdmin&&<span> Como administrador, você ainda pode interagir; o banco validará a permissão.</span>}</div>}{notice&&<div className="notice" role="status">{notice}</div>}
  <section className="surface patient-panel cancelled-panel" aria-label="Agendamentos cancelados" aria-busy={loading}>
   <div className="patient-head"><div><span className="eyebrow">ACOMPANHAMENTO SEPARADO</span><h2>Agendamentos cancelados</h2><p className="panel-description">Situação elegível na última importação do DrClick. O WhatsApp abre uma mensagem para envio manual; a abertura não confirma contato. Após a abordagem, use Registrar contato para incluí-la em Contatados.</p></div><span className="count-pill" aria-live="polite">{result?`${result.total} ${result.total===1?"agendamento":"agendamentos"}`:"— agendamentos"}</span></div>
   {loading?<div className="empty-state" role="status"><p>Carregando cancelados salvos...</p></div>:error?<div className="empty-state"><div className="notice" role="alert">{error}</div><button type="button" className="icon-button" onClick={refresh}>Tentar novamente</button></div>:!hasUnits?<div className="empty-state"><h3>Nenhuma unidade disponível</h3><p>Solicite ao administrador acesso a uma unidade para consultar os cancelamentos.</p></div>:result&&result.appointments.length===0?<div className="empty-state" role="status"><h3>{result.sync.completedUnits===0?"Aguardando primeira sincronização":"Nenhum agendamento cancelado encontrado"}</h3><p>Tente ajustar a unidade, o período ou a busca.</p></div>:result&&<div className="table-scroll"><table className="patient-table"><thead><tr><th>PACIENTE</th><th>UNIDADE / ESPECIALIDADE</th><th>DATA DO AGENDAMENTO</th><th>SITUAÇÃO NO DRCLICK</th><th>CONTATO</th></tr></thead><tbody>{result.appointments.map(row=><tr key={row.id}><td><div className="patient-name"><div className="patient-avatar" aria-hidden="true">{row.patientName.charAt(0).toUpperCase()}</div><strong>{row.patientName}</strong></div>{assignmentFor(row)&&<small className="specialty">Em atendimento por {assignmentFor(row)?.operator_name||"operador não identificado"}</small>}</td><td><strong className="unit-name">{row.unitName}</strong><small className="specialty">{row.specialty}</small></td><td className="nowrap">{new Date(row.appointmentAt).toLocaleDateString("pt-BR",{timeZone:"America/Belem"})}</td><td><span className="attendance-pill waiting">Cancelado</span></td><td><button type="button" className="whatsapp-btn" disabled={row.contactBlocked||!row.phone||Boolean(saving)||interactionBlocked(row)} aria-label={"WhatsApp de "+row.patientName} onClick={()=>openWhatsapp(row)}>WhatsApp</button><button type="button" className="icon-button" disabled={row.contactBlocked||Boolean(saving)||interactionBlocked(row)} onClick={()=>void recordContact(row)}>{saving===row.id?"Registrando...":"Registrar contato"}</button>{assignmentFor(row)&&<button type="button" className="icon-button" disabled={Boolean(saving)||!(assignmentFor(row)?.operator_id===operatorId||isAdmin)} onClick={()=>void finishContact(row)}>Finalizar atendimento</button>}{(row.contactBlocked||!row.phone)&&<small className="specialty">{row.contactBlocked?"Contato bloqueado por solicitação do paciente":"Telefone indisponível ou inválido"}</small>}</td></tr>)}</tbody></table></div>}
   <div className="table-footer"><span>{result?`Exibindo ${result.total?(currentPage-1)*20+1:0}–${Math.min(currentPage*20,result.total)} de ${result.total} agendamentos`:"Aguardando resultado da consulta"}</span><div className="cancelled-pagination"><button type="button" className="icon-button" disabled={loading||!result||currentPage<=1} onClick={()=>changePage(currentPage-1)}>Anterior</button><span aria-live="polite">Página {result?currentPage:"—"} de {result?pages:"—"}</span><button type="button" className="icon-button" disabled={loading||!result||currentPage>=pages} onClick={()=>changePage(currentPage+1)}>Próxima</button></div></div>
  </section>
 </>;
}
