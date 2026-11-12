"use client";
import {useEffect,useMemo,useRef,useState,type ComponentType} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {initialCancelledPeriod as initialPeriod} from "../lib/cancelled-appointments";
import {chartDays,dayLabel,moneyValue} from "../lib/recovery-analytics";
import {validQuoteDashboard,type QuoteDashboardResponse} from "../lib/quote-dashboard";
import {DonutChart,DailyVolumeChart,number} from "./analytics/charts";
import AdminReportButton from "./admin-report-button";
type Picker=ComponentType<{label:string;value:string;onChange:(value:string)=>void;min?:string;max?:string}>;

export default function ExecutiveDashboard({client,units,financial,DatePicker}:{client:SupabaseClient;units:string[];financial:boolean;DatePicker:Picker}){
 const [draft,setDraft]=useState(()=>({unit:"Todas",...initialPeriod()})),[filters,setFilters]=useState(draft),[revision,setRevision]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(""),[result,setResult]=useState<QuoteDashboardResponse|null>(null);
 const [financialMetric,setFinancialMetric]=useState("recovered"),pending=useRef(false),hasUnits=units.length>0;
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
 const days=useMemo(()=>chartDays(filters.start,filters.end)||[],[filters.start,filters.end]),quoteDays=new Map(quotes?.daily.map(day=>[day.day,day]));
 const rate=quotes?.total?(quotes.recoveredCount+quotes.partialCount)/quotes.total*100:0;
 function reload(){if(pending.current)return;pending.current=true;setLoading(true);setRevision(value=>value+1)}
 return <div className="executive-dashboard">
  <div className="a-heading"><div><div className="eyebrow">RECUPERAÇÃO DE ORÇAMENTOS</div><h1>Visão geral</h1><p>Acompanhe os orçamentos e os resultados registrados pela equipe.</p></div><span className="a-period"><i/>{dayLabel(filters.start)} — {dayLabel(filters.end)}</span></div>
  <form className="filter-bar a-filter-bar" noValidate onSubmit={event=>{event.preventDefault();if(pending.current)return;if(!chartDays(draft.start,draft.end)){setError("Selecione um período completo de até 366 dias.");return}pending.current=true;setLoading(true);setResult(null);setFilters({...draft});setRevision(value=>value+1)}}>
   <label className="filter-select">Unidade<select value={draft.unit} onChange={event=>setDraft({...draft,unit:event.target.value})}><option value="Todas">Todas as unidades</option>{units.map(unit=><option key={unit}>{unit}</option>)}</select></label>
   <DatePicker label="De" value={draft.start} max={draft.end} onChange={start=>setDraft({...draft,start})}/><DatePicker label="Até" value={draft.end} min={draft.start} onChange={end=>setDraft({...draft,end})}/><button className="primary-btn" disabled={loading||!hasUnits} aria-busy={loading}>{loading?"Analisando...":"Atualizar análise"}</button>
  </form>
  {financial&&<AdminReportButton result={result} unit={filters.unit} disabled={loading||Boolean(error)||!hasUnits}/>}
  {loading?<div className="surface a-loading" role="status"><span className="a-loader"/><h2>Preparando os indicadores de orçamentos</h2><p>Consultando os registros das unidades autorizadas.</p></div>:error?<div className="surface a-loading"><div className="notice" role="alert">{error}</div><button className="a-text-button" type="button" onClick={reload}>Tentar novamente</button></div>:!hasUnits?<div className="surface a-loading"><h2>Nenhuma unidade disponível</h2><p>Solicite ao administrador acesso a uma unidade.</p></div>:result?.quotes.status==="error"?<div className="notice" role="alert">{result.quotes.error}<button type="button" className="a-text-button" onClick={reload}>Tentar novamente</button></div>:quotes&&<>
   <div className="a-scope"><span>Unidade: <strong>{filters.unit==="Todas"?"Toda a rede autorizada":filters.unit}</strong></span><span>Orçamentos criados no período · até D-1 por padrão</span></div>
   <div className="a-kpis">
    <div className="surface a-kpi"><span>Orçamentos importados</span><strong>{number(quotes.total)}</strong><p>Importados como abertos no DrClick</p></div>
    <div className="surface a-kpi"><span>Orçamentos contatados</span><strong>{number(quotes.contacted)}</strong><p>Inclui tentativas e resultados registrados</p></div>
    <div className="surface a-kpi a-kpi-accent"><span>Orçamentos com recebimento</span><strong>{number(quotes.recoveredCount+quotes.partialCount)}</strong><p>{number(quotes.recoveredCount)} integrais · {number(quotes.partialCount)} parciais · total recebido</p><strong className="quote-recovered-money" style={{fontSize:"clamp(18px,2vw,24px)",whiteSpace:"nowrap"}}>{moneyValue(quotes.recovered)}</strong></div>
    <div className="surface a-kpi"><span>Taxa com recebimento</span><strong>{number(rate)}%</strong><p>{quotes.total?"Com recebimento sobre os orçamentos do período":"Sem orçamentos no período"}</p></div>
   </div>
   {showMoney&&<section className="surface a-opportunities" aria-label="Valores de orçamentos"><div className="a-section-heading"><div><span className="eyebrow">EXCLUSIVO DO ADMINISTRADOR</span><h2>Valores de orçamentos</h2><p>Recebimentos informados manualmente, sem conciliação automática com o DrClick.</p></div></div><div className="a-opportunity-grid"><div><span>Total negociado</span><strong>{moneyValue(quotes.potential!)}</strong></div><div><span>Recebido registrado</span><strong>{moneyValue(quotes.recovered!)}</strong></div><div><span>Valor ainda a recuperar</span><strong>{moneyValue(quotes.remaining!)}</strong></div><div><span>Descontos concedidos</span><strong>{moneyValue(quotes.discountAmount!)}</strong></div><div><span>Saldo encerrado sem recebimento</span><strong>{moneyValue(quotes.closedAmount!)}</strong></div></div></section>}
   <div className="a-two-column">
    <section className="surface a-card" aria-label="Situação dos orçamentos"><div className="a-card-heading"><div><h3>Situação dos orçamentos</h3><p>Resultado atual dos orçamentos importados no período.</p></div></div><DonutChart title="Situação dos orçamentos" items={[{label:"Recuperados",value:quotes.recoveredCount,color:"var(--a-teal)"},{label:"Parcialmente recuperados",value:quotes.partialCount,color:"var(--a-blue)"},{label:"Sem recebimento",value:quotes.total-quotes.recoveredCount-quotes.partialCount,color:"var(--a-amber)"}]}/></section>
    <section className="surface a-card" aria-label="Orçamentos recuperados por operador"><div className="a-card-heading"><div><span className="eyebrow">RESULTADO DA EQUIPE</span><h3>Orçamentos recuperados por operador</h3><p>Disponível para administradores e operadores nas unidades autorizadas.</p></div></div>
     {quotes.operators.length?<div className="a-bounded-table table-scroll" tabIndex={0} role="region" aria-label="Resultados por operador"><table><caption>Recuperações manuais por responsável</caption><thead><tr><th scope="col">Operador</th><th scope="col">Orçamentos com recebimento</th><th scope="col">Valor recuperado</th></tr></thead><tbody>{quotes.operators.map(row=><tr key={row.operatorId??"unknown"}><th scope="row">{row.name}</th><td>{number(row.count)}</td><td>{moneyValue(row.amount)}</td></tr>)}</tbody><tfoot><tr><th scope="row">Total recuperado</th><td>{number(quotes.recoveredCount+quotes.partialCount)}</td><td>{moneyValue(quotes.recovered)}</td></tr></tfoot></table></div>:<p className="a-chart-empty">Nenhum recebimento registrado nos orçamentos do período selecionado.</p>}
     <p className="a-help">Cada orçamento com recebimento conta uma vez para o responsável pelo primeiro lançamento. Os valores incluem pagamentos parciais e excluem estornos, descontos e saldos encerrados. Cada parcela mantém seu autor no histórico. Sem conciliação automática de pagamento.</p>
    </section>
   </div>
   <DailyVolumeChart key={"quotes"+filters.start+filters.end+filters.unit} title="Evolução dos orçamentos" description="Resultado atual por data de criação do orçamento; não representa a data em que o operador realizou a recuperação." days={days} series={[{label:"Importados",color:"var(--a-blue)",values:days.map(day=>quoteDays.get(day)?.total||0)},{label:"Contatados",color:"var(--a-amber)",values:days.map(day=>quoteDays.get(day)?.contacted||0)},{label:"Recuperados",color:"var(--a-teal)",values:days.map(day=>quoteDays.get(day)?.recoveredCount||0)},{label:"Parciais",color:"var(--a-blue)",values:days.map(day=>quoteDays.get(day)?.partialCount||0)}]}/>
   {showMoney&&<DailyVolumeChart key={"money"+filters.start+filters.end+filters.unit} title="Evolução dos valores de orçamentos" description="Situação atual por data de criação. Recebimentos informados manualmente, sem conciliação automática com o DrClick." days={days} format={moneyValue} series={[{label:"Orçamentos",color:"var(--a-teal)",values:days.map(day=>{const row=quoteDays.get(day);return !row?0:financialMetric==="recovered"?row.recovered!:financialMetric==="potential"?row.potential!:row.remaining!})}]} control={<label className="a-select-label">Indicador financeiro<select value={financialMetric} onChange={event=>setFinancialMetric(event.target.value)}><option value="recovered">Recebido registrado</option><option value="remaining">Valor a recuperar</option><option value="potential">Potencial total</option></select></label>}/>}
   <p className="a-footnote">O período se refere à criação dos orçamentos importados como abertos. Os resultados refletem os recebimentos registrados manualmente, sem comprovar quitação no DrClick. O quadro da equipe mostra somente os resultados das unidades às quais você tem acesso.</p>
  </>}
 </div>;
}
