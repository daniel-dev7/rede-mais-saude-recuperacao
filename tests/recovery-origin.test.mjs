import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recoveryOrigin,recoveryOriginSummary,teamRescheduled} from '../lib/recovery-origin.ts';
const event=(outcome,marker,hour=12)=>({id:'synthetic-'+hour,appointment_id:'synthetic',outcome,marker,created_at:`2026-10-16T${hour}:00:00Z`,operator_name:'Operador fictício'});
const rescheduled=event('rescheduled','platform_status:rescheduled',10);
const automatic=event('attendance_confirmed','system_attendance',12);

test('platform rescheduling is active before and after attendance without counting twice',()=>{
 assert.equal(recoveryOrigin('rescheduled',[rescheduled]),null);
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
 assert.equal(recoveryOrigin('rescheduled',[]),null);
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
 assert.equal(recoveryOrigin('rescheduled',[rescheduled,event('contacted','platform_status:pending',11)]),null);
});
test('summary partitions eligible rows and keeps monetary cents',()=>{
 const rows=[['a','rescheduled',0.1],['b','rescheduled',0.2],['c','attended',100],['d','attended',200],['e','pending',300]].map(([id,status,consultation_price])=>({id,status,consultation_price}));
 assert.deepEqual(recoveryOriginSummary(rows,{a:[rescheduled],b:[rescheduled],c:[automatic]}),{active:{count:0,amount:0},passive:{count:2,amount:300},unknown:{count:0,amount:0}});
});

test('team follow-up retains waiting patients without recognizing financial recovery',()=>{
 const rows=[{id:'waiting',status:'rescheduled',consultation_price:150},{id:'returned',status:'attended',consultation_price:100},{id:'external',status:'rescheduled',consultation_price:200}];
 const history={waiting:[rescheduled],returned:[rescheduled,automatic],external:[]};
 const team=rows.filter(row=>teamRescheduled(row.status,history[row.id]));
 assert.deepEqual(team.map(row=>row.id),['waiting','returned']);
 assert.equal(team.filter(row=>row.status==='rescheduled').length,1);
 assert.equal(team.filter(row=>row.status==='attended').length,1);
 assert.deepEqual(recoveryOriginSummary(rows,history),{active:{count:1,amount:100},passive:{count:0,amount:0},unknown:{count:0,amount:0}});
});
test('team follow-up excludes stale, invalid and late rescheduling evidence',()=>{
 const reset=event('contacted','platform_status:pending',11);
 for(const status of ['pending','no_response','opted_out'])assert.equal(teamRescheduled(status,[rescheduled]),false);
 assert.equal(teamRescheduled('rescheduled',[]),false);
 assert.equal(teamRescheduled('rescheduled',[rescheduled,reset]),false);
 assert.equal(teamRescheduled('rescheduled',[rescheduled,reset,event('rescheduled','platform_status:rescheduled',13)]),true);
 assert.equal(teamRescheduled('attended',[automatic,event('rescheduled','platform_status:rescheduled',13)]),false);
 assert.equal(teamRescheduled('attended',[automatic,event('rescheduled','platform_status:rescheduled',12)]),false);
 assert.equal(teamRescheduled('rescheduled',[{...rescheduled,created_at:'invalid'}]),false);
});
