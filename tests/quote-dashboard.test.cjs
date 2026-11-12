const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-ts.cjs');
const {attributeQuoteRecoveries,validQuoteDashboard}=load('lib/quote-dashboard.ts');
const {loadQuoteDashboard}=load('lib/load-quote-dashboard.ts');
const {quoteDashboardReportHtml}=load('lib/quote-dashboard-report.ts');
const date='2026-11-10T12:00:00Z';
const quote=(id,status='recovered')=>({id,contactStatus:status});
const event=(id,quote_id,operator_id,hour=12,action='status_updated',status='recovered')=>({id,quote_id,operator_id,created_at:`2026-11-10T${hour}:00:00Z`,action,status});
test('credits the latest manual recovery once, ignores WhatsApp and reverted quotes, and keeps homonyms distinct',()=>{
 const quotes=[quote('a'),quote('b'),quote('c'),quote('d','not_recovered'),quote('legacy')];
 const events=[event('a-old','a','op-a',10),event('a-new','a','op-b',11),event('wa','a','op-c',13,'whatsapp_open_requested'),event('b','b','op-a'),event('c','c','op-b'),event('d','d','op-a')];
 const history=events.map(row=>({...row,operator_name:row.operator_id==='op-c'?'Não creditar':'Ana'}));
 assert.deepEqual(attributeQuoteRecoveries(quotes,events,history),[{operatorId:'op-b',name:'Ana',count:2},{operatorId:'op-a',name:'Ana',count:1},{operatorId:null,name:'Responsável não identificado',count:1}]);
 const ties=[event('1','x','a'),event('2','x','b')];
 assert.deepEqual(attributeQuoteRecoveries([quote('x')],ties,[]),[{operatorId:'b',name:'Usuário não disponível',count:1}]);
});
function harness({failHistory=false,failAmounts=false,mismatchCounts=false,count=2}={}){
 const units=[{id:'u-a',name:'Unidade A'},{id:'u-b',name:'Unidade B'}];
 const tables={imported_quotes:[],quote_recovery:[],imported_quote_amounts:[],quote_contact_events:[]};
 for(const unit of units)for(let i=0;i<count;i++){
  const id='shared-'+i;tables.imported_quotes.push({quote_id:id,unit_id:unit.id,created_at:date});tables.quote_recovery.push({quote_id:id,unit_id:unit.id,status:i===0?'recovered':'contacted'});tables.imported_quote_amounts.push({quote_id:id,unit_id:unit.id,amount:350.25});
  if(i===0){tables.quote_contact_events.push({...event(unit.id+'-old',id,'other',10),unit_id:unit.id},{...event(unit.id+'-new',id,'same-operator',11),unit_id:unit.id},{...event(unit.id+'-wa',id,'other',13,'whatsapp_open_requested'),unit_id:unit.id})}
 }
 const calls=[];
 function query(table,initial={}){
  let filters={...initial},inFilters={},offset=0,last=499,columns='';
  const q={select:value=>{columns=value;assert.ok(!/patient_name|phone|email/.test(value));return q},eq:(key,value)=>{filters[key]=value;return q},in:(key,values)=>{inFilters[key]=values;return q},gte:()=>q,lt:()=>q,order:()=>q,range:(from,to)=>{offset=from;last=to;return q},abortSignal:async()=>{
   calls.push({table,columns,filters:{...filters},offset});
   if(table==='history'&&failHistory)return {data:null,error:{message:'synthetic'}};
   const rows=(table==='history'?tables.quote_contact_events:tables[table]);assert.ok(rows,'Unexpected source '+table);
   return {data:rows.filter(row=>Object.entries(filters).every(([key,value])=>row[key]===value)&&Object.entries(inFilters).every(([key,values])=>values.includes(row[key]))).slice(offset,last+1).map(row=>table==='history'?{...row,operator_name:row.operator_id==='same-operator'?'Operador fictício':'Outro operador'}:row),error:null};
  }};return q;
 }
 return {units,calls,tables,client:{from:table=>query(table),rpc:(name,args)=>{
 if(name==='quote_recovery_operator_amounts')return {abortSignal:async()=>{
  if(failAmounts)return {data:null,error:{message:'synthetic'}};
  const grouped=new Map();
  for(const quote of tables.quote_recovery.filter(row=>row.unit_id===args.p_unit_id&&args.p_quote_ids.includes(row.quote_id)&&row.status==='recovered')){
   const price=tables.imported_quote_amounts.find(row=>row.unit_id===quote.unit_id&&row.quote_id===quote.quote_id);if(!price)continue;
   const events=tables.quote_contact_events.filter(row=>row.unit_id===quote.unit_id&&row.quote_id===quote.quote_id&&row.action==='status_updated'&&row.status==='recovered').sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id.localeCompare(a.id));
   const id=events[0]?.operator_id??null,entry=grouped.get(id)||{operator_id:id,recovered_count:0,amount:0};entry.recovered_count++;entry.amount+=price.amount;grouped.set(id,entry);
  }
  const data=[...grouped.values()];if(mismatchCounts&&data.length)data[0].recovered_count++;
  return {data,error:null};
 }};
 assert.equal(name,'quote_activity_history');assert.ok(args.p_quote_ids.length<=100);return query('history',{unit_id:args.p_unit_id}).in('quote_id',args.p_quote_ids)}}};
}
test('operator sees the whole authorized team, with only recovered values and no appointment sources, and duplicate IDs across units count separately',async()=>{
 const h=harness();const data=await loadQuoteDashboard(h.client,h.units,'2026-11-01','2026-11-12',false,new AbortController().signal);
 assert.equal(data.total,4);assert.equal(data.contacted,4);assert.equal(data.recoveredCount,2);
 assert.deepEqual(data.operators,[{operatorId:'same-operator',name:'Operador fictício',count:2,amount:700.5}]);
 assert.equal('potential' in data,false);assert.equal(data.recovered,700.5);assert.equal('remaining' in data,false);assert.equal('potential' in data.daily[0],false);
 assert.ok(h.calls.every(call=>call.table!=='imported_quote_amounts'));
 const body={scope:'quotes',financial:false,start:'2026-11-01',end:'2026-11-12',quotes:{status:'ready',data}};
 assert.equal(validQuoteDashboard(body,body.start,body.end),true);
 const one=harness();const filtered=await loadQuoteDashboard(one.client,[one.units[0]],body.start,body.end,false,new AbortController().signal);
 assert.equal(filtered.recoveredCount,1);assert.ok(one.calls.every(call=>call.filters.unit_id==='u-a'));
});
test('administrator values contain only quote recovery and match daily and operator totals',async()=>{
 const h=harness();const data=await loadQuoteDashboard(h.client,h.units,'2026-11-01','2026-11-12',true,new AbortController().signal);
 assert.equal(data.potential,1401);assert.equal(data.recovered,700.5);assert.equal(data.remaining,700.5);
 assert.equal(data.daily[0].recoveredCount,2);assert.equal(data.daily[0].recovered,700.5);
 assert.equal(data.operators.reduce((sum,row)=>sum+row.count,0),data.recoveredCount);
});
test('history failure is an error, never a fabricated zero recovery',async()=>{
 const h=harness({failHistory:true});await assert.rejects(()=>loadQuoteDashboard(h.client,h.units,'2026-11-01','2026-11-12',false,new AbortController().signal),/attribution/);
});
test('empty data is valid; mismatched, duplicated and out-of-period aggregates are rejected',async()=>{
 const h=harness({count:0}),data=await loadQuoteDashboard(h.client,h.units,'2026-11-01','2026-11-12',true,new AbortController().signal);
 const body={scope:'quotes',financial:true,start:'2026-11-01',end:'2026-11-12',quotes:{status:'ready',data}};
 assert.equal(validQuoteDashboard(body,body.start,body.end),true);
 for(const changed of [{...data,recoveredCount:1},{...data,operators:[{operatorId:'x',name:'X',count:1}]},{...data,daily:[{day:'2026-10-30',total:0,contacted:0,recoveredCount:0,potential:0,recovered:0}]}])assert.equal(validQuoteDashboard({...body,quotes:{status:'ready',data:changed}},body.start,body.end),false);
 assert.equal(validQuoteDashboard({...body,quotes:{status:'error',error:'Indisponível'}},body.start,body.end),true);
});
test('administrative report contains only budgets and escapes operator names',async()=>{
 const h=harness(),data=await loadQuoteDashboard(h.client,h.units,'2026-11-01','2026-11-12',true,new AbortController().signal);data.operators[0].name='<img src=x onerror=alert(1)>';
 const body={scope:'quotes',financial:true,start:'2026-11-01',end:'2026-11-12',quotes:{status:'ready',data}};
 const html=quoteDashboardReportHtml(body,'Unidade aplicada');
 assert.ok(html.includes('Unidade aplicada'));assert.ok(html.includes('700,50'));assert.ok(html.includes('Orçamentos recuperados por operador'));
 assert.ok(!/faltosos|cancelados/i.test(html));assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));
 assert.throws(()=>quoteDashboardReportHtml({...body,financial:false},'Todas'),/administradores/);
});

