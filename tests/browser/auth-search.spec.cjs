const {test,expect}=require('@playwright/test');
const id='00000000-0000-4000-8000-000000000001';
async function setup(page,{pending=false,logoutFailure=false}={}){
 const user={id,email:'operador@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{must_change_password:pending},user_metadata:{}};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:id,exp,aud:'authenticated'},'synthetic'].map(v=>Buffer.from(typeof v==='string'?v:JSON.stringify(v)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 const calls={password:0,logout:0,appointments:0,quotes:0};
 await page.route('https://test.supabase.invalid/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.endsWith('/logout')){calls.logout++;return route.fulfill({status:logoutFailure&&calls.logout===1?503:200,json:{}})}
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Operador fictício',role:'operator',active:true}});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'}]});
  if(url.pathname.endsWith('/missed_appointments')){calls.appointments++;await new Promise(r=>setTimeout(r,700));return route.fulfill({json:[]})}
  if(url.pathname.endsWith('/rpc/appointment_contact_history'))return route.fulfill({json:[]});
  throw Error('Unexpected mock request '+url.pathname);
 });
 await page.route('**/api/auth/first-password',route=>{calls.password++;user.app_metadata.must_change_password=false;return route.fulfill({json:{ok:true}})});
 await page.route('**/api/quotes?**',async route=>{calls.quotes++;await new Promise(r=>setTimeout(r,700));return route.fulfill({json:{quotes:[],total:0,excluded:0,summary:{openCount:0,contactedCount:0,recoveredCount:0},page:1}})});
 return calls;
}
test('first access saves password, retains gate on logout failure and retries logout only',async({page})=>{
 const calls=await setup(page,{pending:true,logoutFailure:true});await page.goto('/');
 await expect(page.getByRole('heading',{name:'Crie sua nova senha'})).toBeVisible();
 await page.getByLabel('Nova senha',{exact:true}).fill('synthetic-password');await page.getByLabel('Confirmar nova senha').fill('synthetic-password');
 await page.getByRole('button',{name:'Salvar nova senha'}).click();
 await expect(page.locator('.notice[role=alert]')).toContainText('não foi possível encerrar a sessão');
 await expect(page.getByRole('heading',{name:'Crie sua nova senha'})).toBeVisible();
 await expect(page.getByLabel('Nova senha',{exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Sair e voltar à tela de acesso'}).click();
 await expect(page.getByRole('button',{name:'Acessar plataforma'})).toBeVisible();
 expect(calls.password).toBe(1);expect(calls.logout).toBe(2);
});
test('successful recovery does not display the expired-link fallback',async({page})=>{
 await setup(page);await page.goto('/redefinir-senha');
 await page.getByLabel('Nova senha',{exact:true}).fill('synthetic-password');await page.getByLabel('Confirmar nova senha').fill('synthetic-password');
 await page.getByRole('button',{name:'Salvar nova senha'}).click();
 await expect(page.locator('.notice[role=alert]')).toContainText('Senha atualizada com sucesso');
 await expect(page.getByText('O link pode ter expirado ou já ter sido utilizado. Solicite outro para continuar.')).toHaveCount(0);
 await expect(page.getByRole('link',{name:'Voltar à tela de acesso'})).toBeVisible();
});
test('recovery form closes when another tab signs out',async({page})=>{
 await setup(page);await page.goto('/redefinir-senha');await expect(page.getByRole('button',{name:'Salvar nova senha'})).toBeVisible();
 await page.evaluate(()=>{const channel=new BroadcastChannel('sb-test-auth-token');channel.postMessage({event:'SIGNED_OUT',session:null});channel.close()});
 await expect(page.getByRole('button',{name:'Salvar nova senha'})).toHaveCount(0);await expect(page.getByRole('button',{name:'Solicitar novo link'})).toBeVisible();
});
test('search blocks repeated clicks and budget form submits while loading',async({page})=>{
 const calls=await setup(page);await page.goto('/');await page.getByRole('button',{name:'Faltosos',exact:true}).click();const button=page.getByRole('button',{name:'Pesquisar com filtros selecionados'});
 // Aguarda a consulta inicial antes de medir a consulta disparada pelo clique.
 await expect.poll(()=>calls.appointments).toBeGreaterThan(0);
 await expect(button).toBeEnabled();const previous=calls.appointments;await button.click();await expect(button).toBeDisabled();await expect(button).toHaveText('Pesquisando...');await expect(button).toBeEnabled();expect(calls.appointments).toBe(previous+1);
 await page.getByRole('button',{name:'Orçamentos em aberto',exact:true}).click();
 await expect(page.getByRole('button',{name:'Consultando...'})).toBeDisabled();
 await page.locator('form.quotes-filters').dispatchEvent('submit');await expect(page.getByRole('button',{name:'Consultar orçamentos'})).toBeEnabled();expect(calls.quotes).toBe(1);
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
