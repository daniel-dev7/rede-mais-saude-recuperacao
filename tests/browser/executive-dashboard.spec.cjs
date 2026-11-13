const {test,expect}=require('@playwright/test');
async function setup(page,{role='admin',failure=false,empty=false}={}){
 const user={id:'00000000-0000-4000-8000-000000000001',email:'teste@example.invalid',app_metadata:{},user_metadata:{},aud:'authenticated',role:'authenticated'};
 const exp=Math.floor(Date.now()/1000)+3600,token=[{alg:'HS256',typ:'JWT'},{sub:user.id,exp},'synthetic'].map(value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 await page.route('https://test.supabase.invalid/**',route=>{
  const url=new URL(route.request().url());if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Operador fictício',role,active:true}});if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade A'},{name:'Unidade B'}]});return route.fulfill({json:[]});
 });
 const calls=[];
 await page.route('**/api/analytics/overview?**',route=>{
  const p=new URL(route.request().url()).searchParams;calls.push(Object.fromEntries(p));
  expect(p.get('scope')).toBe('quotes');const total=empty?0:p.get('unit')==='Unidade A'?3:6,recovered=empty?0:2,financial=role==='admin';
  const data={total,contacted:empty?0:3,recoveredCount:recovered,partialCount:0,recovered:recovered*300,operators:empty?[]:[{operatorId:'a',name:'Ana fictícia',count:1,amount:300},{operatorId:'b',name:'Bruno fictício',count:1,amount:300}],daily:empty?[]:[{day:p.get('end'),total,contacted:3,recoveredCount:2,partialCount:0,...(financial?{potential:total*300,recovered:600,remaining:(total-2)*300,closedAmount:0,discountAmount:0}:{})}],...(financial?{potential:total*300,recovered:recovered*300,remaining:(total-recovered)*300,closedAmount:0,discountAmount:0}:{})};
  const source=failure?{status:'error',error:'Falha fictícia nos orçamentos'}:{status:'ready',data};failure=false;
  return route.fulfill({json:{scope:'quotes',financial,start:p.get('start'),end:p.get('end'),quotes:source,...(financial?{operatorReceipts:{status:"ready",rows:empty?[]:[{day:p.get("end"),operatorId:"a",name:"Ana fictícia",amount:125.50},{day:p.get("end"),operatorId:"b",name:"Bruno fictício",amount:200}]}}:{})}});
 });
 await page.goto('/');await expect(page.getByRole('heading',{name:'Visão geral',exact:true})).toBeVisible();return calls;
}
test('dashboard contains only quote metrics, quote finances and credited operators',async({page})=>{
 await setup(page);
 await expect(page.locator('.a-kpi>strong:first-of-type')).toHaveText(['6','3','2','33,3%']);
 const team=page.getByRole('region',{name:'Orçamentos recuperados por operador'});
 await expect(team).toContainText('Ana fictícia');await expect(team).toContainText('Bruno fictício');
 await expect(team.getByRole('cell',{name:'1',exact:true})).toHaveCount(2);
 await expect(page.getByRole('region',{name:'Valores de orçamentos'}).locator('.a-opportunity-grid strong')).toHaveText(['R$ 1.800,00','R$ 600,00','R$ 1.200,00','R$ 0,00','R$ 0,00']);
 await expect(page.locator('main')).not.toContainText(/faltosos|cancelados/i);
 const chart=page.getByRole('region',{name:'Evolução diária da recuperação por operador'});
 await expect(chart.locator('.a-trend-reading')).toContainText('125,50');
 await chart.getByRole('combobox',{name:'Operador'}).selectOption('b');
 await expect(chart.locator('.a-trend-reading')).toContainText('200,00');
 await expect(chart.locator('.a-trend-reading')).not.toContainText('Ana fictícia');
});
test('operator sees recovered amounts per teammate while potential and remaining values stay restricted',async({page})=>{
 await page.setViewportSize({width:390,height:844});await setup(page,{role:'operator'});
 await expect(page.getByRole('region',{name:'Orçamentos recuperados por operador'})).toContainText('Ana fictícia');
 await expect(page.locator('.quote-recovered-money')).toHaveText('R$ 600,00');await expect(page.getByRole('region',{name:'Orçamentos recuperados por operador'}).getByRole('cell',{name:'R$ 300,00',exact:true})).toHaveCount(2);await expect(page.getByRole('region',{name:'Valores de orçamentos'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Gerar Relatório'})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('applied unit filters both totals and team results through the quote-only API',async({page})=>{
 const calls=await setup(page);await expect(page.locator('.a-kpi>strong:first-of-type').first()).toHaveText('6');
 await page.getByRole('combobox',{name:'Unidade',exact:true}).selectOption('Unidade A');await page.getByRole('button',{name:'Atualizar análise'}).click();
 await expect(page.locator('.a-kpi>strong:first-of-type').first()).toHaveText('3');expect(calls.at(-1)).toMatchObject({unit:'Unidade A',scope:'quotes'});
});
test('unavailable budgets are explicit and retry restores the dashboard',async({page})=>{
 await setup(page,{failure:true});const error=page.getByRole('alert').filter({hasText:'Falha fictícia'});await expect(error).toBeVisible();await expect(page.locator('.a-kpi')).toHaveCount(0);
 await error.getByRole('button',{name:'Tentar novamente'}).click();await expect(page.locator('.a-kpi>strong:first-of-type').first()).toHaveText('6');
});
test('empty data has zero recovery and an honest empty operator table',async({page})=>{
 await setup(page,{empty:true});await expect(page.locator('.a-kpi>strong:first-of-type')).toHaveText(['0','0','0','0%']);
 await expect(page.getByRole('region',{name:'Orçamentos recuperados por operador'})).toContainText('Nenhum recebimento registrado');await expect(page.locator('main')).not.toContainText('NaN');
});
test('administrator prints a quote-only report using the applied scope',async({page})=>{
 await setup(page);const button=page.getByRole('button',{name:'Gerar Relatório',exact:true});await expect(button).toBeEnabled();
 await page.evaluate(()=>{const open=window.open.bind(window);window.open=(...args)=>{const report=open(...args);if(report)report.print=()=>{};return report}});
 const popup=page.waitForEvent('popup');await button.click();const report=await popup;
 await expect(report.getByRole('heading',{name:'Recuperação de orçamentos',exact:true})).toBeVisible();
 await expect(report.locator('body')).not.toContainText(/faltosos|cancelados/i);await expect(report.locator('body')).toContainText('Ana fictícia');await report.close();
});
