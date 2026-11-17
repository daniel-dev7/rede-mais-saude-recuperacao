const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-ts.cjs');
const {quoteSummary}=load('lib/quote-summary.ts');
const {moneyInput,validSettlementOperation}=load('lib/quote-settlement.ts');
test('R$1000 original with R$300 paid reports only actual receipts',()=>{
 const q={id:'fake',amount:1000,negotiatedAmount:1000,receivedAmount:300,remainingAmount:700,discountAmount:0,closedAmount:0,contactStatus:'partially_recovered'};
 const s=quoteSummary([q],true);assert.equal(s.recoveredAmount,300);assert.equal(s.partialCount,1);assert.equal(s.recoveredCount,0);assert.equal(s.remainingAmount,700);assert.equal(s.discountAmount,0);
 const closed=quoteSummary([{...q,remainingAmount:0,closedAmount:700,contactStatus:'partial_closed'}],true);assert.equal(closed.recoveredAmount,300);assert.equal(closed.closedAmount,700);assert.equal(closed.remainingAmount,0);
 const noReceipt=quoteSummary([{id:'legacy',amount:1000,contactStatus:'recovered'}],true);assert.equal(noReceipt.recoveredAmount,0);assert.equal(noReceipt.recoveredCount,0);
});
test('money and dates reject extra decimals, negative values and impossible dates',()=>{
 assert.equal(moneyInput('300,25'),300.25);assert.equal(moneyInput('0'),0);
 for(const value of ['-1','1.001','1.000,00','NaN','Infinity',''])assert.equal(moneyInput(value),null);
 assert.equal(validSettlementOperation('receive',{amount:300.25,receivedOn:'2026-11-12'}),true);
 for(const payload of [{amount:0,receivedOn:'2026-11-12'},{amount:1.001,receivedOn:'2026-11-12'},{amount:1,receivedOn:'2026-02-30'}])assert.equal(validSettlementOperation('receive',payload),false);
 assert.equal(validSettlementOperation('close_partial',{reason:'x'}),false);
});
test('settlement endpoint validates units, amounts, conflicts and idempotent request IDs',async()=>{
 const unit='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',requestId='00000000-0000-4000-8000-000000000003';let error=null,denied=false;const calls=[];
 const route=load('app/api/quotes/settlement/route.ts',{'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'../../../../lib/contact-access':{contactAccess:async()=>denied?{error:'Expired',status:401}:{units:[{id:unit}],client:{rpc:async(name,args)=>{calls.push({name,args});return {data:{received:300},error}}}}}});
 const post=overrides=>route.POST(new Request('https://local.invalid/api/quotes/settlement',{method:'POST',body:JSON.stringify({unitId:unit,quoteId:id,requestId,version:1,action:'receive',payload:{amount:300,receivedOn:'2026-11-12'},...overrides})}));
 assert.equal((await post({})).status,200);assert.equal(calls[0].args.p_request_id,requestId);assert.equal(calls[0].args.p_expected_version,1);
 assert.equal((await post({payload:{amount:0}})).status,400);assert.equal((await post({unitId:requestId})).status,403);assert.equal(calls.length,1);
 error={code:'40001'};assert.equal((await post({})).status,409);error={code:'22023'};assert.equal((await post({})).status,400);error={code:'42501'};assert.equal((await post({})).status,403);
 denied=true;assert.equal((await post({})).status,401);
});

test('finalization requires an explicit valid outcome and reason; negotiation is retired',()=>{
 for(const outcome of ['discount','partial'])assert.equal(validSettlementOperation('finalize',{outcome,reason:'Paciente concluiu'}),true);
 for(const payload of [{outcome:'discount',reason:''},{outcome:'other',reason:'Teste'},{reason:'Teste'}])assert.equal(validSettlementOperation('finalize',payload),false);
 assert.equal(validSettlementOperation('negotiate',{amount:800,reason:'Teste'}),false);
 assert.equal(validSettlementOperation('close_partial',{reason:'Teste'}),false);
});

test('single confirmation validates total, outcome and reason; negative outcome requires reason',()=>{
 assert.equal(validSettlementOperation('confirm_recovery',{amount:300,outcome:'partial',reason:'Procedimentos realizados'}),true);
 for(const payload of [{amount:0,outcome:'partial',reason:'Teste'},{amount:300,outcome:'other',reason:'Teste'},{amount:300,outcome:'discount',reason:''}])assert.equal(validSettlementOperation('confirm_recovery',payload),false);
 assert.equal(validSettlementOperation('not_recovered',{reason:'Sem resposta'}),true);
 assert.equal(validSettlementOperation('not_recovered',{reason:''}),false);
});
