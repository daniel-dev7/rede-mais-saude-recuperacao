import {chartDays} from "./recovery-analytics";

export type OperatorRecovery={operatorId:string|null;name:string;count:number;amount:number};
type QuoteDashboardDay={day:string;total:number;contacted:number;recoveredCount:number;partialCount:number;potential?:number;recovered?:number;remaining?:number;closedAmount?:number;discountAmount?:number};
export type QuoteDashboardData=Omit<QuoteDashboardDay,"day"|"recovered">&{operators:OperatorRecovery[];operatorCategories?:(OperatorRecovery & {category:string})[];daily:QuoteDashboardDay[];recovered:number};
export type OperatorDailyReceipt={day:string;operatorId:string;name:string;amount:number};
export type OperatorReceiptSeries={status:"ready";rows:OperatorDailyReceipt[]}|{status:"error"};
export type QuoteDashboardResponse={scope:"quotes";financial:boolean;start:string;end:string;operatorReceipts?:OperatorReceiptSeries;quotes:{status:"ready";data:QuoteDashboardData}|{status:"error";error:string}};
export function validQuoteDashboard(body:QuoteDashboardResponse,start:string,end:string):boolean{
 if(!body||body.scope!=="quotes"||typeof body.financial!=="boolean"||body.start!==start||body.end!==end||!chartDays(start,end)||!body.quotes)return false;
 if(body.quotes.status==="error")return typeof body.quotes.error==="string";
 if(body.quotes.status!=="ready")return false;
 const data=body.quotes.data,numeric=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&v>=0,integer=(v:unknown)=>numeric(v)&&Number.isSafeInteger(v);
 if(!data||![data.total,data.contacted,data.recoveredCount,data.partialCount].every(integer)||data.recoveredCount+data.partialCount>data.contacted||data.contacted>data.total||!Array.isArray(data.operators)||!Array.isArray(data.daily))return false;
 if(!data.operators.every(row=>row&&(row.operatorId===null||typeof row.operatorId==="string")&&typeof row.name==="string"&&integer(row.count)&&numeric(row.amount))||new Set(data.operators.map(row=>row.operatorId)).size!==data.operators.length||data.operators.reduce((sum,row)=>sum+row.count,0)!==data.recoveredCount+data.partialCount)return false;
 if(!data.daily.every(row=>row&&typeof row.day==="string"&&row.day>=start&&row.day<=end&&[row.total,row.contacted,row.recoveredCount,row.partialCount].every(integer)&&row.recoveredCount+row.partialCount<=row.contacted&&row.contacted<=row.total&&(!body.financial||[row.potential,row.recovered,row.remaining,row.closedAmount,row.discountAmount].every(numeric)))||new Set(data.daily.map(row=>row.day)).size!==data.daily.length)return false;
 if(!["total","contacted","recoveredCount","partialCount"].every(key=>data.daily.reduce((sum,row)=>sum+row[key as "total"|"contacted"|"recoveredCount"|"partialCount"],0)===data[key as "total"|"contacted"|"recoveredCount"|"partialCount"]))return false;
 if(!numeric(data.recovered)||data.operators.reduce((sum,row)=>sum+Math.round(row.amount*100),0)!==Math.round(data.recovered*100))return false;
 if(data.operatorCategories!==undefined){
  if(!body.financial||!Array.isArray(data.operatorCategories))return false;
  const rows=data.operatorCategories;
  if(!rows.every(row=>row&&(row.operatorId===null||typeof row.operatorId==="string")&&typeof row.name==="string"&&["Bronze","Prata","Ouro","Diamante","Sem faixa definida"].includes(row.category)&&integer(row.count)&&numeric(row.amount)))return false;
  if(new Set(rows.map(row=>JSON.stringify([row.operatorId,row.category]))).size!==rows.length)return false;
  if(rows.some(row=>!data.operators.some(operator=>operator.operatorId===row.operatorId)))return false;
  if(!data.operators.every(operator=>{const matching=rows.filter(row=>row.operatorId===operator.operatorId);return matching.reduce((sum,row)=>sum+row.count,0)===operator.count&&matching.reduce((sum,row)=>sum+Math.round(row.amount*100),0)===Math.round(operator.amount*100)}))return false;
 }
 if(!body.financial)return true;
 if(![data.potential,data.recovered,data.remaining,data.closedAmount,data.discountAmount].every(numeric)||Math.round(data.recovered!*100)>Math.round(data.potential!*100)||Math.round(data.remaining!*100)!==Math.round(data.potential!*100)-Math.round(data.recovered!*100)-Math.round(data.closedAmount!*100))return false;
 return ["potential","recovered","remaining","closedAmount","discountAmount"].every(key=>data.daily.reduce((sum,row)=>sum+Math.round(row[key as "potential"|"recovered"|"remaining"|"closedAmount"|"discountAmount"]!*100),0)===Math.round(data[key as "potential"|"recovered"|"remaining"|"closedAmount"|"discountAmount"]!*100));
}
