const overviewFixture=require('../helpers/overview-fixture.cjs');
const {test,expect}=require('@playwright/test');
async function setup(page,{role='admin',quoteFailure=false,historyFailure=false,empty=false,delay=0}={}){
 await page.clock.setFixedTime(new Date('2026-10-16T15:00:00Z'));
 const user={id:'00000000-0000-4000-8000-000000000001',email:'teste@example.invalid',app_metadata:{},user_metadata:{},aud:'authenticated',role:'authenticated'};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:user.id,exp},'synthetic'].map(value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 const rows=empty?[]:[['rescheduled',100,15,'active'],['attended',200,15,'passive'],['attended',50,15,'unknown'],['pending',300,15,'none'],['rescheduled',50,13,'active'],['attended',70,14,'passive']].map(([status,price,day,origin],i)=>({id:`00000000-0000-4000-8000-${String(i+10).padStart(12,'0')}`,patient_name:`Paciente fictício ${i+1}`,patient_phone:null,specialty:'Consulta',appointment_at:`2026-10-${day}T12:00:00Z`,status,unit_id:'unit-test',clinic_units:{name:'Unidade fictícia'},price,origin}));
 const events=rows.filter(row=>['active','passive'].includes(row.origin)).map(row=>({id:'synthetic-'+row.id,appointment_id:row.id,outcome:row.origin==='active'?'rescheduled':'attendance_confirmed',marker:row.origin==='active'?'platform_status:rescheduled':'system_attendance',created_at:row.appointment_at,operator_name:'Operador fictício'}));
 await page.route('https://test.supabase.invalid/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Operador fictício',role,active:true}});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'}]});
  if(url.pathname.endsWith('/missed_appointments')){
   if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
   const filters=url.searchParams.getAll('appointment_at');
   const filtered=rows.filter(row=>filters.every(filter=>{const [op,...rest]=filter.split('.');const time=Date.parse(rest.join('.'));return op==='gte'?Date.parse(row.appointment_at)>=time:Date.parse(row.appointment_at)<time}));
   return route.fulfill({json:filtered.map(({price,origin,...row})=>row)});
  }
  if(url.pathname.endsWith('/rpc/appointment_financials')){
   expect(role).toBe('admin');const ids=route.request().postDataJSON().p_ids;
   return route.fulfill({json:rows.filter(row=>ids.includes(row.id)).map(row=>({id:row.id,consultation_price:row.price,paid_amount:0}))});
  }
  if(url.pathname.endsWith('/rpc/appointment_contact_history')){
   if(historyFailure){historyFailure=false;return route.fulfill({status:503,json:{message:'Synthetic error'}})}
   const ids=route.request().postDataJSON().p_appointment_ids;
   return route.fulfill({json:Number(url.searchParams.get('offset')||0)===0?events.filter(event=>ids.includes(event.appointment_id)):[]});
  }
  return route.fulfill({json:[]});
 });
 await page.route('**/api/quotes?**',async route=>{
  if(quoteFailure){quoteFailure=false;return route.fulfill({status:502,json:{error:'Não foi possível consultar os indicadores fictícios.'}})}
  const params=new URL(route.request().url()).searchParams;expect(params.get('view')).toBe('financial');
  const daily=(empty?[]:[{day:'2026-10-13',openCount:2,contactedCount:1,openAmount:600,contactedAmount:300},{day:'2026-10-14',openCount:1,contactedCount:0,openAmount:500,contactedAmount:0},{day:'2026-10-15',openCount:1,contactedCount:1,openAmount:400,contactedAmount:400}]).map(row=>({...row,recoveredCount:row.contactedCount,recoveredAmount:row.contactedAmount})).filter(row=>row.day>=params.get('start')&&row.day<=params.get('end'));
  const summary=Object.fromEntries(['openCount','contactedCount','recoveredCount','openAmount','contactedAmount','recoveredAmount'].map(key=>[key,daily.reduce((sum,row)=>sum+row[key],0)]));
  return route.fulfill({json:{summary,daily}});
 });
 let overviewHistoryFailure=historyFailure;
 await page.route('**/api/analytics/overview?**',route=>{
  const params=new URL(route.request().url()).searchParams;
  const body=overviewFixture({financial:role==='admin',start:params.get('start'),end:params.get('end'),unit:params.get('unit'),empty,missedRows:rows,events});
  if(overviewHistoryFailure){overviewHistoryFailure=false;body.missed={status:'error',error:'Falha fictícia'}}
  return route.fulfill({json:body});
 });
 await page.goto('/');await expect(page.getByRole('heading',{name:'Visão geral',exact:true})).toBeVisible();
}
async function financialRange(page){
 if(await page.getByRole('button',{name:'Abrir menu',exact:true}).isVisible())await page.getByRole('button',{name:'Abrir menu',exact:true}).click();
 await page.getByRole('button',{name:'Financeiro',exact:true}).click();
 await page.getByRole('button',{name:'Data inicial',exact:true}).click();await page.getByRole('dialog',{name:'Selecionar data: De'}).getByRole('button',{name:'13',exact:true}).click();
 await page.getByRole('button',{name:'Data final',exact:true}).click();await page.getByRole('dialog',{name:'Selecionar data: Até'}).getByRole('button',{name:'15',exact:true}).click();
 await page.getByRole('button',{name:'Pesquisar com filtros selecionados'}).click();
}
test('dashboard partitions financial values and finance charts show daily growth, reduction and rate',async({page})=>{
 await setup(page);
 const values=page.getByRole('region',{name:'Composição da recuperação'});
 await expect(values.locator('.a-donut-legend button strong')).toHaveText(['R$ 150,00','R$ 320,00','R$ 300,00']);
 await page.screenshot({path:'test-results/recuperacao-graficos-painel.png',fullPage:true});
 await financialRange(page);
 const chart=page.getByRole('region',{name:'Evolução diária da recuperação'});
 await expect(chart.locator('.daily-reading>div:first-child strong')).toHaveText('R$ 750,00');
 await expect(chart.locator('.daily-change')).toContainText('Crescimento');
 const metric=chart.getByRole('combobox',{name:'Indicador'});await metric.selectOption('quoteRecovered');
 const slider=chart.getByRole('slider',{name:'Dia do gráfico'});await slider.focus();await page.keyboard.press('ArrowLeft');
 await expect(chart.locator('.daily-change')).toContainText('Redução');await expect(chart.locator('.daily-change strong')).toHaveText('-100%');
 await page.keyboard.press('Home');await expect(chart.locator('.daily-change')).toContainText('Primeiro dia');
 await metric.selectOption('rate');await page.keyboard.press('Tab');await slider.focus();await page.keyboard.press('End');
 await expect(chart.locator('.daily-change strong')).toHaveText('-25 p.p.');
 await chart.getByText('Ver valores diários e variações',{exact:true}).click();await expect(chart.getByRole('row')).toHaveCount(4);
 await page.screenshot({path:'test-results/recuperacao-graficos-desktop.png',fullPage:true});
});
test('quote failure has retry without presenting zero and restores the chart',async({page})=>{
 await setup(page,{quoteFailure:true});await page.getByRole('button',{name:'Financeiro',exact:true}).click();
 const chart=page.getByRole('region',{name:'Evolução diária da recuperação'});
 await expect(chart.getByRole('alert')).toBeVisible();await expect(chart.locator('.daily-line-chart')).toHaveCount(0);
 await chart.getByRole('button',{name:'Tentar novamente'}).click();await expect(chart.locator('.daily-line-chart')).toBeVisible();
});
test('history failure cannot classify recovery and retry restores dashboard chart',async({page})=>{
 await setup(page,{historyFailure:true});const chart=page.getByRole('region',{name:'Composição da recuperação'});
 await expect(chart).toContainText('indisponível');
 await page.getByRole('alert').filter({hasText:'Faltosos: dados indisponíveis'}).getByRole('button',{name:'Tentar novamente'}).click();
 await expect(chart.locator('.a-donut-legend button')).toHaveCount(3);
});
test('empty chart, narrow keyboard navigation and no financial access for operators',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});await setup(page,{empty:true,delay:200});
 await expect(page.getByRole('region',{name:'Composição da recuperação'})).toContainText('Sem registros');
 await financialRange(page);const chart=page.getByRole('region',{name:'Evolução diária da recuperação'});
 await expect(chart).toContainText('Nenhum valor registrado');
 await chart.getByRole('combobox',{name:'Indicador'}).focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
 await expect(chart.getByRole('combobox',{name:'Indicador'})).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/recuperacao-graficos-mobile.png',fullPage:true});
});
test('operators never see monetary chart or request quote finances',async({page})=>{
 await setup(page,{role:'operator'});await expect(page.getByRole('region',{name:'Composição da recuperação'})).not.toContainText('R$');
 await expect(page.getByRole('button',{name:'Financeiro',exact:true})).toHaveCount(0);await expect(page.locator('main')).not.toContainText('R$');
});