test('operator attribution paginates long histories and counts a quote only once',async()=>{
 const h=harness();
 for(let i=0;i<505;i++)h.tables.quote_contact_events.push({...event('extra-'+String(i).padStart(4,'0'),'shared-0','extra-operator',14),unit_id:'u-a'});
 const data=await loadQuoteDashboard(h.client,[h.units[0]],'2026-11-01','2026-11-12',false,new AbortController().signal);
 assert.deepEqual(data.operators,[{operatorId:'extra-operator',name:'Outro operador',count:1,amount:350.25}]);
 assert.ok(h.calls.some(call=>call.table==='quote_contact_events'&&call.offset===500));
 assert.ok(h.calls.some(call=>call.table==='history'&&call.offset===500));
});

test('missing or changed recovered valuations fail explicitly instead of returning a false zero',async()=>{
 for(const options of [{failAmounts:true},{mismatchCounts:true}]){
  const h=harness(options);await assert.rejects(()=>loadQuoteDashboard(h.client,h.units,'2026-11-01','2026-11-12',false,new AbortController().signal),/amounts unavailable|attribution changed/);
 }
 const h=harness();h.tables.imported_quote_amounts.length=0;
 await assert.rejects(()=>loadQuoteDashboard(h.client,h.units,'2026-11-01','2026-11-12',false,new AbortController().signal),/attribution changed/);
});
test('operator amount totals retain cents across units and never contain unrecovered values',async()=>{
 const h=harness();h.tables.imported_quote_amounts.forEach((row,i)=>row.amount=i===0?300.01:i===2?400.02:99999);
 const data=await loadQuoteDashboard(h.client,h.units,'2026-11-01','2026-11-12',false,new AbortController().signal);
 assert.equal(data.recovered,700.03);assert.equal(data.operators[0].amount,700.03);
 const body={scope:'quotes',financial:false,start:'2026-11-01',end:'2026-11-12',quotes:{status:'ready',data}};
 assert.equal(validQuoteDashboard(body,body.start,body.end),true);
 assert.equal(validQuoteDashboard({...body,quotes:{status:'ready',data:{...data,recovered:99999}}},body.start,body.end),false);
});
