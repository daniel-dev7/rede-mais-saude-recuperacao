const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const clinics={Test:'00000000-0000-4000-8000-000000000001',Other:'00000000-0000-4000-8000-000000000002'};
const record=(id='appointment-1')=>({idagendamento:id,status:'cancelado',scheduled_date:'2026-10-16T12:00:00-03:00',patient_name:'Paciente fictício',patient_phone:'00000000001',item_name:'Consulta',amount:900,amount_paid:0});
function setup(options={}){
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fake'});
 const calls=[],blockRequests=[];
 const prepared=load('lib/cancelled-sync.ts',{'./drclick':{}}).cancelledImportRows(options.records||[record()],'2026-10-10','2026-10-19').rows;
 const units=[{id:'unit-1',name:'Test'},{id:'unit-2',name:'Other'}];
 const client={auth:{getUser:async()=>({data:{user:options.noUser?null:{id:'user-test',app_metadata:{must_change_password:options.firstPassword}}},error:null})},from:table=>{
  let offset=0,unitId,column,values;
  const value=()=>({data:table==='clinic_units'?units:table==='imported_cancelled_appointments'?(offset===0?prepared:[]):table==='missed_appointments'?(offset===0?(options.blocked||[]).filter(row=>(!row.unit_id||row.unit_id===unitId)&&values.includes(row[column])):[]):[{unit_id:'unit-1'}],error:options.failTable===table?{message:'Synthetic failure'}:null});
  const q={select:()=>q,eq:(key,value)=>{if(key==='unit_id')unitId=value;if(table==='missed_appointments'&&key==='contact_blocked')assert.equal(value,true);return q},in:(key,list)=>{column=key;values=list;return q},gte:()=>q,lt:()=>q,range:from=>{offset=from;if(table==='imported_cancelled_appointments'&&from===0)calls.push(clinics[unitId==='unit-1'?'Test':'Other']);if(table==='missed_appointments')blockRequests.push({unitId,column,values});return q},order:()=>q,maybeSingle:async()=>({data:table==='cancelled_import_runs'?(options.noSync?null:{end_date:'2026-10-15',last_synced_at:'2026-10-16T04:00:00Z'}):{active:options.active!==false,role:options.role||'operator'},error:options.failTable===table?{message:'Synthetic failure'}:null}),then:(resolve,reject)=>Promise.resolve(value()).then(resolve,reject)};
  return q;
 }};
 const api=load('app/api/appointments/cancelled/route.ts',{
  'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},
  '@supabase/supabase-js':{createClient:(_url,_key,options)=>{assert.equal(options.global.headers.Authorization,'Bearer fake');return client}},
  '../../../../lib/drclick':{DRCLICK_CLINICS:clinics,cancelledAppointmentStatus:()=>options.noStatus?null:'cancelado',drClickConfiguration:()=>({configured:!options.noConfig}),fetchCancelledAppointments:async(start,clinic,end)=>{
   calls.push(clinic);assert.equal(start,'2026-10-10');assert.equal(end,'2026-10-19');
   if(options.failClinic===clinic)throw Error('PRIVATE UPSTREAM CONTENT');
   return {records:options.records||[record()],rawShape:'synthetic'};
  }}
 });
 const get=(params={},token='fake')=>api.GET(new Request('https://local.invalid/api/appointments/cancelled?'+new URLSearchParams({start:'2026-10-10',end:'2026-10-19',unit:'Todas',...params}),{headers:token?{authorization:'Bearer '+token}:{}}));
 return {get,calls,blockRequests};
}
test('cancelled consultation requires a valid session, completed password change and active recognized profile',async()=>{
 assert.equal((await setup().get({},'')).status,401);
 for(const [options,status] of [[{noUser:true},401],[{firstPassword:true},403],[{active:false},403],[{role:'unknown'},403],[{failTable:'operator_profiles'},403]])assert.equal((await setup(options).get()).status,status);
});
test('cancelled consultation scopes every upstream call to operator units and excludes finances and limits contacts to authorized units',async()=>{
 const {get,calls}=setup();const response=await get();assert.equal(response.status,200);
 const body=await response.json();assert.deepEqual(calls,[clinics.Test]);assert.equal(body.total,1);
 assert.deepEqual(Object.keys(body.appointments[0]).sort(),['appointmentAt','contactBlocked','id','patientId','patientName','phone','specialty','unitId','unitName']);
 const denied=setup();assert.equal((await denied.get({unit:'Other'})).status,403);assert.deepEqual(denied.calls,[]);
});
test('administrators can consolidate mapped units without merging same external ID across units',async()=>{
 const {get,calls}=setup({role:'admin'});const response=await get();const body=await response.json();
 assert.equal(response.status,200);assert.deepEqual(calls,[clinics.Test,clinics.Other]);assert.equal(body.total,2);assert.equal(new Set(body.appointments.map(r=>r.id)).size,2);
});
test('permissions and unit failures deny upstream access',async()=>{
 for(const table of ['clinic_units','operator_units']){
  const {get,calls}=setup({failTable:table});assert.equal((await get()).status,502);assert.deepEqual(calls,[]);
 }
 assert.equal((await setup().get({unit:'Unknown'})).status,403);
});
test('saved cancellation reads do not depend on DrClick configuration and report synchronization coverage',async()=>{
 for(const options of [{noStatus:true},{noConfig:true}]){const response=await setup(options).get();assert.equal(response.status,200);const body=await response.json();assert.equal(body.sync.through,'2026-10-15');assert.equal(body.sync.completedUnits,1)}
 const result=await (await setup({noSync:true,records:[]}).get()).json();assert.equal(result.sync.completedUnits,0);assert.equal(result.sync.updatedAt,null);
});
test('cancelled date range, query length and pagination are validated',async()=>{
 for(const params of [{start:'2026-02-30'},{end:'2026-10-25'},{end:'2026-10-09'},{page:'0'},{page:'1.5'},{page:'Infinity'},{search:'x'.repeat(201)}]){
  const {get,calls}=setup();assert.equal((await get(params)).status,400);assert.deepEqual(calls,[]);
 }
});
test('deduplicates per unit, filters all records before pagination and clamps out-of-range pages',async()=>{
 const records=Array.from({length:25},(_,i)=>({...record(String(i)),patient_name:i<23?'Paciente fictício':'Outro fictício'}));records.push(records[0]);
 const {get}=setup({records});
 const first=await (await get({search:'paciente'})).json();assert.equal(first.total,23);assert.equal(first.appointments.length,20);
 const second=await (await get({search:'paciente',page:'2'})).json();assert.equal(second.appointments.length,3);
 assert.equal(new Set([...first.appointments,...second.appointments].map(r=>r.id)).size,23);
 const last=await (await get({search:'paciente',page:'99'})).json();assert.equal(last.page,2);
 const empty=await (await get({search:'inexistente'})).json();assert.equal(empty.total,0);assert.equal(empty.page,1);assert.deepEqual(empty.appointments,[]);
});
test('does not expose partial results or upstream details after a unit failure',async()=>{
 const response=await setup({role:'admin',failTable:'imported_cancelled_appointments'}).get();assert.equal(response.status,502);
 const body=await response.json();assert.equal('appointments' in body,false);assert.equal(JSON.stringify(body).includes('PRIVATE'),false);
});
test('rejects out-of-period and unnamed records instead of displaying an incorrect cancellation list',async()=>{
 const {cancelledImportRows}=load('lib/cancelled-sync.ts',{'./drclick':{}});
 for(const records of [[{...record(),scheduled_date:'2026-10-20T12:00:00Z'}],[{...record(),patient_name:''}]])assert.throws(()=>cancelledImportRows(records,'2026-10-10','2026-10-19'));
});
test('cancelled parser enforces exact configured status, appointment identity, dates and clinic',()=>{
 const {parseAppointmentResult}=load('lib/drclick-records.ts');
 const wrap=r=>({success:true,data:{analytic_results_appointments:[r]}});
 assert.equal(parseAppointmentResult(wrap(record()),'cancelado',clinics.Test).records.length,1);
 for(const r of [{...record(),status:'faltou'},{...record(),idagendamento:''},{...record(),scheduled_date:'invalid'},{...record(),clinica:{idclinica:clinics.Other}}])assert.throws(()=>parseAppointmentResult(wrap(r),'cancelado',clinics.Test));
 assert.deepEqual(parseAppointmentResult({success:true,data:{analytic_results_appointments:[]}},'cancelado',clinics.Test).records,[]);
});
test('cancelled fetch defaults to the confirmed status and rejects invalid overrides',async()=>{
 const originalFetch=global.fetch;
 const saved={...Object.fromEntries(['DRCLICK_CANCELLED_STATUS','DRCLICK_API_BASE_URL','DRCLICK_API_TOKEN'].map(name=>[name,process.env[name]]))};
 try{
  Object.assign(process.env,{DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'fake'});
  const {fetchCancelledAppointments,cancelledAppointmentStatus}=load('lib/drclick.ts');
  delete process.env.DRCLICK_CANCELLED_STATUS;assert.equal(cancelledAppointmentStatus(),'cancelado');
  for(const value of ['', 'faltou','atendido','cancelado&status=faltou']){process.env.DRCLICK_CANCELLED_STATUS=value;assert.equal(cancelledAppointmentStatus(),null);assert.throws(()=>fetchCancelledAppointments('2026-10-10',clinics.Test,'2026-10-19'))}
  process.env.DRCLICK_CANCELLED_STATUS='cancelado';
  global.fetch=async(url,options)=>{assert.equal(url.searchParams.get('status'),'cancelado');assert.equal(url.searchParams.get('idclinica'),clinics.Test);assert.equal(options.headers.Authorization,'Bearer fake');assert.equal(options.cache,'no-store');return Response.json({success:true,data:{analytic_results_appointments:[record()]}})};
  const result=await fetchCancelledAppointments('2026-10-10',clinics.Test,'2026-10-19');assert.equal(result.records.length,1);
 }finally{global.fetch=originalFetch;for(const [name,value] of Object.entries(saved)){if(value===undefined)delete process.env[name];else process.env[name]=value}}
});

