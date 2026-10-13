export const isUuid=(value:unknown):value is string=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function isCalendarDate(value:unknown):value is string{
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const parsed=new Date(value+"T12:00:00Z");
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
export const isAppointmentDate=(value:unknown):value is string=>typeof value==="string"&&isCalendarDate(value.slice(0,10))&&Number.isFinite(Date.parse(value));
export function attendanceDates(date:string){
 if(!isCalendarDate(date))throw new Error("Data inválida");
 return Array.from({length:10},(_,i)=>{const day=new Date(date+"T12:00:00Z");day.setUTCDate(day.getUTCDate()-i);return day.toISOString().slice(0,10)});
}
