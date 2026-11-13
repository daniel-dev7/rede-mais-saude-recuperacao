"use client";

import {useEffect,useState} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {chartDays,moneyValue as money} from "../lib/recovery-analytics";
import {validQuoteDashboard,type QuoteDashboardResponse} from "../lib/quote-dashboard";
import FinancialDailyChart from "./financial-daily-chart";

export default function FinancialEstimates({client,unit,start,end,onLoadingChange}:{client:SupabaseClient;unit:string;start:string;end:string;onLoadingChange:(loading:boolean)=>void}){
 const [result,setResult]=useState<QuoteDashboardResponse|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [retry,setRetry]=useState(0);

 useEffect(()=>{
  const controller=new AbortController();
  setResult(null);
  setError("");
  setLoading(true);
  onLoadingChange(true);

  void(async()=>{
   try{
    if(!chartDays(start,end))throw Error("Selecione um período completo de até 366 dias.");
    const {data:{session}}=await client.auth.getSession();
    if(controller.signal.aborted)return;
    if(!session)throw Error("Sessão expirada. Entre novamente.");
    const params=new URLSearchParams({unit,start,end,scope:"quotes"});
    const response=await fetch("/api/analytics/overview?"+params,{
     headers:{Authorization:"Bearer "+session.access_token},
     signal:AbortSignal.any([controller.signal,AbortSignal.timeout(110000)]),
     cache:"no-store",
    });
    const body=await response.json();
    if(!response.ok)throw Error(body.error||"Não foi possível consultar o Financeiro.");
    if(!validQuoteDashboard(body,start,end)||!body.financial)throw Error("Indicadores financeiros indisponíveis.");
    if(body.quotes.status==="error")throw Error(body.quotes.error);
    if(!controller.signal.aborted)setResult(body);
   }catch(cause){
    if(!controller.signal.aborted)setError(cause instanceof Error&&cause.name!=="TimeoutError"?cause.message:"Falha de conexão ou tempo limite. Tente novamente.");
   }finally{
    if(!controller.signal.aborted){setLoading(false);onLoadingChange(false)}
   }
  })();
  return()=>{controller.abort();onLoadingChange(false)};
 },[client,unit,start,end,retry,onLoadingChange]);

 const totals=result?.quotes.status==="ready"?result.quotes.data:null;
 const receipts=result?.operatorReceipts;
 const dailyAmounts=new Map<string,number>();
 if(receipts?.status==="ready"){
  for(const row of receipts.rows)dailyAmounts.set(row.day,(dailyAmounts.get(row.day)??0)+Math.round(row.amount*100));
 }
 const received=[...dailyAmounts.values()].reduce((sum,cents)=>sum+cents,0)/100;
 const original=totals?(Math.round(totals.potential!*100)+Math.round(totals.discountAmount!*100))/100:0;
 return <>
  <section className="surface insight-panel financial-summary" aria-label="Valores de recuperação de orçamentos" aria-busy={loading}>
   <h2>Resumo financeiro</h2>
   <div className="metric-grid">
    <div className="metric-card metric-received">
     <span>Valor recebido no período</span>
     <strong className="metric-value money-value">{receipts?.status==="ready"?money(received):"—"}</strong>
     <div className="metric-foot">Pela data do pagamento, incluindo parcelas</div>
    </div>
    <div className="metric-card">
     <span>Valor total dos orçamentos</span>
     <strong className="metric-value money-value">{totals?money(original):"—"}</strong>
     <div className="metric-foot">Valor original dos orçamentos criados no período</div>
    </div>
    <div className="metric-card">
     <span>Saldo a recuperar</span>
     <strong className="metric-value money-value">{totals?money(totals.remaining!):"—"}</strong>
     <div className="metric-foot">Saldo aberto dos orçamentos criados no período</div>
    </div>
   </div>
  </section>
  <FinancialDailyChart amounts={dailyAmounts} start={start} end={end} loading={loading}
   error={error||(!loading&&receipts?.status!=="ready"?"Recebimentos diários indisponíveis.":"")}
   onRetry={()=>setRetry(value=>value+1)}/>
 </>;
}
