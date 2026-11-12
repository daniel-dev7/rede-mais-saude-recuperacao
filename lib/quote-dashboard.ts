import type {Quote,QuoteContact} from "./quotes";
import {chartDays} from "./recovery-analytics";

export type OperatorRecovery={operatorId:string|null;name:string;count:number;amount:number};
export type QuoteDashboardData={total:number;contacted:number;recoveredCount:number;operators:OperatorRecovery[];daily:{day:string;total:number;contacted:number;recoveredCount:number;potential?:number;recovered?:number}[];potential?:number;recovered:number;remaining?:number};
export type QuoteDashboardResponse={scope:"quotes";financial:boolean;start:string;end:string;quotes:{status:"ready";data:QuoteDashboardData}|{status:"error";error:string}};
export type RecoveryEvent={id:string;quote_id:string;operator_id:string|null;created_at:string;action:string;status:string};

// Atribuição por ID, nunca pelo nome: homônimos permanecem separados.
export function attributeQuoteRecoveries(quotes:Quote[],events:RecoveryEvent[],history:QuoteContact[]):Omit<OperatorRecovery,"amount">[]{
 const names=new Map(history.map(event=>[event.id,event.operator_name]));
 const latest=new Map<string,RecoveryEvent>();
 for(const event of events){
  if(event.action!=="status_updated"||event.status!=="recovered"||!Number.isFinite(Date.parse(event.created_at)))continue;
  const previous=latest.get(event.quote_id);
  if(!previous||Date.parse(event.created_at)>Date.parse(previous.created_at)||Date.parse(event.created_at)===Date.parse(previous.created_at)&&event.id>previous.id)latest.set(event.quote_id,event);
 }
 const groups=new Map<string,Omit<OperatorRecovery,"amount">>();
 for(const quote of quotes){
  if(quote.contactStatus!=="recovered")continue;
  const event=latest.get(quote.id),operatorId=event?.operator_id??null,key=operatorId??"unknown";
  const entry=groups.get(key)||{operatorId,name:operatorId?(names.get(event!.id)?.trim()||"Usuário não disponível"):"Responsável não identificado",count:0};
  entry.count++;groups.set(key,entry);
 }
 return [...groups.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"pt-BR")||(a.operatorId||"").localeCompare(b.operatorId||""));
}
export function validQuoteDashboard(body:QuoteDashboardResponse,start:string,end:string):boolean{
 if(!body||body.scope!=="quotes"||typeof body.financial!=="boolean"||body.start!==start||body.end!==end||!chartDays(start,end)||!body.quotes)return false;
 if(body.quotes.status==="error")return typeof body.quotes.error==="string";
 if(body.quotes.status!=="ready")return false;
 const data=body.quotes.data,numeric=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)&&v>=0,integer=(v:unknown)=>numeric(v)&&Number.isSafeInteger(v);
 if(!data||![data.total,data.contacted,data.recoveredCount].every(integer)||data.recoveredCount>data.contacted||data.contacted>data.total||!Array.isArray(data.operators)||!Array.isArray(data.daily))return false;
 if(!data.operators.every(row=>row&&(row.operatorId===null||typeof row.operatorId==="string")&&typeof row.name==="string"&&integer(row.count)&&numeric(row.amount))||new Set(data.operators.map(row=>row.operatorId)).size!==data.operators.length||data.operators.reduce((sum,row)=>sum+row.count,0)!==data.recoveredCount)return false;
 if(!data.daily.every(row=>row&&typeof row.day==="string"&&row.day>=start&&row.day<=end&&[row.total,row.contacted,row.recoveredCount].every(integer)&&row.recoveredCount<=row.contacted&&row.contacted<=row.total&&(!body.financial||[row.potential,row.recovered].every(numeric)))||new Set(data.daily.map(row=>row.day)).size!==data.daily.length)return false;
 if(!["total","contacted","recoveredCount"].every(key=>data.daily.reduce((sum,row)=>sum+row[key as "total"|"contacted"|"recoveredCount"],0)===data[key as "total"|"contacted"|"recoveredCount"]))return false;
 if(!numeric(data.recovered)||data.operators.reduce((sum,row)=>sum+Math.round(row.amount*100),0)!==Math.round(data.recovered*100))return false;
 if(!body.financial)return true;
 if(![data.potential,data.recovered,data.remaining].every(numeric)||Math.round(data.recovered!*100)>Math.round(data.potential!*100)||Math.round(data.remaining!*100)!==Math.round(data.potential!*100)-Math.round(data.recovered!*100))return false;
 return ["potential","recovered"].every(key=>data.daily.reduce((sum,row)=>sum+Math.round(row[key as "potential"|"recovered"]!*100),0)===Math.round(data[key as "potential"|"recovered"]!*100));
}
