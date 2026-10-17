import {createClient} from "@supabase/supabase-js";

export async function contactAccess(request:Request){
 const token=request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
 if(!token)return {error:"Sessão expirada. Entre novamente.",status:401};
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 if(!url||!key)return {error:"Serviço indisponível.",status:503};
 const client=createClient(url,key,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false}});
 const {data:{user},error}=await client.auth.getUser(token);
 if(error||!user)return {error:"Sessão expirada. Entre novamente.",status:401};
 if(user.app_metadata?.must_change_password===true)return {error:"Troque a senha provisória antes de continuar.",status:403};
 const {data:profile,error:profileError}=await client.from("operator_profiles").select("role,active").eq("user_id",user.id).maybeSingle();
 if(profileError||!profile?.active||!["admin","operator"].includes(profile.role))return {error:"Acesso negado.",status:403};
 const {data:available,error:unitError}=await client.from("clinic_units").select("id,name").order("name");
 const {data:permissions,error:permissionError}=profile.role==="admin"?{data:null,error:null}:await client.from("operator_units").select("unit_id").eq("user_id",user.id);
 if(unitError||permissionError)return {error:"Não foi possível verificar as unidades permitidas.",status:502};
 const units=(available||[]).filter(unit=>profile.role==="admin"||permissions?.some(permission=>permission.unit_id===unit.id));
 return {client,units,financial:profile.role==="admin"};
}
