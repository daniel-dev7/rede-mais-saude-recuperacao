const {test,expect}=require('@playwright/test');
const fixture=require('../helpers/overview-fixture.cjs');
async function setup(page,{role='admin',sourceFailure=false,empty=false,delay=0,firstSync=false,largeAmount=false}={}){
 await page.clock.setFixedTime(new Date('2026-10-16T15:00:00Z'));
 const user={id:'00000000-0000-4000-8000-000000000001',email:'teste@example.invalid',app_metadata:{},user_metadata:{},aud:'authenticated',role:'authenticated'},exp=1792252800;
 const token=[{alg:'HS256',typ:'JWT'},{sub:user.id,exp},'synthetic'].map(value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 await page.route('https://test.supabase.invalid/**',route=>{
  const url=new URL(route.request().url());if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Gestão fictícia',role,active:true}});if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'},{name:'Outra unidade fictícia'}]});return route.fulfill({json:[]});
 });
 const calls=[];
 await page.route('**/api/analytics/overview?**',async route=>{
  const params=new URL(route.request().url()).searchParams;calls.push(Object.fromEntries(params));if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  const body=fixture({financial:role==='admin',start:params.get('start'),end:params.get('end'),unit:params.get('unit'),empty,...(largeAmount?{missedRows:[{id:"synthetic-large",status:"pending",price:578021.16,specialty:"Consulta fictícia",appointment_at:params.get("end")+"T12:00:00-03:00",clinic_units:{name:"Unidade fictícia"}}]}:{})});
  if(sourceFailure){sourceFailure=false;body.cancelled={status:'error',error:'Falha fictícia'}}
  if(firstSync&&body.cancelled.status==='ready')body.cancelled.data.sync={completedUnits:0,totalUnits:2,through:null,updatedAt:null};
  await route.fulfill({json:body});
 });
 await page.goto('/');await expect(page.getByRole('heading',{name:'Visão geral',exact:true})).toBeVisible();return calls;
}
test('executive dashboard reconciles financial opportunities, pizzas and both loss rankings',async({page})=>{
 await setup(page);
 await expect(page.locator('.a-kpi').first().locator('strong')).toHaveText('R$ 750,00');
 const opportunities=page.getByRole('region',{name:'Oportunidades por origem'});
 await expect(opportunities.locator('.a-opportunity-grid strong')).toHaveText(['R$ 300,00','R$ 300,00','R$ 600,00']);await expect(opportunities).toContainText('2/3 registros com preço salvo');await expect(opportunities).toContainText('valor parcial');
 const pie=page.getByRole('region',{name:'Composição da recuperação'});
 await expect(pie.locator('.a-donut-legend button strong')).toHaveText(['R$ 100,00','R$ 250,00','R$ 300,00']);
 const active=pie.getByRole('button',{name:/Recuperação ativa/});await active.focus();await page.keyboard.press('Enter');await expect(active).toHaveAttribute('aria-pressed','true');await expect(pie.locator('.a-donut-center')).toContainText('R$ 100,00');
 await expect(page.getByRole('region',{name:'Clínicas com mais cancelados elegíveis'})).toContainText('Unidade fictícia');
 await page.getByRole('combobox',{name:'Analisar',exact:true}).selectOption('missed');const exams=page.getByRole('region',{name:'Exames com mais faltosos'});await expect(exams).toContainText('Ultrassom de teste');await expect(exams).toContainText('Tomografia de teste');const specialties=page.getByRole('region',{name:'Especialidades e serviços com mais faltosos'});await expect(specialties).toContainText('ULTRASSONOGRAFIA');await expect(specialties).toContainText('TOMOGRAFIA');await expect(specialties).not.toContainText('Ultrassom de teste');await expect(specialties).not.toContainText('Tomografia de teste');
 const daily=page.getByRole('region',{name:'Evolução diária dos registros'});await daily.getByRole('slider').focus();await page.keyboard.press('End');await expect(daily.locator('.a-trend-reading')).toContainText('15/10/2026');
 await daily.getByText('Consultar valores em tabela',{exact:true}).click();await expect(daily.getByRole('row')).toHaveCount(16);
 await page.getByRole('combobox',{name:'Indicador financeiro'}).selectOption('remaining');await expect(page.getByRole('region',{name:'Evolução diária dos valores'})).toContainText('Cancelados · valor conhecido');
 await page.screenshot({path:'test-results/painel-executivo-desktop.png',fullPage:true});
});
test('applied unit filter updates all sources and loss rankings',async({page})=>{
 const calls=await setup(page);await expect(page.locator('.a-kpi').first().locator('strong')).toHaveText('R$ 750,00');
 await page.getByRole('combobox',{name:'Unidade',exact:true}).selectOption('Outra unidade fictícia');await page.getByRole('button',{name:'Atualizar análise'}).click();
 await expect(page.locator('.a-kpi').nth(2).locator('strong')).toHaveText('1');expect(calls.at(-1).unit).toBe('Outra unidade fictícia');
 await expect(page.getByRole('region',{name:'Oportunidades por origem'}).locator('.a-opportunity-grid strong').nth(1)).toHaveText('—');
});
test('partial failure never fabricates zeros and retry restores cancellations',async({page})=>{
 await setup(page,{sourceFailure:true});const error=page.getByRole('alert').filter({hasText:'Cancelados: dados indisponíveis'});await expect(error).toBeVisible();await expect(page.locator('.a-kpi').nth(2).locator('strong')).toHaveText('—');
 await error.getByRole('button',{name:'Tentar novamente'}).click();await expect(page.locator('.a-kpi').nth(2).locator('strong')).toHaveText('3');
});
test('operator gets volumes only and uses all controls on narrow screens',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});await setup(page,{role:'operator',delay:300});
 await expect(page.getByRole('status').filter({hasText:'Preparando a visão'})).toBeVisible();await expect(page.locator('.a-kpi').first().locator('strong')).toHaveText('3');
 await expect(page.locator('main')).not.toContainText('R$');await expect(page.getByRole('region',{name:'Oportunidades por origem'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Gerar Relatório',exact:true})).toHaveCount(0);
 const select=page.getByRole('combobox',{name:'Analisar',exact:true});await select.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(select).toBeFocused();
 await expect(page.getByRole('region',{name:'Concentração por dia e horário'})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'test-results/painel-executivo-mobile.png',fullPage:true});
});

