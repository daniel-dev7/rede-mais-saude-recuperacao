import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {DRCLICK_CLINICS,fetchMissedAppointments,fetchAttendedAppointments} from "../../../../lib/drclick";
import {attendanceMatches,missedAppointmentRow,type MissedAppointment} from "../../../../lib/recovery";
import {saveMissedAppointments} from "../../../../lib/import-appointments";
import {missedImportWindow} from "../../../../lib/import-window";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;

// Vercel Cron uses UTC. 04:00 UTC = 01:00 in America/Belem (UTC-3).
export async function GET(request:Request){
 const expected=process.env.CRON_SECRET;
 const authorization=request.headers.get("authorization");
 if(!expected||authorization!==`Bearer ${expected}`)
  return NextResponse.json({error:"Não autorizado"},{status:401});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return NextResponse.json({error:"Supabase não configurado"},{status:503});
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:units,error:unitError}=await admin.from("clinic_units").select("id,name");
 if(unitError||!units)return NextResponse.json({error:"Falha ao carregar unidades"},{status:502});
 const unitIds=new Map(units.map(u=>[u.name,u.id]));
 const {startDate,endDate}=missedImportWindow();
 const date=endDate;
 const results=await Promise.all(Object.entries(DRCLICK_CLINICS).map(async([name,clinicId])=>{
  const unitId=unitIds.get(name);
  if(!unitId)return {unit:name,error:"Unidade não mapeada"};
  try{
   const {records}=await fetchMissedAppointments(startDate,clinicId,endDate);
   const unique=new Map<string,(typeof records)[number]>();
   for(const r of records)if(r.idagendamento&&!unique.has(r.idagendamento))unique.set(r.idagendamento,r);
   const eligible=[...unique.values()].map(r=>missedAppointmentRow(r,unitId)).filter(r=>r!==null);
   const {inserted,patientIdsUpdated}=await saveMissedAppointments(admin,eligible);
   const {error:auditError}=await admin.from("audit_events").insert({action:`drclick_cron_import:${startDate}:${endDate}:${name}:inserted=${inserted}`});
   if(auditError)return {unit:name,inserted,patientIdsUpdated,error:"Registros salvos, mas houve falha ao registrar auditoria."};
   return {unit:name,received:records.length,unique:unique.size,eligible:eligible.length,skipped:unique.size-eligible.length,inserted,patientIdsUpdated};
  }catch(e){return {unit:name,error:e instanceof Error?e.message:"Erro desconhecido"}}
 }));
 // Recheck the same ten-day attendance window, including missed cron executions.
 // A patient match alone is insufficient: require a later appointment for the same procedure.
 const attendance=await Promise.all(Object.entries(DRCLICK_CLINICS).map(async([name,clinicId])=>{
  const unitId=unitIds.get(name);
  if(!unitId)return {unit:name,error:"Unidade não mapeada"};
  try{
   const {records}=await fetchAttendedAppointments(startDate,clinicId,endDate);
   const patientIds=[...new Set(records.map(r=>r.patient_id).filter((id):id is string=>Boolean(id)))];
   if(!patientIds.length)return {unit:name,attended:records.length,confirmed:0};
   let confirmed=0;
   for(let i=0;i<patientIds.length;i+=100){
    const misses:MissedAppointment[]=[];
    for(let offset=0;;offset+=500){
     const {data,error}=await admin.from("missed_appointments").select("id,unit_id,drclick_patient_id,specialty,appointment_at,status").eq("unit_id",unitId).in("drclick_patient_id",patientIds.slice(i,i+100)).order("id").range(offset,offset+499);
     if(error)throw new Error("Falha ao consultar faltosos para conciliação");
     misses.push(...(data||[]));
     if(!data||data.length<500)break;
    }
    for(const {miss,attendance:match} of attendanceMatches(misses,records,unitId)){
     const {data:updated,error:updateError}=await admin.rpc("confirm_drclick_attendance",{p_missed_id:miss.id,p_unit_id:unitId,p_expected_status:miss.status,p_attended_external_id:match.idagendamento,p_patient_id:match.patient_id,p_attended_at:match.scheduled_date,p_expected_specialty:miss.specialty});
     if(updateError)throw new Error("Falha ao confirmar recuperação");
     if(updated===true)confirmed++;
    }
   }
   return {unit:name,attended:records.length,confirmed};
  }catch(e){return {unit:name,error:e instanceof Error?e.message:"Falha na validação de atendimentos"}}
 }));
 const errors=attendance.filter(r=>"error" in r);
 const confirmedTotal=attendance.reduce((sum,r)=>sum+("confirmed" in r?(r.confirmed||0):0),0);
 const {error:reconcileAuditError}=await admin.from("audit_events").insert({action:`drclick_attendance_check:${startDate}:${endDate}:confirmed=${confirmedTotal}:errors=${errors.length}`});
 const failed=results.some(r=>"error" in r)||errors.length>0||Boolean(reconcileAuditError);
 return NextResponse.json({date,startDate,endDate,results,attendance,automaticSyncEnabled:true,success:!failed},{status:failed?502:200,headers:{"Cache-Control":"no-store"}});
}
