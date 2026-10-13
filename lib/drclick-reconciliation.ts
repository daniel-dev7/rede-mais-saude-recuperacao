import type {DrClickAppointment} from "./drclick";

export type MissedCandidate={id:string;unit_id:string;drclick_patient_id:string|null;specialty:string;appointment_at:string;status:string};
const normalize=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase().replace(/\s+/g," ");

/** Only reciprocal one-to-one matches across the complete window are safe. */
export function attendanceMatches(misses:MissedCandidate[],records:DrClickAppointment[],unitId:string,usedIds:ReadonlySet<string>=new Set()){
 const unique=new Map<string,DrClickAppointment>();
 const conflicting=new Set<string>();
 for(const record of records){
  const previous=unique.get(record.idagendamento);
  if(previous&&["patient_id","scheduled_date","category_name","item_name"].some(key=>previous[key as keyof DrClickAppointment]!==record[key as keyof DrClickAppointment]))conflicting.add(record.idagendamento);
  unique.set(record.idagendamento,record);
 }
 const attended=[...unique.values()].filter(r=>!conflicting.has(r.idagendamento)&&r.status==="atendido"&&r.patient_id&&Number.isFinite(Date.parse(r.scheduled_date)));
 const candidates=new Map<string,DrClickAppointment[]>();
 const reverse=new Map<string,Set<string>>();
 for(const miss of misses){
  if(miss.unit_id!==unitId||!miss.drclick_patient_id)continue;
  const matches=attended.filter(r=>r.patient_id===miss.drclick_patient_id&&Date.parse(r.scheduled_date)>Date.parse(miss.appointment_at)&&[r.item_name,r.category_name].some(v=>typeof v==="string"&&Boolean(v.trim())&&normalize(v)===normalize(miss.specialty)));
  candidates.set(miss.id,matches);
  for(const match of matches){const ids=reverse.get(match.idagendamento)||new Set<string>();ids.add(miss.id);reverse.set(match.idagendamento,ids)}
 }
 return misses.flatMap(miss=>{
  const matches=candidates.get(miss.id)||[];
  if(miss.status==="attended"||matches.length!==1)return [];
  const attended=matches[0];
  if(usedIds.has(attended.idagendamento)||reverse.get(attended.idagendamento)?.size!==1)return [];
  return [{miss,attended}];
 });
}

/** Keyset pagination remains stable when statuses change during reconciliation. */
export async function readAllById<T extends {id:string}>(read:(after:string|undefined,limit:number)=>Promise<T[]>,pageSize=500){
 const rows:T[]=[];let after:string|undefined;
 for(;;){
  const page=await read(after,pageSize);
  if(!page.length)break;
  const next=page[page.length-1].id;
  if(after!==undefined&&next<=after)throw new Error("Paginação sem progresso");
  rows.push(...page);after=next;
  // A server-side cap can be lower than pageSize; keep going until empty.
 }
 return rows;
}

export async function mapConcurrent<T,R>(items:readonly T[],limit:number,run:(item:T)=>Promise<R>):Promise<R[]>{
 const output:R[]=new Array(items.length);let cursor=0;
 await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(cursor<items.length){const index=cursor++;output[index]=await run(items[index])}}));
 return output;
}
