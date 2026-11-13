import {NextResponse} from "next/server";
import {contactAccess} from "../../../lib/contact-access";
import {validDate} from "../../../lib/recovery";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(request:Request){
 const params=new URL(request.url).searchParams,unit=params.get("unit")||"Todas",start=params.get("start")||"",end=params.get("end")||"",source=params.get("source")||"all",search=(params.get("search")||"").trim(),page=Number(params.get("page")||1);
 if((start&&!validDate(start))||(end&&!validDate(end))||(start&&end&&start>end)||!["all","missed","cancelled","quote"].includes(source)||search.length>200||!Number.isSafeInteger(page)||page<1||page>10000)return json({error:"Informe filtros válidos e uma busca de até 200 caracteres."},400);
 try{
  const ctx=await contactAccess(request);if(ctx.error)return json({error:ctx.error},ctx.status);
  const selected=ctx.units!.find(item=>item.name===unit);
  if(!ctx.units!.length||unit!=="Todas"&&!selected)return json({error:"Unidade não permitida."},403);
  const {data,error}=await ctx.client!.rpc("contacted_patients",{p_unit_id:selected?.id??null,p_start:start||null,p_end:end||null,p_source:"quote",p_search:search,p_page:page}).abortSignal(request.signal);
  if(error||!data)return json({error:"Não foi possível consultar os contatos registrados. Verifique a instalação da estrutura de Contatados no banco e tente novamente."},502);
  return json(data);
 }catch{return json({error:"Não foi possível carregar os contatos. Tente novamente."},502)}
}
