import {NextRequest,NextResponse} from "next/server";
import {isWithinMissedImportWindow} from "../../../../lib/import-window";
import {createClient} from "@supabase/supabase-js";
import {DRCLICK_CLINICS,fetchMissedAppointments} from "../../../../lib/drclick";
import {missedAppointmentRow,validDate} from "../../../../lib/recovery";
import {saveMissedAppointments} from "../../../../lib/import-appointments";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const FOUNDER="bfdcf3a9-331f-4541-a5d5-94026aef5b6c";
export async function POST(req:NextRequest){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,pub=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!pub||!secret)return NextResponse.json({error:"Configuração incompleta."},{status:503});
 const token=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return NextResponse.json({error:"Não autenticado."},{status:401});
 const client=createClient(url,pub,{auth:{persistSession:false}});
 const {data:{user},error:authError}=await client.auth.getUser(token);
 if(authError||!user||user.id!==FOUNDER)return NextResponse.json({error:"Acesso restrito ao fundador."},{status:403});
 if(user.app_metadata?.must_change_password===true)return NextResponse.json({error:"Troque a senha provisória antes de continuar."},{status:403});
 const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:profile}=await admin.from("operator_profiles").select("role,active").eq("user_id",user.id).maybeSingle();
 if(profile?.role!=="admin"||!profile.active)return NextResponse.json({error:"Acesso não autorizado."},{status:403});
 let body:unknown;try{body=await req.json()}catch{return NextResponse.json({error:"JSON inválido."},{status:400})}
 const date=body&&typeof body==="object"&&"date" in body?(body as {date:unknown}).date:null;
 if(!validDate(date)||!isWithinMissedImportWindow(date))return NextResponse.json({error:"A busca de faltosos permite somente os 10 dias anteriores a hoje."},{status:400});
 const {data:units,error:unitError}=await admin.from("clinic_units").select("id,name");
 if(unitError||!units)return NextResponse.json({error:"Unidades indisponíveis."},{status:503});
 const unitIds=new Map(units.map(u=>[u.name,u.id]));
 const results=await Promise.all(Object.entries(DRCLICK_CLINICS).map(async([name,clinicId])=>{
  const unitId=unitIds.get(name);if(!unitId)return {unit:name,error:"Unidade não mapeada"};
  try{
   const {records}=await fetchMissedAppointments(date,clinicId);
   const unique=new Map(records.map(r=>[r.idagendamento,r]));
   const eligible=[...unique.values()].map(r=>missedAppointmentRow(r,unitId)).filter(r=>r!==null);
   const {inserted,patientIdsUpdated}=await saveMissedAppointments(admin,eligible);
   const {error:auditError}=await admin.from("audit_events").insert({operator_id:user.id,action:`drclick_backfill:${date}:${name}:inserted=${inserted}`});
   if(auditError)return {unit:name,inserted,patientIdsUpdated,error:"Registros salvos, mas houve falha ao registrar auditoria."};
   return {unit:name,received:records.length,eligible:eligible.length,excluded:unique.size-eligible.length,inserted,patientIdsUpdated};
  }catch(e){return {unit:name,error:e instanceof Error?e.message:"Falha na importação"}}
 }));
 return NextResponse.json({date,results,success:results.every(r=>!("error" in r))},{status:results.some(r=>"error" in r)?502:200});
}
