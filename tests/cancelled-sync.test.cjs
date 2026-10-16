const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const clinic='00000000-0000-4000-8000-000000000001';
const fixture={idagendamento:'synthetic-cancelled',status:'cancelado',scheduled_date:'2026-10-15T12:00:00Z',patient_name:'Paciente fictício',patient_phone:'00000000001',item_name:'Consulta',amount:'130',amount_paid:'130',paid_date:null,quitado:'Aberto'};
test('daily cancellation window ends on D-1 in Belem and crosses months/UTC midnight safely',()=>{
 const {initialCancelledPeriod}=load('lib/cancelled-appointments.ts');
 assert.deepEqual(initialCancelledPeriod(new Date('2026-10-16T12:00:00Z')),{start:'2026-10-01',end:'2026-10-15'});
 assert.equal(initialCancelledPeriod(new Date('2026-10-16T02:59:00Z')).end,'2026-10-14');
 assert.equal(initialCancelledPeriod(new Date('2026-03-01T12:00:00Z')).end,'2026-02-28');
});
test('daily import is idempotent by unit/external ID, supplies ineligible IDs and respects clinic days',async()=>{
 const calls=[];
 const sync=load('lib/cancelled-sync.ts',{'./drclick':{DRCLICK_CLINICS:{Test:clinic},fetchCancelledAppointments:async(start,id,end)=>{
  assert.equal(start,'2026-10-01');assert.equal(end,'2026-10-15');assert.equal(id,clinic);
  return {records:[fixture,fixture,{...fixture,idagendamento:'paid-synthetic',paid_date:'2026-10-14T12:00:00Z'}]};
 }}});
 const admin={rpc:async(name,args)=>{calls.push({name,args});return {data:{processed:1,removed:0},error:null}}};
 for(let i=0;i<2;i++)assert.equal((await sync.syncCancelledAppointments(admin,[{id:'unit-test',name:'Test'}],new AbortController().signal,new Date('2026-10-16T12:00:00Z'))).success,true);
 assert.equal(calls.length,2);assert.equal(calls[0].name,'save_imported_cancelled');assert.equal(calls[0].args.p_rows.length,1);
 assert.deepEqual(calls[0].args.p_seen_ids,['synthetic-cancelled','paid-synthetic']);assert.deepEqual(calls[0].args.p_rows,calls[1].args.p_rows);
 const {cancelledImportRows}=sync;
 assert.equal(cancelledImportRows([{...fixture,scheduled_date:'2026-10-16T02:00:00Z'}],'2026-10-01','2026-10-15').rows.length,1);
 assert.throws(()=>cancelledImportRows([{...fixture,scheduled_date:'2026-10-16T04:00:00Z'}],'2026-10-01','2026-10-15'),/D-1/);
});
test('source, storage and mapping failures preserve previous data and return sanitized per-unit errors',async()=>{
 for(const stage of ['source','database','mapping']){
  let writes=0;
  const sync=load('lib/cancelled-sync.ts',{'./drclick':{DRCLICK_CLINICS:{Test:clinic},fetchCancelledAppointments:async()=>{if(stage==='source')throw Error('SENSITIVE');return {records:[fixture]}}}});
  const result=await sync.syncCancelledAppointments({rpc:async()=>{writes++;return {data:null,error:{message:'SENSITIVE'}}}},stage==='mapping'?[]:[{id:'unit-test',name:'Test'}],new AbortController().signal,new Date('2026-10-16T12:00:00Z'));
  assert.equal(result.success,false);assert.equal(JSON.stringify(result).includes('SENSITIVE'),false);
  if(stage!=='database')assert.equal(writes,0);
 }
});
test('sync does not send patient data or perform writes when cancelled before starting',async()=>{
 const sync=load('lib/cancelled-sync.ts',{'./drclick':{DRCLICK_CLINICS:{Test:clinic},fetchCancelledAppointments:async()=>assert.fail('unexpected request')}});
 const controller=new AbortController();controller.abort();
 const result=await sync.syncCancelledAppointments({rpc:async()=>assert.fail('unexpected write')},[{id:'unit-test',name:'Test'}],controller.signal);
 assert.equal(result.success,false);
});
