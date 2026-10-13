import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quoteSummary,collectQuotePages} from '../lib/quote-summary.ts';
const quote=(id,amount,status='pending')=>({id,amount,contactStatus:status});
test('sums individual quotes and every recorded contact outcome, without treating pending as contacted',()=>{
 const quotes=[quote('a',300.01),quote('b',400.02,'contacted'),quote('c',500.03,'recovered'),quote('d',600.04,'not_recovered'),quote('e',700.05,'no_response')];
 assert.deepEqual(quoteSummary(quotes,true),{openCount:5,contactedCount:4,openAmount:2500.15,contactedAmount:2200.14});
 assert.deepEqual(quoteSummary(quotes,false),{openCount:5,contactedCount:4});
 assert.deepEqual(quoteSummary([],true),{openCount:0,contactedCount:0,openAmount:0,contactedAmount:0});
});
test('loads all source pages before summing and paginating eligible budgets',async()=>{
 const result=await collectQuotePages(async page=>({page,total:13,excluded:page===1?5:0,quotes:page===1?[quote('a',300)]:page===2?[quote('b',500,'contacted')]:[quote('c',400,'recovered')]}));
 assert.deepEqual(quoteSummary(result.quotes,true),{openCount:3,contactedCount:2,openAmount:1200,contactedAmount:900});
 assert.equal(result.excluded,5);
});
test('rejects partial totals, duplicate pages and excessive ranges',async()=>{
 await assert.rejects(()=>collectQuotePages(async page=>({page,total:page===1?7:8,excluded:0,quotes:[]})));
 await assert.rejects(()=>collectQuotePages(async page=>({page,total:7,excluded:0,quotes:[quote('same',300)]})));
 await assert.rejects(()=>collectQuotePages(async()=>({page:1,total:10001,excluded:0,quotes:[]})));
 await assert.rejects(()=>collectQuotePages(async page=>{if(page===2)throw Error('fake unavailable');return {page,total:7,excluded:0,quotes:[]}}));
});
test('supports 1702 source quotes and counts all pages rather than only six rows',async()=>{
 const result=await collectQuotePages(async page=>({page,total:1702,excluded:0,quotes:Array.from({length:Math.min(6,1702-(page-1)*6)},(_,index)=>quote(String((page-1)*6+index),300,'contacted'))}));
 assert.deepEqual(quoteSummary(result.quotes,true),{openCount:1702,contactedCount:1702,openAmount:510600,contactedAmount:510600});
});
