import type {SupabaseClient} from "@supabase/supabase-js";
import type {QuoteContact} from "./quotes";
import {loadOverviewQuoteRows} from "./load-overview";
import {quoteSummary,quoteDailySummary,mapConcurrent} from "./quote-summary";
import {attributeQuoteRecoveries,type OperatorRecovery,type QuoteDashboardData,type RecoveryEvent} from "./quote-dashboard";
async function pages<T>(read:(offset:number)=>PromiseLike<{data:T[]|null;error:unknown}>):Promise<T[]>{
 const rows:T[]=[];
 for(let offset=0;;offset+=500){const {data,error}=await read(offset);if(error)throw Error("Quote attribution unavailable");rows.push(...data||[]);if(!data||data.length<500)break}
 return rows;
}
export async function loadQuoteDashboard(client:SupabaseClient,units:{id:string;name:string}[],start:string,end:string,financial:boolean,signal:AbortSignal):Promise<QuoteDashboardData>{
 const quotes=await loadOverviewQuoteRows(client,units,start,end,financial,signal);
 const summary=quoteSummary(quotes,financial);
 const grouped=await mapConcurrent(units,2,async unit=>{
  const recovered=quotes.filter(quote=>quote.unitId===unit.id&&quote.contactStatus==="recovered"),events:RecoveryEvent[]=[],history:QuoteContact[]=[];
  for(let i=0;i<recovered.length;i+=100){
   signal.throwIfAborted();const ids=recovered.slice(i,i+100).map(quote=>quote.id);
   // Ambas as leituras usam o token do usuário e a unidade autorizada. Nenhuma chave de serviço.
   const [eventRows,historyRows]=await Promise.all([
    pages<RecoveryEvent>(offset=>client.from("quote_contact_events").select("id,quote_id,operator_id,created_at,action,status").eq("unit_id",unit.id).in("quote_id",ids).eq("action","status_updated").eq("status","recovered").order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+499).abortSignal(signal)),
    pages<QuoteContact>(offset=>client.rpc("quote_activity_history",{p_unit_id:unit.id,p_quote_ids:ids}).order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+499).abortSignal(signal))
   ]);
   events.push(...eventRows);history.push(...historyRows);
  }
  return attributeQuoteRecoveries(recovered,events,history);
 });
 const byOperator=new Map<string,OperatorRecovery>();
 for(const group of grouped.flat()){const key=group.operatorId??"unknown",previous=byOperator.get(key);if(previous)previous.count+=group.count;else byOperator.set(key,{...group})}
 const operators=[...byOperator.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"pt-BR")||(a.operatorId||"").localeCompare(b.operatorId||""));
 return {total:summary.openCount,contacted:summary.contactedCount,recoveredCount:summary.recoveredCount,operators,daily:quoteDailySummary(quotes).map(row=>({day:row.day,total:row.openCount,contacted:row.contactedCount,recoveredCount:row.recoveredCount,...(financial?{potential:row.openAmount!,recovered:row.recoveredAmount!}:{})})),...(financial?{potential:summary.openAmount!,recovered:summary.recoveredAmount!,remaining:Math.max(0,Math.round(summary.openAmount!*100)-Math.round(summary.recoveredAmount!*100))/100}:{})};
}
