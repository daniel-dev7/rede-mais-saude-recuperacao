import "server-only";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {missedAppointmentRow} from "./recovery";

type Row=NonNullable<ReturnType<typeof missedAppointmentRow>>;
export async function saveMissedAppointments(admin:SupabaseClient,rows:Row[]){
 let inserted=0,patientIdsUpdated=0;
 for(let i=0;i<rows.length;i+=100){
  const {data,error}=await admin.from("missed_appointments").upsert(rows.slice(i,i+100),{onConflict:"external_id",ignoreDuplicates:true}).select("id");
  if(error)throw new Error("Falha ao salvar registros; alguns lotes anteriores podem ter sido salvos.");
  inserted+=(data||[]).length;
 }
 const withIds=rows.filter(row=>row.drclick_patient_id);
 for(let i=0;i<withIds.length;i+=20){
  const counts=await Promise.all(withIds.slice(i,i+20).map(async row=>{
   const {data,error}=await admin.from("missed_appointments").update({drclick_patient_id:row.drclick_patient_id}).eq("external_id",row.external_id).eq("unit_id",row.unit_id).is("drclick_patient_id",null).select("id");
   if(error)throw new Error("Registros salvos, mas houve falha ao atualizar identificadores de pacientes.");
   return (data||[]).length;
  }));
  patientIdsUpdated+=counts.reduce((sum,count)=>sum+count,0);
 }
 return {inserted,patientIdsUpdated};
}
