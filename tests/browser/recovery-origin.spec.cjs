const {test,expect}=require('@playwright/test');
async function setup(page,{role='admin',historyFailure=false,delay=0,empty=false}={}){
 const user={id:'00000000-0000-4000-8000-000000000001',email:'teste@example.invalid',app_metadata:{},user_metadata:{},aud:'authenticated',role:'authenticated'};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:user.id,exp},'synthetic'].map(value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const day=new Date(today+'T12:00:00Z');day.setUTCDate(day.getUTCDate()-1);
 const rows=(empty?[]:['attended','attended','attended','pending']).map((status,i)=>({id:`00000000-0000-4000-8000-${String(i+10).padStart(12,'0')}`,patient_name:`Paciente fictício ${i+1}`,patient_phone:null,specialty:'Consulta',appointment_at:day.toISOString(),status,unit_id:'unit-test',clinic_units:{name:'Unidade fictícia'}}));
 const events=empty?[]:[{id:'reschedule',appointment_id:rows[0].id,outcome:'rescheduled',marker:'platform_status:rescheduled',created_at:'2026-10-15T10:00:00Z',operator_name:'Operador fictício'},...rows.slice(0,2).map((row,i)=>({id:'attendance-'+i,appointment_id:row.id,outcome:'attendance_confirmed',marker:'system_attendance',created_at:'2026-10-16T12:00:00Z',operator_name:null}))];
 await page.route('https://test.supabase.invalid/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Operador fictício',role,active:true}});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'}]});
  if(url.pathname.endsWith('/missed_appointments'))return route.fulfill({json:rows});
  if(url.pathname.endsWith('/rpc/appointment_financials'))return route.fulfill({json:rows.map(row=>({id:row.id,consultation_price:100,paid_amount:0}))});
  if(url.pathname.endsWith('/rpc/appointment_contact_history')){
   if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
   if(historyFailure){historyFailure=false;return route.fulfill({status:503,json:{message:'Synthetic failure'}})}
   return route.fulfill({json:Number(url.searchParams.get('offset')||0)===0?events:[]});
  }
  return route.fulfill({json:[]});
 });
 await page.route('**/api/quotes?**',route=>route.fulfill({json:{quotes:[],summary:{openCount:0,contactedCount:0,openAmount:0,contactedAmount:0},total:0}}));
 await page.goto('/');await expect(page.getByRole('heading',{name:'Visão geral',exact:true})).toBeVisible();
}
test('recovery breakdown partitions totals, filters rows, and remains consistent in finances',async({page})=>{
 await setup(page);
 const breakdown=page.getByRole('region',{name:'Origem da recuperação de agendamentos'});
 for(const name of ['Recuperação ativa','Recuperação passiva','Origem não identificada'])await expect(breakdown.getByRole('listitem').filter({has:page.getByText(name,{exact:true})}).locator('.chart-legend-value')).toHaveText('1');
 await expect(page.locator('.dashboard-chart-grid section')).toHaveCount(5);
 await expect(page.locator('.dashboard-chart-grid .metric-card')).toHaveCount(0);
 await expect(page.getByRole('img',{name:/Taxa de recuperação: Recuperados, 3, 75%/})).toBeVisible();
 const colors=await breakdown.locator('svg circle[stroke="currentColor"]').evaluateAll(circles=>circles.map(circle=>getComputedStyle(circle).color));
 expect(new Set(colors).size).toBe(3);
 await page.screenshot({path:'test-results/painel-graficos-admin-ficticio.png',fullPage:true});
 await page.getByRole('button',{name:'Reagendamentos',exact:true}).click();
 await expect(page.locator('.patient-table tbody tr')).toHaveCount(3);
 const filter=page.getByRole('combobox',{name:'Filtrar por origem da recuperação'});
 for(const [value,patient] of [['active',1],['passive',2],['unknown',3]]){
  await filter.selectOption(value);await expect(page.locator('.patient-table tbody tr')).toHaveCount(1);
  await expect(page.locator('.patient-table').getByText(`Paciente fictício ${patient}`,{exact:true})).toBeVisible();
 }
 await filter.selectOption('Todos');await expect(page.locator('.patient-table tbody tr')).toHaveCount(3);
 await page.getByRole('button',{name:'Financeiro',exact:true}).click();
 await expect(breakdown.locator('.metric-value')).toHaveText(['1','1','1']);
 await expect(breakdown.getByText('Valor estimado: R$ 100,00',{exact:true})).toHaveCount(3);
});
test('history error does not misclassify returns and retry restores breakdown',async({page})=>{
 await setup(page,{historyFailure:true});
 const breakdown=page.getByRole('region',{name:'Origem da recuperação de agendamentos'});
 await expect(breakdown.getByRole('alert')).toBeVisible();
 await expect(breakdown.locator('.chart-legend-value')).toHaveText(['—','—','—']);
 await expect(breakdown.getByRole('img')).toHaveCount(0);
 await breakdown.getByRole('button',{name:'Tentar novamente'}).click();
 await expect(breakdown.locator('.chart-legend-value')).toHaveText(['1','1','1']);
});
test('operator sees counts without amounts on narrow screens',async({page})=>{
 await page.setViewportSize({width:390,height:844});await setup(page,{role:'operator',delay:250});
 const breakdown=page.getByRole('region',{name:'Origem da recuperação de agendamentos'});
 await expect(breakdown.locator('.chart-legend-value')).toHaveText(['1','1','1']);
 await expect(page.locator('.dashboard-chart-grid section')).toHaveCount(3);
 await expect(breakdown).not.toContainText('R$');
 await expect(page.locator('.dashboard-chart-grid')).not.toContainText('R$');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/painel-graficos-mobile-ficticio.png',fullPage:true});
 await page.getByRole('button',{name:'Abrir menu',exact:true}).click();
 await page.getByRole('button',{name:'Reagendamentos',exact:true}).click();
 const filter=page.getByRole('combobox',{name:'Filtrar por origem da recuperação'});
 await filter.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
 await expect(filter).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('empty charts display zero and explain the absence of data without invalid percentages',async({page})=>{
 await setup(page,{empty:true});
 const charts=page.locator('.dashboard-chart-grid');
 await expect(charts.getByText('Nenhum agendamento neste período. Ajuste os filtros.')).toBeVisible();
 await expect(charts.getByText('Nenhuma recuperação registrada neste período.')).toBeVisible();
 await expect(charts).not.toContainText('NaN');
 await expect(charts).not.toContainText('Infinity');
 await expect(page.getByRole('region',{name:'Origem da recuperação de agendamentos'}).locator('.chart-legend-value')).toHaveText(['0','0','0']);
 await expect(charts.getByRole('img',{name:/Taxa de recuperação: Recuperados, 0, 0%/})).toBeVisible();
});
