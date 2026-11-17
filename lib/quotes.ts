export const quoteContactStatuses:Record<string,string>={pending:"Pendente",contacted:"Em Atendimento",no_response:"Sem Resposta",recovered:"Recuperados",not_recovered:"Não Recuperados",partially_recovered:"Parcialmente pago",partial_closed:"Parcialmente pago · encerrado"};
// O seletor oferece a negociação como ação; desconto não substitui o status financeiro.
export const quoteContactOptions:Record<string,string>={pending:"Pendente",contacted:"Em Atendimento",no_response:"Sem Resposta",not_recovered:"Não Recuperados",partially_recovered:"Parcialmente pago",with_discount:"Com Desconto"};

export const quoteStoredStatuses=["pending","contacted","no_response","recovered","not_recovered","partially_recovered","partial_closed"];
export type QuoteContact={id:string;quote_id:string;action:string;status:string;created_at:string;operator_name:string|null};
export type Quote={recoveryOutcome?:"discount"|"partial"|"paid"|null;id:string;code:string;patientId:string|null;patientName:string;phone:string|null;createdAt:string;updatedAt?:string;itemCount:number|null;amount?:number;receivedAmount?:number;negotiatedAmount?:number;remainingAmount?:number;discountAmount?:number;closedAmount?:number;recoveryOperatorId?:string|null;recoveryOperatorName?:string|null;contactStatus:string;contactBlocked:boolean;category?:string;sourceOpen?:boolean;contactOperatorName?:string|null;contactedAt?:string|null;unitName?:string;unitId?:string;contactHistory?:QuoteContact[]};
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==="object"&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
// Aceita números JSON e inteiros decimais em texto, sem coerção de null, boolean ou vazio.
const pageInteger=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?value:typeof value==="string"&&/^\d+$/.test(value)&&Number.isSafeInteger(Number(value))?Number(value):null;
function quoteResponseShape(payload:unknown){
 const root=object(payload)?payload:{},data=object(root.data)?root.data:{};
 const type=(value:unknown)=>value===null?"null":Array.isArray(value)?"array":typeof value;
 const fields:Record<string,unknown>={rootTotal:root.total,rootPage:root.page,dataTotal:data.total,dataPage:data.page,list:data.customer_quotes};
 // Somente caminhos fixos de metadados; nunca chaves desconhecidas ou valores de registros.
 for(const [name,container] of [["rootPagination",root.pagination],["dataPagination",data.pagination],["rootMeta",root.meta],["dataMeta",data.meta]] as const){
  fields[name]=container;
  if(object(container))for(const key of ["total","page","current_page","per_page","limit","last_page"])fields[name+"_"+key]=container[key];
 }
 return Object.entries(fields).map(([name,value])=>name+"="+type(value)).join(",");
}
export class QuoteResponseError extends Error{
 readonly shape:string;
 constructor(message:string,payload:unknown){super(message);this.shape=quoteResponseShape(payload)}
}
export function parseQuotePage(payload:unknown,clinicId:string,page:number,financial:boolean){
 if(!object(payload)||payload.success!==true||!object(payload.data))throw new QuoteResponseError("Resposta de orçamentos inválida.",payload);
 const {customer_quotes}=payload.data;
 if(!Array.isArray(customer_quotes))throw new QuoteResponseError("Lista de orçamentos ausente na resposta do DrClick.",payload);
 const total=pageInteger(payload.data.total??payload.total),rawPage=payload.data.page??payload.page;
 if(total===null)throw new QuoteResponseError("Total de orçamentos ausente ou inválido na resposta do DrClick.",payload);
 // Uma seleção comprovadamente vazia não possui páginas seguintes a perder.
 const receivedPage=rawPage===undefined&&total===0&&customer_quotes.length===0&&page===1?1:pageInteger(rawPage);
 if(receivedPage!==page)throw new QuoteResponseError("Página de orçamentos ausente ou diferente da solicitada ao DrClick.",payload);
 const quotes:Quote[]=[];const seen=new Set<string>();let excluded=0;
 for(const record of customer_quotes){
  if(!object(record)||record.status!=="aberto"||record.idclinica!==clinicId||!uuid(record.idorcamento)||typeof record.datacriacao!=="string"||!Number.isFinite(Date.parse(record.datacriacao))){excluded++;continue}
  if(seen.has(record.idorcamento))continue;seen.add(record.idorcamento);
  const patient=object(record.paciente)?record.paciente:{};
  const phone=[patient.telefonecelular,patient.telefoneresidencial,patient.telefonecomercial].filter(v=>typeof v==="string").map(v=>(v as string).replace(/\D/g,"")).find(v=>[10,11,12,13].includes(v.length)&&!/^0+$/.test(v))||null;
  const amount=typeof record.valorliquido==="number"||typeof record.valorliquido==="string"?Number(record.valorliquido):NaN;
  if(!Number.isFinite(amount)||amount<300){excluded++;continue}
  quotes.push({id:record.idorcamento,code:typeof record.codigo==="string"?record.codigo:"—",patientId:uuid(record.idpaciente)?record.idpaciente:null,patientName:typeof patient.nomepaciente==="string"&&patient.nomepaciente.trim()?patient.nomepaciente.trim():"Paciente não informado",phone,createdAt:record.datacriacao,updatedAt:typeof record.dataatualizacao==="string"&&Number.isFinite(Date.parse(record.dataatualizacao))?record.dataatualizacao:undefined,itemCount:Number.isSafeInteger(record.quantidadedeitems)?Number(record.quantidadedeitems):null,...(financial&&Number.isFinite(amount)&&amount>=0?{amount}:{}),contactStatus:"pending",contactBlocked:false});
 }
 return {quotes,total:Number(total),page,excluded,sourceCount:customer_quotes.length};
}