test('daily table includes empty calendar days and paginates without losing the metric',async({page})=>{
 await setup(page);await page.getByRole('button',{name:'Financeiro',exact:true}).click();
 await page.getByRole('button',{name:'Data inicial',exact:true}).click();
 const calendar=page.getByRole('dialog',{name:'Selecionar data: De'});
 await calendar.getByRole('button',{name:'Mês anterior',exact:true}).click();await calendar.getByRole('button',{name:'30',exact:true}).click();
 await page.getByRole('button',{name:'Data final',exact:true}).click();await page.getByRole('dialog',{name:'Selecionar data: Até'}).getByRole('button',{name:'15',exact:true}).click();
 await page.getByRole('button',{name:'Pesquisar com filtros selecionados'}).click();
 const chart=page.getByRole('region',{name:'Evolução diária da recuperação'});await expect(chart.locator('.daily-line-chart')).toBeVisible();
 await chart.getByRole('combobox',{name:'Indicador'}).selectOption('passiveAmount');
 await chart.getByText('Ver valores diários e variações',{exact:true}).click();
 await expect(chart.getByRole('row')).toHaveCount(16);await expect(chart.getByRole('button',{name:'Anterior',exact:true})).toBeDisabled();
 await chart.getByRole('button',{name:'Próxima',exact:true}).click();await expect(chart.getByRole('row')).toHaveCount(2);
 await expect(chart.getByRole('cell',{name:'R$ 250,00',exact:true})).toBeVisible();await expect(chart.getByRole('button',{name:'Próxima',exact:true})).toBeDisabled();
});
