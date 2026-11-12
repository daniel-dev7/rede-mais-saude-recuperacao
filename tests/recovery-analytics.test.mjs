import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chartDays,dailyRecovery,dailyChange,recoveryComposition,clinicDay} from '../lib/recovery-analytics.ts';
import {recoveryOrigin,recoveryOriginSummary} from '../lib/recovery-origin.ts';
import {quoteDailySummary} from '../lib/quote-summary.ts';
const event=(outcome,marker)=>({created_at:'2026-10-01T12:00:00Z',outcome,marker});
test('daily cohorts preserve cent totals, origin partition and clinic dates including empty days',()=>{
 const rows=[['a','rescheduled',100,'2026-10-02T02:30:00Z'],['b','attended',200,'2026-10-02T14:00:00Z'],['c','attended',0.2,'2026-10-02T14:00:00Z'],['d','pending',0.1,'2026-10-02T14:00:00Z'],['e','no_response',300,'2026-10-02T14:00:00Z']].map(([id,status,consultation_price,appointment_at])=>({id,status,consultation_price,appointment_at}));
 const history={a:[event('rescheduled','platform_status:rescheduled')],b:[event('attendance_confirmed','system_attendance')]};
 const points=dailyRecovery(chartDays('2026-10-01','2026-10-03'),rows,history,recoveryOrigin,[{day:'2026-10-02',openCount:2,contactedCount:1,recoveredCount:1,openAmount:1000,contactedAmount:300,recoveredAmount:300}]);
 assert.equal(points[0].activeAmount,0);assert.equal(points[1].passiveAmount,200.2);assert.equal(points[1].unknownAmount,0);assert.equal(points[1].remainingAmount,300.1);assert.equal(points[1].totalRecovered,500.2);assert.equal(points[1].rate,50);assert.equal(points[2].appointmentCount,0);assert.equal(points[2].rate,0);
 for(const point of points)assert.equal(Math.round(point.potentialAmount*100),Math.round((point.activeAmount+point.passiveAmount+point.unknownAmount+point.remainingAmount)*100));
 const parts=recoveryComposition(600.3,300.2,recoveryOriginSummary(rows,history));assert.equal(parts.at(-1).amount,300.1);
 assert.equal(clinicDay(rows[0].appointment_at),'2026-10-01');
});
test('calendar days cross leap years and reject incomplete, invalid or oversized windows',()=>{
 assert.deepEqual(chartDays('2024-02-28','2024-03-01'),['2024-02-28','2024-02-29','2024-03-01']);
 for(const [start,end] of [['','2026-10-01'],['2026-02-30','2026-03-03'],['2026-10-02','2026-10-01'],['2025-01-01','2026-01-02']])assert.equal(chartDays(start,end),null);
 assert.equal(chartDays('2026-10-01','2026-10-01').length,1);
});
test('daily changes handle reduction, zero baselines and percentage points without Infinity',()=>{
 assert.deepEqual(dailyChange(50,100),{direction:-1,label:'-50%'});
 assert.deepEqual(dailyChange(150,100),{direction:1,label:'+50%'});
 assert.match(dailyChange(100,0).label,/Sem base/);
 assert.equal(dailyChange(0,0).label,'Sem variação');
 assert.equal(dailyChange(75,50,true).label,'+25 p.p.');
});
test('daily quote summary includes all quotes, tracks recorded contact and exposes no patient fields',()=>{
 const quotes=[{id:'synthetic-a',createdAt:'2026-10-02T02:30:00Z',amount:300.1,contactStatus:'contacted',patientName:'Paciente fictício'},{id:'synthetic-b',createdAt:'2026-10-02T14:00:00Z',amount:400.2,contactStatus:'pending',patientName:'Paciente fictício'}];
 assert.deepEqual(quoteDailySummary(quotes),[{day:'2026-10-01',openCount:1,contactedCount:1,recoveredCount:0,partialCount:0,openAmount:300.1,contactedAmount:300.1,recoveredAmount:0,remainingAmount:300.1,discountAmount:0,closedAmount:0},{day:'2026-10-02',openCount:1,contactedCount:0,recoveredCount:0,partialCount:0,openAmount:400.2,contactedAmount:0,recoveredAmount:0,remainingAmount:400.2,discountAmount:0,closedAmount:0}]);
});

test('financial charts distinguish contact from manual recovery and remove recovery after reversal',()=>{
 const base={id:'open-original',createdAt:'2026-10-02T12:00:00Z',amount:350.25};
 for(const status of ['pending','contacted','no_response','not_recovered','recovered']){
  const daily=quoteDailySummary([{...base,contactStatus:status,receivedAmount:status==='recovered'?350.25:0}]);
  const [point]=dailyRecovery(['2026-10-02'],[],{},recoveryOrigin,daily);
  assert.equal(point.quoteRecovered,status==='recovered'?350.25:0);
  assert.equal(point.quoteRecoveredCount,status==='recovered'?1:0);
  assert.equal(point.quoteRemaining,status==='recovered'?0:350.25);
 }
});
