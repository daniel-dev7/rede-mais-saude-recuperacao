const {test,expect}=require('@playwright/test');
const userId='00000000-0000-4000-8000-000000000001';
const appointments=Array.from({length:23},(_,i)=>({id:'unit-test:'+i,unitId:'00000000-0000-4000-8000-000000000004',patientId:'00000000-0000-4000-8000-'+String(i+10).padStart(12,'0'),unitName:'Almirante Barroso',patientName:`Paciente fictício ${String(i+1).padStart(2,'0')}`,specialty:'Consulta fictícia',appointmentAt:'2026-10-15T12:00:00-03:00',phone:i===1||i===2?null:'5500000000001',contactBlocked:i===2}));
async function setup(page,{role='operator',mode='success',delay=0,assignmentReadFailure=false}={}){
 const user={id:userId,email:'teste@example.invalid',app_metadata:{},user_metadata:{},aud:'authenticated',role:'authenticated'};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:userId,exp,aud:'authenticated'},'fake'].map(value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'fake-refresh',expires_at:exp,expires_in:3600,token_type:'bearer',user})),{user,token,exp});
 await page.route('https://test.supabase.invalid/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Operador fictício',role,active:true}});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Almirante Barroso'}]});
  if(url.pathname.endsWith('/rpc/active_patient_contact_assignments'))return route.fulfill(assignmentReadFailure?{status:403,json:{message:'Denied',code:'42501'}}:{json:[]});
  if(url.pathname.endsWith('/rpc/claim_patient_contact'))return route.fulfill({json:{operatorId:userId}});
  if(url.pathname.endsWith('/missed_appointments')||url.pathname.endsWith('/rpc/appointment_contact_history'))return route.fulfill({json:[]});
  throw Error('Unexpected request '+url.pathname);
 });
 await page.route('**/api/admin/operators',route=>route.fulfill({json:{users:[]}}));
 const requests=[];let state=mode;
 await page.route('**/api/appointments/cancelled?*',async route=>{
  const params=new URL(route.request().url()).searchParams;requests.push(Object.fromEntries(params));
  expect(route.request().headers().authorization).toContain('Bearer ');
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  if(state==='error')return route.fulfill({status:503,json:{error:'A consulta de cancelados ainda não está configurada. Solicite ao administrador a confirmação do status de cancelamento no DrClick.'}});
  const rows=['empty','unsynced'].includes(state)?[]:appointments.filter(row=>(row.patientName+' '+row.specialty).toLowerCase().includes((params.get('search')||'').toLowerCase()));
  const page=Number(params.get('page')||1);
  await route.fulfill({json:{appointments:rows.slice((page-1)*20,page*20),total:rows.length,page,pageSize:20,sync:{completedUnits:state==='unsynced'?0:1,totalUnits:state==='partial'?2:1,through:state==='unsynced'?null:state==='stale'?'2026-10-01':'2026-10-15',updatedAt:state==='unsynced'?null:'2026-10-16T04:00:00Z'}}});
 });
 await page.goto('/');
 return {requests,setMode:value=>{state=value}};
}
const open=page=>page.getByRole('button',{name:'Pacientes cancelados',exact:true}).click();
test('cancelled tab supports whole-period search, pagination and a separate read-only list for administrators',async({page})=>{
 const {requests}=await setup(page,{role:'admin'});await open(page);
 await expect(page.getByRole('heading',{name:'Pacientes cancelados',exact:true})).toBeVisible();
 await expect(page.getByText('23 agendamentos',{exact:true})).toBeVisible();
 await expect(page.getByRole('columnheader',{name:'VALOR',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:/^WhatsApp de /})).toHaveCount(20);
 await page.getByRole('button',{name:'Próxima',exact:true}).click();await expect(page.getByText('Página 2 de 2',{exact:true})).toBeVisible();
 await expect(page.getByText('Paciente fictício 23',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Próxima',exact:true})).toBeDisabled();
 await page.getByRole('textbox',{name:'Paciente ou especialidade'}).fill('23');await page.getByRole('button',{name:'Consultar cancelados',exact:true}).click();
 await expect(page.getByText('1 agendamento',{exact:true})).toBeVisible();await expect(page.getByText('Página 1 de 1',{exact:true})).toBeVisible();
 expect(requests.at(-1).search).toBe('23');expect(requests.at(-1).page).toBe('1');
 await page.getByRole('button',{name:'Limpar busca de cancelados'}).click();await expect(page.getByText('23 agendamentos',{exact:true})).toBeVisible();await expect(page.getByRole('textbox',{name:'Paciente ou especialidade'})).toBeFocused();
 await page.screenshot({path:'test-results/cancelados-admin-ficticio.png',fullPage:true});
 await page.getByRole('button',{name:'Faltosos',exact:true}).click();await expect(page.getByRole('heading',{name:'Lista de atendimentos'})).toBeVisible();await expect(page.getByText('0 registros',{exact:true})).toBeVisible();
});
test('missing integration displays a recoverable error and retry restores the cancellation list',async({page})=>{
 const state=await setup(page,{mode:'error'});await open(page);
 await expect(page.getByRole('region',{name:'Agendamentos cancelados',exact:true}).getByRole('alert')).toContainText('ainda não está configurada');
 await expect(page.getByText('Nenhum agendamento cancelado encontrado',{exact:true})).toHaveCount(0);
 state.setMode('success');await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();await expect(page.getByText('23 agendamentos',{exact:true})).toBeVisible();
 state.setMode('error');await page.getByRole('button',{name:'Consultar cancelados',exact:true}).click();await expect(page.getByRole('region',{name:'Agendamentos cancelados',exact:true}).getByRole('alert')).toBeVisible();await expect(page.getByText('Paciente fictício 01',{exact:true})).toHaveCount(0);
});
test('cancelled empty and no-results states do not suggest records or enable pagination',async({page})=>{
 await setup(page,{mode:'empty'});await open(page);await expect(page.getByText('Nenhum agendamento cancelado encontrado',{exact:true})).toBeVisible();
 await expect(page.getByText('0 agendamentos',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Anterior',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Próxima',exact:true})).toBeDisabled();
});
test('operator uses cancelled filters with keyboard on a narrow screen and receives a loading state',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 const {requests}=await setup(page,{delay:800});await page.getByRole('button',{name:'Abrir menu',exact:true}).click();await open(page);
 await expect(page.getByRole('status').filter({hasText:'Carregando cancelados'})).toBeVisible();await expect(page.getByRole('button',{name:'Consultando...',exact:true})).toBeDisabled();
 await expect(page.getByText('23 agendamentos',{exact:true})).toBeVisible();expect(requests.length).toBe(1);
 const unit=page.getByRole('combobox',{name:'Unidade',exact:true});await unit.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(unit).toHaveValue('Almirante Barroso');
 const start=page.getByRole('button',{name:'Data inicial',exact:true});await start.click();await expect(page.getByRole('dialog',{name:'Selecionar data: De'})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'Selecionar data: De'})).toHaveCount(0);await expect(start).toBeFocused();
 await page.getByRole('button',{name:'Consultar cancelados',exact:true}).click();await expect.poll(()=>requests.at(-1).unit).toBe('Almirante Barroso');await expect(page.getByText('23 agendamentos',{exact:true})).toBeVisible();
 const contact=page.getByRole('button',{name:'WhatsApp de Paciente fictício 01',exact:true});await contact.focus();await expect(contact).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/cancelados-operador-mobile-ficticio.png',fullPage:true});
 await expect(page.getByRole('button',{name:'Financeiro',exact:true})).toHaveCount(0);
});


