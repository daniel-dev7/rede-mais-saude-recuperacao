import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attendanceMatches,attendanceOnOrAfterMiss,missedAppointmentRow,normalizeSpecialty,validDate} from '../lib/recovery.ts';

const patient='00000000-0000-4000-8000-000000000001';
const unit='00000000-0000-4000-8000-000000000002';
const missed={id:'miss-1',unit_id:unit,drclick_patient_id:patient,specialty:'Consulta Geral',appointment_at:'2026-10-01T12:00:00Z',status:'rescheduled'};
const attended={idagendamento:'att-1',patient_id:patient,status:'atendido',category_name:'Consulta  Geral',scheduled_date:'2026-10-02T12:00:00Z'};
const record={idagendamento:'external-1',patient_id:patient,status:'faltou',patient_name:' Paciente fictício ',patient_phone:'(91) 99999-9999',category_name:'Consulta Geral',scheduled_date:'2026-10-01T12:00:00Z',amount:100,amount_paid:20};

test('normalizes accents and spaces without deleting meaningful letters',()=>{
 assert.equal(normalizeSpecialty('  Cónsulta  Geral '),'consulta geral');
 assert.equal(normalizeSpecialty('Tomografia'),'tomografia');
 assert.notEqual(normalizeSpecialty('Consulta'),normalizeSpecialty('onsulta'));
});
test('imports a formatted valid phone and preserves the patient ID',()=>{
 const row=missedAppointmentRow(record,unit);
 assert.equal(row.patient_phone,'91999999999');
 assert.equal(row.patient_name,'Paciente fictício');
 assert.equal(row.drclick_patient_id,patient);
});
test('rejects free, unsupported, invalid and zero-phone records',()=>{
 for(const change of [{amount:0},{amount:Infinity},{category_name:'Laboratório'},{patient_phone:'00000000000'},{patient_phone:123},{scheduled_date:'bad'},{patient_name:null}])assert.equal(missedAppointmentRow({...record,...change},unit),null);
 assert.equal(missedAppointmentRow({...record,patient_id:'bad'},unit).drclick_patient_id,null);
});
test('rejects calendar dates that JavaScript would silently roll forward',()=>{
 assert.equal(validDate('2026-02-30'),false);
 assert.equal(validDate('2024-02-29'),true);
 assert.equal(validDate(null),false);
});
test('matches attendance on or after the missed day for the same patient, specialty and unit',()=>{
 assert.equal(attendanceMatches([missed],[attended],unit).length,1);
 for(const change of [{unit_id:'other-unit'},{drclick_patient_id:'00000000-0000-4000-8000-000000000003'},{specialty:'Tomografia'},{appointment_at:'2026-10-03T12:00:00Z'},{status:'attended'}])assert.equal(attendanceMatches([{...missed,...change}],[attended],unit).length,0);
});
test('counts an earlier hour on the same clinic day, but excludes previous days',()=>{
 assert.equal(attendanceMatches([missed],[{...attended,scheduled_date:'2026-10-01T11:00:00Z'}],unit).length,1);
 assert.equal(attendanceOnOrAfterMiss('2026-10-01T12:00:00Z',missed.appointment_at),true);
 assert.equal(attendanceOnOrAfterMiss('2026-09-30T23:00:00-03:00',missed.appointment_at),false);
 assert.equal(attendanceOnOrAfterMiss('2026-10-02T00:01:00Z','2026-10-02T04:00:00Z'),false);
 assert.equal(attendanceOnOrAfterMiss('bad',missed.appointment_at),false);
});
test('does not use one attendance for two missed appointments',()=>{
 assert.equal(attendanceMatches([missed,{...missed,id:'miss-2'}],[attended],unit).length,0);
 assert.equal(attendanceMatches([missed,{...missed,id:'miss-2',status:'attended'}],[attended],unit).length,0);
});
test('accepts a matching procedure even when the category is broader',()=>{
 assert.equal(attendanceMatches([missed],[{...attended,category_name:'Consultas',item_name:'Consulta Geral'}],unit).length,1);
});
test('does not resolve multiple attendances ambiguously and deduplicates repeated API rows',()=>{
 assert.equal(attendanceMatches([missed],[attended,{...attended,idagendamento:'att-2'}],unit).length,0);
 assert.equal(attendanceMatches([missed],[attended,attended],unit).length,1);
});
