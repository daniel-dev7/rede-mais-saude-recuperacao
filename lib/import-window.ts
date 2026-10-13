/** Calendar days in the clinics' timezone; today is excluded. */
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