test('cancelled period accepts the supplied 1–15 October example and rejects longer windows',()=>{
 const {cancelledPeriod}=load('lib/cancelled-appointments.ts');
 assert.equal(cancelledPeriod('2026-10-01','2026-10-15'),true);
 assert.equal(cancelledPeriod('2026-10-01','2026-10-16'),false);
});


test('cancelled service/payment filters run before pagination and exclude any payment or unknown amounts',async()=>{
 const candidates=[
  ...Array.from({length:22},(_,i)=>({...record('eligible-'+i),item_name:['Ultrassom','Tomografia','Consulta'][i%3]})),
  {...record('lab'),item_name:'Exame de sangue'},
  ...[0,-1,null,undefined,'',true,NaN,Infinity].map((amount,i)=>({...record('bad-price-'+i),amount})),
  ...[1,0.01,450,900,-1,null,undefined,'',true,NaN,'invalid'].map((amount_paid,i)=>({...record('paid-'+i),amount_paid})),
 ];
 const {get}=setup({records:candidates});
 const first=await (await get()).json();assert.equal(first.total,22);assert.equal(first.appointments.length,20);
 const second=await (await get({page:'2'})).json();assert.equal(second.appointments.length,2);
 assert.ok([...first.appointments,...second.appointments].every(row=>row.id.includes('eligible-')));
 const {isEligibleCancelledAppointment}=load('lib/cancelled-appointments.ts');
 assert.equal(isEligibleCancelledAppointment({...record(),amount:'100.50',amount_paid:'0'}),true);
 for(const item_name of ['Ultrassonografia','Ultra som','Consulta cardiológica','Tomografia de crânio'])assert.equal(isEligibleCancelledAppointment({...record(),item_name}),true);
});
test('a paid duplicate suppresses an unpaid duplicate regardless of upstream ordering',async()=>{
 const unpaid=record('duplicate'),paid={...unpaid,amount_paid:10};
 for(const records of [[unpaid,paid],[paid,unpaid]])assert.equal((await (await setup({records}).get()).json()).total,0);
});
test('includes the confirmed open consultation without a payment date even when amount_paid repeats its price',async()=>{
 const source={...record('synthetic-open-consultation'),category_name:'Proctologia',item_name:'Proctologia consulta',amount:'130',amount_paid:'130',paid_date:null,quitado:'Aberto'};
 const response=await setup({records:[source]}).get();assert.equal(response.status,200);
 const body=await response.json();assert.equal(body.total,1);assert.equal(body.appointments[0].specialty,'Proctologia consulta');
 assert.equal('amount_paid' in body.appointments[0],false);
 const {isEligibleCancelledAppointment}=load('lib/cancelled-appointments.ts');
 for(const patch of [
  {paid_date:'2026-10-13T12:00:00Z'},
  {paid_date:''},
  {quitado:'Quitado'},
  {quitado:'Pago'},
  {quitado:'Parcial'},
  {quitado:null},
  {amount_paid:'30'},
  {amount_paid:'0.01'},
  {amount_paid:'invalid'},
  {paid_date:undefined},
  {quitado:undefined},
  {amount:'0'},
  {category_name:'Exames',item_name:'Radiografia'},
 ])assert.equal(isEligibleCancelledAppointment({...source,...patch}),false,JSON.stringify(patch));
 assert.equal(isEligibleCancelledAppointment({...source,quitado:' ABERTO ',amount_paid:'0'}),true);
});
test('confirmed unpaid report records are included across pages while actual receipts stay excluded',async()=>{
 const sources=Array.from({length:23},(_,i)=>({...record('confirmed-open-'+i),amount:'130',amount_paid:'130',paid_date:null,quitado:'Aberto'}));
 sources.push({...sources[0],idagendamento:'received',paid_date:'2026-10-13T12:00:00Z'});
 sources.push({...sources[0],idagendamento:'partial',amount_paid:'20'});
 const {get}=setup({records:sources});
 const first=await (await get()).json(),second=await (await get({page:'2'})).json();
 assert.equal(first.total,23);assert.equal(first.appointments.length,20);assert.equal(second.appointments.length,3);
});
test('recognizes the reported service_general all_patients list without confusing aggregate counts with prices',()=>{
 const {parseAppointmentResult}=load('lib/drclick-records.ts');
 const {isEligibleCancelledAppointment}=load('lib/cancelled-appointments.ts');
 const parsed=parseAppointmentResult({success:true,data:{service_general:{
  all_patients:[{...record('synthetic-report'),amount:'130',amount_paid:'130',paid_date:null,quitado:'Aberto'}],
  total_patients:1,total_services_by_type_items:1,total_services_by_status:1,
  services_by_type_items:[{name:'CONSULTAS',amount:1}],
  services_by_status:[{name:'cancelado',amount:1,amount_bill_forecast:130}],
 }}},'cancelado',clinics.Test);
 assert.equal(parsed.records.length,1);assert.equal(isEligibleCancelledAppointment(parsed.records[0]),true);
});
test('contact blocking matches patient identity or normalized phone in the same authorized unit',async()=>{
 const patient='00000000-0000-4000-8000-000000000010';
 for(const source of [
  {records:[{...record(),patient_id:patient}],blocked:[{unit_id:'unit-1',drclick_patient_id:patient,patient_phone:null}]},
  {records:[record()],blocked:[{unit_id:'unit-1',drclick_patient_id:null,patient_phone:'00000000001'}]},
 ]){
  const {get,blockRequests}=setup(source);const response=await get();assert.equal(response.status,200);
  const body=await response.json();assert.equal(body.appointments[0].contactBlocked,true);assert.equal(body.appointments[0].phone,null);
  assert.ok(blockRequests.every(query=>query.unitId==='unit-1'));
 }
 const response=await setup({blocked:[{unit_id:'unit-2',drclick_patient_id:null,patient_phone:'00000000001'}]}).get();
 const row=(await response.json()).appointments[0];assert.equal(row.contactBlocked,false);assert.equal(row.phone,'5500000000001');
});
test('failure to check contact blocking does not expose an enabled contact',async()=>{
 const response=await setup({failTable:'missed_appointments'}).get();assert.equal(response.status,502);
 assert.equal('appointments' in await response.json(),false);
});
test('invalid or missing phones keep eligible appointments visible without a WhatsApp link',async()=>{
 for(const patient_phone of [null,'',undefined,'123','00000000000']){
  const response=await setup({records:[{...record(),patient_phone}]}).get();assert.equal(response.status,200);
  const body=await response.json();assert.equal(body.total,1);assert.equal(body.appointments[0].phone,null);
 }
 const {whatsappPhone,whatsappUrl}=load('lib/whatsapp.ts');
 assert.equal(whatsappPhone('(00) 00000-0001'),'5500000000001');
 assert.equal(whatsappPhone('+55 (00) 00000-0001'),'5500000000001');
 assert.equal(whatsappPhone('1200000000001'),null);
 assert.equal(whatsappUrl(null,'Mensagem'),null);
 assert.equal(new URL(whatsappUrl('00000000001','Olá & tudo bem?')).searchParams.get('text'),'Olá & tudo bem?');
});
