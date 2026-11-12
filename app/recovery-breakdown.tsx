import {recoveryOrigins,type recoveryOriginSummary} from "../lib/recovery-origin";

export default function RecoveryBreakdown({summary,financial,loading,error,onRetry}:{summary:ReturnType<typeof recoveryOriginSummary>;financial:boolean;loading:boolean;error:string;onRetry:()=>void}){
 return <section className="surface insight-panel recovery-origin-panel" aria-label="Origem da recuperação de agendamentos" aria-busy={loading}>
  <span className="eyebrow">ORIGEM DA RECUPERAÇÃO</span><h2>Recuperação ativa e passiva</h2>
  <p className="panel-description">Ativa: reagendamento registrado pela equipe na plataforma. Passiva: reagendamento ou retorno sem esse registro, incluindo presencial, call center e mídias sociais. Abertura do WhatsApp e contato isolado não comprovam recuperação ativa.</p>
  <div className="metric-grid">{Object.entries(recoveryOrigins).filter(([key])=>key!=="unknown").map(([key,label])=>{
   const group=summary[key as keyof typeof summary];
   return <div className="metric-card" key={key}><span>{label}</span><strong className="metric-value">{loading||error?"—":group.count}</strong><div className="metric-foot">{key==="active"?"Com reagendamento registrado na plataforma":key==="passive"?"Reagendamento ou retorno por outros canais":"Histórico insuficiente para determinar a origem"}</div>{financial&&<div className="metric-foot">Valor estimado: {loading||error?"—":group.amount.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</div>}</div>;
  })}</div>
  {loading&&<p role="status" className="panel-description">Consultando a origem das recuperações...</p>}
  {error&&<div role="alert" className="notice">{error} <button type="button" className="icon-button" onClick={onRetry}>Tentar novamente</button></div>}
  <p className="panel-description">Inclui somente comparecimentos confirmados pelo DrClick, contados uma única vez por registro. Valores estimados não confirmam pagamento. O DrClick ainda não informa reagendamentos externos antes do comparecimento.</p>
 </section>;
}
