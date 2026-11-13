import {quoteBand} from "./quote-mac";
import type {SupabaseClient} from "@supabase/supabase-js";
import {loadOverviewQuoteRows} from "./load-overview";
import {quoteSummary,quoteDailySummary} from "./quote-summary";
import type {OperatorRecovery,QuoteDashboardData} from "./quote-dashboard";
export async function loadQuoteDashboard(client:SupabaseClient,units:{id:string;name:string}[],start:string,end:string,financial:boolean,signal:AbortSignal):Promise<QuoteDashboardData>{
 const quotes=await loadOverviewQuoteRows(client,units,start,end,financial,signal),summary=quoteSummary(quotes,financial);
 const groups=new Map<string,OperatorRecovery>();
 const categoryGroups=new Map<string,OperatorRecovery & {category:string}>();
 for(const quote of quotes){
  if(!(quote.receivedAmount!>0))continue;
  const operatorId=quote.recoveryOperatorId??null,key=operatorId??"unknown";
  const group=groups.get(key)||{operatorId,name:quote.recoveryOperatorName?.trim()||"Responsável não identificado",count:0,amount:0};
  if(financial){
   const category=quoteBand(quote.amount),categoryKey=JSON.stringify([operatorId,category]);
   const categoryGroup=categoryGroups.get(categoryKey)||{operatorId,name:group.name,category,count:0,amount:0};
   categoryGroup.count++;categoryGroup.amount=(Math.round(categoryGroup.amount*100)+Math.round(quote.receivedAmount!*100))/100;categoryGroups.set(categoryKey,categoryGroup);
  }
  group.count++;group.amount=(Math.round(group.amount*100)+Math.round(quote.receivedAmount!*100))/100;groups.set(key,group);
 }
 const operators=[...groups.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"pt-BR")||(a.operatorId||"").localeCompare(b.operatorId||""));
 const recovered=operators.reduce((sum,row)=>sum+Math.round(row.amount*100),0)/100;
 return {recovered,total:summary.openCount,contacted:summary.contactedCount,recoveredCount:summary.recoveredCount,partialCount:summary.partialCount,operators,
  daily:quoteDailySummary(quotes).map(row=>({day:row.day,total:row.openCount,contacted:row.contactedCount,recoveredCount:row.recoveredCount,partialCount:row.partialCount,...(financial?{potential:row.openAmount!,recovered:row.recoveredAmount!,remaining:row.remainingAmount!,closedAmount:row.closedAmount!,discountAmount:row.discountAmount!}:{})})),
  ...(financial?{operatorCategories:[...categoryGroups.values()],potential:summary.openAmount!,remaining:summary.remainingAmount!,closedAmount:summary.closedAmount!,discountAmount:summary.discountAmount!}:{})};
}
