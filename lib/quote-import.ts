import {setTimeout as delay} from "node:timers/promises";
import {parseQuotePage,type Quote} from "./quotes";
import {collectQuotePages} from "./quote-summary";
import {validDate} from "./recovery";

export function quoteImportPeriod(start:string,end:string,now=new Date()){
 const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
 const last=["year","month","day"].map(type=>today.find(p=>p.type===type)!.value).join("-");
 return validDate(start)&&validDate(end)&&end>=start&&end<=last;
}

export async function loadQuoteImport(clinicId:string,start:string,end:string,signal:AbortSignal){
 const base=process.env.DRCLICK_API_BASE_URL;
 let url:URL;try{url=new URL("/api/customerquotes",base);if(url.protocol!=="https:"||url.username||url.password)throw Error()}catch{throw Error("Configuração DrClick inválida.")}
 const headers:Record<string,string>={Accept:"application/json"};
 if(process.env.DRCLICK_API_TOKEN)headers.Authorization=`Bearer ${process.env.DRCLICK_API_TOKEN}`;
 if(process.env.DRCLICK_API_KEY)headers["x-api-key"]=process.env.DRCLICK_API_KEY;
 if(!headers.Authorization&&!headers["x-api-key"])throw Error("Credencial DrClick não configurada.");
 return collectQuotePages(async page=>{
  const target=new URL(url);
  for(const [key,value] of Object.entries({status:"aberto",start_date:start,end_date:end,changelogs:"true",idclinica:clinicId,page:String(page),limit:"6"}))target.searchParams.set(key,value);
  let response:Response|undefined;
  for(let attempt=0;attempt<3;attempt++){
   signal.throwIfAborted();
   try{response=await fetch(target,{headers,cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])})}
   catch{
    if(signal.aborted){
     if(signal.reason instanceof Error&&signal.reason.name==="TimeoutError")throw signal.reason;
     throw Error("Tempo limite ou falha de conexão com o DrClick.");
    }
    if(attempt===2)throw Error("Tempo limite ou falha de conexão com o DrClick.");
    await delay(1500*(attempt+1),undefined,{signal});continue;
   }
   if(response.ok)break;
   if([401,403].includes(response.status))throw Error("DrClick recusou a credencial ou a permissão de orçamentos.");
   if(attempt===2||![408,425,429,500,502,503,504].includes(response.status))throw Error(`DrClick respondeu HTTP ${response.status} ao consultar orçamentos.`);
   await delay(1500*(attempt+1),undefined,{signal});
  }
  if(!response?.ok)throw Error("Falha na consulta de orçamentos.");
  let payload:unknown;try{payload=await response.json()}catch{throw Error("DrClick retornou uma resposta inválida.")}
  const parsed=parseQuotePage(payload,clinicId,page,true);
  for(const quote of parsed.quotes){
   // Datas sem deslocamento na API pertencem ao calendário das clínicas.
   if(/^\d{4}-\d{2}-\d{2}$/.test(quote.createdAt))quote.createdAt+="T00:00:00-03:00";
   else if(!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(quote.createdAt))quote.createdAt+="-03:00";
   if(!Number.isFinite(Date.parse(quote.createdAt)))throw Error("DrClick retornou datas de orçamento inválidas.");
  }
  if(parsed.quotes.some(q=>{const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(q.createdAt));const day=["year","month","day"].map(type=>parts.find(p=>p.type===type)!.value).join("-");return day<start||day>end}))throw Error("DrClick retornou orçamentos fora do período solicitado.");
  return parsed;
 },3);
}

export function importedQuoteRows(quotes:Quote[],unitId:string){
 return quotes.map(q=>({quote_id:q.id,unit_id:unitId,code:q.code,patient_id:q.patientId,patient_name:q.patientName,phone:q.phone,created_at:q.createdAt,item_count:q.itemCount,amount:q.amount}));
}
