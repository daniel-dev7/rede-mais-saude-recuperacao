import {loadSettlementTotals,receiptStatuses} from "../../../lib/quote-settlement";
import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {DRCLICK_CLINICS} from "../../../lib/drclick";
import {validDate,validUuid} from "../../../lib/recovery";
import {quoteStoredStatuses,type QuoteContact} from "../../../lib/quotes";
import {mapConcurrent,quoteSummary,quoteDailySummary} from "../../../lib/quote-summary";
import {loadQuoteImport,quoteImportPeriod,importedQuoteRows} from "../../../lib/quote-import";
import {isImportOwner} from "../../../lib/import-access";
import {quoteBand,quoteBands} from "../../../lib/quote-mac";
import type {Quote} from "../../../lib/quotes";
import {quoteImportIssue,QuoteUnitImportError} from "../../../lib/quote-import-issue";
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
 const financialView=params.get("view")==="financial";
 if(financialView&&!ctx.financial)return json({error:"Indicadores financeiros exclusivos de administradores."},403);
 const category=params.get("category")||"";
 if(category&&!quoteBands.some(band=>band.name===category))return json({error:"Selecione uma categoria válida."},400);
 if(category&&!ctx.financial)return json({error:"Filtro por categoria exclusivo de administradores."},403);
 try{
  const results=await mapConcurrent(ctx.units!,2,async sourceUnit=>{
  const stored:Quote[]=[];
  const endExclusive=new Date(Date.parse(end+"T00:00:00-03:00")+86400000).toISOString();
  for(let offset=0;;){
   const {data,error}=await ctx.client!.from("imported_quotes").select("quote_id,code,patient_id,patient_name,phone,created_at,item_count")
    .eq("unit_id",sourceUnit.id).gte("created_at",start+"T00:00:00-03:00").lt("created_at",endExclusive).order("created_at",{ascending:false}).order("quote_id").range(offset,offset+499);
   if(error)throw Error("Falha ao consultar orçamentos importados. Verifique a instalação da estrutura de importação.");
   if(!data?.length)break;
   for(const row of data)stored.push({id:row.quote_id,code:row.code,patientId:row.patient_id,patientName:row.patient_name,phone:row.phone,createdAt:row.created_at,itemCount:row.item_count,contactStatus:"pending",contactBlocked:false});
   offset+=data.length;
  }
  if(ctx.financial){
   for(let offset=0;offset<stored.length;offset+=100){
    const batch=stored.slice(offset,offset+100);
    const {data,error}=await ctx.client!.from("imported_quote_amounts").select("quote_id,amount").eq("unit_id",sourceUnit.id).in("quote_id",batch.map(q=>q.id));
    if(error||data?.length!==batch.length)throw Error("Falha ao consultar valores dos orçamentos importados.");
    const amounts=new Map(data.map(r=>[r.quote_id,Number(r.amount)]));
    for(const quote of batch)quote.amount=amounts.get(quote.id);
   }
  }
  const result={quotes:stored,excluded:0};
  for(const quote of result.quotes){quote.unitName=sourceUnit.name;quote.unitId=sourceUnit.id}
  for(let offset=0;offset<result.quotes.length;offset+=100){
   const batch=result.quotes.slice(offset,offset+100);
   const {data:tracking,error}=await ctx.client!.from("quote_recovery").select("quote_id,status").eq("unit_id",sourceUnit.id).in("quote_id",batch.map(q=>q.id));
   if(error)throw Error("Falha ao consultar contatos.");
   const statuses=new Map(tracking?.map(t=>[t.quote_id,t.status]));
   for(const quote of batch)quote.contactStatus=statuses.get(quote.id)||"pending";
  }
  await loadSettlementTotals(ctx.client!,result.quotes,sourceUnit.id);
  return result;
  });
  const result={quotes:results.flatMap(r=>r.quotes).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||(a.unitName||"").localeCompare(b.unitName||"")||a.id.localeCompare(b.id)),excluded:results.reduce((sum,r)=>sum+r.excluded,0)};
  const filtered=category?result.quotes.filter(quote=>quoteBand(quote.amount)===category):result.quotes;
  const summary=quoteSummary(filtered,ctx.financial!);
  if(financialView)return json({summary,daily:quoteDailySummary(filtered)});
  const quotes=params.get("view")==="kanban"?filtered:filtered.slice((page-1)*6,page*6);
  for(const sourceUnit of ctx.units!){
   const unitQuotes=quotes.filter(q=>q.unitId===sourceUnit.id);if(!unitQuotes.length)continue;
   const events:QuoteContact[]=[];
   for(let batchOffset=0;batchOffset<unitQuotes.length;batchOffset+=100){
   const batch=unitQuotes.slice(batchOffset,batchOffset+100);
   for(let offset=0;;){
    const {data,error}=await ctx.client!.rpc("quote_activity_history",{p_unit_id:sourceUnit.id,p_quote_ids:batch.map(q=>q.id)}).order("created_at",{ascending:false}).order("id").range(offset,offset+499);
    if(error)throw Error("Falha ao carregar o histórico dos orçamentos.");
    if(!data?.length)break;events.push(...data);offset+=data.length;
   }
   }
   // Reinícios são auditados permanentemente, mesmo quando o histórico operacional foi limpo.
   for(let batchOffset=0;batchOffset<unitQuotes.length;batchOffset+=100){
    const batch=unitQuotes.slice(batchOffset,batchOffset+100);
    for(let offset=0;;){
     const {data,error}=await ctx.client!.rpc("quote_reset_history",{p_unit_id:sourceUnit.id,p_quote_ids:batch.map(q=>q.id)}).order("created_at",{ascending:false}).order("id").range(offset,offset+499);
     if(error)throw Error("Falha ao carregar os reinícios auditados dos orçamentos.");
     if(!data?.length)break;events.push(...data);offset+=data.length;
    }
   }
   for(const quote of unitQuotes){
    quote.contactHistory=events.filter(e=>e.quote_id===quote.id).sort((a,b)=>b.created_at.localeCompare(a.created_at)||a.id.localeCompare(b.id));
    const contact=quote.contactHistory.find(e=>e.action==="status_updated"&&e.status!=="pending");
    quote.contactedAt=contact?.created_at??null;quote.contactOperatorName=contact?.operator_name||null;
   }
  }
  for(const sourceUnit of ctx.units!){
  const unitQuotes=quotes.filter(q=>q.unitId===sourceUnit.id);
  for(let batchOffset=0;batchOffset<unitQuotes.length;batchOffset+=100){
  const batch=unitQuotes.slice(batchOffset,batchOffset+100);
  const ids=batch.map(q=>q.patientId).filter((id):id is string=>Boolean(id));
  const {data:blocked,error:blockError}=ids.length?await ctx.client!.from("missed_appointments").select("drclick_patient_id").eq("unit_id",sourceUnit.id).eq("contact_blocked",true).in("drclick_patient_id",ids):{data:[],error:null};
  if(blockError)throw Error("Falha ao verificar bloqueios de contato.");
  for(const quote of batch)quote.contactBlocked=Boolean(blocked?.some(b=>b.drclick_patient_id===quote.patientId));
  }
  }
  return json({quotes,total:summary.openCount,page,pageSize:6,excluded:result.excluded,summary});
 }catch{return json({error:"Não foi possível carregar os orçamentos salvos. Verifique a estrutura de importação no banco e tente novamente."},502)}
}
export async function POST(request:Request){
 let body:Record<string,unknown>;try{body=await request.json()}catch{return json({error:"Dados inválidos."},400)}
 if(!body||typeof body!=="object"||Array.isArray(body)||typeof body.unit!=="string"||typeof body.start!=="string"||typeof body.end!=="string"||!quoteImportPeriod(body.start,body.end))return json({error:"Selecione um período válido, sem datas futuras."},400);
 const ctx=await access(request,body.unit);if(ctx.error)return ctx.error;
 if(!ctx.financial||!isImportOwner(ctx.user?.id))return json({error:"Importação exclusiva da conta proprietária."},403);
 const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!secret)return json({error:"Importação indisponível: configure a credencial de serviço no servidor."},503);
 const admin=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,secret,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(260000)]);
  const start=body.start,end=body.end;
  // Primeiro valida toda a seleção; uma falha impede qualquer escrita.
  const results=await mapConcurrent(ctx.units!,1,async unit=>{
   try{
    const result=await loadQuoteImport(unit.clinicId,start,end,signal);
    return {rows:importedQuoteRows(result.quotes,unit.id),excluded:result.excluded};
   }catch(error){throw new QuoteUnitImportError(unit.name,unit.id,quoteImportIssue(error))}
  });
  signal.throwIfAborted();
  const {data,error}=await admin.rpc("save_imported_quotes",{p_rows:results.flatMap(r=>r.rows),p_operator_id:ctx.user!.id});
  if(error)throw Error("Não foi possível salvar a importação. Verifique a estrutura de importação no banco.");
  return json({success:true,processed:data,excluded:results.reduce((sum,r)=>sum+r.excluded,0)});
 }catch(e){
  const issue=e instanceof QuoteUnitImportError?e.issue:quoteImportIssue(e);
  const unitName=e instanceof QuoteUnitImportError?e.unitName:undefined;
  const unitId=e instanceof QuoteUnitImportError?e.unitId:undefined;
  // Só códigos internos e ID de unidade; nunca corpo DrClick, dados de paciente ou erro bruto.
  try{await admin.from("audit_events").insert({operator_id:ctx.user!.id,action:`quote_import_failed:code=${issue.code}${unitId?":unit="+unitId:""}${issue.shape?":shape="+issue.shape:""}`})}catch{/* A auditoria não substitui a causa da falha. */}
  return json({error:`${unitName?unitName+": ":""}${issue.message} (código ${issue.code})`,code:issue.code,unit:unitName},502);
 }
}
export async function PATCH(request:Request){
 let body:Record<string,unknown>;try{body=await request.json()}catch{return json({error:"Dados inválidos."},400)}
 if(!body||typeof body!=="object"||Array.isArray(body)||typeof body.unit!=="string"||!validUuid(body.quoteId)||typeof body.status!=="string"||!quoteStoredStatuses.includes(body.status)||typeof body.expectedStatus!=="string"||!quoteStoredStatuses.includes(body.expectedStatus)||!['status_updated','whatsapp_open_requested'].includes(String(body.action)))return json({error:"Dados inválidos."},400);
 if(body.action==="status_updated"&&(receiptStatuses.includes(body.status as string)||["not_recovered","no_response"].includes(body.status as string)))return json({error:"Use o formulário de resultado para registrar o valor e o motivo."},400);
 const ctx=await access(request,body.unit);if(ctx.error)return ctx.error;
 if(body.unit==="Todas")return json({error:"Informe a unidade do orçamento."},400);
 const {data,error}=await ctx.client!.rpc("record_quote_contact",{p_quote_id:body.quoteId,p_unit_id:ctx.unit!.id,p_status:body.status,p_expected_status:body.expectedStatus,p_action:body.action});
 if(error)return json({error:"Não foi possível salvar o contato."},502);
 if(!data)return json({error:"O acompanhamento mudou. Atualize a lista."},409);
 return json({success:true});
}
