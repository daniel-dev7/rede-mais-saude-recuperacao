"use client";
import {useEffect,useRef,useState,type ComponentType} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {initialCancelledPeriod as initialPeriod} from "../lib/cancelled-appointments";
import {chartDays,dayLabel,moneyValue} from "../lib/recovery-analytics";
import {validQuoteDashboard,type QuoteDashboardResponse} from "../lib/quote-dashboard";
import {number} from "./analytics/charts";
import {Trophy} from "lucide-react";
import {quoteBands} from "../lib/quote-mac";
import OperatorReceiptChart from "./operator-receipt-chart";
import AdminReportButton from "./admin-report-button";
type Picker=ComponentType<{label:string;value:string;onChange:(value:string)=>void;min?:string;max?:string}>;

export default function ExecutiveDashboard({client,units,financial,DatePicker}:{client:SupabaseClient;units:string[];financial:boolean;DatePicker:Picker}){
 const [draft,setDraft]=useState(()=>({unit:"Todas",...initialPeriod()})),[filters,setFilters]=useState(draft),[revision,setRevision]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(""),[result,setResult]=useState<QuoteDashboardResponse|null>(null);
 const [operatorCategory,setOperatorCategory]=useState("");
 const pending=useRef(false),hasUnits=units.length>0;
 useEffect(()=>{const previous=document.title;document.title="Painel de recuperação | Rede Mais Saúde";return()=>{document.title=previous}},[]);
 useEffect(()=>{
  if(!hasUnits){setLoading(false);return}const controller=new AbortController();pending.current=true;setLoading(true);setError("");setResult(null);
  void(async()=>{try{
   const {data:{session}}=await client.auth.getSession();if(controller.signal.aborted)return;if(!session)throw Error("Sessão expirada. Entre novamente.");
   const response=await fetch('/api/analytics/overview?'+new URLSearchParams({...filters,scope:"quotes"}),{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(110000)])});
   const body=await response.json();if(!response.ok)throw Error(body.error||"Não foi possível carregar os indicadores de orçamentos.");
   if(!validQuoteDashboard(body,filters.start,filters.end))throw Error("Resposta de análise inválida. Tente novamente.");if(!controller.signal.aborted)setResult(body);
  }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error&&!["TimeoutError","TypeError"].includes(cause.name)?cause.message:"Falha de conexão ou tempo limite. Tente novamente.")}
  finally{if(!controller.signal.aborted){pending.current=false;setLoading(false)}}})();return()=>{controller.abort();pending.current=false};
 },[client,filters,revision,hasUnits]);
 const quotes=result?.quotes.status==="ready"?result.quotes.data:null,showMoney=Boolean(financial&&result?.financial);
 const categoryAvailable=showMoney&&quotes?.operatorCategories!==undefined;
 const operatorRows=(categoryAvailable&&operatorCategory?quotes!.operatorCategories!.filter(row=>row.category===operatorCategory):quotes?.operators??[]).slice().sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"pt-BR"));
 const operatorCount=operatorRows.reduce((sum,row)=>sum+row.count,0),operatorAmount=operatorRows.reduce((sum,row)=>sum+Math.round(row.amount*100),0)/100;
 const days=chartDays(filters.start,filters.end)??[];
 function reload(){if(pending.current)return;pending.current=true;setLoading(true);setRevision(value=>value+1)}
 return <div className="executive-dashboard">
  <div className="a-heading"><div><div className="eyebrow">RECUPERAÇÃO DE ORÇAMENTOS</div><h1>Painel de recuperação</h1><p>Resultados da equipe em um só lugar.</p></div>{financial&&<AdminReportButton result={result} unit={filters.unit} disabled={loading||Boolean(error)||!hasUnits}/>}</div>
  <form className="filter-bar a-filter-bar" noValidate onSubmit={event=>{event.preventDefault();if(pending.current)return;if(!chartDays(draft.start,draft.end)){setError("Selecione um período completo de até 366 dias.");return}pending.current=true;setLoading(true);setResult(null);setFilters({...draft});setRevision(value=>value+1)}}>
   <label className="filter-select">Unidade<select value={draft.unit} onChange={event=>setDraft({...draft,unit:event.target.value})}><option value="Todas">Todas as unidades</option>{units.map(unit=><option key={unit}>{unit}</option>)}</select></label>
   <DatePicker label="De" value={draft.start} max={draft.end} onChange={start=>setDraft({...draft,start})}/><DatePicker label="Até" value={draft.end} min={draft.start} onChange={end=>setDraft({...draft,end})}/><button className="primary-btn" disabled={loading||!hasUnits} aria-busy={loading}>{loading?"Analisando...":"Atualizar análise"}</button>
  </form>

  {loading?<div className="surface a-loading" role="status"><span className="a-loader"/><h2>Preparando os indicadores de orçamentos</h2><p>Consultando os registros das unidades autorizadas.</p></div>:error?<div className="surface a-loading"><div className="notice" role="alert">{error}</div><button className="a-text-button" type="button" onClick={reload}>Tentar novamente</button></div>:!hasUnits?<div className="surface a-loading"><h2>Nenhuma unidade disponível</h2><p>Solicite ao administrador acesso a uma unidade.</p></div>:result?.quotes.status==="error"?<div className="notice" role="alert">{result.quotes.error}<button type="button" className="a-text-button" onClick={reload}>Tentar novamente</button></div>:quotes&&<>
   <div className="a-scope"><span>Unidade: <strong>{filters.unit==="Todas"?"Toda a rede autorizada":filters.unit}</strong></span><span>Orçamentos criados de {dayLabel(filters.start)} a {dayLabel(filters.end)}</span></div>
   <div className="a-kpis a-essential-kpis">
    <div className="surface a-kpi">
     <span>Orçamentos recuperados</span>
     <strong>{number(quotes.recoveredCount+quotes.partialCount)}</strong>
     <p>{number(quotes.partialCount)} com pagamento parcial</p>
    </div>
    <div className="surface a-kpi a-kpi-accent">
     <span>Valor recuperado</span>
     <strong className="quote-recovered-money">{moneyValue(quotes.recovered)}</strong>
     <p>Recebimentos dos orçamentos do período</p>
    </div>
    {showMoney&&<div className="surface a-kpi">
     <span>Valor total dos orçamentos</span>
     <strong className="quote-recovered-money">{moneyValue((Math.round(quotes.potential!*100)+Math.round(quotes.discountAmount!*100))/100)}</strong>
     <p>Valor original, antes dos descontos</p>
    </div>}
    <div className="surface a-kpi">
     <span>Orçamentos contatados</span>
     <strong>{number(quotes.contacted)}</strong>
     <p>De {number(quotes.total)} orçamentos no período</p>
    </div>
   </div>
   {showMoney&&<OperatorReceiptChart key={filters.start+filters.end+filters.unit} days={days} receipts={result?.operatorReceipts} onRetry={reload}/>}
    <section className="surface a-card operator-recovery-card" aria-label="Orçamentos recuperados por operador"><div className="a-card-heading"><div><h3>Orçamentos recuperados por colaborador</h3></div>{categoryAvailable&&<label className="filter-select">Categoria<select value={operatorCategory} onChange={event=>setOperatorCategory(event.target.value)}><option value="">Todas as categorias</option>{[...quoteBands.map(band=>band.name),"Sem faixa definida"].map(category=><option key={category}>{category}</option>)}</select></label>}</div>
     {categoryAvailable&&<div className="recovery-category-chips" role="group" aria-label="Filtrar recuperações por categoria">{quoteBands.map((band,index)=><button type="button" key={band.name} className={`recovery-category-chip category-${index}`} aria-pressed={operatorCategory===band.name} onClick={()=>setOperatorCategory(current=>current===band.name?"":band.name)}><Trophy size={14} aria-hidden="true"/>{band.name}</button>)}</div>}
     {operatorRows.length?<div className="a-bounded-table table-scroll" tabIndex={0} role="region" aria-label="Resultados por operador"><table><caption>Recuperações manuais por responsável{categoryAvailable&&operatorCategory?` · ${operatorCategory}`:""}</caption><thead><tr><th scope="col">Colaborador</th><th scope="col">Orçamentos com recebimento</th><th scope="col">Valor recuperado</th></tr></thead><tbody>{operatorRows.map(row=><tr key={row.operatorId??"unknown"}><th scope="row"><span className="operator-identity"><span className="operator-initials" aria-hidden="true">{row.name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("")}</span><span>{row.name}</span></span></th><td>{number(row.count)}</td><td>{moneyValue(row.amount)}</td></tr>)}</tbody><tfoot><tr><th scope="row">Total recuperado</th><td>{number(operatorCount)}</td><td>{moneyValue(operatorAmount)}</td></tr></tfoot></table></div>:<p className="a-chart-empty">Nenhum recebimento registrado para os filtros selecionados.</p>}
     <p className="a-help">{categoryAvailable&&"A categoria considera o valor original do orçamento, antes do desconto. "}Nesta tabela, cada orçamento e seu valor recebido são atribuídos ao responsável pelo primeiro recebimento.</p>
    </section>
  </>}
 </div>;
}
