const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-ts.cjs');
const {aggregateAppointments,rankLabels}=load('lib/overview-analytics.ts');
const fixture=require('./helpers/overview-fixture.cjs');
test('overview preserves financial cents, all records, recovery partition and missing price coverage',()=>{
 const value=fixture();assert.equal(value.missed.data.total,4);assert.equal(value.missed.data.recoveredAmount,350);assert.equal(value.missed.data.remaining,300);
 assert.equal(value.cancelled.data.total,3);assert.equal(value.cancelled.data.potential,300);assert.equal(value.cancelled.data.knownAmounts,2);
 assert.equal(value.missed.data.units[0].count,4);assert.equal(value.cancelled.data.units[0].count,2);
 assert.equal(value.cancelled.data.exams[0].count,2);
 assert.deepEqual(Object.values(value.missed.data.origins).map(group=>group.count),[1,2,0]);
 const op=fixture({financial:false});for(const source of ['missed','cancelled']){assert.equal('potential' in op[source].data,false);assert.ok(Object.values(op[source].data.origins).every(group=>!('amount' in group)))}
 assert.equal('potential' in op.quotes.data,false);
});
test('rankings group case and accents but do not conflate different services',()=>{
 assert.deepEqual(rankLabels(['Clínica A',' clinica   a ','Clínica B']).map(row=>row.count),[2,1]);
 const row={id:'synthetic',externalId:'synthetic',unitId:'unit-test',unitName:'Clínica A',specialty:'Imagem',categoryName:null,itemName:null,at:'2026-10-02T02:00:00Z',status:'pending',amount:.1};
 const data=aggregateAppointments([row,{...row,id:'synthetic-2',amount:.2}], '2026-10-01','2026-10-02',true,'missed');
 assert.equal(data.daily[0].total,2);assert.equal(data.daily[0].potential,.3);assert.equal(data.daily[1].total,0);assert.equal(data.exams.length,0);assert.equal(data.knownServices,0);assert.equal(data.heat.flat().reduce((a,b)=>a+b,0),2);
 assert.throws(()=>aggregateAppointments([row],'2026-10-02','2026-10-03',true,'missed'),/outside/);
});
test('metadata update failure preserves inserted counts and strips database detail',async()=>{
 const {saveMissedAppointments,ImportPersistenceError}=load('lib/import-appointments.ts');
 const admin={from:()=>({upsert:()=>({select:async()=>({data:[{id:'synthetic'}],error:null})})}),rpc:async()=>({error:{code:'42883',message:'PRIVATE DETAIL'}})};
 await assert.rejects(saveMissedAppointments(admin,[{external_id:'synthetic',unit_id:'unit-test',category_name:'Imagem',item_name:'Tomografia'}]),error=>error instanceof ImportPersistenceError&&error.inserted===1&&error.databaseCode==='42883'&&!error.message.includes('PRIVATE DETAIL'));
});