test('administrator exports the applied scope with full data to a printable PDF',async({page})=>{
 const calls=await setup(page,{delay:150});
 const exportButton=page.getByRole('button',{name:'Gerar Relatório',exact:true});
 await expect(exportButton).toBeEnabled();
 await exportButton.screenshot({path:'test-results/botao-gerar-relatorio.png'});
 // Change draft only: the report must still use the applied scope, without a new request.
 await page.getByRole('combobox',{name:'Unidade',exact:true}).selectOption('Outra unidade fictícia');
 await page.evaluate(()=>{const open=window.open.bind(window);window.open=(...args)=>{const report=open(...args);if(report)report.print=()=>{report.__printCalled=true};return report}});
 const opened=page.waitForEvent('popup');await exportButton.click();const report=await opened;
 await expect(report.getByRole('heading',{name:'Recuperação em foco'})).toBeVisible();
 await expect(report.locator('header').first()).toContainText('Toda a rede autorizada');
 await expect(report.locator('body')).toContainText('R$ 600,00');await expect(report.locator('body')).toContainText('Evolução no período');
 expect(await report.evaluate(()=>window.__printCalled)).toBe(true);expect(calls).toHaveLength(1);
 await report.screenshot({path:'test-results/relatorio-administrativo-ficticio.png'});
 const pdf=await report.pdf({path:'test-results/relatorio-administrativo-ficticio.pdf',format:'A4',preferCSSPageSize:true,printBackground:true});expect(pdf.subarray(0,4).toString()).toBe('%PDF');expect(pdf.length).toBeGreaterThan(10000);
 expect((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length).toBe(3);
 await report.close();
 await page.evaluate(()=>{window.open=()=>null});await exportButton.click();await expect(page.getByRole('alert').filter({hasText:'Permita a abertura'})).toBeVisible();await expect(exportButton).toBeEnabled();
});

test('visual PDF remains three pages for empty, partial and dense year-long reports',async({page})=>{
 const {adminReportHtml}=require('../helpers/load-ts.cjs')('lib/admin-report.ts');
 for(const mode of ['empty','partial','dense']){
  const body=fixture({empty:mode==='empty',...(mode==='dense'?{start:'2026-01-01',end:'2026-12-31'}:{})});
  if(mode==='partial'){body.missed={status:'error',error:'Simulated'};body.cancelled.data.sync={completedUnits:0,totalUnits:2,through:null,updatedAt:null}}
  if(mode==='dense')for(const source of [body.missed.data,body.cancelled.data])for(const key of ['units','categories','exams'])source[key]=Array.from({length:15},(_,i)=>({label:'Descrição fictícia de especialidade e atendimento número '+i,count:15000-i}));
  await page.setContent(adminReportHtml(body,'Todas'));await page.emulateMedia({media:'print'});
  const sizes=await page.locator('.sheet').evaluateAll(sheets=>sheets.map(el=>({width:el.clientWidth,scroll:el.scrollWidth})));
  expect(sizes.every(s=>s.scroll<=s.width+1)).toBe(true);
  const pdf=await page.pdf({path:`test-results/relatorio-visual-${mode}.pdf`,preferCSSPageSize:true,printBackground:true});
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,mode).toBe(3);
 }
});
test('empty dataset and missing first synchronization remain distinct',async({page})=>{
 await setup(page,{empty:true,firstSync:true});await expect(page.locator('.a-kpi').first().locator('strong')).toHaveText('R$ 0,00');
 await expect(page.locator('.a-kpi').nth(2).locator('strong')).toHaveText('—');await expect(page.getByRole('region',{name:'Cancelamentos por clínica'})).toContainText('Aguardando dados sincronizados');
 await expect(page.getByRole('region',{name:'Composição da recuperação'})).toContainText('Sem registros');
});

