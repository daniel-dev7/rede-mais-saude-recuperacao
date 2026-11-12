"use client";
import {useEffect,useState} from "react";
import FinancialDailyChart from "./financial-daily-chart";
import type {AppointmentContact} from "../lib/appointment-history";
import type {AnalyticsAppointment,QuoteDaily} from "../lib/recovery-analytics";
import type {SupabaseClient} from "@supabase/supabase-js";

type QuoteTotals={openCount:number;contactedCount:number;recoveredCount:number;partialCount:number;openAmount:number;contactedAmount:number;recoveredAmount:number};
const money=(value:number)=>value.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});

export default function FinancialEstimates({client,unit,start,end,appointmentPotential,appointmentRecovered,appointmentCount,loadingAppointments,onLoadingChange,rows,history,historyLoading,historyError,recordsError,onRetryHistory}:{client:SupabaseClient;unit:string;start:string;end:string;appointmentPotential:number;appointmentRecovered:number;appointmentCount:number;loadingAppointments:boolean;onLoadingChange?:(loading:boolean)=>void;rows:AnalyticsAppointment[];history:Record<string,AppointmentContact[]>;historyLoading:boolean;historyError:string;recordsError:string;onRetryHistory:()=>void}){
 const [daily,setDaily]=useState<QuoteDaily[]|null>(null);
 const [totals,setTotals]=useState<QuoteTotals|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();let active=true;
  setTotals(null);setDaily(null);setError("");setLoading(true);onLoadingChange?.(true);
  void (async()=>{try{
   if(!start||!end||start>end)throw Error("Informe as datas inicial e final para consultar os orçamentos.");
   const {data:{session}}=await client.auth.getSession();if(!session)throw Error("Sessão expirada. Entre novamente.");
   const params=new URLSearchParams({unit,start,end,page:"1",view:"financial"});
   const response=await fetch("/api/quotes?"+params,{headers:{Authorization:`Bearer ${session.access_token}`},signal:controller.signal,cache:"no-store"});
   const result=await response.json();if(!response.ok)throw Error(result.error||"Não foi possível consultar a estimativa de orçamentos.");
   const summary=result.summary;
   if(!summary||![summary.openCount,summary.contactedCount,summary.recoveredCount,summary.partialCount,summary.openAmount,summary.contactedAmount,summary.recoveredAmount].every(v=>typeof v==="number"&&Number.isFinite(v)&&v>=0))throw Error("Estimativa financeira de orçamentos indisponível.");
   if(active){
    setTotals(summary);
    const daily=result.daily;
    if(Array.isArray(daily)&&daily.every(row=>row&&typeof row.day==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(row.day)&&row.day>=start&&row.day<=end&&[row.openCount,row.contactedCount,row.recoveredCount,row.openAmount,row.contactedAmount,row.recoveredAmount].every(v=>typeof v==="number"&&Number.isFinite(v)&&v>=0))&&new Set(daily.map(row=>row.day)).size===daily.length&&["openCount","contactedCount","recoveredCount","openAmount","contactedAmount","recoveredAmount"].every(key=>Math.round(daily.reduce((sum,row)=>sum+Math.round(row[key]*100),0))===Math.round(summary[key]*100)))setDaily(daily);
   }
  }catch(e){if(active)setError(e instanceof Error?e.message:"Falha ao consultar orçamentos.")}finally{if(active){setLoading(false);onLoadingChange?.(false)}}})();
  return()=>{active=false;controller.abort();onLoadingChange?.(false)};
 },[client,unit,start,end,retry,onLoadingChange]);
 return <><FinancialDailyChart rows={rows} history={history} quotes={daily} start={start} end={end} loading={loading||loadingAppointments||historyLoading} error={recordsError||historyError||error} onRetry={()=>{setRetry(v=>v+1);onRetryHistory()}}/><section className="surface insight-panel" aria-label="Estimativas de recuperação">
  <span className="eyebrow">EXCLUSIVO DO ADMINISTRADOR</span><h2>Estimativas de recuperação</h2>
  <p className="panel-description">Agendamentos e orçamentos da unidade e período selecionados. Valores estimados, sem confirmação de pagamento.</p>
  <div className="metric-grid"><div className="metric-card"><span>Recuperação total estimada</span><strong className="metric-value money-value">{totals&&!loadingAppointments?money((Math.round(appointmentRecovered*100)+Math.round(totals.recoveredAmount*100))/100):"—"}</strong><div className="metric-foot">Comparecimentos confirmados e orçamentos recuperados manualmente · sem confirmação de pagamento</div></div></div>
  <h3>Recuperação de agendamentos</h3>
  <div className="metric-grid" aria-busy={loadingAppointments}>
   <div className="metric-card"><span>Potencial de recuperação de agendamentos</span><strong className="metric-value money-value">{loadingAppointments?"—":money(appointmentPotential)}</strong><div className="metric-foot">{loadingAppointments?"Carregando agendamentos":`${appointmentCount} agendamentos filtrados`}</div></div>
   <div className="metric-card"><span>Recuperação estimada de agendamentos</span><strong className="metric-value money-value">{loadingAppointments?"—":money(appointmentRecovered)}</strong><div className="metric-foot">Consultas reagendadas ou com comparecimento registrado</div></div>
  </div>
  <h3>Recuperação de orçamentos</h3>
  <div className="metric-grid" aria-busy={loading}>
   <div className="metric-card"><span>Potencial de recuperação de orçamentos</span><strong className="metric-value money-value">{totals?money(totals.openAmount):"—"}</strong><div className="metric-foot">{totals?`${totals.openCount} orçamentos abertos a partir de R$ 300`:"Orçamentos abertos a partir de R$ 300"}</div></div>
   <div className="metric-card"><span>Recebimentos de orçamentos</span><strong className="metric-value money-value">{totals?money(totals.recoveredAmount):"—"}</strong><div className="metric-foot">{totals?`${totals.recoveredCount} integrais e ${totals.partialCount} parciais com recebimentos`:"Recebimentos registrados manualmente"}</div></div>
  </div>
  {loading&&<p className="quotes-state" role="status">Consultando estimativa de orçamentos...</p>}
  {error&&<div className="notice" role="alert">{error} <button type="button" className="icon-button" onClick={()=>setRetry(v=>v+1)}>Tentar novamente</button></div>}
 </section></>;
}
