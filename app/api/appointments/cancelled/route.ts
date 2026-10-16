import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {DRCLICK_CLINICS,cancelledAppointmentStatus,drClickConfiguration,fetchCancelledAppointments} from "../../../../lib/drclick";
import {cancelledPageSize,cancelledPeriod,isEligibleCancelledAppointment,type CancelledAppointment} from "../../../../lib/cancelled-appointments";
import {mapConcurrent} from "../../../../lib/quote-summary";
import {isUuid} from "../../../../lib/drclick-validation";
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
  if(!cancelledAppointmentStatus())return json({error:"A consulta de cancelados ainda não está configurada. Solicite ao administrador a confirmação do status de cancelamento no DrClick."},503);
  if(!drClickConfiguration().configured)return json({error:"Consulta de cancelados indisponível. Configure a integração DrClick no servidor."},503);
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(110000)]);
  const results=await mapConcurrent(units,2,async sourceUnit=>{
   const clinicId=DRCLICK_CLINICS[sourceUnit.name as keyof typeof DRCLICK_CLINICS];
   const {records}=await fetchCancelledAppointments(start,clinicId,end,signal);
   if(records.length>10000)throw Error("Limite excedido");
   type InternalAppointment=CancelledAppointment&{patientId:string|null;unitId:string};
   const unique=new Map<string,InternalAppointment>();
   // Um duplicado pago/inválido também impede abordar pelo registro não pago.
   const excluded=new Set(records.filter(r=>!isEligibleCancelledAppointment(r)).map(r=>r.idagendamento));
   for(const record of records){
    if(excluded.has(record.idagendamento))continue;
    const day=record.scheduled_date.slice(0,10);
    if(day<start||day>end||!record.patient_name?.trim())throw Error("Resposta fora do contrato");
    if(unique.has(record.idagendamento))continue;
    unique.set(record.idagendamento,{id:sourceUnit.id+":"+record.idagendamento,unitName:sourceUnit.name,unitId:sourceUnit.id,patientId:isUuid(record.patient_id)?record.patient_id.toLowerCase():null,patientName:record.patient_name,specialty:record.item_name||record.category_name||"Não informado",appointmentAt:record.scheduled_date,phone:whatsappPhone(record.patient_phone),contactBlocked:false});
   }
   return [...unique.values()];
  });
  const query=search.toLocaleLowerCase("pt-BR");
  const rows=results.flat().filter(row=>(row.patientName+" "+row.specialty+" "+row.unitName).toLocaleLowerCase("pt-BR").includes(query))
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
  return json({appointments,total:rows.length,page:currentPage,pageSize:cancelledPageSize});
 }catch{
  // Não propagar respostas externas, nomes, tokens ou detalhes de pacientes nos erros.
  return json({error:"Não foi possível consultar os cancelamentos no DrClick. Nenhum resultado parcial foi exibido. Tente novamente ou reduza o período/unidades."},502);
 }
}
