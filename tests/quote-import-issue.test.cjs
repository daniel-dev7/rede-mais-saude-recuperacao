const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
// O mesmo carregamento mantém a identidade da classe usada para validar a forma segura.
const cache=new Map();
const {QuoteResponseError}=load('lib/quotes.ts',{},cache);
const {quoteImportIssue}=load('lib/quote-import-issue.ts',{},cache);
test('diagnostics retain only fixed metadata paths and types, never unknown fields or values',()=>{
 const payload={success:true,data:{customer_quotes:[{patient_name:'PRIVATE CANARY'}],pagination:{total:'PRIVATE CANARY',current_page:1,secret:'PRIVATE CANARY'},secret:'PRIVATE CANARY'}};
 const error=new QuoteResponseError('Total de orçamentos ausente ou inválido na resposta do DrClick.',payload);
 const issue=quoteImportIssue(error);
 assert.equal(issue.code,'SOURCE_TOTAL');assert.match(issue.shape,/dataPagination_total=string/);assert.match(issue.shape,/dataPagination_current_page=number/);
 assert.equal(JSON.stringify(issue).includes('PRIVATE CANARY'),false);assert.equal(issue.shape.includes('secret'),false);
 const unknown=Error('PRIVATE CANARY');unknown.shape='PRIVATE CANARY';
 assert.equal(quoteImportIssue(unknown).code,'IMPORT_UNEXPECTED');assert.equal('shape' in quoteImportIssue(unknown),false);
});
