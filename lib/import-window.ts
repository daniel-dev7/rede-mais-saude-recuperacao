/** Usa os dias no fuso das clínicas e exclui o dia de hoje. */
export function missedImportWindow(now=new Date()){
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
 const get=(type:string)=>Number(parts.find(p=>p.type===type)!.value);
 const today=new Date(Date.UTC(get("year"),get("month")-1,get("day")));
 const day=(offset:number)=>new Date(today.getTime()+offset*86400000).toISOString().slice(0,10);
 return {startDate:day(-10),endDate:day(-1)};
}

export function isWithinMissedImportWindow(date:string,now=new Date()){
 const {startDate,endDate}=missedImportWindow(now);
 return date>=startDate&&date<=endDate;
}

/** Período padrão (sem datas escolhidas): Faltosos carrega os 10 dias anteriores; as demais abas, apenas ontem. */
export function defaultAppointmentRange(tab:string,now=new Date()){
 const {startDate,endDate}=missedImportWindow(now);
 return tab==="Faltosos"?{from:startDate,to:endDate}:{from:endDate,to:endDate};
}
