const {test}=require('node:test');
const assert=require('node:assert/strict');
const {prepareMissedAppointments,parseAppointments}=require('./helpers/load-ts.cjs')('lib/drclick-records.ts');
const fixture={idagendamento:'appointment-test',status:'faltou',scheduled_date:'2026-10-10T12:00:00Z',patient_id:'00000000-0000-4000-8000-000000000001',patient_name:' Paciente fictício ',patient_phone:'(00) 00000-0001',category_name:'Consulta',amount:100,amount_paid:20};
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
