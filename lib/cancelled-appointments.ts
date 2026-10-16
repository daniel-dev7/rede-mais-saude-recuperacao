import {isCalendarDate} from "./drclick-validation";
import {isAllowedMissedService} from "./recovery";
import type {DrClickAppointment} from "./drclick";

export type CancelledAppointment={id:string;unitName:string;patientName:string;specialty:string;appointmentAt:string;phone:string|null;contactBlocked:boolean};
function amount(value:unknown){
 if(typeof value!=="number"&&(typeof value!=="string"||!/^\d+(?:\.\d+)?$/.test(value.trim())))return null;
 const parsed=Number(value);
 return Number.isFinite(parsed)&&parsed>=0?parsed:null;
}
/** Sem valor/pagamento conhecido não se presume elegibilidade para abordagem. */
export function isEligibleCancelledAppointment(record:DrClickAppointment){
 const price=amount(record.amount),paid=amount(record.amount_paid);
 return isAllowedMissedService(record)&&price!==null&&price>0&&paid===0;
}
export const cancelledPageSize=20;
export function cancelledPeriod(start:string,end:string){
 return isCalendarDate(start)&&isCalendarDate(end)&&end>=start&&
  (Date.parse(end+"T12:00:00Z")-Date.parse(start+"T12:00:00Z"))/86400000<15;
}
export function initialCancelledPeriod(now=new Date()){
 const end=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const start=new Date(end+"T12:00:00Z");start.setUTCDate(start.getUTCDate()-14);
 return {start:start.toISOString().slice(0,10),end};
}