test('daily cursor follows pointer dates and keeps keyboard selection available',async({page})=>{
 await setup(page);
 const daily=page.getByRole('region',{name:'Evolução diária dos registros'}),svg=daily.locator('svg');await expect(svg).toBeVisible();
 const move=async position=>{await svg.scrollIntoViewIfNeeded();const point=await svg.evaluate((el,position)=>{const p=new DOMPoint(58+620*position,110).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y}},position);await page.mouse.move(point.x,point.y)};
 for(const [position,date,index] of [[0,'01/10/2026','0'],[.5,'08/10/2026','7'],[1,'15/10/2026','14']]){await move(position);await expect(daily.locator('.a-cursor-date')).toHaveText(date);await expect(daily.getByRole('slider')).toHaveValue(index);await expect(daily.locator('.a-trend-reading')).toContainText(date)}
 await daily.getByRole('slider').focus();await page.keyboard.press('Home');await expect(daily.locator('.a-cursor-date')).toHaveText('01/10/2026');
 await page.setViewportSize({width:390,height:844});await move(.5);await expect(daily.locator('.a-cursor-date')).toHaveText('08/10/2026');await page.screenshot({path:'test-results/cursor-data-mobile.png',fullPage:true});
});

// Reativar este cenário junto de SHOW_SCHEDULE_HEATMAP no painel executivo.
test.skip('heatmap reveals cell information on hover and keyboard focus',async({page})=>{
 await setup(page);const heat=page.getByRole('region',{name:'Concentração por dia e horário'}),cell=heat.getByRole('button',{name:/Seg, 0h a 2h:/});
 await cell.hover();await expect(heat.getByRole('tooltip')).toContainText('Seg, 00h–02h');await expect(heat.locator('.a-heat-reading')).toContainText('Seg, 00h–02h');
 await page.mouse.move(0,0);await expect(heat.getByRole('tooltip')).toHaveCount(0);await cell.focus();await expect(heat.getByRole('tooltip')).toContainText('agendamentos');await page.keyboard.press('Escape');await expect(heat.getByRole('tooltip')).toHaveCount(0);
});

test('large currency stays on one line inside the donut at every layout width',async({page})=>{
 await setup(page,{largeAmount:true});const pie=page.getByRole('region',{name:'Composição da recuperação'}),value=pie.locator('.a-donut-center strong');await expect(value).toContainText('578.021,16');
 for(const width of [1280,900,600,390]){await page.setViewportSize({width,height:900});await expect.poll(()=>value.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const lines=[...range.getClientRects()];const parent=el.parentElement.getBoundingClientRect();return lines.length===1&&lines[0].width<=parent.width+1&&el.scrollWidth<=parent.width+1})).toBe(true)}
 await page.setViewportSize({width:1280,height:900});await pie.screenshot({path:'test-results/rosca-valor-alto.png'});
});
