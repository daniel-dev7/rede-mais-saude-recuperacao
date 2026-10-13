import type {DrClickAppointment} from "./drclick";
import {isAppointmentDate,isUuid} from "./drclick-validation";

export function isAllowedMissedService(record:Pick<DrClickAppointment,"category_name"|"item_name">){
 const description=[record.category_name,record.item_name].filter(v=>typeof v==="string").join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
 return ["ultrassom","ultra som","ultrassonografia","consulta","tomografia"].some(term=>description.includes(term));
}

/** Shared mapping for manual, historical and scheduled imports. No writes here. */
export function prepareMissedAppointments(records:DrClickAppointment[],unitId:string,clinicId?:string){
 const unique=new Map<string,DrClickAppointment>();
 for(const record of records)if(typeof record.idagendamento==="string"&&record.idagendamento.trim()&&!unique.has(record.idagendamento))unique.set(record.idagendamento,record);
 const eligible=[...unique.values()].filter(r=>{
  const phone=typeof r.patient_phone==="string"?r.patient_phone.replace(/\D/g,""):"";
  return (!clinicId||!r.clinica?.idclinica||r.clinica.idclinica===clinicId)&&r.status==="faltou"&&Number.isFinite(Number(r.amount))&&Number(r.amount)>0&&isAllowedMissedService(r)&&typeof r.patient_name==="string"&&Boolean(r.patient_name.trim())&&[10,11,12,13].includes(phone.length)&&!/^0+$/.test(phone)&&isAppointmentDate(r.scheduled_date)&&[r.category_name,r.item_name].every(v=>v==null||typeof v==="string");
 });
 const rows=eligible.map(r=>({external_id:r.idagendamento,drclick_patient_id:isUuid(r.patient_id)?r.patient_id:null,unit_id:unitId,patient_name:r.patient_name!.trim(),patient_phone:r.patient_phone!.replace(/\D/g,""),specialty:(r.category_name?.trim()||r.item_name?.trim()||"Não informada"),appointment_at:r.scheduled_date,consultation_price:Number(r.amount),paid_amount:Number.isFinite(Number(r.amount_paid))?Math.max(0,Number(r.amount_paid)):0,status:"pending"}));
 return {unique,eligible,rows};
}

export function parseAppointments(payload:unknown,status:"faltou"|"atendido",clinicId:string):DrClickAppointment[]{
 if(!payload||typeof payload!=="object"||Array.isArray(payload))throw new Error("Resposta DrClick inválida");
 const root=payload as Record<string,unknown>;
 if(root.success!==true)throw new Error("DrClick informou falha na consulta");
 if(!root.data||typeof root.data!=="object"||Array.isArray(root.data))throw new Error("Envelope data ausente");
 const records=(root.data as Record<string,unknown>).analytic_results_appointments;
 if(!Array.isArray(records))throw new Error("Campo analytic_results_appointments ausente");
 for(const raw of records){
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new Error("Registro DrClick inválido");
  const r=raw as DrClickAppointment;
  if(typeof r.idagendamento!=="string"||!r.idagendamento.trim()||r.status!==status||!isAppointmentDate(r.scheduled_date)||![r.category_name,r.item_name,r.patient_name,r.patient_phone].every(v=>v==null||typeof v==="string"))throw new Error("Campos DrClick inválidos");
  if(r.clinica!=null&&(typeof r.clinica!=="object"||Array.isArray(r.clinica)||(r.clinica.idclinica!=null&&r.clinica.idclinica!==clinicId)))throw new Error("Unidade DrClick divergente");
  if(status==="atendido"&&(!isUuid(r.patient_id)||![r.category_name,r.item_name].some(v=>typeof v==="string"&&v.trim())))throw new Error("Atendimento sem identidade ou procedimento válido");
 }
 return records as DrClickAppointment[];
}
