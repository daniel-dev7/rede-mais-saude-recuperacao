import type {DrClickAppointment} from "./drclick";
import {isAppointmentDate,isUuid} from "./drclick-validation";
import {missedAppointmentRow} from "./recovery";

export {isAllowedMissedService} from "./recovery";

/** Mapeamento usado nas importações manuais, históricas e agendadas. Não grava dados. */
export function prepareMissedAppointments(records:DrClickAppointment[],unitId:string,clinicId?:string){
 const unique=new Map<string,DrClickAppointment>();
 for(const record of records)if(typeof record.idagendamento==="string"&&record.idagendamento.trim()&&!unique.has(record.idagendamento))unique.set(record.idagendamento,record);
 const eligible=[...unique.values()].filter(r=>(!clinicId||!r.clinica?.idclinica||r.clinica.idclinica===clinicId)&&[r.category_name,r.item_name].every(v=>v==null||typeof v==="string")&&missedAppointmentRow(r,unitId)!==null);
 const rows=eligible.map(r=>missedAppointmentRow(r,unitId)!);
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
