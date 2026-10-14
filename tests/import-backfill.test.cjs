const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const {IMPORT_OWNER_ID}=load('lib/import-access.ts');
const {missedImportWindow}=load('lib/import-window.ts');
const {importResultMessage}=load('lib/import-result.ts');
Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic-public',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service'});
function harness({userId=IMPORT_OWNER_ID,active=true,pending=false,fail=false,configured=true}={}){
 const state={calls:0,concurrent:0,peak:0,range:null};
 const client={auth:{getUser:async()=>({data:{user:{id:userId,app_metadata:{must_change_password:pending}}},error:null})},from(table){const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:{role:'admin',active},error:null}),insert:async()=>({error:null}),then:resolve=>Promise.resolve({data:[{id:'unit-one',name:'Unit one'},{id:'unit-two',name:'Unit two'},{id:'unit-three',name:'Unit three'}],error:null}).then(resolve)};return query}};
 const drclick={DRCLICK_CLINICS:{'Unit one':'clinic-one','Unit two':'clinic-two','Unit three':'clinic-three'},drClickConfiguration:()=>({configured}),fetchMissedAppointments:async(start,clinic,end)=>{state.calls++;state.concurrent++;state.peak=Math.max(state.peak,state.concurrent);state.range={start,end};await new Promise(resolve=>setTimeout(resolve,5));state.concurrent--;if(fail&&clinic==='clinic-two')throw Error('DrClick retornou HTTP 503');return {records:[]}}};
 const route=load('app/api/admin/backfill/route.ts',{'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},'@supabase/supabase-js':{createClient:()=>client},'../../../../lib/drclick':drclick});
 const request=(method='POST',body=missedImportWindow(),token=true)=>new Request('https://app.invalid/api/admin/backfill',{method,headers:{'Content-Type':'application/json',...(token?{authorization:'Bearer synthetic-token'}:{})},...(method==='POST'?{body:JSON.stringify(body)}:{})});
 return {route,state,request};
}
test('another administrator cannot see capability or execute backfill',async()=>{
 const {route,state,request}=harness({userId:'another-admin'});
 assert.equal((await route.GET(request('GET'))).status,403);assert.equal((await route.POST(request())).status,403);assert.equal(state.calls,0);
});
test('owner capability check is read-only and requires active account with changed password',async()=>{
 const allowed=harness();assert.deepEqual(await(await allowed.route.GET(allowed.request('GET'))).json(),{allowed:true});assert.equal(allowed.state.calls,0);
 for(const options of [{active:false},{pending:true}]){const h=harness(options);assert.equal((await h.route.GET(h.request('GET'))).status,403);assert.equal(h.state.calls,0)}
});
test('imports the full interval once per unit with at most two concurrent calls',async()=>{
 const {route,state,request}=harness();assert.equal((await route.POST(request())).status,200);assert.equal(state.calls,3);assert.equal(state.peak,2);const range=missedImportWindow();assert.deepEqual(state.range,{start:range.startDate,end:range.endDate});
});
test('partial failures retain precise unit errors and successful results',async()=>{
 const {route,request}=harness({fail:true});const response=await route.POST(request());assert.equal(response.status,502);const result=await response.json();assert.equal(result.success,false);assert.equal(result.results.length,3);assert.equal(result.results[1].error,'DrClick retornou HTTP 503');assert.equal(result.results[0].inserted,0);
});
test('invalid intervals and missing configuration fail before contacting DrClick',async()=>{
 const h=harness();assert.equal((await h.route.POST(h.request('POST',{startDate:'2020-01-01',endDate:'2020-01-02'}))).status,400);assert.equal(h.state.calls,0);
 const missing=harness({configured:false});assert.equal((await missing.route.POST(missing.request())).status,503);assert.equal(missing.state.calls,0);
});
test('failure messages show unit details and partial counts',()=>{
 const result=importResultMessage([{unit:'Unit one',inserted:3,patientIdsUpdated:2},{unit:'Unit two',inserted:1,error:'Falha ao salvar registros',databaseCode:'23503'}]);assert.match(result,/4 novos registros/);assert.match(result,/Unit two: Falha ao salvar registros/);assert.match(result,/23503/);
});
