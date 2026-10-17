import type {DrClickAppointment} from "./drclick";

export const validUuid=(value:unknown):value is string=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const normalizeSpecialty=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase().replace(/\s+/g," ");
export const validDate=(value:unknown):value is string=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;

export function isAllowedMissedService(record:Pick<DrClickAppointment,"category_name"|"item_name">){
 const description=normalizeSpecialty([record.category_name,record.item_name].filter(v=>typeof v==="string").join(" "));
 return ["ultrassom","ultra som","ultrassonografia","consulta","tomografia"].some(term=>description.includes(term));
}

export function missedAppointmentRow(record:DrClickAppointment,unitId:string){
 if(typeof record.idagendamento!=="string"||!record.idagendamento.trim()||record.status!=="faltou"||typeof record.patient_name!=="string"||!record.patient_name.trim()||typeof record.patient_phone!=="string"||typeof record.scheduled_date!=="string"||!validDate(record.scheduled_date.slice(0,10))||!Number.isFinite(Date.parse(record.scheduled_date)))return null;
 const phone=record.patient_phone.replace(/\D/g,"");
 const amount=Number(record.amount);
 if(![10,11,12,13].includes(phone.length)||/^0+$/.test(phone)||!Number.isFinite(amount)||amount<=0||!isAllowedMissedService(record))return null;
 const specialty=[record.category_name,record.item_name].find(v=>typeof v==="string"&&v.trim())?.trim();
 if(!specialty)return null;
 const paid=Number(record.amount_paid);
 return {external_id:record.idagendamento,drclick_patient_id:validUuid(record.patient_id)?record.patient_id.toLowerCase():null,unit_id:unitId,patient_name:record.patient_name.trim(),patient_phone:phone,specialty,category_name:typeof record.category_name==="string"?record.category_name.trim()||null:null,item_name:typeof record.item_name==="string"?record.item_name.trim()||null:null,appointment_at:record.scheduled_date,consultation_price:amount,paid_amount:Number.isFinite(paid)?Math.max(0,paid):0,status:"pending"};
}

export type MissedAppointment={id:string;unit_id:string;drclick_patient_id:string|null;specialty:string;appointment_at:string;status:string};

const clinicDayFormatter=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"});
export function attendanceOnOrAfterMiss(attendedAt:string,missedAt:string){
 const attended=Date.parse(attendedAt),missed=Date.parse(missedAt);
 if(!Number.isFinite(attended)||!Number.isFinite(missed))return false;
 const day=(value:number)=>{const parts=clinicDayFormatter.formatToParts(new Date(value));return ["year","month","day"].map(type=>parts.find(p=>p.type===type)!.value).join("-")};
 return day(attended)>=day(missed);
}

// Só confirma correspondências únicas; o registro no banco impede reutilizar um atendimento.
export function attendanceMatches(misses:MissedAppointment[],records:DrClickAppointment[],unitId:string,usedIds:ReadonlySet<string>=new Set()){
 const unique=new Map<string,DrClickAppointment>(),conflicts=new Set<string>();
 for(const record of records){
  const previous=unique.get(record.idagendamento);
  if(previous&&["patient_id","scheduled_date","category_name","item_name"].some(key=>previous[key as keyof DrClickAppointment]!==record[key as keyof DrClickAppointment]))conflicts.add(record.idagendamento);
  unique.set(record.idagendamento,record);
 }
 const attended=[...unique.values()].filter(r=>!conflicts.has(r.idagendamento));
 const pairs:{miss:MissedAppointment;attendance:DrClickAppointment}[]=[];
 const reverse=new Map<string,Set<string>>();
 for(const miss of misses){
  if(miss.unit_id!==unitId||!validUuid(miss.drclick_patient_id))continue;
  const candidates=attended.filter(r=>r.status==="atendido"&&validUuid(r.patient_id)&&r.patient_id.toLowerCase()===miss.drclick_patient_id!.toLowerCase()&&attendanceOnOrAfterMiss(r.scheduled_date,miss.appointment_at)&&[r.item_name,r.category_name].some(v=>v&&normalizeSpecialty(v)===normalizeSpecialty(miss.specialty)));
  for(const candidate of candidates){const ids=reverse.get(candidate.idagendamento)||new Set<string>();ids.add(miss.id);reverse.set(candidate.idagendamento,ids)}
  if(candidates.length===1)pairs.push({miss,attendance:candidates[0]});
 }
 return pairs.filter(pair=>pair.miss.status!=="attended"&&!usedIds.has(pair.attendance.idagendamento)&&reverse.get(pair.attendance.idagendamento)?.size===1);
}
