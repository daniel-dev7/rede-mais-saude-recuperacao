import type {AppointmentContact} from "./appointment-history";

export const recoveryOrigins={active:"Recuperação ativa",passive:"Recuperação passiva",unknown:"Origem não identificada"};
export type RecoveryOrigin=keyof typeof recoveryOrigins;

// Regra de negócio: recuperação sem reagendamento comprovado no painel é passiva (outros canais).
// O histórico não identifica qual canal externo realizou o reagendamento.
export function recoveryOrigin(status:string,events:AppointmentContact[]):RecoveryOrigin|null{
 if(status!=="attended")return null;
 const ordered=events.filter(event=>Number.isFinite(Date.parse(event.created_at))).sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at));
 const reset=ordered.filter(event=>event.marker==="platform_status:pending").at(-1);
 const cycle=reset?ordered.filter(event=>Date.parse(event.created_at)>Date.parse(reset.created_at)):ordered;
 const confirmation=cycle.find(event=>event.marker==="system_attendance"||event.marker==="platform_status:attended");
 if(confirmation&&cycle.some(event=>event.outcome==="rescheduled"&&Date.parse(event.created_at)===Date.parse(confirmation.created_at)))return "passive";
 const rescheduled=cycle.some(event=>event.outcome==="rescheduled"&&(!confirmation||Date.parse(event.created_at)<Date.parse(confirmation.created_at)));
 if(rescheduled)return "active";
 return "passive";
}

// O acompanhamento inclui quem ainda aguarda comparecimento; os indicadores
// financeiros continuam exigindo status attended em recoveryOrigin.
export function teamRescheduled(status:string,events:AppointmentContact[]):boolean{
 return (status==="rescheduled"||status==="attended")&&recoveryOrigin("attended",events)==="active";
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
