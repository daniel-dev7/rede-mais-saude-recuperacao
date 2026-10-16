import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordedContact,recoveryAuthor,contactLabel,belongsToContacts} from '../lib/appointment-history.ts';
const event=(id,outcome,marker=null)=>({id,outcome,marker,appointment_id:'synthetic',created_at:'2026-10-13T12:00:00Z',operator_name:'Operador fictício'});
test('WhatsApp openings do not prove a contact and imported attendance has no invented author',()=>{
 for(const outcome of ['whatsapp_opened','whatsapp_open_requested'])assert.equal(recordedContact(event('a',outcome)),false);
 assert.equal(belongsToContacts('pending',[event('a','whatsapp_open_requested')]),false);
 assert.equal(belongsToContacts('attended',[]),false);assert.equal(recoveryAuthor([]),null);
 const automatic=event('a','attendance_confirmed','system_attendance');
 assert.equal(recordedContact(automatic),false);assert.equal(recoveryAuthor([automatic]),null);
 assert.equal(contactLabel(automatic),'Comparecimento confirmado pelo DrClick');
});
test('confirmed contact includes pending patients, while pending reset does not fabricate contact',()=>{
 assert.equal(belongsToContacts('pending',[event('a','contacted','platform_contact_confirmed')]),true);
 assert.equal(recordedContact(event('b','contacted','platform_status:pending')),false);
});
test('recovery attribution retains rescheduling actor across later WhatsApp and confirmed contacts',()=>{
 const recovery=event('a','rescheduled');assert.equal(recoveryAuthor([recovery,event('b','whatsapp_open_requested'),event('c','contacted')]),recovery);
 assert.equal(recoveryAuthor([recovery,event('d','contacted','platform_status:attended')]),recovery);
 assert.equal(contactLabel(event('d','contacted','platform_status:attended')),'Comparecimento registrado');
});

test('attendance alone and manual attendance markers do not prove a team contact',()=>{
 assert.equal(belongsToContacts('attended',[event('a','attendance_confirmed','system_attendance')]),false);
 assert.equal(belongsToContacts('attended',[event('a','contacted','platform_status:attended')]),false);
 assert.equal(belongsToContacts('attended',[event('a','rescheduled','platform_status:rescheduled')]),true);
});
