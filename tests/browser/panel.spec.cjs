const {test,expect}=require('@playwright/test');
const userId='00000000-0000-4000-8000-000000000001';
const appointmentId='00000000-0000-4000-8000-000000000002';
function date(){const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10)}
async function setup(page,{role='admin',empty=false,financialFailure=false,delay=false,assignment=null,assignmentReadFailure=false}={}){
 const user={id:userId,email:'teste@example.invalid',app_metadata:{},user_metadata:{},aud:'authenticated',role:'authenticated'};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:userId,exp,aud:'authenticated'},'fake'].map(value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'fake-refresh',expires_at:exp,expires_in:3600,token_type:'bearer',user})),{user,token,exp});
 const calls={finance:0,release:0,activity:0};
 await page.route('https://test.supabase.invalid/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Operador fictício',role,active:true}});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'}]});
  if(url.pathname.endsWith('/rpc/active_patient_contact_assignments'))return route.fulfill(assignmentReadFailure?{status:403,json:{message:'Denied',code:'42501'}}:{json:assignment?[assignment]:[]});
  if(url.pathname.endsWith('/rpc/release_patient_contact')){calls.release++;return route.fulfill({json:true})}
  if(url.pathname.endsWith('/rpc/record_appointment_activity')){calls.activity++;return route.fulfill({json:true})}
  if(url.pathname.endsWith('/missed_appointments')){
   expect(url.searchParams.get('select')).not.toContain('consultation_price');
   if(delay)await new Promise(resolve=>setTimeout(resolve,300));
   return route.fulfill({json:empty?[]:[{id:appointmentId,drclick_patient_id:'00000000-0000-4000-8000-000000000003',patient_name:'Paciente fictício',patient_phone:'00000000001',specialty:'Consulta',appointment_at:date()+'T12:00:00Z',status:'pending',unit_id:'00000000-0000-4000-8000-000000000004',clinic_units:{name:'Unidade fictícia'}}]});
  }
  if(url.pathname.endsWith('/rpc/appointment_contact_history'))return route.fulfill({json:[]});
  if(url.pathname.endsWith('/rpc/appointment_financials')){
   calls.finance++;expect(role).toBe('admin');expect(route.request().postDataJSON().p_ids).toEqual([appointmentId]);
   return route.fulfill(financialFailure?{status:403,json:{message:'Denied',code:'42501'}}:{json:[{id:appointmentId,consultation_price:123,paid_amount:20}]});
  }
  throw Error('Unexpected mock request '+url.pathname);
 });
 await page.route('**/api/admin/operators',route=>route.fulfill({json:{users:[]}}));
 await page.goto('/');return calls;
}
test('administrator loads financial values via the protected RPC',async({page})=>{
 const calls=await setup(page);await expect(page.locator('.patient-table')).toHaveCount(0);await page.getByRole('button',{name:'Faltosos',exact:true}).click();await expect(page.getByText('Paciente fictício',{exact:true})).toBeVisible();
 await expect(page.getByRole('cell',{name:/123,00/})).toBeVisible();expect(calls.finance).toBe(1);
 await page.getByRole('button',{name:'Financeiro',exact:true}).click();await expect(page.getByText(/123,00/).first()).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/painel-admin-ficticio.png',fullPage:true});
});
test('operator loads patients without requesting financial values',async({page})=>{
 const calls=await setup(page,{role:'operator'});await page.getByRole('button',{name:'Faltosos',exact:true}).click();await expect(page.getByText('Paciente fictício',{exact:true})).toBeVisible();expect(calls.finance).toBe(0);
 await expect(page.getByRole('columnheader',{name:'VALOR',exact:true})).toHaveCount(0);
});
test('operators see the current owner without interaction while administrators can finish the assignment',async({page})=>{
 const assignment={unit_id:'00000000-0000-4000-8000-000000000004',identity_key:'patient:00000000-0000-4000-8000-000000000003',patient_id:'00000000-0000-4000-8000-000000000003',source_key:'missed',record_key:appointmentId,operator_id:'00000000-0000-4000-8000-000000000099',operator_name:'Operador responsável'};
 await setup(page,{role:'operator',assignment});
 await page.getByRole('button',{name:'Faltosos',exact:true}).click();
 await expect(page.getByText('Em atendimento por Operador responsável')).toBeVisible();
 await expect(page.getByRole('button',{name:'Registrar contato'})).toBeDisabled();
 await expect(page.getByRole('button',{name:'WhatsApp'})).toBeDisabled();
});
test('administrators can release an assignment while seeing its current owner',async({page})=>{
 const assignment={unit_id:'00000000-0000-4000-8000-000000000004',identity_key:'patient:00000000-0000-4000-8000-000000000003',patient_id:'00000000-0000-4000-8000-000000000003',source_key:'missed',record_key:appointmentId,operator_id:'00000000-0000-4000-8000-000000000099',operator_name:'Operador responsável'};
 const calls=await setup(page,{role:'admin',assignment});
 await page.getByRole('button',{name:'Faltosos',exact:true}).click();
 await expect(page.getByText('Em atendimento por Operador responsável')).toBeVisible();
 await page.getByRole('button',{name:'Finalizar atendimento'}).click();
 await expect.poll(()=>calls.release).toBe(1);
});
test('administrator can interact when assignment lookup fails and sees the lookup warning',async({page})=>{
 const calls=await setup(page,{assignmentReadFailure:true});
 await page.getByRole('button',{name:'Faltosos',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('Como administrador, você ainda pode interagir');
 const contact=page.getByRole('button',{name:'Registrar contato',exact:true});
 await expect(contact).toBeEnabled();
 await contact.click();
 await expect.poll(()=>calls.activity).toBe(1);
});
test('financial failure shows a recoverable error and clears stale data',async({page})=>{
 await setup(page,{financialFailure:true});await page.getByRole('button',{name:'Faltosos',exact:true}).click();await expect(page.getByText('Não foi possível carregar os agendamentos e indicadores. Tente aplicar os filtros novamente.')).toBeVisible();await expect(page.getByText('Paciente fictício',{exact:true})).toHaveCount(0);
});
test('empty result does not request finances',async({page})=>{
 const calls=await setup(page,{empty:true});await page.getByRole('button',{name:'Faltosos',exact:true}).click();await expect(page.getByText('0 registros',{exact:true})).toBeVisible();expect(calls.finance).toBe(0);
});
test('narrow viewport remains usable with keyboard and reduced motion',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});await setup(page,{role:'operator',delay:true});await page.getByRole('button',{name:'Abrir menu',exact:true}).click();await page.getByRole('button',{name:'Faltosos',exact:true}).click();await expect(page.getByText('Paciente fictício',{exact:true})).toBeVisible();
 await page.getByRole('combobox',{name:'Filtrar por status'}).focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(page.getByRole('combobox',{name:'Filtrar por status'})).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/painel-mobile-ficticio.png',fullPage:true});
});
