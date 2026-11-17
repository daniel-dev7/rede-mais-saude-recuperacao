"use client";
import VoidReceiptAuthorization from "./void-receipt-authorization";
import {useEffect,useRef,useState} from 'react';
import {X,Wallet,ReceiptText,History,Info,Check,ArrowDownToLine} from 'lucide-react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Quote} from '../lib/quotes';
import {moneyInput,type Settlement,type Receipt} from '../lib/quote-settlement';
const money=(n:number)=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const labels:Record<string,string>={reset_contact:'Atendimento excluído e reiniciado pelo administrador principal',finalize:'Recuperação finalizada',negotiate:'Valor negociado alterado (histórico)',receive:'Recebimento registrado',close_partial:'Recuperação parcial encerrada',reopen:'Recuperação reaberta',void_receipt:'Recebimento estornado'};
export default function QuoteSettlementDialog({client,quote,onClose,onSaved}:{client:SupabaseClient;quote:Quote;onClose:()=>void;onSaved:()=>void}){
 const [voidReceipt,setVoidReceipt]=useState<Receipt|null>(null);
 const dialog=useRef<HTMLDialogElement>(null),busyRef=useRef(false),pending=useRef<{key:string;id:string}|null>(null);
 const [data,setData]=useState<Settlement|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [outcome,setOutcome]=useState('discount'),[amount,setAmount]=useState(''),[reason,setReason]=useState(''),[receivedOn,setReceivedOn]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close()},[]);
 useEffect(()=>{let active=true;setError('');void(async()=>{try{
  const {data:{session}}=await client.auth.getSession();if(!session)throw Error('Sessão expirada.');
  const response=await fetch('/api/quotes/settlement?'+new URLSearchParams({unitId:quote.unitId!,quoteId:quote.id}),{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'});const body=await response.json();if(!response.ok)throw Error(body.error);
  if(active){setData(body.settlement)}
 }catch(e){if(active)setError(e instanceof Error?e.message:'Falha ao consultar recebimentos.')}})();return()=>{active=false}},[client,quote.id,quote.unitId,revision]);
 async function save(action:string,payload:Record<string,unknown>){
  if(!data||busyRef.current)return;busyRef.current=true;setBusy(true);setError('');
  const key=JSON.stringify({action,payload});if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
  try{
   const {data:{session}}=await client.auth.getSession();if(!session)throw Error('Sessão expirada.');
   const response=await fetch('/api/quotes/settlement',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({unitId:quote.unitId,quoteId:quote.id,version:data.version,requestId:pending.current.id,action,payload})});
   const body=await response.json();if(!response.ok)throw Error(body.error);
   setData(body.settlement);setAmount('');setReason('');setVoidReceipt(null);pending.current=null;onSaved();
  }catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar. Tente novamente.')}finally{busyRef.current=false;setBusy(false)}
 }
 function close(){if(!busyRef.current)onClose()}
 const progress=data&&data.original>0?Math.min(100,data.received/data.original*100):0;
 const status=data?.closedPartial?(data.closureKind==='discount'?'Com desconto · finalizado':data.closureKind==='paid'?'Pagamento concluído':'Parcialmente pago · finalizado'):data?.received?'Em atendimento · com recebimento':'Aguardando recebimento';
 return <dialog ref={dialog} className="quote-settlement-dialog" aria-labelledby="settlement-title" onCancel={e=>{e.preventDefault();close()}}>
  <header className="settlement-header"><div className="settlement-heading"><span className="settlement-heading-icon"><Wallet size={23} aria-hidden="true"/></span><div><span className="settlement-eyebrow">RECUPERAÇÃO DE ORÇAMENTO</span><h2 id="settlement-title">Recebimentos e recuperação</h2><p>Orçamento {quote.code} <span aria-hidden="true">·</span> {quote.unitName}</p></div></div><button type="button" className="settlement-close" aria-label="Fechar" disabled={busy} onClick={close}><X size={20} aria-hidden="true"/></button></header>
  <div className="settlement-body">
   {error&&<div role="alert" className="notice">{error}<button type="button" className="icon-button" disabled={busy} onClick={()=>setRevision(v=>v+1)}>Recarregar recebimentos</button></div>}
   {!data?(!error&&<p className="settlement-loading" role="status">Carregando recebimentos...</p>):<>
    <div className="settlement-overview-heading"><h3>Resumo do orçamento</h3><span className={'settlement-status'+(data.received>0?' has-receipt':'')}>{data.status==='recovered'&&<Check size={13} aria-hidden="true"/>}{status}</span></div>
    <div className="settlement-summary receipt-only-summary">
     <div className="settlement-stat"><span>Valor original</span><strong>{money(data.original)}</strong><small>Valor total importado</small></div>
     <div className="settlement-stat settlement-stat-received"><span>Recebido</span><strong>{money(data.received)}</strong><small>Recebimentos válidos</small></div>
     <div className="settlement-stat"><span>Diferença para o valor total</span><strong>{money(data.balance)}</strong><small>{data.closedPartial?'Não conta como recebido':'Não representa uma cobrança confirmada'}</small></div>
    </div>
    <div className="settlement-progress"><div><span>Percentual do orçamento recebido</span><strong>{progress.toLocaleString('pt-BR',{maximumFractionDigits:1})}%</strong></div><div className="settlement-progress-track" role="progressbar" aria-label="Percentual do orçamento recebido" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><span style={{width:progress+'%'}}/></div></div>
    <div className="settlement-form-grid receipt-only-form">
     <fieldset disabled={busy||data.closedPartial||data.balance===0} className="settlement-section settlement-section-receive"><legend><ArrowDownToLine size={18} aria-hidden="true"/>Novo recebimento</legend><p className="settlement-section-help">Informe a parcela efetivamente recebida.</p><div className="settlement-fields settlement-fields-pair"><label>Valor recebido<span className="settlement-currency-input"><span aria-hidden="true">R$</span><input aria-label="Valor do recebimento" inputMode="decimal" placeholder="0,00" value={amount} onChange={e=>setAmount(e.target.value)}/></span></label><label>Data do recebimento<input aria-label="Data do recebimento" type="date" value={receivedOn} onChange={e=>setReceivedOn(e.target.value)}/></label></div><button type="button" className="settlement-button settlement-button-primary" disabled={!moneyInput(amount)||Number(moneyInput(amount))>data.balance} onClick={()=>save('receive',{amount:moneyInput(amount),receivedOn})}><Check size={17} aria-hidden="true"/>Registrar recebimento</button></fieldset>
    </div>
    <section className="settlement-records" aria-labelledby="settlement-records-title"><div className="settlement-section-heading"><div><ReceiptText size={19} aria-hidden="true"/><h3 id="settlement-records-title">Recebimentos registrados</h3></div><span>{data.receipts.filter(r=>!r.voided_at).length} válidos</span></div>
     {data.receipts.length?<div className="settlement-table-scroll"><table className="settlement-table"><thead><tr><th>Data</th><th>Valor</th><th>Registrado por</th><th>Situação</th><th>Ação</th></tr></thead><tbody>{data.receipts.map(receipt=><tr key={receipt.id}><td>{receipt.received_on.split('-').reverse().join('/')}</td><td className="settlement-receipt-value">{money(receipt.amount)}</td><td>{receipt.operator_name||'Usuário não disponível'}</td><td><span className={'settlement-receipt-status'+(receipt.voided_at?' is-void':'')}>{receipt.voided_at?'Estornado':'Válido'}</span>{receipt.voided_at&&<small className="settlement-void-reason">{receipt.void_reason}</small>}</td><td><button type="button" className="settlement-text-button" disabled={busy||Boolean(receipt.voided_at)} onClick={()=>setVoidReceipt(receipt)}>Estornar</button></td></tr>)}</tbody></table></div>:<div className="settlement-empty"><span><ReceiptText size={25} aria-hidden="true"/></span><div><strong>Nenhum recebimento registrado</strong><p>As parcelas adicionadas aparecerão aqui, com data e responsável.</p></div></div>}
    </section>
    {voidReceipt&&<VoidReceiptAuthorization key={voidReceipt.id} client={client} unitId={quote.unitId!} quoteId={quote.id} receipt={voidReceipt} version={data.version} onCancel={()=>setVoidReceipt(null)} onReload={()=>{setVoidReceipt(null);setRevision(v=>v+1)}} onBusy={value=>{busyRef.current=value;setBusy(value)}} onSaved={value=>{setData(value);setVoidReceipt(null);setReason('');onSaved()}}/>}
    <section className="settlement-section settlement-finalize" aria-labelledby="finalize-title"><h3 id="finalize-title">{data.closedPartial?'Acompanhamento finalizado':'Finalizar recuperação'}</h3><p className="settlement-section-help">{data.closedPartial?'Para corrigir um recebimento, use Estornar. Para continuar o acompanhamento parcial, informe o motivo e reabra.':'Se ainda espera novas parcelas, mantenha o atendimento aberto. Finalize quando não houver mais recebimentos previstos.'}</p>{data.balance>0&&<><div className="settlement-fields settlement-fields-pair">{!data.closedPartial&&<label>Resultado da recuperação<select value={outcome} disabled={busy} onChange={e=>setOutcome(e.target.value)}><option value="discount">Com desconto</option><option value="partial">Parcialmente pago</option></select></label>}<label>{data.closedPartial?'Motivo da reabertura':'Motivo da finalização'}<input value={reason} disabled={busy} minLength={3} maxLength={500} onChange={e=>setReason(e.target.value)} placeholder="Descreva o motivo (mínimo de 3 caracteres)"/></label></div>{!data.closedPartial&&data.received<=0&&<p className="settlement-section-help">Registre um recebimento antes de finalizar.</p>}{reason.trim().length<3&&<p className="settlement-section-help">Preencha o motivo para habilitar o botão.</p>}<button type="button" className="settlement-button settlement-button-primary" disabled={busy||reason.trim().length<3||(!data.closedPartial&&data.received<=0)} onClick={()=>save(data.closedPartial?'reopen':'finalize',{reason:reason.trim(),...(!data.closedPartial?{outcome}:{})})}>{data.closedPartial?'Reabrir acompanhamento':'Finalizar recuperação'}</button></>}</section>
    <details className="settlement-history"><summary><History size={17} aria-hidden="true"/>Histórico de alterações</summary>{data.history.length?data.history.map(item=><div className="settlement-history-item" key={item.id}><strong>{labels[item.action]||item.action}</strong><span>{item.operator_name||'Usuário não disponível'} · {new Date(item.created_at).toLocaleString('pt-BR',{timeZone:'America/Belem'})}</span>{Boolean(item.payload.approvedByName)&&<p>Autorizado por {String(item.payload.approvedByName)}</p>}{item.action==='finalize'&&<p>Resultado: {item.payload.outcome==='discount'?'Com desconto':'Parcialmente pago'}</p>}{Boolean(item.payload.reason)&&<p>{String(item.payload.reason)}</p>}</div>):<p className="settlement-section-help">Nenhuma alteração registrada.</p>}</details>
   </>}
   <div className="settlement-disclaimer"><Info size={16} aria-hidden="true"/><p>Lançamentos manuais. Registre somente valores efetivamente recebidos; não há confirmação automática de quitação no DrClick.</p></div>
  </div>
 </dialog>;
}
