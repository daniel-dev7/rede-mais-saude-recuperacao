import {prepareMissedAppointments} from "../../../../../lib/drclick-records";
import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {DRCLICK_CLINICS,fetchMissedAppointments,yesterdayBelem} from "../../../../../lib/drclick";
import {isCalendarDate} from "../../../../../lib/drclick-validation";
import {mapConcurrent} from "../../../../../lib/drclick-reconciliation";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;

const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 const token=request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
 if(!url||!key)return json({error:"Supabase não configurado"},503);
 if(!token)return json({error:"Não autorizado"},401);
 const client=createClient(url,key,{global:{headers:{Authorization:`Bearer ${token}`}}});
 const {data:{user},error:authError}=await client.auth.getUser(token);
 if(authError||!user)return json({error:"Não autorizado"},401);
 if(user.app_metadata?.must_change_password===true)return json({error:"Redefina sua senha para continuar"},403);
 const {data:profile,error:profileError}=await client.from("operator_profiles").select("role,active").eq("user_id",user.id).maybeSingle();
 if(profileError||!profile?.active||profile.role!=="admin")return json({error:"Acesso negado"},403);
 let body:{date?:unknown;commit?:unknown;clinic?:unknown};
 try{body=await request.json()}catch{return json({error:"JSON inválido"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"JSON inválido"},400);
 if(body.date!==undefined&&typeof body.date!=="string")return json({error:"Data inválida"},400);
 const date=typeof body.date==="string"?body.date:yesterdayBelem();
 if(!isCalendarDate(date))return json({error:"Data inválida"},400);
 if(body.commit!==undefined&&typeof body.commit!=="boolean")return json({error:"commit inválido"},400);
 const commit=body.commit===true;
 const clinics=Object.entries(DRCLICK_CLINICS).filter(([name])=>body.clinic===undefined||body.clinic===name);
 if(!clinics.length)return json({error:"Unidade desconhecida"},400);
 if(commit&&!process.env.SUPABASE_SERVICE_ROLE_KEY)return json({error:"Importação indisponível: chave de serviço Supabase não configurada"},503);
 const {data:units,error:unitsError}=await client.from("clinic_units").select("id,name");
 if(unitsError)return json({error:"Não foi possível consultar unidades"},502);
 const unitMap=new Map((units||[]).map(u=>[u.name,u.id]));
 const summaries:{unit:string;error?:string;[key:string]:unknown}[]=[];
 for(const [name,clinicId] of clinics){
  const unitId=unitMap.get(name);
  if(!unitId){summaries.push({unit:name,error:"Unidade sem correspondência no Supabase"});continue}
  try{
   const response=await fetchMissedAppointments(date,clinicId);
   const {unique,eligible,rows:records}=prepareMissedAppointments(response.records,unitId,clinicId);
   const skipped=unique.size-eligible.length;
   if(!commit){summaries.push({unit:name,raw:response.records.length,unique:unique.size,eligible:eligible.length,skipped,mode:"preview"});continue}
   const admin=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{autoRefreshToken:false,persistSession:false}});
   let inserted=0;
   for(let i=0;i<records.length;i+=100){
    const batch=records.slice(i,i+100);
    const {data,error}=await admin.from("missed_appointments").upsert(batch,{onConflict:"external_id",ignoreDuplicates:true}).select("id");
    if(error)throw new Error("Falha ao salvar lote de registros");
    inserted+=(data||[]).length;
   }
   // Repair missing identity on existing rows without resetting operator work.
   const identityRows=records.filter(r=>r.drclick_patient_id);
   await mapConcurrent(identityRows,10,async row=>{
    const {error}=await admin.from("missed_appointments").update({drclick_patient_id:row.drclick_patient_id}).eq("external_id",row.external_id).eq("unit_id",unitId).is("drclick_patient_id",null);
    if(error)throw new Error("Falha ao atualizar identificadores");
   });
   const {error:auditError}=await admin.from("audit_events").insert({operator_id:user.id,action:`drclick_manual_import:${date}:${name}:inserted=${inserted}`});
   if(auditError)throw new Error("Falha ao registrar auditoria");
   summaries.push({unit:name,raw:response.records.length,unique:unique.size,eligible:eligible.length,skipped,inserted,mode:"import"});
  }catch(e){summaries.push({unit:name,error:e instanceof Error?e.message:"Falha na consulta"})}
 }
 const success=summaries.every(s=>!s.error);
 return json({date,commit,units:summaries,success,automaticSyncConfigured:Boolean(process.env.CRON_SECRET&&process.env.SUPABASE_SERVICE_ROLE_KEY)},success?200:502);
}
