const {test}=require('node:test');
const assert=require('node:assert/strict');
const {adminReportHtml}=require('./helpers/load-ts.cjs')('lib/admin-report.ts');
const fixture=require('./helpers/overview-fixture.cjs');
test('report reconciles all aggregates, all ranking rows and every day with the applied scope',()=>{
 const data=fixture();data.missed.data.units=Array.from({length:23},(_,i)=>({label:'Unidade fictícia '+i,count:1}));
 const html=adminReportHtml(data,'Unidade aplicada',new Date('2026-10-19T12:00:00Z'));
 for(const text of ['01/10/2026','15/10/2026','Unidade aplicada','Unidade fictícia 22','R$ 750,00','R$ 600,00','Categoria e serviço completos','Origem da recuperação','% dos recuperados','Análise descritiva automática'])assert.ok(html.includes(text),text);
 assert.match(html,/02\/10\/2026/);assert.match(html,/Contatos unificados e produtividade por atendente não fazem parte/);
 assert.ok(!html.includes('synthetic-'));assert.ok(!html.includes('mapa de horários</h'));
});
test('unavailable sources and incomplete synchronization are explicit rather than zero success',()=>{
 const data=fixture();data.missed={status:'error',error:'sensitive-upstream-detail'};data.cancelled.data.sync={completedUnits:0,totalUnits:2,through:null,updatedAt:null};
 const html=adminReportHtml(data,'Todas');assert.match(html,/RELATÓRIO PARCIAL/);assert.match(html,/cobertura de cancelados incompleta/);assert.ok(!html.includes('sensitive-upstream-detail'));assert.ok(!html.includes('Estimativa acompanhada combinada:'));
});
test('empty bases have no invented percentages and financial authorization is mandatory',()=>{
 const html=adminReportHtml(fixture({empty:true}),'Todas');assert.match(html,/Não se aplica \(base zero\)/);assert.ok(!html.includes('NaN'));assert.ok(!html.includes('Infinity'));
 assert.throws(()=>adminReportHtml(fixture({financial:false}),'Todas'),/administradores/);
});
test('report escapes all external labels and accepts no executable markup',()=>{
 const data=fixture();data.missed.data.units=[{label:'<img src=x onerror=alert(1)>',count:4}];
 const html=adminReportHtml(data,'</p><script>alert(2)</script>');assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img'));assert.match(html,/&lt;img/);assert.match(html,/default-src 'none'/);
});
test('cancellations with no known prices never present a zero financial opportunity',()=>{
 const data=fixture();data.cancelled.data.knownAmounts=0;data.cancelled.data.potential=0;
 const html=adminReportHtml(data,'Todas');assert.match(html,/Não disponível \(sem preços conhecidos\)/);assert.match(html,/valores diários de cancelados têm cobertura parcial/);
});
