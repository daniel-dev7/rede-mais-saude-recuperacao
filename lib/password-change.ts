import type {SupabaseClient} from "@supabase/supabase-js";

/** Se a senha já foi salva, uma nova tentativa apenas encerra a sessão. */
export async function finishPasswordChange(client:SupabaseClient,password:string,saved:boolean,onSaved:()=>void,firstAccess=false){
 if(!saved){
  const {data:{session},error:sessionError}=await client.auth.getSession();
  if(sessionError||!session)throw Error("Sessão expirada. Entre novamente ou solicite outro link.");
  const {data:{user},error:userError}=await client.auth.getUser();
  if(userError||!user)throw Error("Sessão expirada. Entre novamente ou solicite outro link.");
  if(firstAccess||user.app_metadata?.must_change_password===true){
   const response=await fetch("/api/auth/first-password",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({password})});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||"Não foi possível salvar a nova senha.");
  }else{
   const {error}=await client.auth.updateUser({password});
   if(error)throw error;
  }
  onSaved();
 }
 const {error}=await client.auth.signOut();
 if(error)throw Error("Sua senha foi atualizada, mas não foi possível encerrar a sessão. Clique em Sair e voltar à tela de acesso para tentar novamente.");
}
