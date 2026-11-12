const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const {quoteImportPeriod,loadQuoteImport,importedQuoteRows}=load('lib/quote-import.ts');
const clinic='00000000-0000-4000-8000-000000000001';
const quote='00000000-0000-4000-8000-000000000002';
const page=(p=1)=>({success:true,data:{total:1,page:p,customer_quotes:[{idorcamento:quote,idclinica:clinic,status:'aberto',datacriacao:'2026-10-10T12:00:00Z',valorliquido:300}]}});
test('import accepts wider valid date ranges while still rejecting future and invalid dates',()=>{
 const now=new Date('2026-10-15T12:00:00Z');
 assert.equal(quoteImportPeriod('2026-10-06','2026-10-15',now),true);
 assert.equal(quoteImportPeriod('2026-09-21','2026-10-15',now),true);
 for(const [start,end] of [['2026-10-15','2026-10-16'],['2026-02-30','2026-03-01'],['2026-10-15','2026-10-06']])assert.equal(quoteImportPeriod(start,end,now),false);
});
test('import retries transient errors and never retries rejected credentials',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 Object.assign(process.env,{DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'synthetic'});
 let calls=0;
 global.fetch=async url=>{calls++;assert.equal(url.pathname,'/api/customerquotes');assert.equal(url.searchParams.get('status'),'aberto');assert.equal(url.searchParams.get('start_date'),'2026-10-06');assert.equal(url.searchParams.get('end_date'),'2026-10-15');return calls===1?new Response('',{status:429}):Response.json(page())};
 const result=await loadQuoteImport(clinic,'2026-10-06','2026-10-15',new AbortController().signal);
 assert.equal(calls,2);assert.equal(result.quotes.length,1);
 const rows=importedQuoteRows(result.quotes,'synthetic-unit');assert.equal(rows[0].quote_id,quote);assert.equal(rows[0].amount,300);assert.equal('status' in rows[0],false);
 calls=0;global.fetch=async()=>{calls++;return new Response('',{status:401})};
 await assert.rejects(()=>loadQuoteImport(clinic,'2026-10-06','2026-10-15',new AbortController().signal),/credencial/);assert.equal(calls,1);
});
test('out-of-window and malformed responses cannot be persisted as successful imports',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 global.fetch=async()=>Response.json(page());
 await assert.rejects(()=>loadQuoteImport(clinic,'2026-10-11','2026-10-15',new AbortController().signal),/fora do período/);
 global.fetch=async()=>Response.json({success:true,data:{}});
 await assert.rejects(()=>loadQuoteImport(clinic,'2026-10-06','2026-10-15',new AbortController().signal));
});
test('dates without offsets use clinic time and truncated pagination is rejected',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 const payload=page();payload.data.customer_quotes[0].datacriacao='2026-10-10';
 global.fetch=async()=>Response.json(payload);
 const result=await loadQuoteImport(clinic,'2026-10-10','2026-10-10',new AbortController().signal);
 assert.equal(result.quotes[0].createdAt,'2026-10-10T00:00:00-03:00');
 payload.data.total=2;global.fetch=async()=>Response.json(payload);
 await assert.rejects(()=>loadQuoteImport(clinic,'2026-10-10','2026-10-10',new AbortController().signal),/todos os orçamentos/);
});
test('preserves the overall import deadline separately from a DrClick request timeout',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 const controller=new AbortController(),deadline=new DOMException('deadline','TimeoutError');
 global.fetch=async()=>{controller.abort(deadline);throw deadline};
 await assert.rejects(()=>loadQuoteImport(clinic,'2026-10-06','2026-10-15',controller.signal),error=>error.name==='TimeoutError');
});

test('import requests open quotes only and rejects paid records even when returned by DrClick',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 Object.assign(process.env,{DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'synthetic'});
 global.fetch=async url=>{
  assert.equal(url.searchParams.get('status'),'aberto');
  const payload=page();
  payload.data.total=2;
  payload.data.customer_quotes.push({...payload.data.customer_quotes[0],idorcamento:'00000000-0000-4000-8000-000000000099',status:'quitado'});
  return Response.json(payload);
 };
 const result=await loadQuoteImport(clinic,'2026-10-06','2026-10-15',new AbortController().signal);
 assert.deepEqual(result.quotes.map(row=>row.id),[quote]);
 assert.equal(result.excluded,1);
});
