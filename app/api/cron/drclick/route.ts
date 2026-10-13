import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {prepareMissedAppointments} from "../../../../lib/drclick-records";
import {attendanceMatches,readAllById,mapConcurrent,type MissedCandidate} from "../../../../lib/drclick-reconciliation";
import {attendanceDates} from "../../../../lib/drclick-validation";
import {DRCLICK_CLINICS,fetchMissedAppointments,fetchAttendedAppointments,yesterdayBelem} from "../../../../lib/drclick";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});

// Daily at 04:00 UTC / 01:00 Belém. Leave time to return a partial-failure report.
export async function GET(request:Request){
 const expected=process.env.CRON_SECRET;
 if(!expected||request.headers.get("authorization")!==`Bearer ${expected}`)return json({error:"Não autorizado"},401);
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return json({error:"Supabase não configurado"},503);
 const signal=AbortSignal.timeout(280000);
 const boundedFetch:typeof fetch=(input,init)=>fetch(input,{...init,signal:AbortSignal.any([signal,AbortSignal.timeout(20000),...(init?.signal?[init.signal]:[])])});
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false},global:{fetch:boundedFetch}});
 const {data:units,error:unitError}=await admin.from("clinic_units").select("id,name");
 if(unitError||!units)return json({error:"Falha ao carregar unidades"},502);
 const unitIds=new Map(units.map(u=>[u.name,u.id]));
 const date=yesterdayBelem();
 const results=await Promise.all(Object.entries(DRCLICK_CLINICS).map(async([name,clinicId])=>{
  let inserted=0;
  try{
   signal.throwIfAborted();
   const unitId=unitIds.get(name);if(!unitId)throw new Error("Unidade não mapeada");
   const {records}=await fetchMissedAppointments(date,clinicId,signal);
   const {unique,eligible,rows}=prepareMissedAppointments(records,unitId,clinicId);
   for(let i=0;i<rows.length;i+=100){
    const {data,error}=await admin.from("missed_appointments").upsert(rows.slice(i,i+100),{onConflict:"external_id",ignoreDuplicates:true}).select("id");
    if(error)throw new Error("Falha ao persistir registros");inserted+=(data||[]).length;
   }
   const {error}=await admin.from("audit_events").insert({action:`drclick_cron_import:${date}:${name}:inserted=${inserted}`});
   if(error)throw new Error("Falha ao registrar auditoria");
   return {unit:name,received:records.length,unique:unique.size,eligible:eligible.length,skipped:unique.size-eligible.length,inserted};
  }catch{return {unit:name,inserted,error:signal.aborted?"Prazo de execução excedido":"Falha na importação da unidade"}}
 }));
 const dates=attendanceDates(date);
 const attendance=await Promise.all(Object.entries(DRCLICK_CLINICS).map(async([name,clinicId])=>{
  let confirmed=0;
  try{
   signal.throwIfAborted();
   const unitId=unitIds.get(name);if(!unitId)throw new Error("Unidade não mapeada");
   // Do not reconcile a partial window: missing dates could hide ambiguous matches.
   const days=await mapConcurrent(dates,2,async checkDate=>{
    try{const {records}=await fetchAttendedAppointments(checkDate,clinicId,signal);return {date:checkDate,records}}
    catch{return {date:checkDate,records:null}}
   });
   if(days.some(day=>day.records===null))return {unit:name,confirmed:0,error:"Janela de atendimentos incompleta",failedDates:days.filter(day=>day.records===null).map(day=>day.date)};
   const records=days.flatMap(day=>day.records||[]);
   const patientIds=[...new Set(records.map(r=>r.patient_id!))];
   const misses:MissedCandidate[]=[];
   for(let i=0;i<patientIds.length;i+=100){
    const batch=patientIds.slice(i,i+100);
    misses.push(...await readAllById<MissedCandidate>(async(after,limit)=>{
     signal.throwIfAborted();
     // Include attended rows: they also make reuse of a historical match ambiguous.
     let query=admin.from("missed_appointments").select("id,unit_id,drclick_patient_id,specialty,appointment_at,status").eq("unit_id",unitId).in("drclick_patient_id",batch).order("id").limit(limit);
     if(after)query=query.gt("id",after);
     const {data,error}=await query;if(error)throw new Error("Falha ao consultar faltosos");return data||[];
    }));
   }
   const usedIds=new Set<string>();
   const externalIds=[...new Set(records.map(r=>r.idagendamento))];
   for(let i=0;i<externalIds.length;i+=100){
    const used=await readAllById(async(after,limit)=>{
     let query=admin.from("drclick_attendance_confirmations").select("missed_appointment_id,attended_external_id").eq("unit_id",unitId).in("attended_external_id",externalIds.slice(i,i+100)).order("missed_appointment_id").limit(limit);
     if(after)query=query.gt("missed_appointment_id",after);
     const {data,error}=await query;if(error)throw new Error("Falha ao consultar confirmações");return (data||[]).map(r=>({...r,id:r.missed_appointment_id}));
    });
    for(const row of used)usedIds.add(row.attended_external_id);
   }
   const matches=attendanceMatches(misses,records,unitId,usedIds);
   for(const {miss,attended} of matches){
    signal.throwIfAborted();
    // Existing service-role-only RPC locks the row, deduplicates attendance and audits atomically.
    const {data,error}=await admin.rpc("confirm_drclick_attendance",{p_missed_id:miss.id,p_unit_id:unitId,p_expected_status:miss.status,p_attended_external_id:attended.idagendamento,p_patient_id:attended.patient_id,p_attended_at:attended.scheduled_date,p_expected_specialty:miss.specialty});
    if(error)throw new Error("Falha ao confirmar recuperação");if(data===true)confirmed++;
   }
   return {unit:name,attended:records.length,candidates:matches.length,confirmed,dates};
  }catch{return {unit:name,confirmed,error:signal.aborted?"Prazo de execução excedido":"Falha na conciliação da unidade"}}
 }));
 const errors=attendance.filter(r=>"error" in r);
 const confirmedTotal=attendance.reduce((sum,r)=>sum+r.confirmed,0);
 const {error:auditError}=await admin.from("audit_events").insert({action:`drclick_attendance_check:${date}:confirmed=${confirmedTotal}:errors=${errors.length}`});
 const failed=Boolean(auditError)||results.some(r=>"error" in r)||errors.length>0;
 return json({date,results,attendance,automaticSyncEnabled:true,success:!failed,...(auditError?{auditError:"Falha ao registrar resumo da conciliação"}:{})},failed?502:200);
}
