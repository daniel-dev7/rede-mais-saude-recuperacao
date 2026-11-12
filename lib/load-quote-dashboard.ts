import type {SupabaseClient} from "@supabase/supabase-js";
import type {QuoteContact} from "./quotes";
import {loadOverviewQuoteRows} from "./load-overview";
import {quoteSummary,quoteDailySummary,mapConcurrent} from "./quote-summary";
import {attributeQuoteRecoveries,type OperatorRecovery,type QuoteDashboardData,type RecoveryEvent} from "./quote-dashboard";
type RecoveryAmountRow={operator_id:string|null;recovered_count:number;amount:number|string};
async function pages<T>(read:(offset:number)=>PromiseLike<{data:T[]|null;error:unknown}>):Promise<T[]>{
 const rows:T[]=[];
 for(let offset=0;;offset+=500){const {data,error}=await read(offset);if(error)throw Error("Quote attribution unavailable");rows.push(...data||[]);if(!data||data.length<500)break}
 return rows;
}
export async function loadQuoteDashboard(client:SupabaseClient,units:{id:string;name:string}[],start:string,end:string,financial:boolean,signal:AbortSignal):Promise<QuoteDashboardData>{
 const quotes=await loadOverviewQuoteRows(client,units,start,end,financial,signal);
 const summary=quoteSummary(quotes,financial);
 const grouped=await mapConcurrent(units,2,async unit=>{
  const recovered=quotes.filter(quote=>quote.unitId===unit.id&&quote.contactStatus==="recovered"),events:RecoveryEvent[]=[],history:QuoteContact[]=[],amounts=new Map<string,{count:number;cents:number}>();
  for(let i=0;i<recovered.length;i+=100){
   signal.throwIfAborted();const ids=recovered.slice(i,i+100).map(quote=>quote.id);
   // As leituras usam o token do usuário e a unidade autorizada. Nenhuma chave de serviço.
   const [eventRows,historyRows,values]=await Promise.all([
    pages<RecoveryEvent>(offset=>client.from("quote_contact_events").select("id,quote_id,operator_id,created_at,action,status").eq("unit_id",unit.id).in("quote_id",ids).eq("action","status_updated").eq("status","recovered").order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+499).abortSignal(signal)),
    pages<QuoteContact>(offset=>client.rpc("quote_activity_history",{p_unit_id:unit.id,p_quote_ids:ids}).order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+499).abortSignal(signal)),
    client.rpc("quote_recovery_operator_amounts",{p_unit_id:unit.id,p_quote_ids:ids}).abortSignal(signal)
   ]);
   if(values.error||!Array.isArray(values.data))throw Error("Recovered amounts unavailable");
   const seen=new Set<string>();
   for(const row of values.data as RecoveryAmountRow[]){
    const key=row.operator_id??"unknown",amount=Number(row.amount);
    if(seen.has(key)||!Number.isSafeInteger(row.recovered_count)||row.recovered_count<1||!Number.isFinite(amount)||amount<0)throw Error("Invalid recovery amount");
    seen.add(key);const previous=amounts.get(key)||{count:0,cents:0};previous.count+=row.recovered_count;previous.cents+=Math.round(amount*100);amounts.set(key,previous);
   }
   events.push(...eventRows);history.push(...historyRows);
  }
  const attributed=attributeQuoteRecoveries(recovered,events,history);
  if(amounts.size!==attributed.length)throw Error("Recovery attribution changed");
  return attributed.map(group=>{const value=amounts.get(group.operatorId??"unknown");if(!value||value.count!==group.count)throw Error("Recovery attribution changed");return {...group,amount:value.cents/100}});
 });
 const byOperator=new Map<string,OperatorRecovery>();
 for(const group of grouped.flat()){const key=group.operatorId??"unknown",previous=byOperator.get(key);if(previous){previous.count+=group.count;previous.amount=(Math.round(previous.amount*100)+Math.round(group.amount*100))/100}else byOperator.set(key,{...group})}
 const operators=[...byOperator.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"pt-BR")||(a.operatorId||"").localeCompare(b.operatorId||""));
 const recoveredAmount=operators.reduce((sum,row)=>sum+Math.round(row.amount*100),0)/100;
 if(financial&&Math.round(summary.recoveredAmount!*100)!==Math.round(recoveredAmount*100))throw Error("Recovery amounts changed");
 return {recovered:recoveredAmount,total:summary.openCount,contacted:summary.contactedCount,recoveredCount:summary.recoveredCount,operators,daily:quoteDailySummary(quotes).map(row=>({day:row.day,total:row.openCount,contacted:row.contactedCount,recoveredCount:row.recoveredCount,...(financial?{potential:row.openAmount!,recovered:row.recoveredAmount!}:{})})),...(financial?{potential:summary.openAmount!,remaining:Math.max(0,Math.round(summary.openAmount!*100)-Math.round(summary.recoveredAmount!*100))/100}:{})};
}
