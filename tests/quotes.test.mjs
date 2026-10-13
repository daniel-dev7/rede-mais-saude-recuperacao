import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseQuotePage} from '../lib/quotes.ts';
const clinic='00000000-0000-4000-8000-000000000001';
const record={idorcamento:'00000000-0000-4000-8000-000000000002',idclinica:clinic,status:'aberto',codigo:'TEST',datacriacao:'2026-10-10T15:00:00Z',valorliquido:287.1,quantidadedeitems:12,paciente:{nomepaciente:'Paciente fictício',telefonecelular:'(91) 99999-9999',cpf:'not-for-output'}};
const payload=records=>({success:true,data:{customer_quotes:records,total:172,page:1}});
test('maps only confirmed fields, excluding sensitive and financial fields for operators',()=>{
 const result=parseQuotePage(payload([record]),clinic,1,false);
 assert.equal(result.total,172);assert.equal(result.quotes[0].phone,'91999999999');assert.equal(result.quotes[0].itemCount,12);
 assert.equal('amount' in result.quotes[0],false);assert.equal('cpf' in result.quotes[0],false);
 assert.equal(parseQuotePage(payload([record]),clinic,1,true).quotes[0].amount,287.1);
});
test('excludes paid, other-unit and malformed records, and deduplicates quotes',()=>{
 const result=parseQuotePage(payload([record,record,{...record,status:'quitado'},{...record,idclinica:'other'},{...record,idorcamento:'bad'}]),clinic,1,true);
 assert.equal(result.quotes.length,1);assert.equal(result.excluded,3);
});
test('rejects invalid envelopes and mismatched pagination',()=>{
 for(const input of [null,{success:false},{success:true,data:{customer_quotes:[],total:172,page:2}}])assert.throws(()=>parseQuotePage(input,clinic,1,true));
});
