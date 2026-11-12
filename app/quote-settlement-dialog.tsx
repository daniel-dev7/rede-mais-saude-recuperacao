"use client";
import {useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Quote} from '../lib/quotes';
import {moneyInput,type Settlement} from '../lib/quote-settlement';
const money=(n:number)=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const labels:Record<string,string>={negotiate:'Valor negociado alterado',receive:'Recebimento registrado',close_partial:'Recuperação parcial encerrada',reopen:'Recuperação reaberta',void_receipt:'Recebimento estornado'};
export default function QuoteSettlementDialog({client,quote,onClose,onSaved}:{client:SupabaseClient;quote:Quote;onClose:()=>void;onSaved:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),busyRef=useRef(false),pending=useRef<{key:string;id:string}|null>(null);
 const [data,setData]=useState<Settlement|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [negotiated,setNegotiated]=useState(''),[amount,setAmount]=useState(''),[reason,setReason]=useState(''),[receivedOn,setReceivedOn]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close()},[]);
 useEffect(()=>{let active=true;setError('');void(async()=>{try{
  const {data:{session}}=await client.auth.getSession();if(!session)throw Error('Sessão expirada.');
  const response=await fetch('/api/quotes/settlement?'+new URLSearchParams({unitId:quote.unitId!,quoteId:quote.id}),{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'});const body=await response.json();if(!response.ok)throw Error(body.error);
  if(active){setData(body.settlement);setNegotiated(String(body.settlement.negotiated).replace('.',','))}
 }catch(e){if(active)setError(e instanceof Error?e.message:'Falha ao consultar recebimentos.')}})();return()=>{active=false}},[client,quote.id,quote.unitId,revision]);
 async function save(action:string,payload:Record<string,unknown>){
  if(!data||busyRef.current)return;busyRef.current=true;setBusy(true);setError('');
  const key=JSON.stringify({action,payload});if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
  try{
   const {data:{session}}=await client.auth.getSession();if(!session)throw Error('Sessão expirada.');
   const response=await fetch('/api/quotes/settlement',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({unitId:quote.unitId,quoteId:quote.id,version:data.version,requestId:pending.current.id,action,payload})});
   const body=await response.json();if(!response.ok)throw Error(body.error);
   setData(body.settlement);setNegotiated(String(body.settlement.negotiated).replace('.',','));setAmount('');setReason('');pending.current=null;onSaved();
  }catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar. Tente novamente.')}finally{busyRef.current=false;setBusy(false)}
 }
 function close(){if(!busyRef.current)onClose()}
 return <dialog ref={dialog} className="quote-settlement-dialog" aria-labelledby="settlement-title" onCancel={e=>{e.preventDefault();close()}}>
  <div className="patient-head"><div><h2 id="settlement-title">Desconto e recebimentos</h2><p>{quote.code} · {quote.unitName}</p></div><button type="button" className="icon-button" disabled={busy} onClick={close}>Fechar</button></div>
  <p className="panel-description">Registre somente valores efetivamente recebidos. Estes lançamentos são manuais e não comprovam quitação no DrClick.</p>
  {error&&<div role="alert" className="notice">{error}<button type="button" className="icon-button" disabled={busy} onClick={()=>setRevision(v=>v+1)}>Recarregar recebimentos</button></div>}
  {!data?(!error&&<p role="status">Carregando recebimentos...</p>):<>
   <div className="metric-grid"><div className="metric-card"><span>Valor original</span><strong>{money(data.original)}</strong></div><div className="metric-card"><span>Valor negociado</span><strong>{money(data.negotiated)}</strong><small>Desconto: {money(data.discount)}</small></div><div className="metric-card"><span>Recebido</span><strong>{money(data.received)}</strong></div><div className="metric-card"><span>{data.closedPartial?'Restante não recuperado (encerrado)':'Saldo a receber'}</span><strong>{money(data.balance)}</strong></div></div>
   <fieldset disabled={busy} style={{border:0,padding:0,margin:'18px 0'}}><legend>Valor negociado e motivo</legend><div className="filter-bar"><label>Valor negociado<input aria-label="Valor negociado" inputMode="decimal" value={negotiated} onChange={e=>setNegotiated(e.target.value)}/></label><label>Motivo<input aria-label="Motivo da alteração" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Desconto, encerramento ou estorno"/></label><button type="button" className="primary-btn" disabled={data.closedPartial||moneyInput(negotiated)===null||reason.trim().length<3} onClick={()=>save('negotiate',{amount:moneyInput(negotiated),reason:reason.trim()})}>Salvar negociação</button></div></fieldset>
   <fieldset disabled={busy||data.closedPartial||data.balance===0} style={{border:0,padding:0,margin:'18px 0'}}><legend>Novo recebimento</legend><div className="filter-bar"><label>Valor recebido<input aria-label="Valor do recebimento" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Data do recebimento<input aria-label="Data do recebimento" type="date" value={receivedOn} onChange={e=>setReceivedOn(e.target.value)}/></label><button type="button" className="primary-btn" disabled={!moneyInput(amount)||Number(moneyInput(amount))>data.balance} onClick={()=>save('receive',{amount:moneyInput(amount),receivedOn})}>Registrar recebimento</button></div></fieldset>
   <div className="quote-view-controls"><button type="button" className="icon-button" disabled={busy||reason.trim().length<3||data.received<=0||data.balance<=0} onClick={()=>save(data.closedPartial?'reopen':'close_partial',{reason:reason.trim()})}>{data.closedPartial?'Reabrir recuperação':'Encerrar como recuperação parcial'}</button><span className="panel-description">Informe o motivo acima. Encerrar o restante não aumenta o valor recebido.</span></div>
   <h3>Recebimentos registrados</h3><div className="table-scroll"><table className="patient-table"><thead><tr><th>Data</th><th>Valor</th><th>Registrado por</th><th>Situação</th><th>Ação</th></tr></thead><tbody>{data.receipts.map(receipt=><tr key={receipt.id}><td>{receipt.received_on.split('-').reverse().join('/')}</td><td>{money(receipt.amount)}</td><td>{receipt.operator_name||'Usuário não disponível'}</td><td>{receipt.voided_at?'Estornado: '+receipt.void_reason:'Válido'}</td><td><button type="button" className="icon-button" disabled={busy||Boolean(receipt.voided_at)||reason.trim().length<3} onClick={()=>save('void_receipt',{receiptId:receipt.id,reason:reason.trim()})}>Estornar</button></td></tr>)}</tbody></table></div>{!data.receipts.length&&<p>Nenhum recebimento registrado.</p>}
   <details><summary>Histórico de alterações</summary>{data.history.map(item=><p key={item.id}>{labels[item.action]||item.action} · {item.operator_name||'Usuário não disponível'} · {new Date(item.created_at).toLocaleString('pt-BR',{timeZone:'America/Belem'})}{item.payload.reason?' · '+String(item.payload.reason):''}</p>)}</details>
  </>}
 </dialog>;
}
