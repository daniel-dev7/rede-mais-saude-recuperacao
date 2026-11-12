const {test}=require('node:test');
const assert=require('node:assert/strict');
const {adminReportHtml}=require('./helpers/load-ts.cjs')('lib/admin-report.ts');
const fixture=require('./helpers/overview-fixture.cjs');
test('visual report preserves totals and scope while summarizing rankings in three pages',()=>{
 const data=fixture();data.missed.data.units=Array.from({length:23},(_,i)=>({label:'Unidade fictícia '+i,count:1}));
 const html=adminReportHtml(data,'Unidade aplicada',new Date('2026-10-19T12:00:00Z'));
 for(const text of ['01/10/2026','15/10/2026','Unidade aplicada','Top 4 de 23 grupos','demais grupos: 19','R$ 600,00','Categoria e serviço completos','Ativa, passiva e a recuperar','50%','Análise descritiva automática'])assert.ok(html.includes(text),text);
 assert.equal((html.match(/<section class="sheet">/g)||[]).length,3);assert.match(html,/<polyline/);assert.match(html,/<circle/);assert.match(html,/Detalhes e séries completas permanecem no painel/);
 assert.ok(!html.includes('synthetic-'));assert.ok(!html.includes('mapa de horários</h'));
});
test('unavailable sources and incomplete synchronization are explicit rather than zero success',()=>{
 const data=fixture();data.missed={status:'error',error:'sensitive-upstream-detail'};data.cancelled.data.sync={completedUnits:0,totalUnits:2,through:null,updatedAt:null};
 const html=adminReportHtml(data,'Todas');assert.match(html,/RELATÓRIO PARCIAL/);assert.match(html,/Cobertura de cancelados incompleta/);assert.ok(!html.includes('sensitive-upstream-detail'));assert.ok(!html.includes('Estimativa acompanhada combinada:'));
});
test('empty bases have no invented percentages and financial authorization is mandatory',()=>{
 const html=adminReportHtml(fixture({empty:true}),'Todas');assert.match(html,/Sem base/);assert.ok(!html.includes('NaN'));assert.ok(!html.includes('Infinity'));
 assert.throws(()=>adminReportHtml(fixture({financial:false}),'Todas'),/administradores/);
});
test('report escapes all external labels and accepts no executable markup',()=>{
 const data=fixture();data.missed.data.units=[{label:'<img src=x onerror=alert(1)>',count:4}];
 const html=adminReportHtml(data,'</p><script>alert(2)</script>');assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img'));assert.match(html,/&lt;img/);assert.match(html,/default-src 'none'/);
});
test('cancellations with no known prices never present a zero financial opportunity',()=>{
 const data=fixture();data.cancelled.data.knownAmounts=0;data.cancelled.data.potential=0;
 const html=adminReportHtml(data,'Todas');assert.match(html,/Indisponível/);assert.match(html,/0\/3 preços conhecidos · cobertura parcial/);
});

test('quote recovered value is labelled manual and never presented as merely contacted value',()=>{
 const data=fixture();data.quotes.data.contacted=2;data.quotes.data.recoveredCount=1;data.quotes.data.recovered=400;
 const html=adminReportHtml(data,'Todas');
 assert.match(html,/Valor recuperado manualmente/);
 assert.match(html,/1 marcados como Recuperados/);
 assert.ok(!html.includes('Valor com contato'));
});
