import "server-only";
import {setTimeout as delay} from "node:timers/promises";
import {isCalendarDate,isUuid} from "./drclick-validation";
import {parseAppointmentResult} from "./drclick-records";
import {isWithinMissedImportWindow} from "./import-window";

/** API de faltosos do DrClick, conforme o guia de integração v1.0. */
export type DrClickAppointment={
  idagendamento:string;
  status:string;
  scheduled_date:string;
  patient_id?:string;
  patient_name?:string;
  patient_phone?:string|null;
  professional_name?:string;
  category_name?:string;
  item_name?:string;
  clinica?:{idclinica?:string;nome?:string};
  amount?:number|string;
  amount_paid?:number|string;
  paid_date?:string|null;
  quitado?:string|null;
};
export type DrClickResult={records:DrClickAppointment[];rawShape:string};

/** IDs das clínicas encontrados no agendamento do DrClick; falta confirmar se a API de faltosos aceita todos. */
export const DRCLICK_CLINICS={
  "Almirante Barroso":"12706efb-9be9-47d6-a997-7a910c57ef4a",
  "Augusto Montenegro":"d24730aa-27e0-4666-9b1a-3cc220e2311b",
  "Cidade Nova 6":"3fe2145e-ec64-442b-a967-864afb4d4393",
  "Guamá":"f09c72bf-27ab-40b2-a15e-ec1ffed9e579",
  "Jurunas":"960d2a28-b716-481c-951f-8b9a5bf1feec",
  "Padre Eutíquio":"bf7f6157-8775-4766-be38-8aa34ec07070"
} as const;
export const DRCLICK_CLINIC_IDS=Object.values(DRCLICK_CLINICS) as string[];


export function yesterdayBelem(now=new Date()){
  const date=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
  const previous=new Date(date+"T12:00:00Z");previous.setUTCDate(previous.getUTCDate()-1);
  return previous.toISOString().slice(0,10);
}


export function drClickConfiguration(){
 const base=process.env.DRCLICK_API_BASE_URL;
 const path=process.env.DRCLICK_APPOINTMENTS_PATH||"/api/reports/appointmentbystatus";
 let validBase=false;
 try{const url=new URL(base||"");validBase=url.protocol==="https:"&&!url.username&&!url.password&&!url.search&&!url.hash}catch{}
 const validPath=["/api/bots/appointmentbystatus","/api/reports/appointmentbystatus"].includes(path);
 return {base,path,configured:validBase&&validPath&&Boolean(process.env.DRCLICK_API_TOKEN||process.env.DRCLICK_API_KEY)};
}
async function fetchAppointments(date:string,clinicId:string|undefined,status:string,endDate:string,signal?:AbortSignal):Promise<DrClickResult>{
 if(!isCalendarDate(date))throw new Error("Data inválida");
 if(!isCalendarDate(endDate)||endDate<date)throw new Error("Período inválido");
 const now=new Date();
 if(status==="faltou"&&(!isWithinMissedImportWindow(date,now)||!isWithinMissedImportWindow(endDate,now)))throw new Error("A busca de faltosos permite somente os 10 dias anteriores a hoje.");
 if(!isUuid(clinicId))throw new Error("Identificador de clínica DrClick inválido");
 const config=drClickConfiguration();
 if(!config.configured)throw new Error("Configuração DrClick incompleta ou inválida");
 const url=new URL(config.path,config.base);
 for(const [key,value] of Object.entries({idclinica:clinicId,status,start_date:date,end_date:endDate}))url.searchParams.set(key,value);
 const headers:HeadersInit={Accept:"application/json"};
 if(process.env.DRCLICK_API_TOKEN)headers.Authorization="Bearer "+process.env.DRCLICK_API_TOKEN;
 if(process.env.DRCLICK_API_KEY)headers["x-api-key"]=process.env.DRCLICK_API_KEY;
 let res:Response|undefined;
 for(let attempt=0;attempt<2;attempt++){
  signal?.throwIfAborted();
  const timeout=AbortSignal.timeout(20000);
  try{res=await fetch(url,{headers,cache:"no-store",signal:signal?AbortSignal.any([timeout,signal]):timeout})}
  catch{if(attempt===1||signal?.aborted)throw new Error("Falha ou tempo limite excedido na consulta DrClick");await delay(500,undefined,{signal});continue}
  if(res.ok)break;
  if(attempt===1||![429,502,503,504].includes(res.status))throw new Error("DrClick retornou HTTP "+res.status);
  const retryAfter=Number(res.headers.get("retry-after"));
  await delay(Number.isFinite(retryAfter)&&retryAfter>0?Math.min(2000,retryAfter*1000):500,undefined,{signal});
 }
 if(!res?.ok)throw new Error("Falha ou tempo limite excedido na consulta DrClick");
 let payload:unknown;
 try{payload=await res.json()}catch{throw new Error("Resposta DrClick não é JSON válido")}
 return parseAppointmentResult(payload,status,clinicId);
}
export function fetchMissedAppointments(date:string,clinicId?:string,endDate=date,signal?:AbortSignal){return fetchAppointments(date,clinicId||process.env.DRCLICK_CLINIC_ID,"faltou",endDate,signal)}
export function fetchAttendedAppointments(date:string,clinicId:string,endDate=date,signal?:AbortSignal){return fetchAppointments(date,clinicId,"atendido",endDate,signal)}
/** status=cancelado confirmado pelo usuário no endpoint reports em 16/10/2026. */
export function cancelledAppointmentStatus(){
 const status=process.env.DRCLICK_CANCELLED_STATUS?.trim()??"cancelado";
 return status&&/^[a-z_]{1,40}$/.test(status)&&!["faltou","atendido"].includes(status)?status:null;
}
export function fetchCancelledAppointments(date:string,clinicId:string,endDate:string,signal?:AbortSignal){
 const status=cancelledAppointmentStatus();
 if(!status)throw new Error("Status de cancelamento DrClick não configurado.");
 return fetchAppointments(date,clinicId,status,endDate,signal);
}
export {isAllowedMissedService} from "./drclick-records";
