import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recoveryOrigin,recoveryOriginSummary} from '../lib/recovery-origin.ts';
const event=(outcome,marker,hour=12)=>({id:'synthetic-'+hour,appointment_id:'synthetic',outcome,marker,created_at:`2026-10-16T${hour}:00:00Z`,operator_name:'Operador fictício'});
const rescheduled=event('rescheduled','platform_status:rescheduled',10);
const automatic=event('attendance_confirmed','system_attendance',12);

test('platform rescheduling is active before and after attendance without counting twice',()=>{
 assert.equal(recoveryOrigin('rescheduled',[rescheduled]),'active');
 assert.equal(recoveryOrigin('attended',[automatic,rescheduled]),'active');
 const rows=[{id:'synthetic',status:'attended',consultation_price:123.45}];
 assert.deepEqual(recoveryOriginSummary(rows,{synthetic:[rescheduled,automatic]}),{active:{count:1,amount:123.45},passive:{count:0,amount:0},unknown:{count:0,amount:0}});
});
test('DrClick return without rescheduling is passive even with contact or WhatsApp',()=>{
 for(const contacts of [[],[event('whatsapp_open_requested',null,10)],[event('contacted','platform_contact_confirmed',10)]]){
  assert.equal(recoveryOrigin('attended',[automatic,...contacts]),'passive');
 }
});
test('legacy and externally rescheduled records are passive by business rule',()=>{
 assert.equal(recoveryOrigin('attended',[]),'passive');
 assert.equal(recoveryOrigin('rescheduled',[]),'passive');
 assert.equal(recoveryOrigin('attended',[event('contacted','platform_status:attended')]),'passive');
 assert.equal(recoveryOrigin('attended',[event('contacted','platform_status:attended',11),automatic]),'passive');
 for(const status of ['pending','no_response'])assert.equal(recoveryOrigin(status,[rescheduled,automatic]),null);
});
test('later rescheduling does not claim an earlier return, and simultaneous evidence stays passive',()=>{
 assert.equal(recoveryOrigin('attended',[automatic,event('rescheduled','platform_status:rescheduled',13)]),'passive');
 assert.equal(recoveryOrigin('attended',[automatic,event('rescheduled','platform_status:rescheduled',12)]),'passive');
});
test('reset starts a new recovery cycle without attributing an older rescheduling',()=>{
 assert.equal(recoveryOrigin('attended',[rescheduled,event('contacted','platform_status:pending',11),automatic]),'passive');
 assert.equal(recoveryOrigin('rescheduled',[rescheduled,event('contacted','platform_status:pending',11)]),'passive');
});
test('summary partitions eligible rows and keeps monetary cents',()=>{
 const rows=[['a','rescheduled',0.1],['b','rescheduled',0.2],['c','attended',100],['d','attended',200],['e','pending',300]].map(([id,status,consultation_price])=>({id,status,consultation_price}));
 assert.deepEqual(recoveryOriginSummary(rows,{a:[rescheduled],b:[rescheduled],c:[automatic]}),{active:{count:2,amount:0.3},passive:{count:2,amount:300},unknown:{count:0,amount:0}});
});
