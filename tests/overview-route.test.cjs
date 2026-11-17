const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-ts.cjs');
const unit={id:'unit-test',name:'Unidade fictícia'},other={id:'unit-other',name:'Outra unidade fictícia'};
test('overview validates filters, honors authorized units and role, and isolates failed sources',async()=>{
 const calls=[];let financial=false,denied=false;
 const route=load('app/api/analytics/overview/route.ts',{'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'../../../../lib/contact-access':{contactAccess:async()=>denied?{error:'Denied',status:403}:{client:{},units:[unit,other],financial}},'../../../../lib/load-overview':{loadOverviewAppointments:async(client,units,start,end,money,kind)=>{calls.push({units,money,kind});if(kind==='cancelled')throw Error('SENSITIVE');return {total:0}},loadOverviewQuotes:async(client,units,start,end,money)=>{calls.push({units,money,kind:'quotes'});return {total:0}}}});
 const get=params=>route.GET(new Request('https://local.invalid/api/analytics/overview?'+new URLSearchParams({start:'2026-10-01',end:'2026-10-15',...params})));
 assert.equal((await get({start:'2026-02-30'})).status,400);assert.equal((await get({end:'2028-01-01'})).status,400);assert.equal(calls.length,0);
 assert.equal((await get({unit:'Unassigned'})).status,403);assert.equal(calls.length,0);
 const response=await get({unit:unit.name});const body=await response.json();assert.equal(body.financial,false);assert.ok(calls.every(call=>call.units.length===1&&call.units[0].id===unit.id&&!call.money));
 assert.equal(body.cancelled.status,'error');assert.equal('data' in body.cancelled,false);assert.equal(body.missed.status,'ready');assert.equal(JSON.stringify(body).includes('SENSITIVE'),false);
 financial=true;await get({});assert.ok(calls.slice(-3).every(call=>call.money&&call.units.length===2));
 denied=true;const before=calls.length;assert.equal((await get({})).status,403);assert.equal(calls.length,before);
});
test('loader reads every page per unit, avoids patient columns and never requests money for operators',async()=>{
 const calls=[];
 const {loadOverviewAppointments}=load('lib/load-overview.ts');
 const client={from:table=>{
  let offset=0,selectedUnit,columns='';const q={select:value=>{columns=value;return q},eq:(column,value)=>{selectedUnit=value;return q},gte:()=>q,lt:()=>q,order:()=>q,range:from=>{offset=from;return q},abortSignal:async()=>{
   calls.push({table,columns,offset,unit:selectedUnit});assert.ok(!/patient_name|phone/.test(columns));
   const length=selectedUnit===unit.id?601:1;
   return {data:Array.from({length:Math.max(0,Math.min(500,length-offset))},(_,i)=>({id:selectedUnit+'-'+(offset+i),external_id:'external-'+(offset+i),specialty:'Consulta',category_name:null,item_name:null,appointment_at:'2026-10-15T12:00:00Z',status:'pending'})),error:null};
  }};return q;
 },rpc:()=>assert.fail('Operator finance/history RPC was not required for pending rows')};
 const data=await loadOverviewAppointments(client,[unit,other],'2026-10-01','2026-10-15',false,'missed',new AbortController().signal);
 assert.equal(data.total,602);assert.equal(data.units[0].count,601);assert.equal(data.units[1].count,1);assert.equal('potential' in data,false);assert.ok(calls.some(call=>call.offset===500));
});
test('quote overview counts only manual recovered status as recovery in every permitted unit',async()=>{
 const {loadOverviewQuotes}=load('lib/load-overview.ts');
 const statuses=['pending','contacted','no_response','recovered','not_recovered'];
 const client={from:table=>{
  let offset=0;const q={select:()=>q,eq:()=>q,gte:()=>q,lt:()=>q,order:()=>q,in:()=>q,range:from=>{offset=from;return q},abortSignal:async()=>({data:table==='imported_quotes'?(offset===0?statuses.map((_,i)=>({quote_id:'original-'+i,created_at:'2026-10-10T12:00:00Z'})):[]):table==='quote_recovery'?statuses.map((status,i)=>({quote_id:'original-'+i,status})):statuses.map((_,i)=>({quote_id:'original-'+i,amount:300+i})),error:null})};return q;
 },rpc:(name,args)=>{assert.equal(name,'quote_settlement_totals_v2');return {abortSignal:async()=>({data:args.p_quote_ids.map((id,i)=>({quote_id:id,received_amount:i===3?303:0,settlement_status:statuses[i],negotiated_amount:300+i,remaining_amount:i===3?0:300+i,discount_amount:0,closed_amount:0,operator_id:i===3?'synthetic':null,operator_name:'Fictício'})),error:null})}}};
 const signal=new AbortController().signal;
 const admin=await loadOverviewQuotes(client,[unit,other],'2026-10-01','2026-10-15',true,signal);
 assert.equal(admin.total,10);assert.equal(admin.contacted,8);assert.equal(admin.recoveredCount,2);assert.equal(admin.recovered,606);assert.equal(admin.potential,3020);assert.equal(admin.remaining,2414);
 assert.equal(admin.daily[0].recovered,606);assert.equal(admin.daily[0].recoveredCount,2);
 const operator=await loadOverviewQuotes(client,[other],'2026-10-01','2026-10-15',false,signal);
 assert.equal(operator.recoveredCount,1);assert.equal(operator.contacted,4);
 assert.equal('recovered' in operator,false);assert.equal('potential' in operator,false);
});
test('quote-only dashboard never loads missed or cancelled sources and preserves access restrictions',async()=>{
 const calls=[];let denied=false,failure=false;
 const route=load('app/api/analytics/overview/route.ts',{'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'../../../../lib/contact-access':{contactAccess:async()=>denied?{error:'Denied',status:403}:{client:{},units:[unit,other],financial:false}},'../../../../lib/load-overview':{loadOverviewAppointments:()=>assert.fail('Inactive source queried'),loadOverviewQuotes:()=>assert.fail('Legacy aggregate queried')},'../../../../lib/load-quote-dashboard':{loadQuoteDashboard:async(client,units,start,end,money)=>{calls.push({units,money});if(failure)throw Error('SENSITIVE');return {total:0}}}});
 const get=selection=>route.GET(new Request('https://local.invalid/api/analytics/overview?'+new URLSearchParams({scope:'quotes',start:'2026-11-01',end:'2026-11-12',unit:selection})));
 const response=await get(unit.name),body=await response.json();assert.equal(response.status,200);assert.equal(body.scope,'quotes');assert.equal('missed' in body,false);assert.equal('cancelled' in body,false);assert.deepEqual(calls[0],{units:[unit],money:false});
 assert.equal((await get('Unassigned')).status,403);
 failure=true;const failed=await (await get('Todas')).json();assert.equal(failed.quotes.status,'error');assert.ok(!JSON.stringify(failed).includes('SENSITIVE'));
 denied=true;assert.equal((await get('Todas')).status,403);
});
test('daily operator receipts use the selected units and dates and degrade independently',async()=>{
 const calls=[];let financial=true,fail=false;
 const rows=[{day:'2026-11-11',operatorId:'operator-a',name:'Equipe fictícia',amount:174}];
 const client={rpc:(name,args)=>{
  calls.push({name,args});
  return {abortSignal:async()=>fail?{error:{message:'private detail'}}:{data:rows}};
 }};
 const route=load('app/api/analytics/overview/route.ts',{
  'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},
  '../../../../lib/contact-access':{contactAccess:async()=>({client,units:[unit,other],financial})},
  '../../../../lib/load-quote-dashboard':{loadQuoteDashboard:async()=>({total:0})}
 });
 const get=()=>route.GET(new Request('https://local.invalid/api/analytics/overview?'+new URLSearchParams({
  scope:'quotes',start:'2026-11-01',end:'2026-11-12',unit:unit.name
 })));
 const body=await (await get()).json();
 assert.deepEqual(calls[0],{name:'quote_operator_daily_receipts',args:{p_unit_ids:[unit.id],p_start:'2026-11-01',p_end:'2026-11-12'}});
 assert.deepEqual(body.operatorReceipts,{status:'ready',rows});
 fail=true;
 const unavailable=await (await get()).json();
 assert.deepEqual(unavailable.operatorReceipts,{status:'error'});
 assert.equal(unavailable.quotes.status,'ready');
 financial=false;
 assert.equal('operatorReceipts' in await (await get()).json(),false);
 assert.equal(calls.length,2);
});
