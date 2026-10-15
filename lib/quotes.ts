export const quoteContactStatuses:Record<string,string>={pending:"Pendente",contacted:"Em Atendimento",no_response:"Sem Resposta",recovered:"Recuperados",not_recovered:"Não Recuperados"};
export const quoteStoredStatuses=["pending","contacted","no_response","recovered","not_recovered"];
export type QuoteContact={id:string;quote_id:string;action:string;status:string;created_at:string;operator_name:string|null};
export type Quote={id:string;code:string;patientId:string|null;patientName:string;phone:string|null;createdAt:string;updatedAt?:string;itemCount:number|null;amount?:number;contactStatus:string;contactBlocked:boolean;category?:string;sourceOpen?:boolean;contactOperatorName?:string|null;contactedAt?:string|null;unitName?:string;unitId?:string;contactHistory?:QuoteContact[]};
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==="object"&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function parseQuotePage(payload:unknown,clinicId:string,page:number,financial:boolean){
 if(!object(payload)||payload.success!==true||!object(payload.data))throw Error("Resposta de orçamentos inválida.");
 const {customer_quotes}=payload.data;
 const total=payload.data.total??payload.total,receivedPage=payload.data.page??payload.page;
 if(!Array.isArray(customer_quotes)||!Number.isSafeInteger(total)||Number(total)<0||Number(receivedPage)!==page)throw Error("Paginação de orçamentos inválida.");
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
