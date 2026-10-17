import type {SupabaseClient} from "@supabase/supabase-js";
import {DRCLICK_CLINICS,fetchCancelledAppointments,type DrClickAppointment} from "./drclick";
import {initialCancelledPeriod,isEligibleCancelledAppointment} from "./cancelled-appointments";
import {isUuid} from "./drclick-validation";
import {whatsappPhone} from "./whatsapp";
import {mapConcurrent} from "./quote-summary";

export function cancelledImportRows(records:DrClickAppointment[],start:string,end:string){
 if(records.length>10000)throw Error("Limite de registros excedido");
 const seen=[...new Set(records.map(row=>row.idagendamento))];
 const excluded=new Set(records.filter(row=>!isEligibleCancelledAppointment(row)).map(row=>row.idagendamento));
 const rows=new Map<string,{external_id:string;patient_id:string|null;patient_name:string;phone:string|null;specialty:string;category_name:string|null;appointment_at:string;amount:number}>();
 for(const record of records){
  if(excluded.has(record.idagendamento))continue;
  let at=record.scheduled_date;
  if(/^\d{4}-\d{2}-\d{2}$/.test(at))at+="T00:00:00-03:00";
  else if(!/(Z|[+-]\d{2}:?\d{2})$/i.test(at))at+="-03:00";
  const time=new Date(at);
  if(!Number.isFinite(time.getTime())||!record.patient_name?.trim())throw Error("Registro elegível inválido");
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"}).format(time);
  if(day<start||day>end)throw Error("Registro fora do período D-1");
  rows.set(record.idagendamento,{external_id:record.idagendamento,patient_id:isUuid(record.patient_id)?record.patient_id.toLowerCase():null,
   patient_name:record.patient_name.trim(),phone:whatsappPhone(record.patient_phone),specialty:(record.item_name||record.category_name||"Não informado").trim(),category_name:typeof record.category_name==="string"?record.category_name.trim()||null:null,appointment_at:time.toISOString(),amount:Number(record.amount)});
 }
 return {seen,rows:[...rows.values()]};
}
export async function syncCancelledAppointments(admin:SupabaseClient,units:{id:string;name:string}[],signal:AbortSignal,now=new Date()){
 const {start,end}=initialCancelledPeriod(now),startedAt=now.toISOString();
 const results=await mapConcurrent(Object.entries(DRCLICK_CLINICS),2,async([name,clinicId])=>{
  try{
   signal.throwIfAborted();
   const unitId=units.find(unit=>unit.name===name)?.id;if(!unitId)throw Error("Unidade não mapeada");
   const {records}=await fetchCancelledAppointments(start,clinicId,end,signal);
   const prepared=cancelledImportRows(records,start,end);
   signal.throwIfAborted();
   const {data,error}=await admin.rpc("save_imported_cancelled",{p_unit_id:unitId,p_start:start,p_end:end,p_started_at:startedAt,p_seen_ids:prepared.seen,p_rows:prepared.rows,p_received:records.length});
   if(error||!data||typeof data.processed!=="number"||typeof data.removed!=="number")throw Error("Falha ao persistir cancelados");
   return {unit:name,received:records.length,eligible:prepared.rows.length,processed:data.processed,removed:data.removed};
  }catch{return {unit:name,error:signal.aborted?"Prazo da sincronização excedido":"Falha na sincronização de cancelados; os dados salvos anteriormente foram preservados"}}
 });
 return {startDate:start,endDate:end,results,success:results.every(result=>!("error" in result))};
}
