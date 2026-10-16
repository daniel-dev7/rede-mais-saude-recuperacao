import {syncCancelledAppointments} from "../../../../lib/cancelled-sync";
import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {prepareMissedAppointments} from "../../../../lib/drclick-records";
import {attendanceMatches,readAllById,type MissedCandidate} from "../../../../lib/drclick-reconciliation";
import {attendanceDates} from "../../../../lib/drclick-validation";
import {missedImportWindow} from "../../../../lib/import-window";
import {saveMissedAppointments} from "../../../../lib/import-appointments";
import {DRCLICK_CLINICS,fetchMissedAppointments,fetchAttendedAppointments} from "../../../../lib/drclick";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});

// Executa diariamente às 04h UTC (01h em Belém), com margem para informar falhas parciais.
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
 const cancellationsPromise=syncCancelledAppointments(admin,units,signal);
 const unitIds=new Map(units.map(u=>[u.name,u.id]));
 const {startDate,endDate}=missedImportWindow();
 const date=endDate;
 const results=await Promise.all(Object.entries(DRCLICK_CLINICS).map(async([name,clinicId])=>{
  let inserted=0;
  try{
   signal.throwIfAborted();
   const unitId=unitIds.get(name);if(!unitId)throw new Error("Unidade não mapeada");
   const {records}=await fetchMissedAppointments(startDate,clinicId,endDate,signal);
   const {unique,eligible,rows}=prepareMissedAppointments(records,unitId,clinicId);
   const saved=await saveMissedAppointments(admin,rows);inserted=saved.inserted;
   const {error}=await admin.from("audit_events").insert({action:`drclick_cron_import:${date}:${name}:inserted=${inserted}`});
   if(error)throw new Error("Falha ao registrar auditoria");
   return {unit:name,received:records.length,unique:unique.size,eligible:eligible.length,skipped:unique.size-eligible.length,inserted,patientIdsUpdated:saved.patientIdsUpdated};
  }catch{return {unit:name,partial:true,error:signal.aborted?"Prazo de execução excedido; alguns lotes podem ter sido salvos":"Falha na importação da unidade; alguns lotes podem ter sido salvos"}}
 }));
 const dates=attendanceDates(date);
 const attendance=await Promise.all(Object.entries(DRCLICK_CLINICS).map(async([name,clinicId])=>{
  let confirmed=0;
  try{
   signal.throwIfAborted();
   const unitId=unitIds.get(name);if(!unitId)throw new Error("Unidade não mapeada");
   // Só concilia o período completo: datas ausentes podem esconder correspondências ambíguas.
   const {records}=await fetchAttendedAppointments(startDate,clinicId,endDate,signal);
   const patientIds=[...new Set(records.map(r=>r.patient_id!))];
   const misses:MissedCandidate[]=[];
   for(let i=0;i<patientIds.length;i+=100){
    const batch=patientIds.slice(i,i+100);
    misses.push(...await readAllById<MissedCandidate>(async(after,limit)=>{
     signal.throwIfAborted();
     // Inclui quem já compareceu para detectar tentativas de reutilizar um atendimento anterior.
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
   for(const {miss,attendance:attended} of matches){
    signal.throwIfAborted();
    // A RPC restrita à chave de serviço bloqueia a linha, evita duplicidade e grava a auditoria na mesma transação.
    const {data,error}=await admin.rpc("confirm_drclick_attendance",{p_missed_id:miss.id,p_unit_id:unitId,p_expected_status:miss.status,p_attended_external_id:attended.idagendamento,p_patient_id:attended.patient_id,p_attended_at:attended.scheduled_date,p_expected_specialty:miss.specialty});
    if(error)throw new Error("Falha ao confirmar recuperação");if(data===true)confirmed++;
   }
   return {unit:name,attended:records.length,candidates:matches.length,confirmed,dates};
  }catch{return {unit:name,confirmed,error:signal.aborted?"Prazo de execução excedido":"Falha na conciliação da unidade"}}
 }));
 const errors=attendance.filter(r=>"error" in r);
 const confirmedTotal=attendance.reduce((sum,r)=>sum+r.confirmed,0);
 const {error:auditError}=await admin.from("audit_events").insert({action:`drclick_attendance_check:${date}:confirmed=${confirmedTotal}:errors=${errors.length}`});
 const cancellations=await cancellationsPromise;
 const failed=!cancellations.success||Boolean(auditError)||results.some(r=>"error" in r)||errors.length>0;
 return json({date,startDate,endDate,results,attendance,cancellations,automaticSyncEnabled:true,success:!failed,...(auditError?{auditError:"Falha ao registrar resumo da conciliação"}:{})},failed?502:200);
}
