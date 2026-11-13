const {test,expect}=require('@playwright/test');
const owner='bfdcf3a9-331f-4541-a5d5-94026aef5b6c',other='00000000-0000-4000-8000-000000000001';
async function setup(page,{id=owner,role='admin',allowed=true}={}){
 const user={id,email:'operador@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:id,exp},'synthetic'].map(v=>Buffer.from(typeof v==='string'?v:JSON.stringify(v)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 const calls={checks:0,imports:0};
 await page.route('https://test.supabase.invalid/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Operador fictício',role,active:true}});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'}]});
  return route.fulfill({json:[]});
 });
 await page.route('**/api/admin/operators',route=>route.fulfill({json:{users:[]}}));
 await page.route('**/api/admin/backfill',async route=>{
  if(route.request().method()==='GET'){calls.checks++;return route.fulfill({status:allowed?200:403,json:{allowed}})}
  calls.imports++;const body=route.request().postDataJSON();expect(body.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);expect(body.endDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);expect(body.date).toBeUndefined();
  await new Promise(r=>setTimeout(r,500));return route.fulfill({status:502,json:{success:false,results:[{unit:'Unidade um',inserted:3,patientIdsUpdated:1},{unit:'Unidade dois',inserted:0,error:'DrClick retornou HTTP 503'}]}});
 });
 await page.goto('/');await expect(page.getByRole('heading',{name:'Painel de recuperação'})).toBeVisible();return calls;
}
for(const role of ['admin','operator'])test(`import is absent for another ${role}`,async({page})=>{
 const calls=await setup(page,{id:other,role});if(role==='admin')await page.getByRole('button',{name:'Gestão de Usuários',exact:true}).click();
 await expect(page.getByRole('button',{name:'Importar faltosos dos últimos 10 dias (sem R$ 0)'})).toHaveCount(0);expect(calls.checks).toBe(0);expect(calls.imports).toBe(0);
});
test('owner sees import only after server confirms access and partial failures show the unit',async({page})=>{
 const calls=await setup(page);await page.getByRole('button',{name:'Gestão de Usuários',exact:true}).click();
 const button=page.getByRole('button',{name:'Importar faltosos dos últimos 10 dias (sem R$ 0)'});await expect(button).toBeVisible();await button.click();await expect(page.getByRole('button',{name:'Importando histórico...'})).toBeDisabled();
 await expect(page.locator('.notice[role=alert]')).toContainText('Unidade dois: DrClick retornou HTTP 503');await expect(page.locator('.notice[role=alert]')).toContainText('3 novos registros');expect(calls.imports).toBe(1);
 await page.evaluate(other=>{const channel=new BroadcastChannel('sb-test-auth-token');channel.postMessage({event:'SIGNED_IN',session:{user:{id:other,app_metadata:{}}}});channel.close()},other);
 await expect(button).toHaveCount(0);
});
test('server denial hides the import even when the browser reports the owner ID',async({page})=>{
 const calls=await setup(page,{allowed:false});await page.getByRole('button',{name:'Gestão de Usuários',exact:true}).click();await expect.poll(()=>calls.checks).toBe(1);
 await expect(page.getByRole('button',{name:'Importar faltosos dos últimos 10 dias (sem R$ 0)'})).toHaveCount(0);
});
