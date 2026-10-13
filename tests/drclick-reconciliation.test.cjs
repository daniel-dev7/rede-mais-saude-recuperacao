const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const {attendanceMatches,readAllById,mapConcurrent}=load('lib/drclick-reconciliation.ts');
const {isCalendarDate,attendanceDates}=load('lib/drclick-validation.ts');
const patient='00000000-0000-4000-8000-000000000001';
const miss={id:'miss-1',unit_id:'unit-1',drclick_patient_id:patient,specialty:'Consulta',appointment_at:'2026-10-01T12:00:00Z',status:'pending'};
const attended={idagendamento:'attended-1',patient_id:patient,status:'atendido',category_name:'consulta',scheduled_date:'2026-10-02T12:00:00Z'};
test('matches only same patient, unit, procedure and later attendance',()=>{
 assert.equal(attendanceMatches([miss],[attended],'unit-1').length,1);
 for(const r of [{...attended,patient_id:'other'},{...attended,category_name:'Tomografia'},{...attended,scheduled_date:'2026-09-30T12:00:00Z'},{...attended,scheduled_date:'invalid'}])assert.equal(attendanceMatches([miss],[r],'unit-1').length,0);
 assert.equal(attendanceMatches([miss],[attended],'unit-2').length,0);
});
test('preserves same-clinic-day attendance even with an earlier timestamp',()=>{
 assert.equal(attendanceMatches([miss],[{...attended,scheduled_date:'2026-10-01T09:00:00Z'}],'unit-1').length,1);
});
test('one attendance cannot recover two missed appointments',()=>{
 assert.equal(attendanceMatches([miss,{...miss,id:'miss-2'}],[attended],'unit-1').length,0);
});
test('an ambiguous missed appointment still blocks reuse by another unique candidate',()=>{
 const otherMiss={...miss,id:'miss-2',specialty:'Ultrassonografia'};
 const shared={...attended,item_name:'Ultrassonografia'};
 const otherAttendance={...attended,idagendamento:'attended-2'};
 assert.equal(attendanceMatches([miss,otherMiss],[shared,otherAttendance],'unit-1').length,0);
});
test('two attendances on separate dates make a missed appointment ambiguous',()=>{
 assert.equal(attendanceMatches([miss],[attended,{...attended,idagendamento:'attended-2',scheduled_date:'2026-10-05T12:00:00Z'}],'unit-1').length,0);
});
test('duplicates are counted once; conflicting duplicate evidence is rejected',()=>{
 assert.equal(attendanceMatches([miss],[attended,attended],'unit-1').length,1);
 assert.equal(attendanceMatches([miss],[attended,{...attended,patient_id:'other'}],'unit-1').length,0);
});
test('previously used attendance and already recovered misses are excluded',()=>{
 assert.equal(attendanceMatches([miss],[attended],'unit-1',new Set(['attended-1'])).length,0);
 assert.equal(attendanceMatches([{...miss,status:'attended'}],[attended],'unit-1').length,0);
 assert.equal(attendanceMatches([miss,{...miss,id:'old',status:'attended'}],[attended],'unit-1').length,0);
});
test('paginates beyond 1000 rows even when server caps pages below requested size',async()=>{
 const rows=Array.from({length:1205},(_,i)=>({id:String(i).padStart(5,'0')}));
 const result=await readAllById(async after=>rows.filter(r=>after===undefined||r.id>after).slice(0,200));
 assert.equal(result.length,1205);assert.equal(new Set(result.map(r=>r.id)).size,1205);
});
test('pagination fails on errors or a non-progressing cursor',async()=>{
 await assert.rejects(()=>readAllById(async()=>[{id:'a'}]),/Paginação/);
 await assert.rejects(()=>readAllById(async()=>{throw Error('db unavailable')}),/db unavailable/);
});
test('concurrency is bounded and output retains input order',async()=>{
 let active=0,peak=0;
 const result=await mapConcurrent([0,1,2,3,4],2,async i=>{peak=Math.max(peak,++active);await new Promise(resolve=>setImmediate(resolve));active--;return i*2});
 assert.deepEqual(result,[0,2,4,6,8]);assert.equal(peak,2);
});
test('calendar validation rejects normalized invalid dates and spans year boundaries',()=>{
 for(const d of ['2026-02-30','2026-13-01','2026-1-01','2025-02-29'])assert.equal(isCalendarDate(d),false);
 assert.ok(isCalendarDate('2024-02-29'));assert.equal(attendanceDates('2026-01-03').at(-1),'2025-12-25');
});
