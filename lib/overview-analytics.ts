import {clinicDay,chartDays} from "./recovery-analytics";
import {normalizeSpecialty} from "./recovery";
import {recoveryOrigin} from "./recovery-origin";
import type {AppointmentContact} from "./appointment-history";
export type OverviewRow={id:string;externalId:string;unitId:string;unitName:string;specialty:string;categoryName:string|null;itemName:string|null;at:string;status:string;amount?:number|null};
export type Ranking={label:string;count:number};
export type OverviewSource=ReturnType<typeof aggregateAppointments>;
export type QuoteOverview={total:number;contacted:number;recoveredCount:number;daily:{day:string;total:number;contacted:number;recoveredCount:number;potential?:number;recovered?:number}[];potential?:number;recovered?:number;remaining?:number};
export type SourceResult<T>={status:"ready";data:T}|{status:"error";error:string};
export type OverviewResponse={financial:boolean;start:string;end:string;missed:SourceResult<OverviewSource>;cancelled:SourceResult<OverviewSource & {sync:{completedUnits:number;totalUnits:number;through:string|null;updatedAt:string|null}}> ;quotes:SourceResult<QuoteOverview>};
const normalize=(label:string)=>label.trim().replace(/\s+/g," ");
export function rankLabels(labels:string[]):Ranking[]{
 const groups=new Map<string,Ranking>();
 for(const text of labels){const label=normalize(text)||"Não informado",key=normalizeSpecialty(label),entry=groups.get(key);if(entry)entry.count++;else groups.set(key,{label,count:1})}
 return [...groups.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,"pt-BR"));
}
export function imagingSpecialty(row:OverviewRow):"ULTRASSONOGRAFIA"|"TOMOGRAFIA"|null{
 for(const label of [row.itemName,row.categoryName,row.specialty]){const value=normalizeSpecialty(label||"");if(/tomograf|\btc\b/.test(value))return "TOMOGRAFIA";if(/ultra\s*s?(?:som|son)|\busg\b/.test(value))return "ULTRASSONOGRAFIA"}
 return null;
}
export function examLabel(row:OverviewRow):string|null{
 // Alguns registros de exames do DrClick não possuem item_name, mas trazem
 // o exame específico em specialty. Não confundir a família com um exame.
 const generic=["ULTRASSONOGRAFIA","ULTRASSOM","USG","TOMOGRAFIA","TOMOGRAFIA COMPUTADORIZADA"];
 for(const label of [row.itemName,row.specialty]){
  const name=normalizeSpecialty(label||"");
  if(name&&!generic.includes(name)&&imagingSpecialty({...row,itemName:label,categoryName:null,specialty:""}))return label!.trim();
 }
 return null;
}
export function isExam(row:OverviewRow){return examLabel(row)!==null;}
export function aggregateAppointments(rows:OverviewRow[],start:string,end:string,financial:boolean,kind:"missed"|"cancelled",history:Record<string,AppointmentContact[]>={}){
 const days=chartDays(start,end);if(!days)throw Error("Invalid period");
 const daily=days.map(day=>({day,total:0,recovered:0,...(financial?{potential:0,recoveredAmount:0}:{} )}));const map=new Map(daily.map(day=>[day.day,day]));
 const origins={active:{count:0,...(financial?{amount:0}:{} )},passive:{count:0,...(financial?{amount:0}:{} )},unknown:{count:0,...(financial?{amount:0}:{} )}};
 const counts={pending:0,rescheduled:0,attended:0,no_response:0},heat=Array.from({length:7},()=>Array(24).fill(0) as number[]);
 let potential=0,recoveredAmount=0,knownAmounts=0,recovered=0,knownServices=0;
 const timeFormatter=new Intl.DateTimeFormat("en-US",{timeZone:"America/Belem",weekday:"short",hour:"2-digit",hourCycle:"h23"});
 for(const row of rows){
  const point=map.get(clinicDay(row.at));if(!point)throw Error("Record outside period");point.total++;
  const parts=timeFormatter.formatToParts(new Date(row.at)),weekday=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(parts.find(part=>part.type==="weekday")!.value),hour=Number(parts.find(part=>part.type==="hour")!.value);heat[weekday][hour]++;
  if(row.itemName&&row.categoryName)knownServices++;
  const amount=row.amount;if(financial&&amount!==null&&amount!==undefined){if(!Number.isFinite(amount)||amount<0)throw Error("Invalid amount");knownAmounts++;potential+=Math.round(amount*100);point.potential!+=Math.round(amount*100)}
  if(kind==="missed"){
   if(Object.hasOwn(counts,row.status))counts[row.status as keyof typeof counts]++;
   const origin=recoveryOrigin(row.status,history[row.id]||[]);if(origin){origins[origin].count++;recovered++;point.recovered++;if(financial&&amount!==null&&amount!==undefined){origins[origin].amount!+=Math.round(amount*100);recoveredAmount+=Math.round(amount*100);point.recoveredAmount!+=Math.round(amount*100)}}
  }
 }
 if(financial){for(const group of Object.values(origins))group.amount!/=100;for(const point of daily){point.potential!/=100;point.recoveredAmount!/=100}}
 return {total:rows.length,recovered,counts,origins,daily,heat,knownServices,
  units:rankLabels(rows.map(row=>row.unitName)),
  categories:rankLabels(rows.map(row=>imagingSpecialty(row)||row.categoryName||row.specialty)),
  exams:rankLabels(rows.map(examLabel).filter((label):label is string=>label!==null)),
  ...(financial?{potential:potential/100,recoveredAmount:recoveredAmount/100,remaining:Math.max(0,potential-recoveredAmount)/100,knownAmounts}:{} )};
}
