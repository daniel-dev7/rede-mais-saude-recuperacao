import {isCalendarDate} from "./drclick-validation";

export type CancelledAppointment={id:string;unitName:string;patientName:string;specialty:string;appointmentAt:string};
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
