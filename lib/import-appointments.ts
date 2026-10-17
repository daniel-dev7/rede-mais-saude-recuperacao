import "server-only";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {missedAppointmentRow} from "./recovery";

type Row=NonNullable<ReturnType<typeof missedAppointmentRow>>;
export class ImportPersistenceError extends Error{
 constructor(message:string,public inserted:number,public patientIdsUpdated:number,public databaseCode:string|null){super(message);this.name="ImportPersistenceError"}
}
const safeCode=(value:unknown)=>typeof value==="string"&&/^[A-Z0-9]{5}$/.test(value)?value:null;
export async function saveMissedAppointments(admin:SupabaseClient,rows:Row[]){
 let inserted=0,patientIdsUpdated=0;
 for(let i=0;i<rows.length;i+=100){
  const {data,error}=await admin.from("missed_appointments").upsert(rows.slice(i,i+100),{onConflict:"external_id",ignoreDuplicates:true}).select("id");
  if(error)throw new ImportPersistenceError("Falha ao salvar registros; alguns lotes anteriores podem ter sido salvos.",inserted,patientIdsUpdated,safeCode(error.code));
  inserted+=(data||[]).length;
  const {error:detailsError}=await admin.rpc("save_missed_service_details",{p_rows:rows.slice(i,i+100).map(row=>({external_id:row.external_id,unit_id:row.unit_id,category_name:row.category_name,item_name:row.item_name}))});
  if(detailsError)throw new ImportPersistenceError("Registros salvos; falha ao atualizar categorias e exames.",inserted,patientIdsUpdated,safeCode(detailsError.code));
 }
 const withIds=rows.filter(row=>row.drclick_patient_id);
 for(let i=0;i<withIds.length;i+=4){
  const counts=await Promise.all(withIds.slice(i,i+4).map(async row=>{
   const {data,error}=await admin.from("missed_appointments").update({drclick_patient_id:row.drclick_patient_id}).eq("external_id",row.external_id).eq("unit_id",row.unit_id).is("drclick_patient_id",null).select("id");
   return {count:(data||[]).length,error};
  }));
  patientIdsUpdated+=counts.reduce((sum,result)=>sum+result.count,0);
  const failed=counts.find(result=>result.error);
  if(failed)throw new ImportPersistenceError("Registros salvos, mas houve falha ao atualizar identificadores de pacientes.",inserted,patientIdsUpdated,safeCode(failed.error?.code));
 }
 return {inserted,patientIdsUpdated};
}
