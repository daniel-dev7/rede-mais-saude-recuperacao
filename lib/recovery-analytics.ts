import type {AppointmentContact} from "./appointment-history";
import type {recoveryOriginSummary} from "./recovery-origin";

export type OriginSummary=ReturnType<typeof recoveryOriginSummary>;
export type QuoteDaily={day:string;openCount:number;contactedCount:number;recoveredCount:number;openAmount:number;contactedAmount:number;recoveredAmount:number;remainingAmount?:number};
export type AnalyticsAppointment={id:string;status:string;appointment_at:string;consultation_price:number};
export const recoveryMetrics=[
 {key:"totalRecovered",label:"Recuperação total estimada",unit:"money"},
 {key:"recoveredAmount",label:"Recuperação de agendamentos",unit:"money"},
 {key:"activeAmount",label:"Recuperação ativa",unit:"money"},
 {key:"passiveAmount",label:"Recuperação passiva",unit:"money"},
 {key:"unknownAmount",label:"Recuperação sem origem identificada",unit:"money"},
 {key:"remainingAmount",label:"Valor a recuperar em agendamentos",unit:"money"},
 {key:"potentialAmount",label:"Potencial de agendamentos",unit:"money"},
 {key:"quoteRecovered",label:"Recuperação de orçamentos",unit:"money"},
 {key:"quotePotential",label:"Potencial de orçamentos",unit:"money"},
 {key:"quoteRemaining",label:"Valor a recuperar em orçamentos",unit:"money"},
 {key:"appointmentCount",label:"Total de faltosos",unit:"count"},
 {key:"recoveredCount",label:"Agendamentos recuperados",unit:"count"},
 {key:"activeCount",label:"Agendamentos com recuperação ativa",unit:"count"},
 {key:"passiveCount",label:"Agendamentos com recuperação passiva",unit:"count"},
 {key:"unknownCount",label:"Agendamentos sem origem identificada",unit:"count"},
 {key:"rescheduled",label:"Reagendados",unit:"count"},
 {key:"attended",label:"Comparecimentos",unit:"count"},
 {key:"pending",label:"Pendentes",unit:"count"},
 {key:"noResponse",label:"Sem resposta",unit:"count"},
 {key:"quoteCount",label:"Orçamentos em aberto",unit:"count"},
 {key:"quoteContacted",label:"Orçamentos com contato",unit:"count"},
 {key:"quoteRecoveredCount",label:"Orçamentos recuperados manualmente",unit:"count"},
 {key:"rate",label:"Taxa de recuperação de agendamentos",unit:"percent"},
] as const;
export type MetricKey=typeof recoveryMetrics[number]["key"];
export type DailyPoint={day:string}&Record<MetricKey,number>;
export const moneyValue=(n:number)=>n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
export const dayLabel=(day:string)=>day.split("-").reverse().join("/");
const clinicDayFormatter=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"});
export function clinicDay(value:string){return clinicDayFormatter.format(new Date(value))}
export function chartDays(start:string,end:string):string[]|null{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end)return null;
 const first=Date.parse(start+"T00:00:00Z"),last=Date.parse(end+"T00:00:00Z");
 if(!Number.isFinite(first)||!Number.isFinite(last)||new Date(first).toISOString().slice(0,10)!==start||new Date(last).toISOString().slice(0,10)!==end)return null;
 const length=(last-first)/86400000+1;
 if(length>366)return null;
 return Array.from({length},(_,i)=>new Date(first+i*86400000).toISOString().slice(0,10));
}
export function recoveryComposition(potential:number,recovered:number,summary:OriginSummary){
 return [
  {key:"active",label:"Recuperação ativa",amount:summary.active.amount},
  {key:"passive",label:"Recuperação passiva",amount:summary.passive.amount},
  {key:"remaining",label:"Valor a recuperar",amount:Math.max(0,Math.round(potential*100)-Math.round(recovered*100))/100},
 ];
}
// O classificador é recebido para manter a mesma regra de origem usada nas telas.
export function dailyRecovery(days:string[],rows:AnalyticsAppointment[],history:Record<string,AppointmentContact[]>,classify:(status:string,events:AppointmentContact[])=>"active"|"passive"|"unknown"|null,quotes:QuoteDaily[]):DailyPoint[]{
 const points=days.map(day=>({day,...Object.fromEntries(recoveryMetrics.map(metric=>[metric.key,0])) as Record<MetricKey,number>}));
 const byDay=new Map(points.map(point=>[point.day,point]));
 for(const row of rows){
  const point=byDay.get(clinicDay(row.appointment_at));if(!point)continue;
  const price=Math.round(Number(row.consultation_price||0)*100);
  point.appointmentCount++;point.potentialAmount+=price;
  if(row.status==="rescheduled")point.rescheduled++;
  if(row.status==="attended")point.attended++;
  if(row.status==="pending")point.pending++;
  if(row.status==="no_response")point.noResponse++;
  const origin=classify(row.status,history[row.id]||[]);
  if(origin){point.recoveredCount++;point.recoveredAmount+=price;point[`${origin}Count`]++;point[`${origin}Amount`]+=price}
 }
 for(const quote of quotes){const point=byDay.get(quote.day);if(!point)continue;point.quoteCount+=quote.openCount;point.quoteContacted+=quote.contactedCount;point.quoteRecoveredCount+=quote.recoveredCount;point.quotePotential+=Math.round(quote.openAmount*100);point.quoteRecovered+=Math.round(quote.recoveredAmount*100);point.quoteRemaining+=Math.round((quote.remainingAmount??Math.max(0,quote.openAmount-quote.recoveredAmount))*100)}
 for(const point of points){
  point.remainingAmount=Math.max(0,point.potentialAmount-point.recoveredAmount);
  point.totalRecovered=point.recoveredAmount+point.quoteRecovered;
  point.rate=point.appointmentCount?point.recoveredCount/point.appointmentCount*100:0;
  for(const metric of recoveryMetrics)if(metric.unit==="money")point[metric.key]/=100;
 }
 return points;
}
export function dailyChange(current:number,previous:number,percentMetric=false){
 const difference=Math.round((current-previous)*100)/100;
 if(percentMetric)return {direction:Math.sign(difference),label:`${difference>0?"+":""}${difference.toLocaleString("pt-BR",{maximumFractionDigits:2})} p.p.`};
 if(previous===0)return {direction:Math.sign(difference),label:current===0?"Sem variação":"Sem base percentual (dia anterior zerado)"};
 const percentage=difference/previous*100;
 return {direction:Math.sign(difference),label:`${percentage>0?"+":""}${percentage.toLocaleString("pt-BR",{maximumFractionDigits:1})}%`};
}
