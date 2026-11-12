import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quoteSummary,collectQuotePages,mapConcurrent} from '../lib/quote-summary.ts';
const quote=(id,amount,status='pending')=>({id,amount,contactStatus:status,receivedAmount:status==='recovered'?amount:0});
test('inicia a próxima consulta sem esperar a página lenta e mantém o limite e a ordem',async()=>{
 let release;const slow=new Promise(resolve=>{release=resolve});
 let notify;const advanced=new Promise(resolve=>{notify=resolve});
 let active=0,maxActive=0;
 const pending=mapConcurrent([1,2,3,4],2,async item=>{
  active++;maxActive=Math.max(maxActive,active);
  if(item===1)await slow;
  if(item===3)notify();
  active--;return item;
 });
 try{await advanced;assert.equal(maxActive,2)}finally{release()}
 assert.deepEqual(await pending,[1,2,3,4]);
});
test('interrompe o agendamento de novas consultas quando uma delas falha',async()=>{
 const started=[];
 await assert.rejects(()=>mapConcurrent([1,2,3],1,async item=>{started.push(item);throw Error('falha fictícia')}));
 assert.deepEqual(started,[1]);
});
test('sums individual quotes and every recorded contact outcome, without treating pending as contacted',()=>{
 const quotes=[quote('a',300.01),quote('b',400.02,'contacted'),quote('c',500.03,'recovered'),quote('d',600.04,'not_recovered'),quote('e',700.05,'no_response')];
 assert.deepEqual(quoteSummary(quotes,true),{openCount:5,contactedCount:4,recoveredCount:1,partialCount:0,openAmount:2500.15,contactedAmount:2200.14,recoveredAmount:500.03,remainingAmount:2000.12,discountAmount:0,closedAmount:0});
 assert.deepEqual(quoteSummary(quotes,false),{openCount:5,contactedCount:4,recoveredCount:1,partialCount:0});
 assert.deepEqual(quoteSummary([],true),{openCount:0,contactedCount:0,recoveredCount:0,partialCount:0,openAmount:0,contactedAmount:0,recoveredAmount:0,remainingAmount:0,discountAmount:0,closedAmount:0});
});
test('loads all source pages before summing and paginating eligible budgets',async()=>{
 const result=await collectQuotePages(async page=>({page,total:13,excluded:page===1?5:0,sourceCount:page>=4?0:page===3?1:6,quotes:page===1?[quote('a',300)]:page===2?[quote('b',500,'contacted')]:page===3?[quote('c',400,'recovered')]:[]}));
 assert.deepEqual(quoteSummary(result.quotes,true),{openCount:3,contactedCount:2,recoveredCount:1,partialCount:0,openAmount:1200,contactedAmount:900,recoveredAmount:400,remainingAmount:800,discountAmount:0,closedAmount:0});
 assert.equal(result.excluded,5);
});
test('loads pages concurrently with a bounded limit and retries duplicate pagination',async()=>{
 let active=0,maxActive=0;const calls=[];
 const result=await collectQuotePages(async page=>{
  calls.push(page);active++;maxActive=Math.max(maxActive,active);
  await new Promise(resolve=>setTimeout(resolve,5));active--;
  return {page,total:13,excluded:0,sourceCount:page>=4?0:page===3?1:6,quotes:page>=4?[]:[quote(String(page),300)]};
 },2);
 assert.deepEqual(calls.sort((a,b)=>a-b),[1,2,3]);assert.equal(maxActive,2);assert.equal(result.quotes.length,3);
 let attempts=0;
 await assert.rejects(()=>collectQuotePages(async page=>{attempts++;return {page,total:12,excluded:0,sourceCount:page>=4?0:page===3?1:6,quotes:page>=4?[]:[quote('same',300)]}}));
 assert.equal(attempts,12);
});
test('rejects invalid pages, unavailable pages and excessive ranges',async()=>{
 await assert.rejects(()=>collectQuotePages(async page=>({page:page===1?2:page,total:7,excluded:0,sourceCount:6,quotes:[]})));
 await assert.rejects(()=>collectQuotePages(async page=>{if(page===2)throw Error('fake unavailable');return {page,total:7,excluded:0,sourceCount:6,quotes:[]}},1));
 await assert.rejects(()=>collectQuotePages(async()=>({page:1,total:10001,excluded:0,quotes:[]})));
});
test('supports 1702 source quotes and counts all pages rather than only six rows',async()=>{
 const result=await collectQuotePages(async page=>({page,total:1702,excluded:0,quotes:Array.from({length:Math.min(6,1702-(page-1)*6)},(_,index)=>quote(String((page-1)*6+index),300,'contacted'))}));
 assert.deepEqual(quoteSummary(result.quotes,true),{openCount:1702,contactedCount:1702,recoveredCount:0,partialCount:0,openAmount:510600,contactedAmount:510600,recoveredAmount:0,remainingAmount:510600,discountAmount:0,closedAmount:0});
});

test('recorded receipts use the original open quote without a paid quote number',()=>{
 const original={...quote('open-original',400.01,'recovered'),code:'ORC-ORIGINAL',sourceOpen:true};
 const anotherUnit={...quote('another-unit-original',600.02,'recovered'),unitName:'Cidade Nova 6',sourceOpen:true};
 assert.deepEqual(quoteSummary([original,anotherUnit],true),{openCount:2,contactedCount:2,recoveredCount:2,partialCount:0,openAmount:1000.03,contactedAmount:1000.03,recoveredAmount:1000.03,remainingAmount:0,discountAmount:0,closedAmount:0});
 for(const status of ['pending','contacted','no_response','not_recovered']){
  assert.equal(quoteSummary([{...original,contactStatus:status,receivedAmount:0}],true).recoveredAmount,0);
  assert.equal(quoteSummary([{...original,contactStatus:status,receivedAmount:0}],false).recoveredCount,0);
 }
 assert.equal('recoveredAmount' in quoteSummary([original],false),false);
});
