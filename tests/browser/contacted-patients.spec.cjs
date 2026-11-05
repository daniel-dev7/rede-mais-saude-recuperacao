const {test,expect}=require('@playwright/test');
async function setup(page,{role='operator',fail=false,delay=0,empty=false,saveFailure=false}={}){
 const user={id:'00000000-0000-4000-8000-000000000001',email:'teste@example.invalid',app_metadata:{},user_metadata:{},aud:'authenticated',role:'authenticated'},exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:user.id,exp},'synthetic'].map(value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 await page.route('https://test.supabase.invalid/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Equipe fictícia',role,active:true}});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'}]});
  return route.fulfill({json:[]});
 });
 const contacts=empty?[]:Array.from({length:23},(_,i)=>({id:'group-synthetic-'+i,unitName:'Unidade fictícia',patientName:'Paciente fictício '+(i+1),lastContactAt:'2026-10-16T12:00:00Z',operatorName:i===1?null:'Equipe fictícia',contactCount:i===0?3:1,sources:i===0?['missed','cancelled','quote']:['missed'],history:(i===0?['missed','cancelled','quote']:['missed']).map(source=>({source,at:'2026-10-16T12:00:00Z',operatorName:'Equipe fictícia',outcome:'contacted'}))}));
 const saves=[];let recorded=false;
 await page.route('**/api/contacts?**',async route=>{
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  if(fail){fail=false;return route.fulfill({status:502,json:{error:'Não foi possível consultar os contatos fictícios.'}})}
  const params=new URL(route.request().url()).searchParams,query=params.get('search')||'',source=params.get('source');
  const filtered=contacts.filter(row=>row.patientName.toLowerCase().includes(query.toLowerCase())&&(source==='all'||row.sources.includes(source)));
  if(recorded&&!empty)filtered.unshift({id:'cancelled-contact',unitName:'Unidade fictícia',patientName:'Cancelado fictício',lastContactAt:'2026-10-16T13:00:00Z',operatorName:'Equipe fictícia',contactCount:1,sources:['cancelled'],history:[{source:'cancelled',at:'2026-10-16T13:00:00Z',operatorName:'Equipe fictícia',outcome:'contacted'}]});
  const page=Number(params.get('page')||1);return route.fulfill({json:{contacts:filtered.slice((page-1)*20,page*20),total:filtered.length,page,pageSize:20}});
 });
 await page.route('**/api/appointments/cancelled**',async route=>{
  if(route.request().method()==='POST'){
   saves.push(route.request().postDataJSON());
   if(saveFailure){saveFailure=false;return route.fulfill({status:502,json:{error:'Falha fictícia ao confirmar contato.'}})}
   recorded=true;return route.fulfill({json:{saved:true}});
  }
  return route.fulfill({json:{appointments:[{id:'00000000-0000-4000-8000-000000000010:cancelled-synthetic',unitName:'Unidade fictícia',patientName:'Cancelado fictício',specialty:'Consulta',appointmentAt:'2026-10-15T12:00:00Z',phone:'5591999999999',contactBlocked:false},{id:'00000000-0000-4000-8000-000000000010:blocked-synthetic',unitName:'Unidade fictícia',patientName:'Bloqueado fictício',specialty:'Consulta',appointmentAt:'2026-10-15T12:00:00Z',phone:null,contactBlocked:true}],total:2,page:1,pageSize:20,sync:{completedUnits:1,totalUnits:1,through:'2026-10-15',updatedAt:'2026-10-16T04:00:00Z'}}});
 });
 await page.goto('/');await expect(page.getByRole('heading',{name:'Visão geral',exact:true})).toBeVisible();
 async function navigate(name){if(await page.getByRole('button',{name:'Abrir menu',exact:true}).isVisible())await page.getByRole('button',{name:'Abrir menu',exact:true}).click();await page.getByRole('button',{name,exact:true}).click()}
 return {navigate,saves};
}
test('contacts consolidate sources, paginate, search across all results, and disclose author history',async({page})=>{
 const {navigate}=await setup(page);await navigate('Pacientes');
 await expect(page.getByRole('button',{name:'Contatados',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Reagendamentos',exact:true})).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Reagendados pela equipe',exact:true})).toBeVisible();
 const panel=page.getByRole('region',{name:'Pacientes contatados'});await expect(panel.locator('tbody tr')).toHaveCount(20);
 const first=panel.getByRole('row').filter({hasText:'Paciente fictício 1'}).first();
 for(const source of ['Faltoso','Cancelado','Orçamento'])await expect(first.getByText(source,{exact:true})).toBeVisible();
 await first.locator('summary').click();await expect(first.locator('li')).toHaveCount(3);await expect(first).toContainText('Realizado por Equipe fictícia');
 await panel.getByRole('button',{name:'Próxima',exact:true}).click();await expect(panel.locator('tbody tr')).toHaveCount(3);
 await page.getByRole('textbox',{name:'Paciente ou unidade',exact:true}).fill('Paciente fictício 23');await page.getByRole('button',{name:'Consultar contatos',exact:true}).click();
 await expect(panel.locator('tbody tr')).toHaveCount(1);await expect(panel).toContainText('Paciente fictício 23');
 await page.getByRole('button',{name:'Limpar busca de contatados'}).click();await expect(panel.locator('tbody tr')).toHaveCount(20);
 await expect(page.getByRole('textbox',{name:'Paciente ou unidade',exact:true})).toBeFocused();
 await page.getByRole('combobox',{name:'Origem',exact:true}).selectOption('quote');await page.getByRole('button',{name:'Consultar contatos',exact:true}).click();
 await expect(panel.locator('tbody tr')).toHaveCount(1);await expect(panel).not.toContainText('R$');
 await page.screenshot({path:'test-results/contatados-desktop.png',fullPage:true});
});
test('cancelled confirmed contact retries with the same request and becomes visible in unified contacts',async({page})=>{
 const {navigate,saves}=await setup(page,{saveFailure:true});await navigate('Pacientes cancelados');
 const row=page.getByRole('row').filter({hasText:'Cancelado fictício'});
 await row.getByRole('button',{name:'Registrar contato',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Falha fictícia'})).toBeVisible();
 await row.getByRole('button',{name:'Registrar contato',exact:true}).click();await expect(page.getByText(/Contato confirmado. O paciente/)).toBeVisible();
 expect(saves).toHaveLength(2);expect(saves[0].requestId).toBe(saves[1].requestId);expect(saves[0].externalId).toBe('cancelled-synthetic');expect(Object.keys(saves[0]).sort()).toEqual(['externalId','requestId','unit']);
 await expect(page.getByRole('row').filter({hasText:'Bloqueado fictício'}).getByRole('button',{name:'Registrar contato'})).toBeDisabled();
 await navigate('Pacientes');await expect(page.getByRole('region',{name:'Pacientes contatados'})).toContainText('Cancelado fictício');
});
test('contacts show loading, failure with retry, no results and native keyboard controls on mobile',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 const {navigate}=await setup(page,{fail:true,delay:400});await navigate('Pacientes');
 const panel=page.getByRole('region',{name:'Pacientes contatados'});await expect(panel.getByRole('status')).toBeVisible();
 await expect(panel.getByRole('alert')).toBeVisible();await expect(panel.locator('tbody tr')).toHaveCount(0);
 await panel.getByRole('button',{name:'Tentar novamente'}).click();await expect(panel.locator('tbody tr')).toHaveCount(20);
 const select=page.getByRole('combobox',{name:'Origem',exact:true});await select.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(select).toBeFocused();
 await page.getByRole('textbox',{name:'Paciente ou unidade'}).fill('sem correspondência fictícia');await page.getByRole('button',{name:'Consultar contatos'}).click();await expect(panel).toContainText('Nenhum contato registrado');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/contatados-mobile.png',fullPage:true});
});
