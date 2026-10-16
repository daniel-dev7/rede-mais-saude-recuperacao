import {contactAccess} from "../../../../lib/contact-access";
import {validUuid} from "../../../../lib/recovery";
import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {DRCLICK_CLINICS} from "../../../../lib/drclick";
import {cancelledPageSize,cancelledPeriod,type CancelledAppointment} from "../../../../lib/cancelled-appointments";
import {mapConcurrent} from "../../../../lib/quote-summary";
import {whatsappPhone} from "../../../../lib/whatsapp";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=120;
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});

export async function GET(request:Request){
 const params=new URL(request.url).searchParams;
 const start=params.get("start")||"",end=params.get("end")||"",unit=params.get("unit")||"Todas";
 const search=(params.get("search")||"").trim(),page=Number(params.get("page")||1);
 if(!cancelledPeriod(start,end)||!Number.isSafeInteger(page)||page<1||page>10000||search.length>200)return json({error:"Selecione um período de até 15 dias e uma busca de até 200 caracteres."},400);
 const token=request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
 if(!token)return json({error:"Sessão expirada. Entre novamente."},401);
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 if(!url||!key)return json({error:"Serviço indisponível."},503);
 try{
  const client=createClient(url,key,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false}});
  const {data:{user},error:authError}=await client.auth.getUser(token);
  if(authError||!user)return json({error:"Sessão expirada. Entre novamente."},401);
  if(user.app_metadata?.must_change_password===true)return json({error:"Troque a senha provisória antes de continuar."},403);
  const {data:profile,error:profileError}=await client.from("operator_profiles").select("role,active").eq("user_id",user.id).maybeSingle();
  if(profileError||!profile?.active||!["admin","operator"].includes(profile.role))return json({error:"Acesso negado."},403);
  // Mesmo modelo de acesso de Orçamentos: sessão RLS e permissão explícita para operadores.
  const {data:available,error:unitError}=await client.from("clinic_units").select("id,name").order("name");
  if(unitError)return json({error:"Não foi possível verificar as unidades permitidas."},502);
  const {data:permissions,error:permissionError}=profile.role==="admin"?{data:null,error:null}:await client.from("operator_units").select("unit_id").eq("user_id",user.id);
  if(permissionError)return json({error:"Não foi possível verificar as unidades permitidas."},502);
  const units=(available||[]).filter(u=>(unit==="Todas"||u.name===unit)&&Object.hasOwn(DRCLICK_CLINICS,u.name)&&(profile.role==="admin"||permissions?.some(p=>p.unit_id===u.id)));
  if(!units.length)return json({error:"Nenhuma unidade permitida para esta consulta."},403);
  const results=await mapConcurrent(units,2,async sourceUnit=>{
   const rows:(CancelledAppointment&{unitId:string;patientId:string|null})[]=[];
   const endExclusive=new Date(Date.parse(end+"T12:00:00Z")+86400000).toISOString().slice(0,10)+"T00:00:00-03:00";
   for(let offset=0;;){
    const {data,error}=await client.from("imported_cancelled_appointments").select("external_id,patient_id,patient_name,phone,specialty,appointment_at")
     .eq("unit_id",sourceUnit.id).gte("appointment_at",start+"T00:00:00-03:00").lt("appointment_at",endExclusive)
     .order("appointment_at",{ascending:false}).order("external_id").range(offset,offset+499);
    if(error)throw Error("Falha ao ler cancelados salvos");
    if(!data?.length)break;
    for(const record of data)rows.push({id:sourceUnit.id+":"+record.external_id,unitName:sourceUnit.name,unitId:sourceUnit.id,
     patientId:record.patient_id,patientName:record.patient_name,specialty:record.specialty,appointmentAt:record.appointment_at,
     phone:whatsappPhone(record.phone),contactBlocked:false});
    offset+=data.length;
   }
   const {data:run,error:runError}=await client.from("cancelled_import_runs").select("end_date,last_synced_at").eq("unit_id",sourceUnit.id).maybeSingle();
   if(runError)throw Error("Falha ao ler sincronização de cancelados");
   return {rows,run};
  });
  const runs=results.flatMap(result=>result.run?[result.run]:[]);
  const sync={completedUnits:runs.length,totalUnits:units.length,
   through:runs.length===units.length?runs.map(run=>run.end_date).sort()[0]:null,
   updatedAt:runs.length===units.length?runs.map(run=>run.last_synced_at).sort((a,b)=>Date.parse(a)-Date.parse(b))[0]:null};
  const query=search.toLocaleLowerCase("pt-BR");
  const rows=results.flatMap(result=>result.rows).filter(row=>(row.patientName+" "+row.specialty+" "+row.unitName).toLocaleLowerCase("pt-BR").includes(query))
   .sort((a,b)=>b.appointmentAt.localeCompare(a.appointmentAt)||a.id.localeCompare(b.id));
  const pages=Math.max(1,Math.ceil(rows.length/cancelledPageSize)),currentPage=Math.min(page,pages);
  const selected=rows.slice((currentPage-1)*cancelledPageSize,currentPage*cancelledPageSize);
  for(const sourceUnit of units){
   const batch=selected.filter(row=>row.unitId===sourceUnit.id);
   if(!batch.length)continue;
   const ids=[...new Set(batch.flatMap(row=>row.patientId?[row.patientId]:[]))];
   // O importador existente normaliza telefones para dígitos, com ou sem DDI.
   const phones=[...new Set(batch.flatMap(row=>row.phone?[row.phone,row.phone.slice(2)]:[]))];
   const blockedIds=new Set<string>(),blockedPhones=new Set<string>();
   for(const [column,values] of [["drclick_patient_id",ids],["patient_phone",phones]] as const){
    if(!values.length)continue;
    for(let offset=0;;){
     const {data,error}=await client.from("missed_appointments").select("drclick_patient_id,patient_phone").eq("unit_id",sourceUnit.id).eq("contact_blocked",true).in(column,values).order("id").range(offset,offset+499);
     if(error)throw Error("Falha ao verificar bloqueios de contato");
     if(!data?.length)break;
     for(const blocked of data){if(blocked.drclick_patient_id)blockedIds.add(blocked.drclick_patient_id.toLowerCase());const phone=whatsappPhone(blocked.patient_phone);if(phone)blockedPhones.add(phone)}
     offset+=data.length;
    }
   }
   for(const row of batch){row.contactBlocked=Boolean(row.patientId&&blockedIds.has(row.patientId)||row.phone&&blockedPhones.has(row.phone));if(row.contactBlocked)row.phone=null}
  }
  const appointments:CancelledAppointment[]=selected.map(({patientId:_,unitId:__,...row})=>row);
  return json({appointments,total:rows.length,page:currentPage,pageSize:cancelledPageSize,sync});
 }catch{
  // Não propagar respostas externas, nomes, tokens ou detalhes de pacientes nos erros.
  return json({error:"Não foi possível carregar os cancelados salvos. Verifique a estrutura de sincronização no banco e tente novamente."},502);
 }
}

export async function POST(request:Request){
 let body;try{body=await request.json()}catch{return json({error:"Dados de contato inválidos."},400)}
 try{
  if(!body||typeof body.unit!=="string"||typeof body.externalId!=="string"||!body.externalId.trim()||body.externalId.length>200||!validUuid(body.requestId))return json({error:"Dados de contato inválidos."},400);
  const ctx=await contactAccess(request);if(ctx.error)return json({error:ctx.error},ctx.status);
  const unit=ctx.units!.find(item=>item.name===body.unit);if(!unit)return json({error:"Unidade não permitida."},403);
  const {data,error}=await ctx.client!.rpc("record_cancelled_contact",{p_unit_id:unit.id,p_external_id:body.externalId,p_request_id:body.requestId});
  if(error)return json({error:error.code==="42501"?"Contato bloqueado ou sem permissão para esta unidade.":error.code==="P0002"?"O cancelado não está mais disponível. Consulte a lista novamente.":"Não foi possível confirmar o registro. Tente novamente.",},error.code==="42501"?403:error.code==="P0002"?409:502);
  return json({saved:Boolean(data)});
 }catch{return json({error:"Não foi possível registrar o contato. Tente novamente."},502)}
}
