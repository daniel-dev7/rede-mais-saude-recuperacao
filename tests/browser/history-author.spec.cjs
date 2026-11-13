const {test,expect}=require('@playwright/test');
async function setup(page,{failSave=false}={}){
 const admin='00000000-0000-4000-8000-000000000001',operator='00000000-0000-4000-8000-000000000002';
 const users=[{user_id:admin,display_name:'Administrador fictício',role:'admin',active:true},{user_id:operator,display_name:'Atendente fictícia',role:'operator',active:true}];
 const user={id:admin,email:'teste@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:admin,exp},'synthetic'].map(value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 await page.route('https://test.supabase.invalid/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:users[0]});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'}]});
  return route.fulfill({json:[]});
 });
 const calls={patch:0};
 await page.route('**/api/admin/operators',async route=>{
  if(route.request().method()==='PATCH'){
   calls.patch++;const body=route.request().postDataJSON();expect(Object.keys(body).sort()).toEqual(['name','userId']);
   if(failSave){failSave=false;return route.fulfill({status:500,json:{error:'Falha simulada ao salvar o nome.'}})}
   const account=users.find(account=>account.user_id===body.userId);account.display_name=body.name;
   return route.fulfill({json:{ok:true}});
  }
  return route.fulfill({json:{users}});
 });
 await page.route('**/api/quotes?**',route=>route.fulfill({json:{quotes:[{id:'00000000-0000-4000-8000-000000000010',code:'SYN-10',patientName:'Paciente fictício',patientId:null,phone:null,createdAt:'2026-10-16T12:00:00Z',itemCount:1,amount:500,contactStatus:'pending',contactBlocked:false,unitName:'Unidade fictícia',unitId:'synthetic-unit',contactHistory:[admin,operator,null].map((id,i)=>({id:'event-'+i,quote_id:'00000000-0000-4000-8000-000000000010',action:i===1?'whatsapp_open_requested':'status_updated',status:'pending',created_at:'2026-10-16T12:00:00Z',operator_name:users.find(account=>account.user_id===id)?.display_name??null}))}],total:1,excluded:0,summary:{openCount:1,contactedCount:0,recoveredCount:0,openAmount:500,contactedAmount:0,recoveredAmount:0}}}));
 await page.goto('/');await expect(page.getByRole('heading',{name:'Painel de recuperação',exact:true})).toBeVisible();
 return calls;
}
test('history displays each actor and resolves corrected names without assigning unknown events to the viewer',async({page})=>{
 await setup(page);await page.getByRole('button',{name:'Orçamentos em aberto',exact:true}).click();
 await page.locator('.appointment-history summary').click();
 const events=page.locator('.appointment-history li');
 await expect(events.nth(0)).toContainText('Realizado por: Administrador fictício');
 await expect(events.nth(1)).toContainText('Realizado por: Atendente fictícia');
 await expect(events.nth(2)).toContainText('Responsável não identificado');
 await page.getByRole('button',{name:'Gestão de Usuários',exact:true}).click();
 await page.getByRole('button',{name:'Editar nome de Atendente fictícia',exact:true}).click();
 await page.getByRole('textbox',{name:'Nome completo',exact:true}).last().fill('Nome fictício atualizado');
 await page.getByRole('button',{name:'Salvar nome',exact:true}).click();
 await expect(page.getByRole('button',{name:'Editar nome de Nome fictício atualizado',exact:true})).toBeFocused();
 await page.getByRole('button',{name:'Orçamentos em aberto',exact:true}).click();
 await page.locator('.appointment-history summary').click();
 await expect(events.nth(0)).toContainText('Realizado por: Administrador fictício');
 await expect(events.nth(1)).toContainText('Realizado por: Nome fictício atualizado');
 await expect(events.nth(2)).toContainText('Responsável não identificado');
 await page.locator('.appointment-history').screenshot({path:'test-results/historico-autoria-ficticio.png'});
});
test('name editor validates, preserves failed input, retries and cancels by keyboard on narrow screens',async({page})=>{
 await page.setViewportSize({width:390,height:844});const calls=await setup(page,{failSave:true});
 await page.getByRole('button',{name:'Abrir menu',exact:true}).click();
 await page.getByRole('button',{name:'Gestão de Usuários',exact:true}).click();
 await page.getByRole('button',{name:'Editar nome de Atendente fictícia',exact:true}).click();
 const input=page.getByRole('textbox',{name:'Nome completo',exact:true}).last();
 await input.fill(' ');await page.getByRole('button',{name:'Salvar nome',exact:true}).click();
 await expect(page.getByRole('alert').filter({hasText:'Informe um nome de 2 a 120 caracteres.'})).toBeVisible();expect(calls.patch).toBe(0);
 await input.fill('Nome fictício atualizado');await input.press('Enter');
 await expect(page.getByRole('alert').filter({hasText:'Falha simulada ao salvar o nome.'})).toBeVisible();await expect(input).toHaveValue('Nome fictício atualizado');
 await page.getByRole('button',{name:'Salvar nome',exact:true}).click();
 const edit=page.getByRole('button',{name:'Editar nome de Nome fictício atualizado',exact:true});await expect(edit).toBeVisible();expect(calls.patch).toBe(2);
 await edit.click();await input.fill('Rascunho fictício');await input.press('Escape');
 await expect(edit).toBeFocused();expect(calls.patch).toBe(2);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/gestao-nomes-mobile-ficticio.png',fullPage:true});
});
