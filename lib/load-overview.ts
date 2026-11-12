import {loadSettlementTotals} from "./quote-settlement";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {AppointmentContact} from "./appointment-history";
import type {Quote} from "./quotes";
import {quoteSummary,quoteDailySummary,mapConcurrent} from "./quote-summary";
import {aggregateAppointments,type OverviewRow,type QuoteOverview} from "./overview-analytics";
import {displayAppointmentStatus} from "./appointment-status";
type Unit={id:string;name:string};
const endOf=(end:string)=>new Date(Date.parse(end+"T00:00:00-03:00")+86400000).toISOString();
export async function loadOverviewAppointments(client:SupabaseClient,units:Unit[],start:string,end:string,financial:boolean,kind:"missed"|"cancelled",signal:AbortSignal){
 const results=await mapConcurrent(units,2,async unit=>{
  const rows:OverviewRow[]=[];const table=kind==="missed"?"missed_appointments":"imported_cancelled_appointments";
  for(let offset=0;;){
   signal.throwIfAborted();
   const columns=kind==="missed"?"id,external_id,specialty,category_name,item_name,appointment_at,status":"external_id,specialty,category_name,appointment_at";
   const {data,error}=await client.from(table).select(columns).eq("unit_id",unit.id).gte("appointment_at",start+"T00:00:00-03:00").lt("appointment_at",endOf(end)).order("appointment_at").order(kind==="missed"?"id":"external_id").range(offset,offset+499).abortSignal(signal);
   if(error)throw Error("Source unavailable");if(!data?.length)break;
   for(const record of data as unknown as {id?:string;external_id:string;specialty:string;category_name:string|null;item_name?:string|null;appointment_at:string;status?:string}[])rows.push({id:record.id||record.external_id,externalId:record.external_id,unitId:unit.id,unitName:unit.name,specialty:record.specialty,categoryName:record.category_name,itemName:kind==="cancelled"?record.specialty:record.item_name||null,at:record.appointment_at,status:displayAppointmentStatus(record.status||"pending")});
   offset+=data.length;
  }
  if(financial){for(let offset=0;offset<rows.length;offset+=100){
   const batch=rows.slice(offset,offset+100);
   if(kind==="missed"){
    const {data,error}=await client.rpc("appointment_financials",{p_ids:batch.map(row=>row.id)}).abortSignal(signal);if(error||!data||data.length!==batch.length)throw Error("Amounts unavailable");const prices=new Map<string,number>(data.map((row:{id:string;consultation_price:number})=>[row.id,Number(row.consultation_price)]));for(const row of batch){const amount=prices.get(row.id);if(amount===undefined||!Number.isFinite(amount)||amount<0)throw Error("Invalid appointment amount");row.amount=amount}
   }else{
    const {data,error}=await client.from("cancelled_appointment_amounts").select("external_id,amount").eq("unit_id",unit.id).in("external_id",batch.map(row=>row.externalId)).abortSignal(signal);if(error)throw Error("Amounts unavailable");const prices=new Map((data||[]).map(row=>[row.external_id,Number(row.amount)]));for(const row of batch)row.amount=prices.get(row.externalId)??null;
   }
  }}
  return rows;
 });
 const rows=results.flat(),history:Record<string,AppointmentContact[]>={};
 if(kind==="missed"){
  const recovered=rows.filter(row=>row.status==="attended");
  for(let i=0;i<recovered.length;i+=100){for(let offset=0;;){
   const {data,error}=await client.rpc("appointment_contact_history",{p_appointment_ids:recovered.slice(i,i+100).map(row=>row.id)}).order("created_at").order("id").range(offset,offset+499).abortSignal(signal);if(error)throw Error("History unavailable");if(!data?.length)break;for(const event of data as AppointmentContact[])(history[event.appointment_id]??=[]).push(event);offset+=data.length;
  }}
 }
 const aggregate=aggregateAppointments(rows,start,end,financial,kind,history);
 if(kind==="cancelled"){
  const {data,error}=await client.from("cancelled_import_runs").select("unit_id,end_date,last_synced_at").in("unit_id",units.map(unit=>unit.id)).abortSignal(signal);if(error)throw Error("Sync unavailable");const runs=data||[],complete=runs.length===units.length;
  return {...aggregate,sync:{completedUnits:runs.length,totalUnits:units.length,through:complete?runs.map(row=>row.end_date).sort()[0]:null,updatedAt:complete?runs.map(row=>row.last_synced_at).sort()[0]:null}};
 }
 return {...aggregate,sync:{completedUnits:0,totalUnits:0,through:null,updatedAt:null}};
}
export async function loadOverviewQuoteRows(client:SupabaseClient,units:Unit[],start:string,end:string,financial:boolean,signal:AbortSignal):Promise<Quote[]>{
 const all=await mapConcurrent(units,2,async unit=>{
  const quotes:Quote[]=[];
  for(let offset=0;;){
   const {data,error}=await client.from("imported_quotes").select("quote_id,created_at").eq("unit_id",unit.id).gte("created_at",start+"T00:00:00-03:00").lt("created_at",endOf(end)).order("created_at").order("quote_id").range(offset,offset+499).abortSignal(signal);if(error)throw Error("Quotes unavailable");if(!data?.length)break;
   for(const row of data)quotes.push({id:row.quote_id,createdAt:row.created_at,code:"",patientId:null,patientName:"",phone:null,itemCount:null,contactStatus:"pending",contactBlocked:false,unitId:unit.id,unitName:unit.name});offset+=data.length;
  }
  for(let offset=0;offset<quotes.length;offset+=100){const batch=quotes.slice(offset,offset+100),ids=batch.map(quote=>quote.id);
   const {data,error}=await client.from("quote_recovery").select("quote_id,status").eq("unit_id",unit.id).in("quote_id",ids).abortSignal(signal);if(error)throw Error("Quote tracking unavailable");const statuses=new Map((data||[]).map(row=>[row.quote_id,row.status]));for(const quote of batch)quote.contactStatus=statuses.get(quote.id)||"pending";
   if(financial){const {data,error}=await client.from("imported_quote_amounts").select("quote_id,amount").eq("unit_id",unit.id).in("quote_id",ids).abortSignal(signal);if(error||data?.length!==batch.length)throw Error("Quote values unavailable");const amounts=new Map(data.map(row=>[row.quote_id,Number(row.amount)]));for(const quote of batch){const amount=amounts.get(quote.id);if(amount===undefined||!Number.isFinite(amount)||amount<300)throw Error("Invalid quote amount");quote.amount=amount}}
  }
  await loadSettlementTotals(client,quotes,unit.id,signal);
  return quotes;
 });
 return all.flat();
}
export async function loadOverviewQuotes(client:SupabaseClient,units:Unit[],start:string,end:string,financial:boolean,signal:AbortSignal):Promise<QuoteOverview>{
 const quotes=await loadOverviewQuoteRows(client,units,start,end,financial,signal),summary=quoteSummary(quotes,financial);
 return {total:summary.openCount,contacted:summary.contactedCount,recoveredCount:summary.recoveredCount,daily:quoteDailySummary(quotes).map(row=>({day:row.day,total:row.openCount,contacted:row.contactedCount,recoveredCount:row.recoveredCount,...(financial?{potential:row.openAmount!,recovered:row.recoveredAmount!}:{} )})),...(financial?{potential:summary.openAmount!,recovered:summary.recoveredAmount!,remaining:summary.remainingAmount!}:{} )};
}
