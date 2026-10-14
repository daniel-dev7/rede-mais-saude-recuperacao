const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fetchMissedAppointments,fetchAttendedAppointments}=require('./helpers/load-ts.cjs')('lib/drclick.ts');
const clinic='00000000-0000-4000-8000-000000000001';
const date=require('./helpers/load-ts.cjs')('lib/import-window.ts').missedImportWindow().endDate;

test('report response with a different container produces validated importable appointments',async t=>{
 Object.assign(process.env,{DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'fake-token'});
 const original=global.fetch;t.after(()=>global.fetch=original);
 const record={idagendamento:'synthetic-appointment',status:'faltou',scheduled_date:date+'T12:00:00Z',patient_name:'Paciente fictício',patient_phone:'00000000001',category_name:'Consulta',amount:100};
 global.fetch=async()=>Response.json({success:true,data:{report:{appointments:[record]},summary:{total:1}}});
 const result=await fetchMissedAppointments(date,clinic);assert.equal(result.rawShape,'data.report.appointments');
 const {prepareMissedAppointments}=require('./helpers/load-ts.cjs')('lib/drclick-records.ts');assert.equal(prepareMissedAppointments(result.records,'synthetic-unit',clinic).rows.length,1);
});

test('retries a temporary upstream failure but never retries rejected credentials',async t=>{
 Object.assign(process.env,{DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'fake-token'});
 const original=global.fetch;t.after(()=>global.fetch=original);let calls=0;
 global.fetch=async()=>{calls++;return calls===1?new Response('',{status:429}):Response.json({success:true,data:{analytic_results_appointments:[]}})};
 await fetchMissedAppointments(date,clinic);assert.equal(calls,2);
 calls=0;global.fetch=async()=>{calls++;return new Response('',{status:401})};
 await assert.rejects(fetchMissedAppointments(date,clinic),/HTTP 401/);assert.equal(calls,1);
});
test('confirmed report endpoint sends expected query and authentication',async t=>{
 Object.assign(process.env,{DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'fake-token'});delete process.env.DRCLICK_APPOINTMENTS_PATH;
 const original=global.fetch;t.after(()=>{global.fetch=original});
 global.fetch=async(url,init)=>{assert.equal(url.pathname,'/api/reports/appointmentbystatus');assert.equal(url.searchParams.get('idclinica'),clinic);assert.equal(url.searchParams.get('status'),'faltou');assert.equal(url.searchParams.get('start_date'),date);assert.equal(init.headers.Authorization,'Bearer fake-token');return Response.json({success:true,data:{analytic_results_appointments:[]}})};
 assert.deepEqual((await fetchMissedAppointments(date,clinic)).records,[]);
});
test('invalid dates and clinic identifiers fail before network access',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original});global.fetch=async()=>{assert.fail('unexpected network')};
 await assert.rejects(()=>fetchMissedAppointments('2026-02-30',clinic),/Data inválida/);
 await assert.rejects(()=>fetchAttendedAppointments('2026-10-10','invalid'),/clínica/);
});
test('API errors, invalid JSON and aborts are sanitized',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original});
 for(const response of [async()=>new Response('',{status:503}),async()=>new Response('not-json'),async()=>{throw Error('secret data should not appear')}]){global.fetch=response;await assert.rejects(()=>fetchMissedAppointments(date,clinic),error=>!error.message.includes('secret data'))}
});
