import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {drClickConfiguration} from "../../../../../lib/drclick";
export const runtime="nodejs";
export async function GET(request:Request){
 const header=request.headers.get("authorization")||"";
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
 const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 if(!url||!key)return NextResponse.json({error:"Configuração incompleta"},{status:503});
 if(!header.startsWith("Bearer "))return NextResponse.json({error:"Não autorizado"},{status:401});
 const client=createClient(url,key,{auth:{persistSession:false},global:{headers:{Authorization:header}}});
 const {data:{user},error}=await client.auth.getUser(header.slice(7));
 if(error||!user)return NextResponse.json({error:"Não autorizado"},{status:401});
 if(user.app_metadata?.must_change_password===true)return NextResponse.json({error:"Redefina sua senha para continuar"},{status:403});
 const {data:profile,error:profileError}=await client.from("operator_profiles").select("role,active").eq("user_id",user.id).maybeSingle();
 if(profileError||!profile?.active||profile.role!=="admin")return NextResponse.json({error:"Acesso negado"},{status:403});
 const {configured,path}=drClickConfiguration();
 const importEnabled=configured&&Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
 return NextResponse.json({configured,mode:importEnabled?"import":"read-only",importEnabled,automaticSyncConfigured:importEnabled&&Boolean(process.env.CRON_SECRET),source:"DrClick",endpointPath:path,validated:false,message:"Estado de configuração local. Autenticação, resposta da API e execução em produção ainda precisam de homologação."},{headers:{"Cache-Control":"no-store"}});
}
