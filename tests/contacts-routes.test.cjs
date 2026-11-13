const {test}=require('node:test');const assert=require('node:assert/strict');const load=require('./helpers/load-ts.cjs');
const unit='00000000-0000-4000-8000-000000000001',otherUnit='00000000-0000-4000-8000-000000000002',requestId='00000000-0000-4000-8000-000000000003';
function setup(options={}){
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic'});
 const calls=[];
 const client={auth:{getUser:async()=>({data:{user:options.noUser?null:{id:'synthetic-user',app_metadata:{must_change_password:options.password}}},error:null})},from:table=>{
  const q={select:()=>q,eq:()=>q,order:()=>q,maybeSingle:async()=>({data:{role:options.role||'operator',active:options.active!==false},error:options.profileError?{}:null}),then:resolve=>resolve({data:table==='clinic_units'?[{id:unit,name:'Test'},{id:otherUnit,name:'Other'}]:[{unit_id:unit}],error:options.unitsError?{}:null})};return q;
 },rpc:(name,args)=>{
  calls.push({name,args});const result={data:name==='record_cancelled_contact'?requestId:{contacts:[],total:0,page:args.p_page,pageSize:20},error:options.rpcError?{code:options.rpcError,message:'PRIVATE DETAIL'}:null};
  return {abortSignal:async()=>result,then:resolve=>resolve(result)};
 }};
 const mocks={'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'@supabase/supabase-js':{createClient:()=>client}};
 const contacts=load('app/api/contacts/route.ts',mocks),cancelled=load('app/api/appointments/cancelled/route.ts',mocks);
 const get=(params={},token='synthetic')=>contacts.GET(new Request('https://local.invalid/api/contacts?'+new URLSearchParams(params),{headers:token?{authorization:'Bearer '+token}:{}}));
 const post=(body={unit:'Test',externalId:'cancelled-synthetic',requestId},token='synthetic')=>cancelled.POST(new Request('https://local.invalid/api/appointments/cancelled',{method:'POST',headers:token?{authorization:'Bearer '+token,'Content-Type':'application/json'}:{},body:JSON.stringify(body)}));
 return {get,post,calls,cancelled};
}
test('unified contacts and cancelled writes require session, active role, completed password and authorized unit',async()=>{
 for(const [options,code] of [[{noUser:true},401],[{password:true},403],[{active:false},403],[{role:'unknown'},403],[{profileError:true},403],[{unitsError:true},502]]){
  const ctx=setup(options);assert.equal((await ctx.get()).status,code);assert.equal((await ctx.post()).status,code);assert.equal(ctx.calls.length,0);
 }
 const ctx=setup();assert.equal((await ctx.get({},'')).status,401);assert.equal((await ctx.post(undefined,'')).status,401);
 assert.equal((await ctx.get({unit:'Other'})).status,403);assert.equal((await ctx.post({unit:'Other',externalId:'synthetic',requestId})).status,403);assert.equal(ctx.calls.length,0);
});
test('contact filters are validated and only authorized scalar arguments reach the private aggregation',async()=>{
 const ctx=setup();
 for(const params of [{start:'2026-02-30'},{start:'2026-10-16',end:'2026-10-15'},{page:'-1'},{source:'invented'},{search:'x'.repeat(201)}])assert.equal((await ctx.get(params)).status,400);
 assert.equal(ctx.calls.length,0);
 const response=await ctx.get({unit:'Test',start:'2026-10-01',end:'2026-10-16',source:'quote',search:' Pessoa fictícia ',page:'2'});assert.equal(response.status,200);
 assert.deepEqual(ctx.calls[0],{name:'contacted_patients',args:{p_unit_id:unit,p_start:'2026-10-01',p_end:'2026-10-16',p_source:'quote',p_search:'Pessoa fictícia',p_page:2}});
 assert.match(response.headers.get('cache-control'),/no-store/);
 for(const params of [{},{source:'all'},{source:'missed'},{source:'cancelled'}]){
  assert.equal((await ctx.get(params)).status,200);
  assert.equal(ctx.calls.at(-1).args.p_source,'quote');
 }
});
test('cancelled recording trusts only the server identity and returns sanitized errors',async()=>{
 const ctx=setup();const response=await ctx.post({unit:'Test',externalId:'cancelled-synthetic',requestId,patientName:'Untrusted synthetic',operatorId:'untrusted'});
 assert.equal(response.status,200);assert.deepEqual(ctx.calls[0],{name:'record_cancelled_contact',args:{p_unit_id:unit,p_external_id:'cancelled-synthetic',p_request_id:requestId}});
 for(const [error,code] of [['42501',403],['P0002',409],['synthetic',502]]){const denied=await setup({rpcError:error}).post();assert.equal(denied.status,code);assert.equal((await denied.text()).includes('PRIVATE DETAIL'),false)}
 assert.equal((await ctx.post({unit:'Test',externalId:'synthetic',requestId:'invalid'})).status,400);
 const malformed=await ctx.cancelled.POST(new Request('https://local.invalid',{method:'POST',body:'{'}));assert.equal(malformed.status,400);
});
test('missing contacts schema is a recoverable error rather than an empty list',async()=>{
 const response=await setup({rpcError:'42883'}).get();assert.equal(response.status,502);const result=await response.json();assert.match(result.error,/estrutura/);assert.equal('contacts' in result,false);assert.equal(result.error.includes('PRIVATE DETAIL'),false);
});
