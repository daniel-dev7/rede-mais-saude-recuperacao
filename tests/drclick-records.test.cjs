const {test}=require('node:test');
const assert=require('node:assert/strict');
const {prepareMissedAppointments,parseAppointments}=require('./helpers/load-ts.cjs')('lib/drclick-records.ts');
const fixture={idagendamento:'appointment-test',status:'faltou',scheduled_date:'2026-10-10T12:00:00Z',patient_id:'00000000-0000-4000-8000-000000000001',patient_name:' Paciente fictício ',patient_phone:'(00) 00000-0001',category_name:'Consulta',amount:100,amount_paid:20};

test('identifies a unique appointment list in a report envelope and retains strict validation',()=>{
 const {parseAppointmentResult}=require('./helpers/load-ts.cjs')('lib/drclick-records.ts');
 const result=parseAppointmentResult({success:true,data:{report:{appointments:[fixture]},summary:{total:1}}},'faltou','clinic-test');
 assert.deepEqual(result.records,[fixture]);assert.equal(result.rawShape,'data.report.appointments');
 assert.throws(()=>parseAppointments({success:true,data:{appointments:[{...fixture,status:'atendido'}]}},'faltou','clinic-test'),/Campos DrClick/);
 assert.throws(()=>parseAppointments({success:true,data:{appointments:[{...fixture,clinica:{idclinica:'wrong-unit'}}]}},'faltou','clinic-test'),/Unidade DrClick/);
});
test('unknown empty, unrelated and ambiguous arrays never become a successful empty import',()=>{
 for(const data of [{appointments:[]},{patients:[{patient_name:'Synthetic only'}]},{appointments:[fixture],report:{records:[fixture]}}])assert.throws(()=>parseAppointments({success:true,data},'faltou','clinic-test'));
 assert.deepEqual(parseAppointments({success:true,data:{analytic_results_appointments:[]}},'faltou','clinic-test'),[]);
});
test('schema diagnostics and reported container paths never expose unknown keys or values',()=>{
 const {parseAppointmentResult}=require('./helpers/load-ts.cjs')('lib/drclick-records.ts');
 const sensitive='SYNTHETIC_PRIVATE_VALUE';
 assert.throws(()=>parseAppointments({success:true,data:{[sensitive]:{patients:[{patient_name:sensitive,patient_phone:sensitive}]}}},'faltou','clinic-test'),error=>!error.message.includes(sensitive)&&error.message.includes('[campo]'));
 assert.equal(parseAppointmentResult({success:true,data:{[sensitive]:[fixture]}},'faltou','clinic-test').rawShape,'data.[campo]');
});
test('deduplicates, normalizes phone and retains patient identity and unit',()=>{
 const result=prepareMissedAppointments([fixture,fixture],'unit-test');
 assert.equal(result.rows.length,1);assert.equal(result.rows[0].patient_phone,'00000000001');assert.equal(result.rows[0].patient_name,'Paciente fictício');assert.equal(result.rows[0].drclick_patient_id,fixture.patient_id);assert.equal(result.rows[0].unit_id,'unit-test');
});
test('rejects wrong clinic and malformed category without throwing',()=>{
 assert.equal(prepareMissedAppointments([{...fixture,clinica:{idclinica:'other'}}],'unit-test','expected').rows.length,0);
 assert.equal(prepareMissedAppointments([{...fixture,category_name:12,item_name:'Consulta'}],'unit-test').rows.length,0);
});
test('parser rejects malformed envelopes and incomplete attendance evidence',()=>{
 for(const payload of [null,[],{success:false},{success:true,data:[]},{success:true,data:{analytic_results_appointments:[{...fixture,status:'atendido',patient_id:'invalid'}]}}])assert.throws(()=>parseAppointments(payload,'atendido','clinic-test'));
 assert.deepEqual(parseAppointments({success:true,data:{analytic_results_appointments:[]}},'atendido','clinic-test'),[]);
});
test('rejects excluded services, invalid contacts, dates, status and amounts',()=>{
 for(const change of [{category_name:'Radiografia'},{patient_phone:'00000000000'},{patient_phone:'123'},{patient_name:' '},{scheduled_date:'invalid'},{amount:0},{amount:-1},{amount:Infinity},{status:'atendido'},{idagendamento:''}])assert.equal(prepareMissedAppointments([{...fixture,...change}],'unit-test').rows.length,0,JSON.stringify(change));
});
test('allows supported services and safely handles missing identity and paid amount',()=>{
 for(const category_name of ['Ultrassonografia','ULTRASSOM','Tomografia','Consulta']){
  const row=prepareMissedAppointments([{...fixture,category_name,patient_id:'invalid',amount_paid:-10}],'unit-test').rows[0];assert.ok(row);assert.equal(row.drclick_patient_id,null);assert.equal(row.paid_amount,0);
 }
});
