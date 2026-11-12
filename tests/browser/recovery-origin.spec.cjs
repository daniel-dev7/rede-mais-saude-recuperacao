const overviewFixture=require('../helpers/overview-fixture.cjs');
const {test,expect}=require('@playwright/test');
async function setup(page,{role='admin',historyFailure=false,delay=0}={}){
 const user={id:'00000000-0000-4000-8000-000000000001',email:'teste@example.invalid',app_metadata:{},user_metadata:{},aud:'authenticated',role:'authenticated'};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:user.id,exp},'synthetic'].map(value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const day=new Date(today+'T12:00:00Z');day.setUTCDate(day.getUTCDate()-1);
 const rows=['attended','attended','attended','pending','rescheduled','rescheduled'].map((status,i)=>({id:`00000000-0000-4000-8000-${String(i+10).padStart(12,'0')}`,patient_name:`Paciente fictício ${i+1}`,patient_phone:null,specialty:'Consulta',appointment_at:day.toISOString(),status,unit_id:'unit-test',clinic_units:{name:'Unidade fictícia'}}));
 const events=[{id:'waiting-reschedule',appointment_id:rows[4].id,outcome:'rescheduled',marker:'platform_status:rescheduled',created_at:'2026-10-15T10:00:00Z',operator_name:'Operador fictício'},{id:'reschedule',appointment_id:rows[0].id,outcome:'rescheduled',marker:'platform_status:rescheduled',created_at:'2026-10-15T10:00:00Z',operator_name:'Operador fictício'},...rows.slice(0,2).map((row,i)=>({id:'attendance-'+i,appointment_id:row.id,outcome:'attendance_confirmed',marker:'system_attendance',created_at:'2026-10-16T12:00:00Z',operator_name:null}))];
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
 await page.route('**/api/quotes?**',route=>route.fulfill({json:{quotes:[],summary:{openCount:0,contactedCount:0,recoveredCount:0,openAmount:0,contactedAmount:0,recoveredAmount:0},total:0}}));
 let overviewFailure=historyFailure;
 await page.route('**/api/analytics/overview?**',route=>{
  const params=new URL(route.request().url()).searchParams;
  const body=overviewFixture({financial:role==='admin',start:params.get('start'),end:params.get('end'),unit:params.get('unit'),missedRows:rows.map(row=>({...row,price:100})),events});
  if(overviewFailure){overviewFailure=false;body.missed={status:'error',error:'Falha fictícia no histórico'}}
  return route.fulfill({json:body});
 });
 await page.goto('/');await expect(page.getByRole('heading',{name:'Visão geral',exact:true})).toBeVisible();
}
test('recovery breakdown partitions totals, filters rows, and remains consistent in finances',async({page})=>{
 await setup(page);
 const composition=page.getByRole('region',{name:'Composição da recuperação'});
 await expect(composition.getByRole('button',{name:/Recuperação ativa/}).locator('strong')).toHaveText('R$ 100,00');await expect(composition.getByRole('button',{name:/Recuperação passiva/}).locator('strong')).toHaveText('R$ 200,00');await expect(composition).not.toContainText('Origem não identificada');
 await page.getByRole('button',{name:'Pacientes',exact:true}).click();
 await expect(page.locator('.patient-table tbody tr')).toHaveCount(2);
 await expect(page.locator('.patient-table').getByText('Paciente fictício 1',{exact:true})).toBeVisible();
 await expect(page.locator('.patient-table')).not.toContainText('Paciente fictício 2');
 await expect(page.locator('.patient-table')).not.toContainText('Paciente fictício 3');
 await page.getByRole('button',{name:'Financeiro',exact:true}).click();
 const breakdown=page.getByRole('region',{name:'Origem da recuperação de agendamentos'});
 await expect(breakdown.locator('.metric-value')).toHaveText(['1','2']);
 await expect(breakdown.getByText('Valor estimado: R$ 100,00',{exact:true})).toHaveCount(1);await expect(breakdown.getByText('Valor estimado: R$ 200,00',{exact:true})).toHaveCount(1);
});
test('history error is explicit and retry restores the dashboard without inventing passive recoveries',async({page})=>{
 await setup(page,{historyFailure:true});
 await expect(page.getByRole('alert').filter({hasText:'Faltosos: dados indisponíveis'})).toBeVisible();
 const composition=page.getByRole('region',{name:'Composição da recuperação'});
 await expect(composition).toContainText('indisponível');
 await page.getByRole('alert').filter({hasText:'Faltosos: dados indisponíveis'}).getByRole('button',{name:'Tentar novamente'}).click();
 await expect(composition.getByRole('button',{name:/Recuperação ativa/})).toBeVisible();
});
test('operator sees counts without amounts on narrow screens',async({page})=>{
 await page.setViewportSize({width:390,height:844});await setup(page,{role:'operator',delay:250});
 const composition=page.getByRole('region',{name:'Composição da recuperação'});
 await expect(composition.getByRole('button',{name:/Recuperação ativa/}).locator('strong')).toHaveText('1');
 await expect(composition).not.toContainText('R$');
 await page.getByRole('button',{name:'Abrir menu',exact:true}).click();
 await page.getByRole('button',{name:'Pacientes',exact:true}).click();
 const filter=page.getByRole('combobox',{name:'Filtrar por status'});
 await filter.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
 await expect(filter).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const role of ['admin','operator'])test(`${role} follows waiting patients without manual attendance or financial leakage`,async({page})=>{
 await setup(page,{role});
 await page.getByRole('button',{name:'Pacientes',exact:true}).click();
 const followup=page.locator('section').filter({has:page.getByRole('heading',{name:'Pacientes reagendados pelo painel',exact:true})});
 await expect(followup.locator('.metric-value')).toHaveText(['2','1','1']);
 await expect(page.locator('.patient-table tbody tr')).toHaveCount(2);
 await expect(page.locator('.patient-table').getByText('Paciente fictício 5',{exact:true})).toBeVisible();
 await expect(page.locator('.patient-table')).not.toContainText('Paciente fictício 6');
 const waiting=page.getByRole('combobox',{name:'Status de Paciente fictício 5',exact:true});
 await expect(waiting.locator('option[value="attended"]')).toHaveCount(0);
 await expect(page.getByRole('combobox',{name:'Status de Paciente fictício 1',exact:true})).toBeDisabled();
 if(role==='operator'){
  await expect(page.locator('.patient-table')).not.toContainText('R$');
  await expect(page.getByRole('columnheader',{name:'VALOR',exact:true})).toHaveCount(0);
 }
 await page.getByRole('combobox',{name:'Filtrar por status'}).selectOption('rescheduled');
 await expect(page.locator('.patient-table tbody tr')).toHaveCount(1);
});
