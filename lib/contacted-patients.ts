export const contactSources={missed:"Faltoso",cancelled:"Cancelado",quote:"Orçamento"};
export type ContactSource=keyof typeof contactSources;
export type ContactedPatient={id:string;unitName:string;patientName:string;lastContactAt:string;operatorName:string|null;contactCount:number;sources:ContactSource[];history:{source:ContactSource;at:string;operatorName:string|null;outcome:string}[]};
export type ContactedResult={contacts:ContactedPatient[];total:number;page:number;pageSize:20};
export function validContactedResult(value:unknown):value is ContactedResult{
 if(!value||typeof value!=="object")return false;
 const v=value as ContactedResult;
 return Number.isSafeInteger(v.total)&&v.total>=0&&Number.isSafeInteger(v.page)&&v.page>0&&v.pageSize===20&&Array.isArray(v.contacts)&&v.contacts.length<=20&&v.contacts.every(row=>
  row&&typeof row.id==="string"&&typeof row.patientName==="string"&&typeof row.unitName==="string"&&typeof row.lastContactAt==="string"&&Number.isFinite(Date.parse(row.lastContactAt))&&(row.operatorName===null||typeof row.operatorName==="string")&&Number.isSafeInteger(row.contactCount)&&row.contactCount>0&&Array.isArray(row.sources)&&row.sources.length>0&&row.sources.every(source=>Object.hasOwn(contactSources,source))&&Array.isArray(row.history)&&row.history.length>0&&row.history.length<=10&&row.history.every(event=>event&&Object.hasOwn(contactSources,event.source)&&typeof event.at==="string"&&Number.isFinite(Date.parse(event.at))&&(event.operatorName===null||typeof event.operatorName==="string")&&typeof event.outcome==="string"));
}
export function contactOutcome(outcome:string){return ({contacted:"Contato registrado",no_response:"Tentativa sem resposta",rescheduled:"Reagendamento registrado",recovered:"Recuperação registrada",partially_recovered:"Parcialmente pago",partial_closed:"Parcialmente pago · encerrado",not_recovered:"Não recuperado",opted_out:"Recusa de contato"} as Record<string,string>)[outcome]||"Abordagem registrada"}
