import type {AppointmentContact} from "./appointment-history";

export const recoveryOrigins={active:"Recuperação ativa",passive:"Recuperação passiva",unknown:"Origem não identificada"};
export type RecoveryOrigin=keyof typeof recoveryOrigins;

// O histórico comprova um registro na plataforma, não o canal externo específico.
export function recoveryOrigin(status:string,events:AppointmentContact[]):RecoveryOrigin|null{
 if(status!=="rescheduled"&&status!=="attended")return null;
 const ordered=events.filter(event=>Number.isFinite(Date.parse(event.created_at))).sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at));
 const reset=ordered.filter(event=>event.marker==="platform_status:pending").at(-1);
 const cycle=reset?ordered.filter(event=>Date.parse(event.created_at)>Date.parse(reset.created_at)):ordered;
 const confirmation=cycle.find(event=>event.marker==="system_attendance"||event.marker==="platform_status:attended");
 if(confirmation&&cycle.some(event=>event.outcome==="rescheduled"&&Date.parse(event.created_at)===Date.parse(confirmation.created_at)))return "unknown";
 const rescheduled=cycle.some(event=>event.outcome==="rescheduled"&&(!confirmation||Date.parse(event.created_at)<Date.parse(confirmation.created_at)));
 if(rescheduled)return "active";
 if(status==="attended"&&cycle.some(event=>event.marker==="system_attendance"))return "passive";
 return "unknown";
}

export function recoveryOriginSummary(rows:{id:string;status:string;consultation_price:number}[],history:Record<string,AppointmentContact[]>){
 const result={active:{count:0,amount:0},passive:{count:0,amount:0},unknown:{count:0,amount:0}};
 for(const row of rows){
  const origin=recoveryOrigin(row.status,history[row.id]||[]);
  if(!origin)continue;
  result[origin].count++;
  result[origin].amount+=Math.round(Number(row.consultation_price||0)*100);
 }
 for(const group of Object.values(result))group.amount/=100;
 return result;
}
