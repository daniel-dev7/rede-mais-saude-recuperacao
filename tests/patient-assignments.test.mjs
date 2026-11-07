import {test} from 'node:test';
import assert from 'node:assert/strict';
import {patientAssignmentFor} from '../lib/patient-assignments.ts';

const unit='00000000-0000-4000-8000-000000000001';
const otherUnit='00000000-0000-4000-8000-000000000002';
const patient='00000000-0000-4000-8000-000000000003';
const assignments=[{unit_id:unit,patient_id:patient,source_key:'missed',record_key:'missed-id',operator_id:'operator',operator_name:'Operador'}];

test('shares an assigned patient across origin lists in the same unit only',()=>{
 assert.equal(patientAssignmentFor(assignments,unit,'quote','quote-id',patient),assignments[0]);
 assert.equal(patientAssignmentFor(assignments,otherUnit,'quote','quote-id',patient),null);
});

test('keeps records without a patient ID separate by source and record',()=>{
 const anonymous=[{unit_id:unit,patient_id:null,source_key:'cancelled',record_key:'external-1',operator_id:'operator',operator_name:'Operador'}];
 assert.equal(patientAssignmentFor(anonymous,unit,'cancelled','external-1',null),anonymous[0]);
 assert.equal(patientAssignmentFor(anonymous,unit,'quote','external-1',null),null);
 assert.equal(patientAssignmentFor(anonymous,unit,'cancelled','external-2',null),null);
});