test('WhatsApp opens a manual message and respects missing phones and contact blocks',async({page})=>{
 await page.addInitScript(()=>{window.__whatsappOpenRequests=[];window.__whatsappTargetUrls=[];window.open=(...args)=>{window.__whatsappOpenRequests.push(args);return {location:{set href(value){window.__whatsappTargetUrls.push(value)}},close(){}}}});
 const {requests}=await setup(page);await open(page);
 const contact=page.getByRole('button',{name:'WhatsApp de Paciente fictício 01',exact:true});
 await expect(contact).toBeEnabled();await contact.focus();await page.keyboard.press('Enter');
 await expect.poll(()=>page.evaluate(()=>window.__whatsappTargetUrls.length)).toBe(1);
 const {calls,targets}=await page.evaluate(()=>({calls:window.__whatsappOpenRequests,targets:window.__whatsappTargetUrls}));
 expect(calls).toHaveLength(1);const url=new URL(targets[0]);expect(url.origin).toBe('https://wa.me');expect(url.pathname).toBe('/5500000000001');expect(url.searchParams.get('text')).toContain('oportunidade de atendimento');expect(calls[0]).toEqual(['about:blank','_blank','noopener,noreferrer']);
 await expect(page.getByRole('button',{name:'WhatsApp de Paciente fictício 02',exact:true})).toBeDisabled();
 await expect(page.getByRole('button',{name:'WhatsApp de Paciente fictício 03',exact:true})).toBeDisabled();
 await expect(page.getByText('Telefone indisponível ou inválido',{exact:true})).toBeVisible();
 await expect(page.getByText('Contato bloqueado por solicitação do paciente',{exact:true})).toBeVisible();
 expect(requests).toHaveLength(1);await expect(page.getByText('23 agendamentos',{exact:true})).toBeVisible();
});

test('administrator can register a cancelled contact when assignment lookup fails',async({page})=>{
 await setup(page,{role:'admin',assignmentReadFailure:true});await open(page);
 await expect(page.getByRole('alert')).toContainText('Como administrador, você ainda pode interagir');
 await page.route('**/api/appointments/cancelled**',route=>route.request().method()==='POST'?route.fulfill({json:{saved:true}}):route.fallback());
 const contact=page.getByRole('button',{name:'Registrar contato',exact:true}).first();
 await expect(contact).toBeEnabled();await contact.click();
 await expect(page.getByText('Contato confirmado. O paciente já pode ser consultado na aba Contatados.')).toBeVisible();
});

test('saved cancellations distinguish first synchronization and partial unit coverage',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-10-16T12:00:00-03:00'));
 const state=await setup(page,{mode:'unsynced'});await open(page);
 await expect(page.getByText('Aguardando primeira sincronização',{exact:true})).toBeVisible();
 await expect(page.getByText('Nenhuma sincronização concluída.',{exact:false})).toBeVisible();
 state.setMode('partial');await page.getByRole('button',{name:'Consultar cancelados',exact:true}).click();
 await expect(page.getByText('Sincronização parcial: 1 de 2 unidades.',{exact:false})).toBeVisible();
 state.setMode('stale');await page.getByRole('button',{name:'Consultar cancelados',exact:true}).click();await expect(page.getByText('A sincronização D-1 está atrasada.',{exact:false})).toBeVisible();
 state.setMode('success');await page.getByRole('button',{name:'Consultar cancelados',exact:true}).click();
 await expect(page.getByText(/Dados até 15\/10\/2026 \(D-1\)/)).toBeVisible();
});
