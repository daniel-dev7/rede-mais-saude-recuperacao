const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const response={json:(body,options={})=>Response.json(body,options)};
const clinicId='00000000-0000-4000-8000-000000000001';
const patientId='00000000-0000-4000-8000-000000000002';
const env={CRON_SECRET:'test-secret',NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',SUPABASE_SERVICE_ROLE_KEY:'test-service',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'test-public',DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'test-token'};
Object.assign(process.env,env);
test('cron denies missing credentials before accessing any external service',async()=>{
 const route=load('app/api/cron/drclick/route.ts',{'next/server':{NextResponse:response},'@supabase/supabase-js':{createClient:()=>{throw Error('must not call')} }});
 assert.equal((await route.GET(new Request('https://local.invalid/api/cron/drclick'))).status,401);
});

function cronHarness({partial=false,ambiguous=false,rpcFailure=false,auditFailure=false,cancelledFailure=false}={}){
 const state={misses:[{id:'miss-1',unit_id:'unit-1',drclick_patient_id:patientId,specialty:'Consulta',appointment_at:'2026-10-01T12:00:00Z',status:'rescheduled'}],confirmations:[],rpcCalls:0};
 if(ambiguous)state.misses.push({...state.misses[0],id:'miss-2'});
 const client={from:table=>{
  let after;let insert=false;
  const query={select:()=>query,eq:()=>query,in:()=>query,order:()=>query,limit:()=>query,gt:(column,value)=>{after=value;return query},insert:()=>{insert=true;return query},upsert:()=>query,then:(resolve,reject)=>Promise.resolve({data:table==='clinic_units'?[{id:'unit-1',name:'Test clinic'}]:table==='missed_appointments'?state.misses.filter(r=>after===undefined||r.id>after):table==='drclick_attendance_confirmations'?state.confirmations.filter(r=>after===undefined||r.missed_appointment_id>after):[],error:insert&&auditFailure?{message:'fake'}:null}).then(resolve,reject)};
  return query;
 },rpc:async(name,args)=>{
  assert.equal(name,'confirm_drclick_attendance');assert.equal(args.p_unit_id,'unit-1');state.rpcCalls++;
  if(rpcFailure)return {data:null,error:{message:'fake'}};
  const miss=state.misses.find(m=>m.id===args.p_missed_id);
  if(miss.status!==args.p_expected_status||state.confirmations.some(c=>c.attended_external_id===args.p_attended_external_id))return {data:false,error:null};
  miss.status='attended';state.confirmations.push({missed_appointment_id:miss.id,attended_external_id:args.p_attended_external_id});return {data:true,error:null};
 }};
 const drclick={DRCLICK_CLINICS:{'Test clinic':clinicId},fetchMissedAppointments:async()=>({records:[]}),fetchAttendedAppointments:async()=>{
  if(partial)throw Error('fake unavailable');
  return {records:[{idagendamento:'attendance-1',status:'atendido',patient_id:patientId,category_name:'Consulta',scheduled_date:'2026-10-10T12:00:00Z'}]};
 }};
 const route=load('app/api/cron/drclick/route.ts',{'next/server':{NextResponse:response},'@supabase/supabase-js':{createClient:()=>client},'../../../../lib/drclick':drclick,'../../../../lib/cancelled-sync':{syncCancelledAppointments:async()=>({startDate:'2026-10-01',endDate:'2026-10-15',results:[],success:!cancelledFailure})}});
 const run=()=>route.GET(new Request('https://local.invalid/api/cron/drclick',{headers:{authorization:'Bearer test-secret'}}));
 return {state,run};
}
test('cron confirms through atomic RPC and re-execution does not confirm again',async()=>{
 const {state,run}=cronHarness();const first=await run();assert.equal(first.status,200);assert.equal((await first.json()).attendance[0].confirmed,1);
 assert.equal((await run()).status,200);assert.equal(state.rpcCalls,1);assert.equal(state.confirmations.length,1);
});
test('cron refuses unavailable attendance windows',async()=>{
 const {state,run}=cronHarness({partial:true});const result=await run();assert.equal(result.status,502);assert.equal(state.rpcCalls,0);assert.equal((await result.json()).attendance[0].confirmed,0);
});
test('cron skips ambiguous missed appointments',async()=>{
 const {state,run}=cronHarness({ambiguous:true});assert.equal((await run()).status,200);assert.equal(state.rpcCalls,0);
});
test('cron reports RPC and audit failures',async()=>{
 for(const options of [{rpcFailure:true},{auditFailure:true}]){const {run}=cronHarness(options);assert.equal((await run()).status,502)}
});
test('health forwards session authorization to RLS and reports configuration honestly',async()=>{
 let forwarded;
 const client={auth:{getUser:async()=>({data:{user:{id:'admin-test',app_metadata:{}}},error:null})},from:()=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{active:true,role:'admin'},error:null})};return q}};
 const route=load('app/api/integrations/drclick/health/route.ts',{'next/server':{NextResponse:response},'@supabase/supabase-js':{createClient:(url,key,options)=>{forwarded=options.global.headers.Authorization;return client}}});
 const result=await route.GET(new Request('https://local.invalid/health',{headers:{authorization:'Bearer session-test'}}));
 assert.equal(result.status,200);assert.equal(forwarded,'Bearer session-test');const body=await result.json();assert.equal(body.importEnabled,true);assert.equal(body.validated,false);assert.equal(body.endpointPath,'/api/reports/appointmentbystatus');
});
test('health rejects pending password changes and operators',async()=>{
 for(const passwordPending of [true,false]){
  const client={auth:{getUser:async()=>({data:{user:{id:'operator-test',app_metadata:{must_change_password:passwordPending}}},error:null})},from:()=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{active:true,role:'operator'},error:null})};return q}};
  const route=load('app/api/integrations/drclick/health/route.ts',{'next/server':{NextResponse:response},'@supabase/supabase-js':{createClient:()=>client}});
  assert.equal((await route.GET(new Request('https://local.invalid/health',{headers:{authorization:'Bearer session-test'}}))).status,403);
 }
});

test('cron includes cancellation sync failures without preventing existing attendance reconciliation',async()=>{const {run,state}=cronHarness({cancelledFailure:true});const response=await run();assert.equal(response.status,502);const body=await response.json();assert.equal(body.cancellations.success,false);assert.equal(state.rpcCalls,1)});
