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
