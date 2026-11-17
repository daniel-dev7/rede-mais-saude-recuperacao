const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-ts.cjs');
const {validQuoteDashboard}=load('lib/quote-dashboard.ts');
const {loadQuoteDashboard}=load('lib/load-quote-dashboard.ts');
const {quoteDashboardReportHtml}=load('lib/quote-dashboard-report.ts');
function harness({financial=false,fail=false,missing=false}={}){
 const units=[{id:'u-a',name:'A'},{id:'u-b',name:'B'}],calls=[];
 const entries=[
  {id:'shared',unit:'u-a',original:1000,agreed:800,paid:300,status:'partially_recovered',remaining:500,closed:0,owner:'ana-1',name:'Ana'},
  {id:'full',unit:'u-a',original:1000,agreed:700,paid:700,status:'recovered',remaining:0,closed:0,owner:'ana-2',name:'Ana'},
  {id:'shared',unit:'u-b',original:1000,agreed:900,paid:200,status:'partial_closed',remaining:0,closed:700,owner:'ana-1',name:'Ana'},
  {id:'legacy',unit:'u-b',original:1000,agreed:1000,paid:0,status:'contacted',remaining:1000,closed:0,owner:null,name:null},
  {id:'pending',unit:'u-b',original:350.25,agreed:350.25,paid:0,status:'pending',remaining:350.25,closed:0,owner:null,name:null}
 ];
 const client={from:table=>{
  let unit,offset=0;const q={select:columns=>{assert.ok(!/patient_name|phone/.test(columns));return q},eq:(key,value)=>{if(key==='unit_id')unit=value;return q},in:()=>q,gte:()=>q,lt:()=>q,order:()=>q,range:from=>{offset=from;return q},abortSignal:async()=>{
   calls.push({table,unit});const rows=entries.filter(e=>e.unit===unit);
   return {data:table==='imported_quotes'?(offset===0?rows.map(e=>({quote_id:e.id,created_at:'2026-11-10T12:00:00Z'})):[]):table==='quote_recovery'?rows.map(e=>({quote_id:e.id,status:e.status})):table==='imported_quote_amounts'?rows.map(e=>({quote_id:e.id,amount:e.original})):assert.fail('Inactive source '+table),error:null};
  }};return q;
 },rpc:(name,args)=>{assert.equal(name,'quote_settlement_totals_v2');assert.ok(args.p_quote_ids.length<=100);return {abortSignal:async()=>({data:fail?null:entries.filter(e=>e.unit===args.p_unit_id&&args.p_quote_ids.includes(e.id)).slice(0,missing?-1:undefined).map(e=>({quote_id:e.id,received_amount:e.paid,settlement_status:e.status,negotiated_amount:financial?e.original:null,remaining_amount:financial?(e.closed||e.status==='recovered'?0:e.original-e.paid):null,discount_amount:financial?(e.status==='recovered'?e.original-e.paid:0):null,closed_amount:financial&&(e.closed||e.status==='recovered')?e.original-e.paid:0,operator_id:e.owner,operator_name:e.name})),error:fail?{message:'synthetic'}:null})}}};
 return {client,units,calls,entries};
}
const start='2026-11-01',end='2026-11-12';
const response=(data,financial)=>({scope:'quotes',start,end,financial,quotes:{status:'ready',data}});
test('operators see actual receipts, partial recoveries and homonyms grouped by stable user ID',async()=>{
 const h=harness(),data=await loadQuoteDashboard(h.client,h.units,start,end,false,new AbortController().signal);
 assert.equal(data.total,5);assert.equal(data.contacted,4);assert.equal(data.recoveredCount,1);assert.equal(data.partialCount,2);assert.equal(data.recovered,1200);
 assert.deepEqual(data.operators,[{operatorId:'ana-1',name:'Ana',count:2,amount:500},{operatorId:'ana-2',name:'Ana',count:1,amount:700}]);
 assert.ok(!('potential' in data));assert.ok(!('remaining' in data));assert.ok(h.calls.every(c=>c.table!=='imported_quote_amounts'));
 assert.equal(validQuoteDashboard(response(data,false),start,end),true);
 const filtered=await loadQuoteDashboard(h.client,[h.units[0]],start,end,false,new AbortController().signal);assert.equal(filtered.recovered,1000);assert.equal(filtered.partialCount,1);
});
test('discounts and closed balances never become income or active receivables',async()=>{
 const h=harness({financial:true}),data=await loadQuoteDashboard(h.client,h.units,start,end,true,new AbortController().signal);
 assert.equal(data.potential,4350.25);assert.equal(data.recovered,1200);assert.equal(data.discountAmount,300);assert.equal(data.remaining,2050.25);assert.equal(data.closedAmount,1100);
 assert.equal(data.potential,data.recovered+data.remaining+data.closedAmount);
 assert.equal(validQuoteDashboard(response(data,true),start,end),true);
 for(const changed of [{...data,remaining:2550.25},{...data,partialCount:0},{...data,recovered:1800},{...data,operators:[...data.operators,data.operators[0]]}])assert.equal(validQuoteDashboard(response(changed,true),start,end),false);
});
test('missing receipt metadata fails explicitly instead of fabricating zeroes',async()=>{
 for(const options of [{fail:true},{missing:true}]){const h=harness(options);await assert.rejects(()=>loadQuoteDashboard(h.client,h.units,start,end,false,new AbortController().signal),/Recebimentos/)}
});
test('empty authorized unit is valid',async()=>{
 const h=harness({financial:true});h.entries.length=0;const data=await loadQuoteDashboard(h.client,h.units,start,end,true,new AbortController().signal);
 assert.equal(data.recovered,0);assert.equal(validQuoteDashboard(response(data,true),start,end),true);
});
test('report includes partial receipts, discounts and closed balances, escapes names and rejects operators',async()=>{
 const h=harness({financial:true}),data=await loadQuoteDashboard(h.client,h.units,start,end,true,new AbortController().signal);data.operators[0].name='<img src=x>';
 const body=response(data,true),html=quoteDashboardReportHtml(body,'Unidade aplicada');
 assert.ok(html.includes('1.200,00'));assert.ok(html.includes('Parcialmente recuperados'));assert.ok(html.includes('Diferença encerrada'));assert.ok(!/faltosos|cancelados/i.test(html));assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));
 assert.throws(()=>quoteDashboardReportHtml({...body,financial:false},'Todas'),/administradores/);
});
test('operator categories use original prices, reconcile totals and preserve access restrictions',async()=>{
 const h=harness({financial:true});h.entries[0].original=899;h.entries[1].original=900;h.entries[2].original=1300;
 const data=await loadQuoteDashboard(h.client,h.units,start,end,true,new AbortController().signal);
 assert.deepEqual(data.operatorCategories.map(({category,count,amount})=>({category,count,amount})),[
  {category:'Prata',count:1,amount:300},{category:'Ouro',count:1,amount:700},{category:'Diamante',count:1,amount:200}
 ]);
 assert.equal(validQuoteDashboard(response(data,true),start,end),true);
 const wrong=structuredClone(data);wrong.operatorCategories[0].amount+=1;
 assert.equal(validQuoteDashboard(response(wrong,true),start,end),false);
 const operator=harness();const restricted=await loadQuoteDashboard(operator.client,operator.units,start,end,false,new AbortController().signal);
 assert.equal(restricted.operatorCategories,undefined);
});
