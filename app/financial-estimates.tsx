"use client";
import {useEffect,useState} from "react";
import FinancialDailyChart from "./financial-daily-chart";
import {chartDays,moneyValue as money} from "../lib/recovery-analytics";
import type {SupabaseClient} from "@supabase/supabase-js";

const fields=["openCount","contactedCount","recoveredCount","partialCount","openAmount","recoveredAmount","remainingAmount","discountAmount","closedAmount"] as const;
type QuoteTotals=Record<typeof fields[number],number>;
export type QuoteFinancialDay=QuoteTotals&{day:string};
const validTotals=(row:QuoteTotals|null|undefined):row is QuoteTotals=>
 Boolean(row&&fields.every(key=>Number.isFinite(row[key])&&row[key]>=0));

export default function FinancialEstimates({client,unit,start,end,onLoadingChange}:{client:SupabaseClient;unit:string;start:string;end:string;onLoadingChange:(loading:boolean)=>void}){
 const [daily,setDaily]=useState<QuoteFinancialDay[]|null>(null);
 const [totals,setTotals]=useState<QuoteTotals|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();let active=true;
  setTotals(null);setDaily(null);setError("");setLoading(true);onLoadingChange?.(true);
  void (async()=>{try{
   const days=chartDays(start,end);
   if(!days)throw Error("Selecione um período completo de até 366 dias.");
   const {data:{session}}=await client.auth.getSession();if(!session)throw Error("Sessão expirada. Entre novamente.");
   const params=new URLSearchParams({unit,start,end,page:"1",view:"financial"});
   const response=await fetch("/api/quotes?"+params,{headers:{Authorization:`Bearer ${session.access_token}`},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(110000)]),cache:"no-store"});
   const result=await response.json();if(!response.ok)throw Error(result.error||"Não foi possível consultar a estimativa de orçamentos.");
   const {summary,daily}=result;
   if(!validTotals(summary))throw Error("Indicadores financeiros de orçamentos indisponíveis.");
   const validDays=new Set(days);
   if(!Array.isArray(daily)||!daily.every(row=>row&&validDays.has(row.day)&&validTotals(row))||
      new Set(daily.map(row=>row.day)).size!==daily.length||
      !fields.every(key=>daily.reduce((sum,row)=>sum+Math.round(row[key]*100),0)===Math.round(summary[key]*100))){
    throw Error("A série diária de orçamentos está indisponível.");
   }
   if(active){setTotals(summary);setDaily(daily)}
  }catch(e){if(active)setError(e instanceof Error?e.message:"Falha ao consultar orçamentos.")}finally{if(active){setLoading(false);onLoadingChange?.(false)}}})();
  return()=>{active=false;controller.abort();onLoadingChange?.(false)};
 },[client,unit,start,end,retry,onLoadingChange]);
 return <>
  <section className="surface insight-panel" aria-label="Valores de recuperação de orçamentos" aria-busy={loading}>
   <h2>Valores de recuperação de orçamentos</h2>
   <div className="metric-grid">
    <div className="metric-card"><span>Recebimentos registrados</span><strong className="metric-value money-value">{totals?money(totals.recoveredAmount):"—"}</strong><div className="metric-foot">{totals?`${totals.recoveredCount+totals.partialCount} orçamentos com recebimento`:"Inclui pagamentos parciais"}</div></div>
    <div className="metric-card"><span>Valor negociado</span><strong className="metric-value money-value">{totals?money(totals.openAmount):"—"}</strong></div>
    <div className="metric-card"><span>Saldo a recuperar</span><strong className="metric-value money-value">{totals?money(totals.remainingAmount):"—"}</strong></div>
    <div className="metric-card"><span>Descontos concedidos</span><strong className="metric-value money-value">{totals?money(totals.discountAmount):"—"}</strong></div>
    <div className="metric-card"><span>Saldo encerrado sem recebimento</span><strong className="metric-value money-value">{totals?money(totals.closedAmount):"—"}</strong></div>
   </div>
  </section>
  <FinancialDailyChart quotes={daily} start={start} end={end} loading={loading} error={error} onRetry={()=>setRetry(v=>v+1)}/>
 </>;
}
