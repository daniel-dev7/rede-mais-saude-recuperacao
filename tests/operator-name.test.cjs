const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const actor='00000000-0000-4000-8000-000000000001',target='00000000-0000-4000-8000-000000000002';
function setup({role='admin',active=true,passwordPending=false,missingUpdate=false,dbFailure=false}={}){
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://synthetic.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fake-public',SUPABASE_SERVICE_ROLE_KEY:'fake-service'});
 const writes=[];
 const client={auth:{getUser:async()=>({data:{user:{id:actor,app_metadata:{must_change_password:passwordPending}}},error:null})},from:table=>{
  assert.equal(table,'operator_profiles');let id,changes;
  const q={select:()=>q,eq:(key,value)=>{if(key==='user_id')id=value;return q},update:value=>{changes=value;writes.push({value,id:null});return q},maybeSingle:async()=>{
   if(changes){writes.at(-1).id=id;return {data:missingUpdate?null:{user_id:id},error:dbFailure?{message:'synthetic-private-database-error'}:null}}
   return {data:id===actor?{role,active}:{role:'operator',active:true},error:null};
  }};return q;
 }};
 const route=load('app/api/admin/operators/route.ts',{'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'@supabase/supabase-js':{createClient:()=>client}});
 const patch=body=>route.PATCH(new Request('https://local.invalid/api/admin/operators',{method:'PATCH',headers:{authorization:'Bearer synthetic','content-type':'application/json'},body:JSON.stringify(body)}));
 return {patch,writes};
}
test('administrator can correct a display name without changing permissions or account identity',async()=>{
 const {patch,writes}=setup();const response=await patch({userId:target,name:'  Nome fictício atualizado  ',user_metadata:{role:'admin'}});
 assert.equal(response.status,200);assert.deepEqual(writes,[{id:target,value:{display_name:'Nome fictício atualizado'}}]);
});
test('operator, inactive administrator and provisional-password account cannot edit names',async()=>{
 for(const options of [{role:'operator'},{active:false},{passwordPending:true}]){
  const {patch,writes}=setup(options);assert.equal((await patch({userId:target,name:'Nome fictício'})).status,403);assert.equal(writes.length,0);
 }
});
test('invalid names fail before writes',async()=>{
 for(const name of ['', ' ', 'a', 'a'.repeat(121),null,123,{}]){
  const {patch,writes}=setup();assert.equal((await patch({userId:target,name})).status,400);assert.equal(writes.length,0);
 }
});
test('self rename is allowed while self demotion remains blocked',async()=>{
 const {patch,writes}=setup();assert.equal((await patch({userId:actor,name:'Administrador fictício'})).status,200);
 assert.equal((await patch({userId:actor,role:'operator'})).status,400);assert.equal(writes.length,1);
});
test('role and active changes still work and an absent updated row never reports success',async()=>{
 const {patch,writes}=setup();assert.equal((await patch({userId:target,role:'admin'})).status,200);
 assert.equal((await patch({userId:target,active:false})).status,200);
 assert.deepEqual(writes.map(write=>write.value),[{role:'admin'},{active:false}]);
 assert.equal((await setup({missingUpdate:true}).patch({userId:target,name:'Nome fictício'})).status,409);
 const failed=await setup({dbFailure:true}).patch({userId:target,name:'Nome fictício'});
 assert.equal(failed.status,500);assert.ok(!(await failed.text()).includes('synthetic-private-database-error'));
});
