import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseQuotePage} from '../lib/quotes.ts';
const clinic='00000000-0000-4000-8000-000000000001';
const record={idorcamento:'00000000-0000-4000-8000-000000000002',idclinica:clinic,status:'aberto',codigo:'TEST',datacriacao:'2026-10-10T15:00:00Z',valorliquido:300,quantidadedeitems:12,paciente:{nomepaciente:'Paciente fictício',telefonecelular:'(91) 99999-9999',cpf:'not-for-output'}};
const payload=records=>({success:true,data:{customer_quotes:records,total:172,page:1}});
test('maps only confirmed fields, excluding sensitive and financial fields for operators',()=>{
 const result=parseQuotePage(payload([record]),clinic,1,false);
 assert.equal(result.total,172);assert.equal(result.quotes[0].phone,'91999999999');assert.equal(result.quotes[0].itemCount,12);
 assert.equal('amount' in result.quotes[0],false);assert.equal('cpf' in result.quotes[0],false);
 assert.equal(parseQuotePage(payload([record]),clinic,1,true).quotes[0].amount,300);
});

test('minimum is inclusive and enforced before hiding amounts for operators',()=>{
 for(const financial of [true,false]){
  for(const amount of [0,287.1,299.99,'299.99',null,undefined,'invalid',Infinity,-1]){
   const result=parseQuotePage(payload([{...record,valorliquido:amount}]),clinic,1,financial);
   assert.equal(result.quotes.length,0);assert.equal(result.excluded,1);
  }
  for(const amount of [300,'300.00',300.01,1300]){
   const result=parseQuotePage(payload([{...record,valorliquido:amount}]),clinic,1,financial);
   assert.equal(result.quotes.length,1);
   assert.equal('amount' in result.quotes[0],financial);
  }
 }
});
test('excludes paid, other-unit and malformed records, and deduplicates quotes',()=>{
 const result=parseQuotePage(payload([record,record,{...record,status:'quitado'},{...record,idclinica:'other'},{...record,idorcamento:'bad'}]),clinic,1,true);
 assert.equal(result.quotes.length,1);assert.equal(result.excluded,3);
});
test('rejects invalid envelopes and mismatched pagination',()=>{
 for(const input of [null,{success:false},{success:true,data:{customer_quotes:[],total:172,page:2}}])assert.throws(()=>parseQuotePage(input,clinic,1,true));
});
test('accepts exact decimal metadata in text and a provably empty first page without page metadata',()=>{
 assert.equal(parseQuotePage({success:true,data:{customer_quotes:[record],total:'1',page:'1'}},clinic,1,true).quotes.length,1);
 assert.equal(parseQuotePage({success:true,data:{customer_quotes:[],total:'0'}},clinic,1,true).total,0);
 for(const total of [null,undefined,true,'','1.1','1e3','-1','9007199254740992'])assert.throws(()=>parseQuotePage({success:true,data:{customer_quotes:[],total,page:1}},clinic,1,true));
 assert.throws(()=>parseQuotePage({success:true,data:{customer_quotes:[record],total:1}},clinic,1,true));
 assert.throws(()=>parseQuotePage({success:true,data:{customer_quotes:[],total:0}},clinic,2,true));
});
