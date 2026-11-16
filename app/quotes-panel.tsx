"use client";
import {useEffect,useRef,useState,type ComponentType} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import QuoteResetDialog from "./quote-reset-dialog";
import QuoteSettlementDialog from "./quote-settlement-dialog";
import {receiptStatuses} from "../lib/quote-settlement";
import QuoteHistory from "./quote-history";
import QuotesBoard from "./quotes-board";
import {quoteContactOptions,type Quote} from "../lib/quotes";
import {isImportOwner} from "../lib/import-access";
import {quoteBands} from "../lib/quote-mac";
import {whatsappUrl} from "../lib/whatsapp";
import {patientAssignmentFor} from "../lib/patient-assignments";
import {usePatientAssignments} from "./use-patient-assignments";
type Picker=ComponentType<{label:string;value:string;onChange:(v:string)=>void;min?:string;max?:string}>;
function initialPeriod(){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const today=["year","month","day"].map(type=>parts.find(p=>p.type===type)!.value).join("-");
 const start=new Date(today+"T12:00:00Z");start.setUTCDate(start.getUTCDate()-9);
 return {start:start.toISOString().slice(0,10),end:today};
}
export default function QuotesPanel({client,units,financial,DatePicker,operatorId}:{client:SupabaseClient;units:string[];financial:boolean;DatePicker:Picker;operatorId:string}){
 const [resetQuote,setResetQuote]=useState<Quote|null>(null);
 const [settlementQuote,setSettlementQuote]=useState<Quote|null>(null);
 const [draft,setDraft]=useState(()=>({unit:"Todas",...initialPeriod()}));
 const [view,setView]=useState<"list"|"kanban">("list");
 const [category,setCategory]=useState("");
 const [filters,setFilters]=useState(draft),[page,setPage]=useState(1),[reload,setReload]=useState(0),[search,setSearch]=useState("");
 const [quotes,setQuotes]=useState<Quote[]>([]),[total,setTotal]=useState(0),[excluded,setExcluded]=useState(0),[loading,setLoading]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[saving,setSaving]=useState<string|null>(null);
 const [summary,setSummary]=useState<{openCount:number;contactedCount:number;recoveredCount:number;partialCount:number;openAmount?:number;contactedAmount?:number;recoveredAmount?:number}|null>(null);
 const queryPending=useRef(true),savingRef=useRef(false),searchRef=useRef<HTMLInputElement>(null);
 const [canImport,setCanImport]=useState(false),[importing,setImporting]=useState(false);
 const importPending=useRef(false);
 const assignments=usePatientAssignments(client,quotes.flatMap(quote=>quote.unitId?[quote.unitId]:[]),units.length>0);
 const assignmentFor=(quote:Quote)=>patientAssignmentFor(assignments.assignments,quote.unitId||"", "quote",quote.id,quote.patientId);
 const interactionBlocked=(quote:Quote)=>!financial&&(!assignments.ready||Boolean(assignments.error)||Boolean(assignmentFor(quote)&&assignmentFor(quote)?.operator_id!==operatorId));
 useEffect(()=>{let active=true;void client.auth.getSession().then(({data:{session}})=>{if(active)setCanImport(financial&&isImportOwner(session?.user.id))});return()=>{active=false}},[client,financial]);
 async function importQuotes(){
  if(importPending.current||queryPending.current||savingRef.current)return;
  importPending.current=true;setImporting(true);setNotice("");setError("");
  try{
   const {data:{session}}=await client.auth.getSession();if(!session)throw Error("Sessão expirada. Entre novamente.");
   const parseDay=(value:string)=>{const [year,month,day]=value.split("-").map(Number);return new Date(Date.UTC(year,month-1,day))};
   const formatDay=(value:Date)=>value.toISOString().slice(0,10);
   const start=parseDay(draft.start),end=parseDay(draft.end);
   if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||start>end)throw Error("Selecione um período válido.");
   const days:string[]=[];
   for(let cursor=new Date(start);cursor<=end;cursor=new Date(cursor.getTime()+86400000))days.push(formatDay(cursor));
   let processed=0,excludedCount=0;
   for(let index=0;index<days.length;index++){
    const day=days[index];
    setNotice(`Importando ${day} (${index+1} de ${days.length})...`);
    const response=await fetch("/api/quotes",{method:"POST",headers:{Authorization:`Bearer ${session.access_token}`,"Content-Type":"application/json"},body:JSON.stringify({...draft,start:day,end:day})});
    const result=await response.json();
    if(!response.ok)throw Error(`Falha em ${day}. ${result.error||"Não foi possível importar este dia."} Os dias anteriores já foram salvos; tente novamente para completar o período.`);
    processed+=Number(result.processed)||0;excludedCount+=Number(result.excluded)||0;
   }
   setNotice(`Importação concluída: ${processed} orçamentos salvos ou atualizados em ${days.length} dia(s). ${excludedCount} registros fora dos critérios.`);
   setSearch("");setPage(1);setFilters({...draft});setReload(v=>v+1);
  }catch(e){setNotice(e instanceof Error?e.message:"Falha na importação. Tente novamente.")}
  finally{importPending.current=false;setImporting(false)}
 }
 useEffect(()=>{if(!draft.unit&&units[0]){const next={...draft,unit:units[0]};setDraft(next);setFilters(next)}},[units,draft]);
 useEffect(()=>{
  if(!filters.unit)return;const controller=new AbortController();let active=true;
  queryPending.current=true;setLoading(true);setError("");setQuotes([]);setTotal(0);setSummary(null);
  void (async()=>{try{
   const {data:{session}}=await client.auth.getSession();if(!session)throw Error("Sessão expirada. Entre novamente.");
   const query=new URLSearchParams({...filters,page:String(page),view});
   if(financial&&category)query.set("category",category);
   const response=await fetch("/api/quotes?"+query,{headers:{Authorization:`Bearer ${session.access_token}`},signal:controller.signal,cache:"no-store"});
   const result=await response.json();if(!response.ok)throw Error(result.error||"Não foi possível carregar os orçamentos.");
   if(active){setQuotes(result.quotes);setTotal(result.total);setExcluded(result.excluded);setSummary(result.summary)}
  }catch(e){if(active)setError(e instanceof Error?e.message:"Falha na consulta.")}finally{if(active){queryPending.current=false;setLoading(false)}}})();
  return()=>{active=false;controller.abort()};
 },[client,filters,page,reload,view,category,financial]);
 async function record(quote:Quote,status:string,action="status_updated"):Promise<boolean>{
  if(action==="status_updated"&&(receiptStatuses.includes(status)||status==="with_discount")){setSettlementQuote(quote);return false}
  if(savingRef.current||importPending.current)return false;savingRef.current=true;setSaving(quote.id);setNotice("");
  try{
   const {data:{session}}=await client.auth.getSession();if(!session)throw Error("Sessão expirada. Entre novamente.");
   const response=await fetch("/api/quotes",{method:"PATCH",headers:{Authorization:`Bearer ${session.access_token}`,"Content-Type":"application/json"},body:JSON.stringify({unit:quote.unitName||filters.unit,quoteId:quote.id,status,expectedStatus:quote.contactStatus,action})});
   const result=await response.json();if(!response.ok)throw Error(result.error||"Falha ao registrar contato.");
   setQuotes(old=>old.map(q=>q.id===quote.id&&q.unitId===quote.unitId?{...q,contactStatus:status}:q));
   if(action==="status_updated")setReload(v=>v+1);
   assignments.refresh();
   setNotice(action==="whatsapp_open_requested"?"Abertura do WhatsApp solicitada e registrada. Confirme o resultado do contato após conversar.":"Acompanhamento salvo.");
   return true;
  }catch(e){if(e instanceof Error&&e.message.includes("outro operador"))assignments.refresh();setNotice(e instanceof Error?e.message:"Não foi possível registrar o contato.");return false}finally{savingRef.current=false;setSaving(null)}
 }
 async function whatsapp(quote:Quote){
  if(!quote.phone||quote.contactBlocked||savingRef.current||importPending.current||interactionBlocked(quote))return;
  const message="Olá! Aqui é da Rede Mais Saúde. Gostaríamos de saber se deseja ajuda para dar continuidade ao seu orçamento. Podemos conversar?";
  const link=whatsappUrl(quote.phone,message);
  if(!link){setNotice("Número de telefone inválido.");return}
  const popup=window.open("about:blank","_blank");
  if(!popup){setNotice("Permita a abertura de janelas para iniciar o contato.");return}
  popup.opener=null;
  if(await record(quote,quote.contactStatus,"whatsapp_open_requested"))popup.location.href=link;
  else popup.close();
 }
 async function finishContact(quote:Quote){
  const assignment=assignmentFor(quote);
  if(!quote.unitId||interactionBlocked(quote)||!assignment)return;
  try{
   const {data,error}=await client.rpc("release_patient_contact",{p_unit_id:quote.unitId,p_identity_key:assignment.identity_key});
   if(error)throw Error(error.code==="55P03"?"Somente o operador responsável ou um administrador pode finalizar este atendimento.":"Não foi possível finalizar o atendimento.");
   if(data!==true){setNotice("A reserva já não está ativa.");return}
   assignments.refresh();setNotice("Atendimento finalizado. O paciente voltou a ficar disponível para a equipe.");
  }catch(error){setNotice(error instanceof Error?error.message:"Não foi possível finalizar o atendimento.")}
 }
 const visible=quotes.filter(q=>(q.patientName+" "+q.code).toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")));
 const pages=Math.max(1,Math.ceil(total/6));
 return <>
  {resetQuote&&financial&&isImportOwner(operatorId)&&<QuoteResetDialog client={client} quote={resetQuote} onClose={()=>setResetQuote(null)} onReset={()=>{setReload(v=>v+1);assignments.refresh();setNotice("Atendimento excluído da operação. Recebimentos anulados e orçamento devolvido a Pendente.")}}/>}
  {settlementQuote&&<QuoteSettlementDialog client={client} quote={settlementQuote} onClose={()=>setSettlementQuote(null)} onSaved={()=>{setReload(v=>v+1);assignments.refresh()}}/>}
  <div className="heading-row"><div><div className="eyebrow">RECUPERAÇÃO DE ORÇAMENTOS</div><h1>Orçamentos em aberto</h1><p className="page-description">Acompanhe os orçamentos do DrClick e organize os contatos para recuperar essas oportunidades.</p></div></div>
  <form className="filter-bar quotes-filters" noValidate onSubmit={e=>{e.preventDefault();if(importPending.current||queryPending.current||loading||savingRef.current)return;if(!draft.unit||!draft.start||!draft.end||draft.start>draft.end){setError("Selecione a unidade e um período válido.");return}queryPending.current=true;setLoading(true);setSearch("");setPage(1);setFilters({...draft});setReload(v=>v+1)}}>
   <label className="filter-select">Unidade<select value={draft.unit} onChange={e=>setDraft({...draft,unit:e.target.value})} disabled={Boolean(saving)||importing}>{!units.length&&<option value="">Nenhuma unidade disponível</option>}<option value="Todas">Todas as unidades</option>{units.map(unit=><option key={unit}>{unit}</option>)}</select></label>
   <DatePicker label="De" value={draft.start} max={draft.end} onChange={start=>setDraft({...draft,start})}/><DatePicker label="Até" value={draft.end} min={draft.start} onChange={end=>setDraft({...draft,end})}/>
   <button className="primary-btn" aria-busy={loading} disabled={loading||importing||Boolean(saving)||!units.length}>{loading?"Consultando...":"Consultar orçamentos"}</button>
   {canImport&&<button type="button" className="primary-btn" aria-busy={importing} disabled={importing||loading||Boolean(saving)||!units.length} onClick={()=>void importQuotes()}>{importing?"Importando e salvando...":"Importar do DrClick"}</button>}
  </form>
  <p className="panel-description">A consulta usa os orçamentos salvos no banco. A importação respeita o período selecionado e preserva o acompanhamento. Somente orçamentos abertos são importados. Use Desconto e recebimentos para informar a negociação e cada valor recebido. O status é atualizado pelo saldo: parcial ou totalmente recuperado. Desconto e saldo desistido não contam como recebimento.</p>
  {assignments.error&&<div className="notice" role="alert">{assignments.error}<button type="button" className="icon-button" onClick={assignments.refresh}>Tentar novamente</button>{financial&&<span> Como administrador, você ainda pode interagir; o banco validará a permissão.</span>}</div>}{notice&&<p className="notice" role="status">{notice}</p>}
  {error&&<div className="notice" role="alert">{error}<button type="button" className="icon-button" disabled={loading} onClick={()=>{if(!queryPending.current&&!loading){queryPending.current=true;setLoading(true);setReload(v=>v+1)}}}>Tentar novamente</button></div>}
  <div className="metric-grid" aria-busy={loading}>
   <div className="metric-card"><span>Orçamentos em aberto no período</span><strong className="metric-value">{summary?.openCount??"—"}</strong><div className="metric-foot">A partir de R$ 300 · {filters.unit==="Todas"?"Todas as unidades":filters.unit||"Selecione uma unidade"}</div></div>
   <div className="metric-card"><span>Orçamentos contatados</span><strong className="metric-value">{summary?.contactedCount??"—"}</strong><div className="metric-foot">Contato registrado pela equipe no período consultado</div></div>
   <div className="metric-card"><span>Orçamentos recuperados</span><strong className="metric-value">{summary?(summary.recoveredCount+summary.partialCount):"—"}</strong><div className="metric-foot">Com recebimento registrado · inclui pagamentos parciais</div></div>
   {financial&&<><div className="metric-card"><span>Valor total</span><strong className="metric-value money-value">{summary?.openAmount===undefined?"—":summary.openAmount.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong><div className="metric-foot">Total negociado dos orçamentos do período</div></div><div className="metric-card"><span>Valor recuperado total</span><strong className="metric-value money-value">{summary?.recoveredAmount===undefined?"—":summary.recoveredAmount.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong><div className="metric-foot">Recebimentos registrados, incluindo pagamentos parciais e excluindo estornos</div></div></>}
  </div>
  <section className="surface patient-panel" aria-busy={loading}><div className="patient-head"><div><span className="eyebrow">ACOMPANHAMENTO SEPARADO</span><h2>{view==="list"?"Lista de orçamentos":"Kanban de orçamentos"}</h2><p className="panel-description">Importados como abertos no DrClick. O resultado do contato é acompanhado separadamente.</p></div><div className="filter-search"><input ref={searchRef} aria-label={view==="kanban"?"Buscar paciente ou código no período":"Buscar paciente ou código nesta página"} placeholder={view==="kanban"?"Buscar no período":"Buscar nesta página"} value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button type="button" className="icon-button" aria-label="Limpar busca" onClick={()=>{setSearch("");searchRef.current?.focus()}}>×</button>}</div></div>
   <div className="quote-view-controls" role="group" aria-label="Visualização dos orçamentos">{financial&&<label className="filter-select">Categoria<select value={category} disabled={importing||Boolean(saving)} aria-label="Filtrar orçamentos por categoria" onChange={e=>{setCategory(e.target.value);setPage(1)}}><option value="">Todas as categorias</option>{quoteBands.map(band=><option key={band.name} value={band.name}>{band.name}</option>)}</select></label>}<button type="button" className="icon-button" aria-pressed={view==="list"} onClick={()=>setView("list")}>Lista</button><button type="button" className="icon-button" aria-pressed={view==="kanban"} onClick={()=>setView("kanban")}>Kanban</button><p className="panel-description">A Lista mostra seis orçamentos por página. O Kanban mostra seis orçamentos por página em cada coluna. A busca abrange todo o período e as unidades selecionadas.</p></div>
   {loading?<p role="status" className="quotes-state">Carregando os orçamentos...</p>:error?<p className="quotes-state">Não foi possível carregar a lista. Tente novamente.</p>:<>{view==="kanban"?<QuotesBoard key={search} quotes={visible} financial={financial} saving={Boolean(saving)||importing||assignments.loading} operatorId={operatorId} assignmentFor={assignmentFor} interactionBlocked={interactionBlocked} onFinish={finishContact} onSettlement={setSettlementQuote} onReset={financial&&isImportOwner(operatorId)?setResetQuote:undefined} onStatus={(quote,status)=>void record(quote,status)} onWhatsapp={whatsapp}/>:<div className="table-scroll"><table className="patient-table"><thead><tr><th>PACIENTE</th><th>UNIDADE</th><th>ORÇAMENTO</th><th>CRIADO EM</th><th>ITENS</th>{financial&&<th>VALOR</th>}<th>CONTATO</th><th>ÚLTIMO CONTATO REGISTRADO POR</th><th>AÇÃO</th></tr></thead><tbody>{visible.map(quote=><tr key={(quote.unitName||"")+quote.id}><td><strong>{quote.patientName}</strong>{assignmentFor(quote)&&<small className="specialty">Em atendimento por {assignmentFor(quote)?.operator_name||"operador não identificado"}</small>}</td><td>{quote.unitName||filters.unit}</td><td>{quote.code}</td><td>{new Date(quote.createdAt).toLocaleDateString("pt-BR",{timeZone:"America/Belem"})}</td><td>{quote.itemCount??"—"}</td>{financial&&<td>{quote.amount===undefined?"—":quote.amount.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</td>}<td><select className={"status-select status-"+quote.contactStatus} aria-label={"Resultado do contato de "+quote.patientName} value={quote.contactStatus==="partial_closed"?"partially_recovered":quote.contactStatus} disabled={Boolean(saving)||importing||interactionBlocked(quote)||receiptStatuses.includes(quote.contactStatus)} onChange={e=>void record(quote,e.target.value)}>{!Object.hasOwn(quoteContactOptions,quote.contactStatus==="partial_closed"?"partially_recovered":quote.contactStatus)&&<option value={quote.contactStatus}>{quote.contactStatus==="recovered"?"Pagamento concluído":quote.contactStatus==="no_response"?"Sem Resposta":"Pendente"}</option>}{Object.entries(quoteContactOptions).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></td><td>{quote.contactedAt?<><strong>{quote.contactOperatorName||"Usuário não disponível"}</strong><div className="panel-description"><time dateTime={quote.contactedAt}>{new Date(quote.contactedAt).toLocaleString("pt-BR",{timeZone:"America/Belem",dateStyle:"short",timeStyle:"short"})}</time></div></>:<span className="muted">Sem contato registrado</span>}<QuoteHistory events={quote.contactHistory||[]}/></td><td><button type="button" className="icon-button" disabled={Boolean(saving)||importing||interactionBlocked(quote)} onClick={()=>setSettlementQuote(quote)}>Desconto e recebimentos</button>{financial&&isImportOwner(operatorId)&&<button type="button" className="quote-reset-button" disabled={Boolean(saving)||importing} onClick={()=>setResetQuote(quote)}>Excluir atendimento / reiniciar</button>}<small>Recebido: {(quote.receivedAmount??0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</small><button className="whatsapp-btn" disabled={!quote.phone||quote.contactBlocked||Boolean(saving)||importing||interactionBlocked(quote)} title={quote.contactBlocked?"Contato bloqueado por solicitação do paciente":!quote.phone?"Telefone não informado":undefined} onClick={()=>void whatsapp(quote)}>WhatsApp</button>{assignmentFor(quote)&&<button type="button" className="icon-button" disabled={Boolean(saving)||!(assignmentFor(quote)?.operator_id===operatorId||financial)} onClick={()=>void finishContact(quote)}>Finalizar atendimento</button>}</td></tr>)}</tbody></table></div>} {!visible.length&&<div className="empty-state"><h3>{search?(view==="kanban"?"Nenhum resultado no período":"Nenhum resultado nesta página"):"Nenhum orçamento importado encontrado"}</h3><p>{search?(view==="kanban"?"Limpe a busca ou ajuste os filtros.":"Limpe a busca ou consulte outra página."):"Ajuste a categoria ou o período, ou solicite a importação à conta proprietária."}</p></div>}{excluded>0&&<p className="quotes-state" role="status">Alguns registros foram omitidos por estarem fora da unidade, fechados, abaixo de R$ 300 ou sem identificação válida.</p>}</>}
   <div className="table-footer"><span>{view==="kanban"?`${visible.length} de ${total} orçamentos no período`:`Página ${page} de ${pages} · ${total} orçamentos no período`}</span>{view==="list"&&<div className="quote-pagination"><button type="button" className="icon-button" disabled={loading||importing||Boolean(saving)||page<=1} onClick={()=>{setSearch("");setPage(p=>p-1)}}>Anterior</button><button type="button" className="icon-button" disabled={loading||importing||Boolean(saving)||Boolean(error)||page>=pages} onClick={()=>{setSearch("");setPage(p=>p+1)}}>Próxima</button></div>}</div>
  </section>
 </>;
}
