import type {Quote} from './quotes';
export type Receipt={id:string;amount:number;received_on:string;created_at:string;operator_name:string|null;voided_at:string|null;void_reason:string|null};
export type Settlement={original:number;negotiated:number;received:number;balance:number;discount:number;closedPartial:boolean;closureKind?:"discount"|"partial"|"paid"|null;version:number;status:string;receipts:Receipt[];history:{id:string;action:string;payload:Record<string,unknown>;created_at:string;operator_name:string|null}[]};
export type SettlementTotal={recovery_reason?:string|null;recovery_outcome?:"discount"|"partial"|"paid"|null;quote_id:string;received_amount:number|string;negotiated_amount:number|string|null;remaining_amount:number|string|null;discount_amount:number|string|null;closed_amount:number|string;settlement_status:string;operator_id:string|null;operator_name:string|null};
export const receiptStatuses=['recovered','partially_recovered','partial_closed'];
export function applySettlementTotal(quote:Quote,row:SettlementTotal){
 const amount=Number(row.received_amount);if(!Number.isFinite(amount)||amount<0)throw Error('Invalid receipt total');
 if(row.negotiated_amount!==null&&![row.negotiated_amount,row.remaining_amount,row.discount_amount,row.closed_amount].every(v=>v!==null&&Number.isFinite(Number(v))&&Number(v)>=0))throw Error('Invalid settlement totals');
 return {...quote,nonRecoveryReason:row.recovery_reason??null,recoveryOutcome:row.recovery_outcome??null,contactStatus:row.settlement_status,receivedAmount:amount,...(row.negotiated_amount!==null?{negotiatedAmount:Number(row.negotiated_amount),remainingAmount:Number(row.remaining_amount),discountAmount:Number(row.discount_amount),closedAmount:Number(row.closed_amount)}:{}),recoveryOperatorId:row.operator_id,recoveryOperatorName:row.operator_name};
}
export function moneyInput(value:string):number|null{
 const normalized=value.trim().replace(',','.');if(!/^\d+(?:\.\d{1,2})?$/.test(normalized))return null;
 const amount=Number(normalized);return Number.isFinite(amount)&&amount<=999999999999?amount:null;
}
export function validSettlementOperation(action:unknown,payload:unknown):boolean{
 if(!payload||typeof payload!=='object'||Array.isArray(payload))return false;
 const p=payload as Record<string,unknown>,reason=typeof p.reason==='string'&&p.reason.trim().length>=3&&p.reason.trim().length<=500;
 const money=typeof p.amount==='number'&&Number.isFinite(p.amount)&&p.amount>=0&&p.amount<=999999999999&&Math.abs(p.amount*100-Math.round(p.amount*100))<0.00001;
 if(action==='confirm_recovery')return money&&Number(p.amount)>0&&reason&&['discount','partial','paid'].includes(String(p.outcome));
 if(action==='not_recovered')return reason;
 if(action==='finalize')return reason&&(p.outcome==='discount'||p.outcome==='partial');
 if(action==='receive')return money&&Number(p.amount)>0&&typeof p.receivedOn==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(p.receivedOn)&&Number.isFinite(Date.parse(p.receivedOn))&&new Date(p.receivedOn).toISOString().slice(0,10)===p.receivedOn;
 if(action==='reopen')return reason;
 if(action==='void_receipt')return reason&&typeof p.receiptId==='string'&&/^[a-f0-9-]{36}$/i.test(p.receiptId);
 return false;
}
export async function loadSettlementTotals(client:import('@supabase/supabase-js').SupabaseClient,quotes:Quote[],unitId:string,signal?:AbortSignal){
 for(let i=0;i<quotes.length;i+=100){
  const batch=quotes.slice(i,i+100);let query=client.rpc('quote_settlement_totals_v2',{p_unit_id:unitId,p_quote_ids:batch.map(q=>q.id)});if(signal)query=query.abortSignal(signal);
  const {data,error}=await query;if(error||!Array.isArray(data)||data.length!==batch.length)throw Error('Recebimentos indisponíveis.');
  const byId=new Map((data as SettlementTotal[]).map(row=>[row.quote_id,row]));
  for(const q of batch){const row=byId.get(q.id);if(!row)throw Error('Resumo de recebimentos incompleto.');Object.assign(q,applySettlementTotal(q,row))}
 }
}
