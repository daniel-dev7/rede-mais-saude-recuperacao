const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const clinic='00000000-0000-4000-8000-000000000001';
const quoteId='00000000-0000-4000-8000-000000000002';

test('kanban includes contacted quotes beyond list pagination and batches history safely',async()=>{
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fake'});
 const stored=Array.from({length:105},(_,i)=>({quote_id:`00000000-0000-4000-8000-${String(i+10).padStart(12,'0')}`,code:`SYN-${i}`,patient_id:null,patient_name:'Paciente fictício',phone:null,created_at:'2026-10-10T12:00:00Z',item_count:1}));
 const contacted=stored.at(-1).quote_id,batches=[];
 const client={auth:{getUser:async()=>({data:{user:{id:'synthetic',app_metadata:{}}},error:null})},from:table=>{
  let offset=0;
  const q={select:()=>q,eq:()=>q,in:()=>q,gte:()=>q,lt:()=>q,order:()=>q,range:from=>{offset=from;return q},maybeSingle:async()=>({data:table==='operator_profiles'?{active:true,role:'operator'}:table==='clinic_units'?{id:'unit-test'}:{unit_id:'unit-test'},error:null}),then:resolve=>resolve({data:table==='imported_quotes'?(offset===0?stored:[]):table==='quote_recovery'?[{quote_id:contacted,status:'contacted'}]:[],error:null})};return q;
 },rpc:(name,args)=>{
  assert.equal(name,'quote_activity_history');assert.ok(args.p_quote_ids.length<=100);batches.push(args.p_quote_ids);
  let offset=0;const q={order:()=>q,range:from=>{offset=from;return q},then:resolve=>resolve({data:offset===0&&args.p_quote_ids.includes(contacted)?[{id:'synthetic-event',quote_id:contacted,action:'status_updated',status:'contacted',operator_name:'Operador fictício',created_at:'2026-10-13T12:00:00Z'}]:[],error:null})};return q;
 }};
 const route=load('app/api/quotes/route.ts',{'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'@supabase/supabase-js':{createClient:()=>client},'../../../lib/drclick':{DRCLICK_CLINICS:{Test:clinic}}});
 const get=async view=>{
  const response=await route.GET(new Request(`https://local.invalid/api/quotes?unit=Test&start=2026-10-01&end=2026-10-13&page=1&view=${view}`,{headers:{authorization:'Bearer fake'}}));
  assert.equal(response.status,200);return response.json();
 };
 const list=await get('list');assert.equal(list.quotes.length,6);assert.equal(list.quotes.some(q=>q.id===contacted),false);
 batches.length=0;
 const board=await get('kanban');assert.equal(board.quotes.length,105);assert.deepEqual(batches.map(ids=>ids.length),[100,5,5]);
 const quote=board.quotes.find(q=>q.id===contacted);assert.equal(quote.contactStatus,'contacted');assert.equal(quote.contactOperatorName,'Operador fictício');assert.equal(board.summary.contactedCount,1);
 assert.equal(board.quotes.some(q=>'amount' in q),false);
});
test('saved quotes return whole-period totals, recorded author and no finances to operators without DrClick',async()=>{
 const original=global.fetch;
 try{
  Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fake',DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'fake'});
  global.fetch=async()=>assert.fail('reading saved quotes must not call DrClick');
  for(const [role,selection] of [['admin','Test'],['operator','Test'],['admin','Todas'],['operator','Todas']]){
   const client={auth:{getUser:async()=>({data:{user:{id:'operator-test',app_metadata:{}}},error:null})},from:table=>{
    let id,offset=0;
    const other='00000000-0000-4000-8000-000000000003';
    const stored=[quoteId,other].map(quote_id=>({quote_id,code:'Synthetic',patient_id:null,patient_name:'Paciente fictício',phone:null,created_at:'2026-10-10T12:00:00Z',item_count:1}));
    const result=()=>({data:table==='imported_quotes'?(offset===0?stored:[]):table==='imported_quote_amounts'?[{quote_id:quoteId,amount:300},{quote_id:other,amount:500}]:table==='operator_profiles'?[{user_id:'operator-test',display_name:'Operador fictício'}]:table==='clinic_units'?[{id:'unit-test',name:'Test'},{id:'unit-other',name:'Other'}]:table==='operator_units'?[{unit_id:'unit-test'}]:table==='quote_recovery'?[{quote_id:quoteId,status:'contacted'}]:[],error:null});
    const q={select:()=>q,eq:(key,value)=>{if(key==='quote_id')id=value;return q},in:()=>q,order:()=>q,limit:()=>q,gte:()=>q,lt:()=>q,range:from=>{offset=from;return q},
     maybeSingle:async()=>({data:table==='operator_profiles'?{active:true,role}:table==='clinic_units'?{id:'unit-test'}:table==='operator_units'?{unit_id:'unit-test'}:table==='quote_contact_events'&&id===quoteId?{operator_id:'operator-test',created_at:'2026-10-13T12:00:00Z'}:null,error:null}),then:(resolve,reject)=>Promise.resolve(result()).then(resolve,reject)};
    return q;
   },rpc:()=>{
    let offset=0;const q={order:()=>q,range:(from)=>{offset=from;return q},then:(resolve,reject)=>Promise.resolve({data:offset===0?[{id:'event-test',quote_id:quoteId,action:'status_updated',status:'contacted',operator_name:'Operador fictício',created_at:'2026-10-13T12:00:00Z'}]:[],error:null}).then(resolve,reject)};return q;
   }};
   const route=load('app/api/quotes/route.ts',{'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'@supabase/supabase-js':{createClient:()=>client},'../../../lib/drclick':{DRCLICK_CLINICS:{Test:clinic,Other:"00000000-0000-4000-8000-000000000004"}}});
   const response=await route.GET(new Request('https://local.invalid/api/quotes?unit='+selection+'&start=2026-10-01&end=2026-10-13&page=1',{headers:{authorization:'Bearer fake-session'}}));
   assert.equal(response.status,200);const body=await response.json();
   const multiplier=role==="admin"&&selection==="Todas"?2:1;assert.equal(body.total,2*multiplier);assert.equal(body.summary.contactedCount,multiplier);assert.equal(body.quotes.every(q=>role==="admin"||q.unitName==="Test"),true);
   assert.equal(body.quotes[0].contactOperatorName,'Operador fictício');
   if(role==='admin'){assert.equal(body.summary.openAmount,800*multiplier);assert.equal(body.summary.contactedAmount,300*multiplier)}
   else{assert.equal('openAmount' in body.summary,false);assert.equal('amount' in body.quotes[0],false)}
  }
 }finally{global.fetch=original}
});
