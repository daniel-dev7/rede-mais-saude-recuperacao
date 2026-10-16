const {test,expect}=require('@playwright/test');
const owner='bfdcf3a9-331f-4541-a5d5-94026aef5b6c';
async function setup(page,{id=owner,fail=false}={}){
 const user={id,email:'teste@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:id,exp},'synthetic'].map(v=>Buffer.from(typeof v==='string'?v:JSON.stringify(v)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 await page.route('https://test.supabase.invalid/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Operador fictício',role:'admin',active:true}});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'}]});
  return route.fulfill({json:[]});
 });
 await page.route('**/api/admin/**',route=>route.fulfill({json:{allowed:true,users:[]}}));
 const calls={imports:0,queries:0};
 await page.route('**/api/quotes**',async route=>{
  if(route.request().method()==='POST'){
   calls.imports++;const body=route.request().postDataJSON();expect((Date.parse(body.end)-Date.parse(body.start))/86400000).toBe(9);
   await new Promise(r=>setTimeout(r,300));
   return route.fulfill(fail?{status:502,json:{error:'DrClick indisponível para consultar orçamentos.'}}:{json:{success:true,processed:1,excluded:0}});
  }
  calls.queries++;
  return route.fulfill({json:{quotes:[],total:0,excluded:0,summary:{openCount:0,contactedCount:0,openAmount:0,contactedAmount:0}}});
 });
 await page.goto('/');await page.getByRole('button',{name:'Orçamentos em aberto',exact:true}).click();return calls;
}
test('owner imports the initial ten days, sees progress and refreshes saved budgets',async({page})=>{
 const calls=await setup(page);const button=page.getByRole('button',{name:'Importar do DrClick (até 10 dias)'});
 await expect(button).toBeEnabled();await button.focus();await page.keyboard.press('Enter');
 await expect(page.getByRole('button',{name:'Importando e salvando...'})).toBeDisabled();
 await expect(page.getByRole('status').filter({hasText:'Importação concluída:'})).toContainText('1 orçamentos salvos ou atualizados');
 await expect.poll(()=>calls.queries).toBe(2);expect(calls.imports).toBe(1);
});
test('failed import permits retry and remains usable on a narrow viewport',async({page})=>{
 const calls=await setup(page,{fail:true});await page.setViewportSize({width:390,height:844});
 const button=page.getByRole('button',{name:'Importar do DrClick (até 10 dias)'});await button.click();
 await expect(page.getByRole('status')).toContainText('DrClick indisponível');await expect(button).toBeEnabled();
 expect(calls.queries).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await button.click();await expect.poll(()=>calls.imports).toBe(2);
});
test('another administrator cannot see the import action',async({page})=>{
 await setup(page,{id:'00000000-0000-4000-8000-000000000001'});await expect(page.getByRole('heading',{name:'Orçamentos em aberto'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Importar do DrClick (até 10 dias)'})).toHaveCount(0);
});
