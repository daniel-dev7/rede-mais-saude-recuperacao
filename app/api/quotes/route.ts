import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {DRCLICK_CLINICS} from "../../../lib/drclick";
import {validDate,validUuid} from "../../../lib/recovery";
import {parseQuotePage,quoteStoredStatuses} from "../../../lib/quotes";
import {collectQuotePages,quoteSummary} from "../../../lib/quote-summary";
export const maxDuration=300;
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function access(request:Request,unitName:string){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 const token=request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
 if(!url||!key)return {error:json({error:"Serviço indisponível."},503)};
 if(!token)return {error:json({error:"Sessão expirada. Entre novamente."},401)};
 const client=createClient(url,key,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false}});
 const {data:{user},error}=await client.auth.getUser(token);
 if(error||!user)return {error:json({error:"Sessão expirada. Entre novamente."},401)};
 if(user.app_metadata?.must_change_password===true)return {error:json({error:"Troque a senha provisória."},403)};
 const {data:profile}=await client.from("operator_profiles").select("role,active").eq("user_id",user.id).maybeSingle();
 if(!profile?.active)return {error:json({error:"Acesso negado."},403)};
 if(unitName==="Todas"){
  const {data:available,error:unitError}=await client.from("clinic_units").select("id,name").order("name");
  if(unitError)return {error:json({error:"Falha ao carregar unidades."},502)};
  const {data:permissions,error:permissionError}=profile.role==="admin"?{data:null,error:null}:await client.from("operator_units").select("unit_id").eq("user_id",user.id);
  if(permissionError)return {error:json({error:"Falha ao verificar unidades permitidas."},502)};
  const units=(available||[]).filter(u=>Object.hasOwn(DRCLICK_CLINICS,u.name)&&(profile.role==="admin"||permissions?.some(p=>p.unit_id===u.id))).map(u=>({id:u.id,name:u.name,clinicId:DRCLICK_CLINICS[u.name as keyof typeof DRCLICK_CLINICS]}));
  if(!units.length)return {error:json({error:"Nenhuma unidade disponível."},403)};
  return {client,user,unit:{id:"",name:"Todas"},clinicId:"",units,financial:profile.role==="admin"};
 }
 const clinicId=DRCLICK_CLINICS[unitName as keyof typeof DRCLICK_CLINICS];
 const {data:unit}=await client.from("clinic_units").select("id").eq("name",unitName).maybeSingle();
 if(!clinicId||!unit)return {error:json({error:"Unidade indisponível."},403)};
 if(profile.role!=="admin"){
  const {data:permission}=await client.from("operator_units").select("unit_id").eq("user_id",user.id).eq("unit_id",unit.id).maybeSingle();
  if(!permission)return {error:json({error:"Sem acesso a esta unidade."},403)};
 }
 return {client,user,unit,clinicId,units:[{id:unit.id,name:unitName,clinicId}],financial:profile.role==="admin"};
}
export async function GET(request:Request){
 const params=new URL(request.url).searchParams;
 const start=params.get("start")||"",end=params.get("end")||"",page=Number(params.get("page")||1);
 if(!validDate(start)||!validDate(end)||end<start||!Number.isSafeInteger(page)||page<1||page>10000)return json({error:"Informe um período válido."},400);
 const ctx=await access(request,params.get("unit")||"");if(ctx.error)return ctx.error;
 const base=process.env.DRCLICK_API_BASE_URL,token=process.env.DRCLICK_API_TOKEN,apiKey=process.env.DRCLICK_API_KEY;
 if(!base||!base.startsWith("https://")||(!token&&!apiKey))return json({error:"Consulta ao DrClick indisponível."},503);
 try{
  const deadline=AbortSignal.timeout(280000);
  const headers:Record<string,string>={Accept:"application/json"};if(token)headers.Authorization=`Bearer ${token}`;if(apiKey)headers["x-api-key"]=apiKey;
  const results=[];
  for(const sourceUnit of ctx.units!){
  const result=await collectQuotePages(async(sourcePage)=>{
   const url=new URL("/api/customerquotes",base);
   for(const [key,value] of Object.entries({status:"aberto",start_date:start,end_date:end,changelogs:"true",idclinica:sourceUnit.clinicId,page:String(sourcePage),limit:"6"}))url.searchParams.set(key,value);
   const response=await fetch(url,{headers,cache:"no-store",signal:AbortSignal.any([deadline,request.signal,AbortSignal.timeout(15000)])});
   if(!response.ok)throw Error("Falha ao consultar orçamentos.");
   return parseQuotePage(await response.json(),sourceUnit.clinicId,sourcePage,ctx.financial!);
  });
  for(const quote of result.quotes){quote.unitName=sourceUnit.name;quote.unitId=sourceUnit.id}
  for(let offset=0;offset<result.quotes.length;offset+=100){
   const batch=result.quotes.slice(offset,offset+100);
   const {data:tracking,error}=await ctx.client!.from("quote_recovery").select("quote_id,status").eq("unit_id",sourceUnit.id).in("quote_id",batch.map(q=>q.id));
   if(error)throw Error("Falha ao consultar contatos.");
   for(const quote of batch)quote.contactStatus=tracking?.find(t=>t.quote_id===quote.id)?.status||"pending";
  }
  results.push(result);
  }
  const result={quotes:results.flatMap(r=>r.quotes).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||(a.unitName||"").localeCompare(b.unitName||"")||a.id.localeCompare(b.id)),excluded:results.reduce((sum,r)=>sum+r.excluded,0)};
  const summary=quoteSummary(result.quotes,ctx.financial!);
  const quotes=result.quotes.slice((page-1)*6,page*6);
  const contacts=await Promise.all(quotes.map(async quote=>{
   const {data,error}=await ctx.client!.from("quote_contact_events")
    .select("operator_id,created_at").eq("unit_id",quote.unitId!).eq("quote_id",quote.id)
    .eq("action","status_updated").in("status",["contacted","no_response","recovered","not_recovered"])
    .order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle();
   if(error)throw Error("Falha ao carregar o responsável pelo contato.");
   return {quote,data};
  }));
  const operatorIds=[...new Set(contacts.flatMap(c=>c.data?[c.data.operator_id]:[]))];
  const {data:operators,error:operatorError}=operatorIds.length?await ctx.client!.from("operator_profiles")
   .select("user_id,display_name").in("user_id",operatorIds):{data:[],error:null};
  if(operatorError)throw Error("Falha ao carregar os nomes dos responsáveis.");
  for(const {quote,data} of contacts){
   quote.contactedAt=data?.created_at??null;
   quote.contactOperatorName=data?(operators?.find(o=>o.user_id===data.operator_id)?.display_name?.trim()||"Usuário não disponível"):null;
  }
  for(const sourceUnit of ctx.units!){
  const unitQuotes=quotes.filter(q=>q.unitId===sourceUnit.id);
  const ids=unitQuotes.map(q=>q.patientId).filter((id):id is string=>Boolean(id));
  const {data:blocked,error:blockError}=ids.length?await ctx.client!.from("missed_appointments").select("drclick_patient_id").eq("unit_id",sourceUnit.id).eq("contact_blocked",true).in("drclick_patient_id",ids):{data:[],error:null};
  if(blockError)throw Error("Falha ao verificar bloqueios de contato.");
  for(const quote of unitQuotes)quote.contactBlocked=Boolean(blocked?.some(b=>b.drclick_patient_id===quote.patientId));
  }
  return json({quotes,total:summary.openCount,page,pageSize:6,excluded:result.excluded,summary});
 }catch{return json({error:"Não foi possível calcular todos os orçamentos. Tente novamente ou consulte um período menor."},502)}
}
export async function PATCH(request:Request){
 let body:Record<string,unknown>;try{body=await request.json()}catch{return json({error:"Dados inválidos."},400)}
 if(!body||typeof body!=="object"||Array.isArray(body)||typeof body.unit!=="string"||!validUuid(body.quoteId)||typeof body.status!=="string"||!quoteStoredStatuses.includes(body.status)||typeof body.expectedStatus!=="string"||!quoteStoredStatuses.includes(body.expectedStatus)||!['status_updated','whatsapp_open_requested'].includes(String(body.action)))return json({error:"Dados inválidos."},400);
 const ctx=await access(request,body.unit);if(ctx.error)return ctx.error;
 if(body.unit==="Todas")return json({error:"Informe a unidade do orçamento."},400);
 const {data,error}=await ctx.client!.rpc("record_quote_contact",{p_quote_id:body.quoteId,p_unit_id:ctx.unit!.id,p_status:body.status,p_expected_status:body.expectedStatus,p_action:body.action});
 if(error)return json({error:"Não foi possível salvar o contato."},502);
 if(!data)return json({error:"O acompanhamento mudou. Atualize a lista."},409);
 return json({success:true});
}
