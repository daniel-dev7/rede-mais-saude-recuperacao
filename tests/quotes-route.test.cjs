const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const clinic='00000000-0000-4000-8000-000000000001';
const quoteId='00000000-0000-4000-8000-000000000002';

test('category filters all saved quotes before pagination and summary, and rejects operator access',async()=>{
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fake'});
 let role='admin';
 const amounts=[300,599.99,600,899.99,900,1299.99,1300,2000,...Array(7).fill(950)];
 const stored=amounts.map((amount,i)=>({quote_id:`00000000-0000-4000-8000-${String(i+10).padStart(12,'0')}`,code:`SYN-${i}`,patient_id:null,patient_name:'Paciente fictício',phone:null,created_at:'2026-10-10T12:00:00Z',item_count:1}));
 const client={auth:{getUser:async()=>({data:{user:{id:'synthetic',app_metadata:{}}},error:null})},from:table=>{
  let offset=0;
  const q={select:()=>q,eq:()=>q,in:()=>q,gte:()=>q,lt:()=>q,order:()=>q,range:from=>{offset=from;return q},maybeSingle:async()=>({data:table==='operator_profiles'?{active:true,role}:table==='clinic_units'?{id:'unit-test'}:{unit_id:'unit-test'},error:null}),then:resolve=>resolve({data:table==='imported_quotes'?(offset===0?stored:[]):table==='imported_quote_amounts'?stored.map((row,i)=>({quote_id:row.quote_id,amount:amounts[i]})):[],error:null})};return q;
 },rpc:(name,args)=>{if(name==='quote_settlement_totals_v2')return Promise.resolve({data:args.p_quote_ids.map((id)=>({quote_id:id,received_amount:0,settlement_status:'pending',negotiated_amount:role==='admin'?amounts[stored.findIndex(r=>r.quote_id===id)]:null,remaining_amount:amounts[stored.findIndex(r=>r.quote_id===id)],discount_amount:0,closed_amount:0,operator_id:null,operator_name:null})),error:null});const q={order:()=>q,range:()=>q,then:resolve=>resolve({data:[],error:null})};return q}};
 const route=load('app/api/quotes/route.ts',{'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'@supabase/supabase-js':{createClient:()=>client},'../../../lib/drclick':{DRCLICK_CLINICS:{Test:clinic}}});
 const get=(category='',page=1,view='list')=>route.GET(new Request(`https://local.invalid/api/quotes?unit=Test&start=2026-10-01&end=2026-10-13&category=${encodeURIComponent(category)}&page=${page}&view=${view}`,{headers:{authorization:'Bearer fake'}}));
 for(const [category,total] of [['Bronze',2],['Prata',2],['Ouro',9],['Diamante',2]]){
  const response=await get(category);assert.equal(response.status,200);
  const body=await response.json();assert.equal(body.total,total);assert.equal(body.summary.openCount,total);assert.equal(body.quotes.length,Math.min(6,total));
 }
 const second=await (await get('Ouro',2)).json();assert.equal(second.quotes.length,3);assert.ok(second.quotes.every(q=>q.amount===950));
 const board=await (await get('Ouro',1,'kanban')).json();assert.equal(board.quotes.length,9);assert.equal(board.summary.openAmount,8849.99);
 assert.equal((await (await get()).json()).total,15);
 const financial=await (await get('',1,'financial')).json();
 assert.deepEqual(Object.keys(financial).sort(),['daily','summary']);
 assert.equal(financial.daily.length,1);assert.equal(financial.daily[0].openCount,15);
 assert.equal(financial.daily[0].openAmount,financial.summary.openAmount);
 assert.equal(JSON.stringify(financial).includes('Paciente fictício'),false);
 assert.equal((await get('Inválida')).status,400);
 role='operator';assert.equal((await get('Ouro')).status,403);assert.equal((await get('',1,'financial')).status,403);
 const operator=await (await get()).json();assert.equal(operator.total,15);assert.ok(operator.quotes.every(q=>!('amount' in q)));
});

test('kanban includes contacted quotes beyond list pagination and batches history safely',async()=>{
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fake'});
 const stored=Array.from({length:105},(_,i)=>({quote_id:`00000000-0000-4000-8000-${String(i+10).padStart(12,'0')}`,code:`SYN-${i}`,patient_id:null,patient_name:'Paciente fictício',phone:null,created_at:'2026-10-10T12:00:00Z',item_count:1}));
 const contacted=stored.at(-1).quote_id,batches=[];
 const client={auth:{getUser:async()=>({data:{user:{id:'synthetic',app_metadata:{}}},error:null})},from:table=>{
  let offset=0;
  const q={select:()=>q,eq:()=>q,in:()=>q,gte:()=>q,lt:()=>q,order:()=>q,range:from=>{offset=from;return q},maybeSingle:async()=>({data:table==='operator_profiles'?{active:true,role:'operator'}:table==='clinic_units'?{id:'unit-test'}:{unit_id:'unit-test'},error:null}),then:resolve=>resolve({data:table==='imported_quotes'?(offset===0?stored:[]):table==='quote_recovery'?[{quote_id:contacted,status:'contacted'}]:[],error:null})};return q;
 },rpc:(name,args)=>{
  if(name==='quote_settlement_totals_v2')return Promise.resolve({data:args.p_quote_ids.map(id=>({quote_id:id,received_amount:0,settlement_status:id===contacted?'contacted':'pending',negotiated_amount:null,operator_id:null,operator_name:null})),error:null});
  assert.ok(['quote_activity_history','quote_reset_history'].includes(name));assert.ok(args.p_quote_ids.length<=100);if(name==='quote_activity_history')batches.push(args.p_quote_ids);
  let offset=0;const q={order:()=>q,range:from=>{offset=from;return q},then:resolve=>resolve({data:name==='quote_activity_history'&&offset===0&&args.p_quote_ids.includes(contacted)?[{id:'synthetic-event',quote_id:contacted,action:'status_updated',status:'contacted',operator_name:'Operador fictício',created_at:'2026-10-13T12:00:00Z'}]:[],error:null})};return q;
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
   },rpc:(name,args)=>{
    if(name==='quote_settlement_totals_v2')return Promise.resolve({data:args.p_quote_ids.map(id=>({quote_id:id,received_amount:0,settlement_status:id===quoteId?'contacted':'pending',negotiated_amount:role==='admin'?(id===quoteId?300:500):null,remaining_amount:id===quoteId?300:500,discount_amount:0,closed_amount:0,operator_id:null,operator_name:null})),error:null});
    let offset=0;const q={order:()=>q,range:(from)=>{offset=from;return q},then:(resolve,reject)=>Promise.resolve({data:name==='quote_activity_history'&&offset===0?[{id:'event-test',quote_id:quoteId,action:'status_updated',status:'contacted',operator_name:'Operador fictício',created_at:'2026-10-13T12:00:00Z'}]:[],error:null}).then(resolve,reject)};return q;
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

test('legacy status endpoint rejects a recovery without a receipt',async()=>{
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fake'});
 const original=global.fetch;
 try{
  global.fetch=async()=>assert.fail('manual recovery must not call DrClick');
  const calls=[];
  const client={auth:{getUser:async()=>({data:{user:{id:'synthetic-operator',app_metadata:{}}},error:null})},from:table=>{
   const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:table==='operator_profiles'?{active:true,role:'operator'}:table==='clinic_units'?{id:'unit-other'}:{unit_id:'unit-other'},error:null})};return q;
  },rpc:async(name,args)=>{calls.push({name,args});return {data:true,error:null}}};
  const route=load('app/api/quotes/route.ts',{'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'@supabase/supabase-js':{createClient:()=>client},'../../../lib/drclick':{DRCLICK_CLINICS:{Other:clinic}}});
  const response=await route.PATCH(new Request('https://local.invalid/api/quotes',{method:'PATCH',headers:{authorization:'Bearer synthetic','content-type':'application/json'},body:JSON.stringify({unit:'Other',quoteId,status:'recovered',expectedStatus:'pending',action:'status_updated'})}));
  assert.equal(response.status,400);assert.equal(calls.length,0);
 }finally{global.fetch=original}
});
