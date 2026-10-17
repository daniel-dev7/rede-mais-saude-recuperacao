const {test}=require('node:test');const assert=require('node:assert/strict');
const {saveMissedAppointments,ImportPersistenceError}=require('./helpers/load-ts.cjs')('lib/import-appointments.ts');
test('a later failed batch retains successful insert counts without returning database details',async()=>{
 let batches=0;
 const admin={rpc:async()=>({error:null}),from(){return {upsert(){return {select:async()=>{batches++;return batches===1?{data:[{id:'synthetic-one'}],error:null}:{data:null,error:{code:'23503',message:'SENSITIVE_DATA_MUST_NOT_ESCAPE'}}}}}}}};
 await assert.rejects(saveMissedAppointments(admin,Array.from({length:101},(_,i)=>({external_id:'synthetic-'+i}))),error=>error instanceof ImportPersistenceError&&error.inserted===1&&error.databaseCode==='23503'&&!error.message.includes('SENSITIVE_DATA'));
});
test('failed identity updates retain completed counts and limit concurrency',async()=>{
 let active=0,peak=0;
 const admin={rpc:async()=>({error:null}),from(){let external;const query={upsert:()=>query,update:()=>query,eq:(column,value)=>{if(column==='external_id')external=value;return query},is:()=>query,select:async()=>{if(!external)return {data:[],error:null};active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,5));active--;return external==='synthetic-2'?{data:null,error:{code:'23503'}}:{data:[{id:'synthetic'}],error:null}}};return query}};
 const rows=Array.from({length:5},(_,i)=>({external_id:'synthetic-'+i,unit_id:'synthetic-unit',drclick_patient_id:'synthetic-patient'}));
 await assert.rejects(saveMissedAppointments(admin,rows),error=>error instanceof ImportPersistenceError&&error.patientIdsUpdated===3);assert.equal(peak,4);
});
