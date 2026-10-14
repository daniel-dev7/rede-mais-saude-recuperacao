import {NextResponse} from "next/server";
import {isWithinMissedImportWindow} from "../../../../lib/import-window";
import {createClient} from "@supabase/supabase-js";
import {DRCLICK_CLINICS,fetchMissedAppointments,drClickConfiguration} from "../../../../lib/drclick";
import {validDate} from "../../../../lib/recovery";
import {prepareMissedAppointments} from "../../../../lib/drclick-records";
import {saveMissedAppointments,ImportPersistenceError} from "../../../../lib/import-appointments";
import {isImportOwner} from "../../../../lib/import-access";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function access(req:Request){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,pub=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!pub||!secret)return {error:json({error:"Configuração incompleta."},503)};
 const token=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return {error:json({error:"Não autenticado."},401)};
 const client=createClient(url,pub,{auth:{persistSession:false}});
 const {data:{user},error}=await client.auth.getUser(token);
 if(error||!user)return {error:json({error:"Sessão inválida."},401)};
 if(!isImportOwner(user.id))return {error:json({error:"Importação exclusiva da conta proprietária."},403)};
 if(user.app_metadata?.must_change_password===true)return {error:json({error:"Troque a senha provisória antes de continuar."},403)};
 const signal=AbortSignal.any([req.signal,AbortSignal.timeout(280000)]);
 const boundedFetch:typeof fetch=(input,init)=>fetch(input,{...init,signal:AbortSignal.any([signal,AbortSignal.timeout(20000),...(init?.signal?[init.signal]:[])])});
 const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:boundedFetch}});
 const {data:profile,error:profileError}=await admin.from("operator_profiles").select("role,active").eq("user_id",user.id).maybeSingle();
 if(profileError||profile?.role!=="admin"||!profile.active)return {error:json({error:"Acesso não autorizado."},403)};
 return {admin,user,signal};
}
/** Confirma a capacidade no servidor; não consulta DrClick nem grava registros. */
export async function GET(req:Request){const ctx=await access(req);return ctx.error||json({allowed:true})}
export async function POST(req:Request){
 const ctx=await access(req);if(ctx.error)return ctx.error;
 let input:unknown;try{input=await req.json()}catch{return json({error:"JSON inválido."},400)}
 if(!input||typeof input!=="object"||Array.isArray(input))return json({error:"JSON inválido."},400);
 const body=input as Record<string,unknown>;
 const startDate=body.startDate??body.date,endDate=body.endDate??body.date;
 if(!validDate(startDate)||!validDate(endDate)||endDate<startDate||!isWithinMissedImportWindow(startDate)||!isWithinMissedImportWindow(endDate))return json({error:"Selecione um intervalo nos 10 dias anteriores a hoje."},400);
 if(!drClickConfiguration().configured)return json({error:"Configuração DrClick incompleta ou inválida no servidor."},503);
 const {data:units,error:unitError}=await ctx.admin!.from("clinic_units").select("id,name");
 if(unitError||!units)return json({error:"Unidades indisponíveis."},503);
 const unitIds=new Map(units.map(u=>[u.name,u.id]));
 const clinics=Object.entries(DRCLICK_CLINICS);
 const results:{unit:string;inserted?:number;patientIdsUpdated?:number;error?:string;databaseCode?:string|null;received?:number;eligible?:number;excluded?:number}[]=[];
 // Duas unidades por vez e um intervalo por unidade, em vez de 60 consultas por execução.
 for(let offset=0;offset<clinics.length;offset+=2){
  results.push(...await Promise.all(clinics.slice(offset,offset+2).map(async([name,clinicId])=>{
   const unitId=unitIds.get(name);if(!unitId)return {unit:name,error:"Unidade não mapeada"};
   let inserted=0,patientIdsUpdated=0;
   try{
    ctx.signal!.throwIfAborted();
    const {records}=await fetchMissedAppointments(startDate,clinicId,endDate,ctx.signal);
    const {unique,rows}=prepareMissedAppointments(records,unitId,clinicId);
    const saved=await saveMissedAppointments(ctx.admin!,rows);inserted=saved.inserted;patientIdsUpdated=saved.patientIdsUpdated;
    const {error}=await ctx.admin!.from("audit_events").insert({operator_id:ctx.user!.id,action:`drclick_backfill:${startDate}:${endDate}:${name}:inserted=${inserted}`});
    if(error)return {unit:name,inserted,patientIdsUpdated,error:"Registros salvos, mas houve falha ao registrar auditoria."};
    return {unit:name,received:records.length,eligible:rows.length,excluded:unique.size-rows.length,inserted,patientIdsUpdated};
   }catch(error){
    if(error instanceof ImportPersistenceError)return {unit:name,inserted:error.inserted,patientIdsUpdated:error.patientIdsUpdated,error:error.message,databaseCode:error.databaseCode};
    const message=ctx.signal!.aborted?"Consulta cancelada ou prazo de execução excedido.":error instanceof Error&&/^(DrClick|Resposta DrClick|Envelope data|Campo analytic_results|Registro DrClick|Campos DrClick|Unidade DrClick|Falha ou tempo limite excedido)/.test(error.message)?error.message:"Falha inesperada na importação da unidade.";
    return {unit:name,inserted,patientIdsUpdated,error:message};
   }
  })));
 }
 const success=results.every(r=>!r.error);
 return json({startDate,endDate,results,success},success?200:502);
}
