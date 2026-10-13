import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appointmentStatuses,displayAppointmentStatus} from '../lib/appointment-status.ts';

test('offers only the four requested appointment statuses',()=>{
 assert.deepEqual(Object.values(appointmentStatuses),['Pendente','Reagendado','Compareceu','Sem Resposta']);
});

test('legacy contact outcomes never imply rescheduling or attendance',()=>{
 for(const status of ['contacted','opted_out'])assert.equal(displayAppointmentStatus(status),'pending');
 for(const status of Object.keys(appointmentStatuses))assert.equal(displayAppointmentStatus(status),status);
});
