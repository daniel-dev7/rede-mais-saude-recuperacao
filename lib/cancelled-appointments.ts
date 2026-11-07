import {isCalendarDate} from "./drclick-validation";
import {isAllowedMissedService} from "./recovery";
import type {DrClickAppointment} from "./drclick";

export type CancelledAppointment={id:string;unitId:string;patientId:string|null;unitName:string;patientName:string;specialty:string;appointmentAt:string;phone:string|null;contactBlocked:boolean};
function amount(value:unknown){
 if(typeof value!=="number"&&(typeof value!=="string"||!/^\d+(?:\.\d+)?$/.test(value.trim())))return null;
 const parsed=Number(value);
 return Number.isFinite(parsed)&&parsed>=0?parsed:null;
}
/** No relatório DrClick, amount_paid pode repetir o preço sem recebimento real. */
export function isEligibleCancelledAppointment(record:DrClickAppointment){
 const price=amount(record.amount),paid=amount(record.amount_paid);
 if(!isAllowedMissedService(record)||price===null||price<=0)return false;
 // Qualquer data de pagamento, inclusive em item ainda aberto, impede abordagem.
 if(record.paid_date!==undefined&&record.paid_date!==null)return false;
 const settlement=typeof record.quitado==="string"?record.quitado.trim().toLocaleLowerCase("pt-BR"):null;
 if(record.quitado!==undefined&&settlement!=="aberto")return false;
 // Caso confirmado: aberto, sem data e amount_paid repetindo o preço do item.
 // Valores positivos diferentes do preço continuam excluídos (possível parcial).
 if(settlement==="aberto"&&record.paid_date===null&&paid===price)return true;
 // Compatibilidade com respostas antigas sem os dois indicadores confirmados.
 return paid===0;
}
export const cancelledPageSize=20;
export function cancelledPeriod(start:string,end:string){
 return isCalendarDate(start)&&isCalendarDate(end)&&end>=start&&
  (Date.parse(end+"T12:00:00Z")-Date.parse(start+"T12:00:00Z"))/86400000<15;
}
export function initialCancelledPeriod(now=new Date()){
 const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const end=new Date(today+"T12:00:00Z");end.setUTCDate(end.getUTCDate()-1);
 const start=new Date(end);start.setUTCDate(start.getUTCDate()-14);
 return {start:start.toISOString().slice(0,10),end:end.toISOString().slice(0,10)};
}
