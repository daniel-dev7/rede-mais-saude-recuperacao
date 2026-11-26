"use client";
import {useEffect,useRef} from "react";
import type {FormEvent} from "react";
import OperatorNameEditor from "./operator-name-editor";
import AdminVoidPinControl from "./admin-void-pin-control";
import type {SupabaseClient} from "@supabase/supabase-js";

export type ManagedOperator={user_id:string;display_name:string;role:string;active:boolean};
type Props={
 open:boolean;mode:"create"|"edit";operator:ManagedOperator|null;currentUserId:string;
 client:SupabaseClient;busy:boolean;inviteName:string;inviteEmail:string;invitePassword:string;inviteRole:"admin"|"operator";
 setInviteName:(value:string)=>void;setInviteEmail:(value:string)=>void;setInvitePassword:(value:string)=>void;setInviteRole:(value:"admin"|"operator")=>void;
 onClose:()=>void;onCreate:(event:FormEvent)=>void;onSaveName:(id:string,name:string)=>Promise<void>;
 onUpdate:(id:string,changes:{role?:"admin"|"operator";active?:boolean})=>Promise<void>;
 onResetPassword:(id:string,name:string)=>void;onDelete:(id:string,name:string)=>void;
};
const founderId="bfdcf3a9-331f-4541-a5d5-94026aef5b6c";
const modules=[
 {name:"Dashboard",admin:true,operator:true},
 {name:"Pacientes",admin:true,operator:true},
 {name:"Orçamentos em aberto",admin:true,operator:true},
 {name:"Financeiro",admin:true,operator:false},
 {name:"Gestão de Usuários",admin:true,operator:false}
];
export default function AdminUserDrawer(props:Props){
 const {open,mode,operator,onClose}=props;
 const closeButton=useRef<HTMLButtonElement>(null);
 const trigger=useRef<HTMLElement|null>(null);
 const panel=useRef<HTMLElement>(null);
 const closeRef=useRef(onClose);
 const busyRef=useRef(props.busy);
 closeRef.current=onClose;busyRef.current=props.busy;
 const isEdit=mode==="edit"&&Boolean(operator);
 useEffect(()=>{
  if(!open)return;
  trigger.current=document.activeElement as HTMLElement;
  const prior=document.body.style.overflow;
  document.body.style.overflow="hidden";
  closeButton.current?.focus();
  function escape(event:KeyboardEvent){if(event.key==="Escape"&&!busyRef.current){event.preventDefault();closeRef.current()}}
  document.addEventListener("keydown",escape);
  return()=>{document.body.style.overflow=prior;document.removeEventListener("keydown",escape);trigger.current?.focus()};
 },[open]);
 function trap(event:React.KeyboardEvent){
  if(event.key!=="Tab"||!panel.current)return;
  const focusable=[...panel.current.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(el=>el.getClientRects().length>0);
  if(!focusable.length)return;
  if(event.shiftKey&&document.activeElement===focusable[0]){event.preventDefault();focusable[focusable.length-1].focus()}
  else if(!event.shiftKey&&document.activeElement===focusable[focusable.length-1]){event.preventDefault();focusable[0].focus()}
 }
 const role=isEdit?operator!.role:props.inviteRole;
 const founder=isEdit&&operator!.user_id===founderId;
 return <div className={"admin-user-overlay"+(open?" is-open":"")} aria-hidden={!open}>
  <div className="admin-user-scrim" onClick={()=>{if(!props.busy)onClose()}}/>
  <section ref={panel} className="admin-user-drawer" role={open?"dialog":undefined} aria-modal={open?"true":undefined} aria-labelledby="admin-user-drawer-title" onKeyDown={trap} inert={!open}>
   <header className="admin-user-drawer-head">
    <div><span className="eyebrow">ADMINISTRAÇÃO</span><h2 id="admin-user-drawer-title">{isEdit?"Gerenciar usuário":"Criar usuário"}</h2><p className="panel-description">{isEdit?operator!.display_name:"Cadastro e definição de acessos"}</p></div>
    <button ref={closeButton} type="button" className="icon-button" aria-label="Fechar painel" onClick={onClose} disabled={props.busy}>×</button>
   </header>
   <div className="admin-user-drawer-scroll">
    {!isEdit?<form id="admin-user-create-form" className="login-form" onSubmit={props.onCreate}>
      <label>Nome completo<input required minLength={2} maxLength={120} value={props.inviteName} onChange={e=>props.setInviteName(e.target.value)} placeholder="Nome do colaborador"/></label>
      <label>E-mail<input required type="email" value={props.inviteEmail} onChange={e=>props.setInviteEmail(e.target.value)} placeholder="usuario@empresa.com"/></label>
      <label>Senha provisória<input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={props.invitePassword} onChange={e=>props.setInvitePassword(e.target.value)} placeholder="Mínimo de 12 caracteres"/></label>
      <label>Cargo<select value={props.inviteRole} onChange={e=>props.setInviteRole(e.target.value as "admin"|"operator")}><option value="operator">Operador de Recuperação</option><option value="admin">Administrador</option></select></label>
      <p className="panel-description">Todas as unidades · A troca da senha provisória será obrigatória no primeiro acesso.</p>
     </form>:<div className="admin-user-edit-fields">
      <div><strong>Nome do usuário</strong><OperatorNameEditor name={operator!.display_name} onSave={name=>props.onSaveName(operator!.user_id,name)}/></div>
      <label>Cargo<select aria-label="Cargo do usuário" value={operator!.role} disabled={props.busy||founder} onChange={e=>void props.onUpdate(operator!.user_id,{role:e.target.value as "admin"|"operator"})}><option value="operator">Operador de Recuperação</option><option value="admin">Administrador</option></select></label>
      <label>Situação<select aria-label="Situação do usuário" value={operator!.active?"active":"inactive"} disabled={props.busy||operator!.user_id===props.currentUserId||founder} onChange={e=>void props.onUpdate(operator!.user_id,{active:e.target.value==="active"})}><option value="active">Ativo</option><option value="inactive">Inativo</option></select></label>
      {operator!.role==="admin"&&operator!.active&&(props.currentUserId===operator!.user_id||props.currentUserId===founderId)&&<AdminVoidPinControl client={props.client} adminId={operator!.user_id} name={operator!.display_name}/>}
     </div>}
    <section className="admin-user-access" aria-label="Permissões do cargo">
     <h3>Permissões de acesso</h3>
     <p className="panel-description">Acessos efetivos do cargo, protegidos pelas regras atuais do sistema. Permissões individuais por módulo ainda não estão disponíveis.</p>
     {modules.map(m=><div key={m.name} className="admin-user-access-row"><span>{m.name}</span><span className={role==="admin"?m.admin?"access-yes":"access-no":m.operator?"access-yes":"access-no"}>{(role==="admin"?m.admin:m.operator)?"Permitido":"Restrito"}</span></div>)}
     <p className="panel-description">Excluir e reiniciar atendimentos permanece exclusivo do administrador principal.</p>
    </section>
    {isEdit&&props.currentUserId===founderId&&operator!.user_id!==founderId&&<div className="admin-user-danger">
      <h3>Segurança da conta</h3>
      <button type="button" className="icon-button" onClick={()=>props.onResetPassword(operator!.user_id,operator!.display_name)}>Redefinir senha provisória</button>
      <button type="button" className="icon-button" onClick={()=>props.onDelete(operator!.user_id,operator!.display_name)}>Excluir cadastro</button>
     </div>}
   </div>
   <footer className="admin-user-drawer-footer">
    <button type="button" className="icon-button" onClick={onClose} disabled={props.busy}>Fechar</button>
    {!isEdit&&<button type="submit" form="admin-user-create-form" className="primary-btn" disabled={props.busy}>{props.busy?"Criando...":"Criar usuário"}</button>}
   </footer>
  </section>
 </div>;
}
