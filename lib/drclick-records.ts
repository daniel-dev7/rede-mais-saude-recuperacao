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

/** Identifica listas pelo contrato dos registros, sem aceitar listas genéricas de pacientes. */
export function appointmentContainer(data:Record<string,unknown>):{records:unknown[];path:string}{
 if(Object.hasOwn(data,"analytic_results_appointments")){
  if(!Array.isArray(data.analytic_results_appointments))throw new Error("Campo analytic_results_appointments inválido");
  return {records:data.analytic_results_appointments,path:"data.analytic_results_appointments"};
 }
 const candidates:{records:unknown[];path:string}[]=[];
 const structure:string[]=[];
 let visited=0;
 function inspect(value:Record<string,unknown>,path:string,depth:number){
  if(depth>3||visited++>=100)return;
  for(const [key,child] of Object.entries(value)){
   // Nomes desconhecidos também são ocultados: uma chave pode conter um ID ou nome.
   const schemaKey=/^(analytic_results_[a-z_]+|appointments?|agendamentos|results?|items|rows|records|reports?|report_data|content|pagination|total|count|summary|table|metadata|filters|date|start_date|end_date|patients?|data)$/i.test(key)&&key.length<=64?key:"[campo]";
   const childPath=path+"."+schemaKey;
   if(structure.length<12)structure.push(childPath+"="+(Array.isArray(child)?"array":child===null?"null":typeof child));
   if(Array.isArray(child)){
    if(child.length&&child.every(record=>record&&typeof record==="object"&&!Array.isArray(record)&&Object.hasOwn(record,"idagendamento")))candidates.push({records:child,path:childPath});
   }else if(child&&typeof child==="object")inspect(child as Record<string,unknown>,childPath,depth+1);
  }
 }
 inspect(data,"data",0);
 if(candidates.length===1)return candidates[0];
 if(candidates.length>1)throw new Error("Resposta DrClick ambígua: mais de uma lista de agendamentos. Importação bloqueada.");
 throw new Error("Campo analytic_results_appointments ausente; nenhuma lista de agendamentos identificável. Estrutura: "+(structure.join(", ")||"data sem campos reconhecíveis"));
}

export function parseAppointmentResult(payload:unknown,status:"faltou"|"atendido",clinicId:string):{records:DrClickAppointment[];rawShape:string}{
 if(!payload||typeof payload!=="object"||Array.isArray(payload))throw new Error("Resposta DrClick inválida");
 const root=payload as Record<string,unknown>;
 if(root.success!==true)throw new Error("DrClick informou falha na consulta");
 if(!root.data||typeof root.data!=="object"||Array.isArray(root.data))throw new Error("Envelope data ausente");
 const {records,path}=appointmentContainer(root.data as Record<string,unknown>);
 for(const raw of records){
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new Error("Registro DrClick inválido");
  const r=raw as DrClickAppointment;
  if(typeof r.idagendamento!=="string"||!r.idagendamento.trim()||r.status!==status||!isAppointmentDate(r.scheduled_date)||![r.category_name,r.item_name,r.patient_name,r.patient_phone].every(v=>v==null||typeof v==="string"))throw new Error("Campos DrClick inválidos");
  if(r.clinica!=null&&(typeof r.clinica!=="object"||Array.isArray(r.clinica)||(r.clinica.idclinica!=null&&r.clinica.idclinica!==clinicId)))throw new Error("Unidade DrClick divergente");
  if(status==="atendido"&&(!isUuid(r.patient_id)||![r.category_name,r.item_name].some(v=>typeof v==="string"&&v.trim())))throw new Error("Atendimento sem identidade ou procedimento válido");
 }
 return {records:records as DrClickAppointment[],rawShape:path};
}

export function parseAppointments(payload:unknown,status:"faltou"|"atendido",clinicId:string):DrClickAppointment[]{return parseAppointmentResult(payload,status,clinicId).records}
