import {NextResponse} from "next/server";
import {contactAccess} from "../../../../lib/contact-access";
import {chartDays} from "../../../../lib/recovery-analytics";
import {loadOverviewAppointments,loadOverviewQuotes} from "../../../../lib/load-overview";
import type {OperatorReceiptSeries} from "../../../../lib/quote-dashboard";
import {loadQuoteDashboard} from "../../../../lib/load-quote-dashboard";
export const dynamic="force-dynamic";
export const maxDuration=120;
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(request:Request){
 const params=new URL(request.url).searchParams,start=params.get("start")||"",end=params.get("end")||"",unit=params.get("unit")||"Todas";
 if(!chartDays(start,end))return json({error:"Selecione um período completo de até 366 dias."},400);
 try{
  const ctx=await contactAccess(request);if(ctx.error)return json({error:ctx.error},ctx.status);
  const units=ctx.units!.filter(item=>unit==="Todas"||item.name===unit);if(!units.length)return json({error:"Nenhuma unidade permitida."},403);
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(105000)]),financial=Boolean(ctx.financial),client=ctx.client!;
  if(params.get("scope")==="quotes"){
   try{
    const [data,operatorReceipts]=await Promise.all([
     loadQuoteDashboard(client,units,start,end,financial,signal),
     financial?loadOperatorReceipts(client,units.map(unit=>unit.id),start,end,signal):undefined,
    ]);
    return json({scope:"quotes",financial,start,end,quotes:{status:"ready",data},operatorReceipts});
   }
   catch{return json({scope:"quotes",financial,start,end,quotes:{status:"error",error:"Não foi possível carregar os indicadores de orçamentos. Tente atualizar o painel."}})}
  }
  const results=await Promise.allSettled([loadOverviewAppointments(client,units,start,end,financial,"missed",signal),loadOverviewAppointments(client,units,start,end,financial,"cancelled",signal),loadOverviewQuotes(client,units,start,end,financial,signal)]);
  const source=(index:number)=>results[index].status==="fulfilled"?{status:"ready",data:(results[index] as PromiseFulfilledResult<unknown>).value}:{status:"error",error:"Dados indisponíveis. Tente atualizar a análise; confira a estrutura de análises no banco se a falha persistir."};
  return json({financial,start,end,missed:source(0),cancelled:source(1),quotes:source(2)});
 }catch{return json({error:"Não foi possível carregar as análises. Tente novamente."},502)}
}

async function loadOperatorReceipts(client:NonNullable<Awaited<ReturnType<typeof contactAccess>>["client"]>,unitIds:string[],start:string,end:string,signal:AbortSignal):Promise<OperatorReceiptSeries>{
 try{
  const {data,error}=await client.rpc("quote_operator_daily_receipts",{p_unit_ids:unitIds,p_start:start,p_end:end}).abortSignal(signal);
  if(error||!Array.isArray(data)||!data.every(row=>row&&typeof row.day==="string"&&row.day>=start&&row.day<=end&&typeof row.operatorId==="string"&&typeof row.name==="string"&&Number.isFinite(row.amount)&&row.amount>0))return {status:"error"};
  return {status:"ready",rows:data};
 }catch{return {status:"error"}}
}
