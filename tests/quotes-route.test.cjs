const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const clinic='00000000-0000-4000-8000-000000000001';
const quoteId='00000000-0000-4000-8000-000000000002';
test('quotes route returns whole-period totals, recorded contact author and no finances to operators',async()=>{
 const original=global.fetch;
 try{
  Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fake',DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'fake'});
  const pages=[];
  global.fetch=async url=>{const page=Number(url.searchParams.get('page'));pages.push(page);return Response.json({success:true,data:{total:7,page,customer_quotes:page===1?[{idorcamento:quoteId,idclinica:url.searchParams.get("idclinica"),status:'aberto',datacriacao:'2026-10-10T12:00:00Z',valorliquido:300}]:[{idorcamento:'00000000-0000-4000-8000-000000000003',idclinica:url.searchParams.get("idclinica"),status:'aberto',datacriacao:'2026-10-10T12:00:00Z',valorliquido:500}]}})};
  for(const [role,selection] of [['admin','Test'],['operator','Test'],['admin','Todas'],['operator','Todas']]){
   const client={auth:{getUser:async()=>({data:{user:{id:'operator-test',app_metadata:{}}},error:null})},from:table=>{
    let id;
    const result=()=>({data:table==='operator_profiles'?[{user_id:'operator-test',display_name:'Operador fictício'}]:table==='clinic_units'?[{id:'unit-test',name:'Test'},{id:'unit-other',name:'Other'}]:table==='operator_units'?[{unit_id:'unit-test'}]:table==='quote_recovery'?[{quote_id:quoteId,status:'contacted'}]:[],error:null});
    const q={select:()=>q,eq:(key,value)=>{if(key==='quote_id')id=value;return q},in:()=>q,order:()=>q,limit:()=>q,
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
  assert.deepEqual(pages,[1,2,1,2,1,1,2,2,1,2]);
 }finally{global.fetch=original}
});
