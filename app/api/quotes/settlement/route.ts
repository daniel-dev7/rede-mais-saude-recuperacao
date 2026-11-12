import {NextResponse} from 'next/server';
import {contactAccess} from '../../../../lib/contact-access';
import {validUuid} from '../../../../lib/recovery';
import {validSettlementOperation} from '../../../../lib/quote-settlement';
export const runtime='nodejs';export const dynamic='force-dynamic';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function access(request:Request,unitId:unknown,quoteId:unknown){
 if(!validUuid(unitId)||!validUuid(quoteId))return {error:json({error:'Orçamento ou unidade inválidos.'},400)};
 const ctx=await contactAccess(request);if(ctx.error)return {error:json({error:ctx.error},ctx.status)};
 if(!ctx.units!.some(unit=>unit.id===unitId))return {error:json({error:'Sem acesso a esta unidade.'},403)};
 return {client:ctx.client!};
}
export async function GET(request:Request){
 const p=new URL(request.url).searchParams,unitId=p.get('unitId'),quoteId=p.get('quoteId');
 const ctx=await access(request,unitId,quoteId);if(ctx.error)return ctx.error;
 const {data,error}=await ctx.client!.rpc('quote_settlement_snapshot',{p_unit_id:unitId,p_quote_id:quoteId});
 if(error)return json({error:'Não foi possível consultar os recebimentos.'},error.code==='42501'?403:502);
 return json({settlement:data});
}
export async function POST(request:Request){
 let body:Record<string,unknown>;try{body=await request.json()}catch{return json({error:'Dados inválidos.'},400)}
 if(!body||!validUuid(body.requestId)||!Number.isSafeInteger(body.version)||Number(body.version)<0||!validSettlementOperation(body.action,body.payload))return json({error:'Confira os valores, a data e o motivo da operação.'},400);
 const ctx=await access(request,body.unitId,body.quoteId);if(ctx.error)return ctx.error;
 const {data,error}=await ctx.client!.rpc('manage_quote_settlement',{p_unit_id:body.unitId,p_quote_id:body.quoteId,p_expected_version:body.version,p_request_id:body.requestId,p_action:body.action,p_payload:body.payload});
 if(error){const code=error.code,status=code==='40001'?409:code==='42501'||code==='55P03'?403:['22023','22007','22P02','23514'].includes(code)?400:502;
 return json({error:status===409?'O orçamento mudou. Recarregue os recebimentos antes de continuar.':status===403?'Você não tem permissão ou o paciente está em atendimento por outro operador.':status===400?'Valor acima do saldo, data inválida, motivo ausente ou operação incompatível com o estado do orçamento.':'Não foi possível salvar. Tente novamente; o mesmo envio não duplica o lançamento.'},status)}
 return json({settlement:data});
}
