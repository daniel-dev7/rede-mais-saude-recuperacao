const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.TEST_BASE_URL||'http://127.0.0.1:3117';
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{for(const role of ['admin','operator']){
  console.log(role+': starting');
  const context=await browser.newContext({viewport:role==='admin'?{width:1366,height:900}:{width:390,height:844}});
  const user={id:'00000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
  const token=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'synthetic'].join('.');
  await context.addInitScript(({user,token})=>localStorage.setItem('sb-mock-auth-token',JSON.stringify({access_token:token,refresh_token:'fake',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user})),{user,token});
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const previous=new Date(day+'T12:00:00Z');previous.setUTCDate(previous.getUTCDate()-1);
  const rows=['pending','no_response','attended','rescheduled'].map((status,i)=>({id:`00000000-0000-4000-8000-${String(i+10).padStart(12,'0')}`,status,patient_name:'Paciente fictício '+(i+1),patient_phone:'91999999999',unit_id:'unit-test',specialty:'Consulta',appointment_at:previous.toISOString(),clinic_units:{name:'Almirante Barroso'}}));
  const event=(row,outcome,name='Operador fictício',marker=null)=>({id:`event-${row.id}-${outcome}`,appointment_id:row.id,outcome,operator_name:name,marker,created_at:'2026-10-13T12:00:00Z'});
  const events=[event(rows[0],'whatsapp_open_requested'),event(rows[1],'no_response'),event(rows[3],'rescheduled','Operador que reagendou')];
  let historyFailure=false,quoteStatus="recovered";
  await context.route('https://mock.supabase.co/**',async route=>{
   const url=new URL(route.request().url());let body=[];
   if(url.pathname.includes('/auth/v1/user'))body=user;
   else if(url.pathname.includes('operator_profiles'))body=[{display_name:'Operador fictício',role,active:true}];
   else if(url.pathname.includes('clinic_units'))body=[{name:'Almirante Barroso'}];
   else if(url.pathname.endsWith('/missed_appointments'))body=rows;
   else if(url.pathname.endsWith('/rpc/appointment_financials')){assert.equal(role,'admin');body=rows.map(r=>({id:r.id,consultation_price:100,paid_amount:0}))}
   else if(url.pathname.endsWith('/rpc/appointment_contact_history')){
    if(historyFailure){historyFailure=false;return route.fulfill({status:503,json:{message:'Synthetic failure'}})}
    body=Number(url.searchParams.get('offset')||0)===0?events:[];
   }else if(url.pathname.endsWith('/rpc/record_appointment_activity')){
    const data=route.request().postDataJSON();const row=rows.find(r=>r.id===data.p_appointment_id);assert.equal(data.p_expected_status,row.status);
    if(data.p_action==='contact_recorded')events.push(event(row,'contacted','Operador fictício','platform_contact_confirmed'));
    else{row.status=data.p_status;events.push(event(row,data.p_status==='rescheduled'?'rescheduled':'contacted','Operador fictício','platform_status:'+data.p_status))}
    body=true;
   }else throw Error('Unexpected mock route '+url.pathname);
   await route.fulfill({json:body});
  });
  await context.route('**/api/quotes?**',route=>route.fulfill({json:{quotes:[{id:'00000000-0000-4000-8000-000000000101',code:'ORC-FICTICIO',patientName:'Paciente de orçamento fictício',patientId:null,phone:null,createdAt:'2026-10-12T12:00:00Z',itemCount:1,amount:400,contactStatus:quoteStatus,contactBlocked:false,unitName:'Almirante Barroso',unitId:'unit-test',contactOperatorName:'Operador de orçamento',contactedAt:'2026-10-13T12:00:00Z',contactHistory:[{id:'quote-event-test',quote_id:'00000000-0000-4000-8000-000000000101',action:'status_updated',status:'recovered',created_at:'2026-10-13T12:00:00Z',operator_name:'Operador de orçamento'}]}],summary:{openCount:3,contactedCount:2,recoveredCount:2,openAmount:900,contactedAmount:600,recoveredAmount:600},total:3}}));
  await context.route('**/api/quotes',async route=>{const body=route.request().postDataJSON();assert.equal(body.unit,'Almirante Barroso');quoteStatus=body.status;await route.fulfill({json:{success:true}})});
  await context.route('**/api/admin/operators',route=>route.fulfill({json:{users:[]}}));
  context.setDefaultTimeout(15000);
  const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const navigate=async name=>{if(role==='operator'&&!(await page.locator('.sidebar').getAttribute('class')).includes('sidebar-open'))await page.getByRole('button',{name:'Abrir menu',exact:true}).click();await page.getByRole('button',{name,exact:true}).click()};
  await page.goto(base);await page.getByRole('heading',{name:'Painel de recuperação',exact:true}).waitFor();
  assert.equal(await page.locator('.patient-table').count(),0);
  await navigate('Pacientes');await page.getByText('Paciente fictício 2',{exact:true}).waitFor();
  assert.equal(await page.getByText('Paciente fictício 1',{exact:true}).count(),0);assert.equal(await page.locator('tbody tr').count(),3);
  await page.getByText('Operador que reagendou',{exact:true}).first().waitFor();
  await navigate('Faltosos');await page.getByText('Paciente fictício 1',{exact:true}).waitFor();assert.equal(await page.locator('tbody tr').count(),4);
  const row=page.getByRole('row').filter({hasText:'Paciente fictício 1'});
  await row.getByRole('button',{name:'Registrar contato',exact:true}).click();await page.getByText('Contato confirmado e registrado no histórico.',{exact:true}).waitFor();
  await navigate('Pacientes');await page.getByText('Paciente fictício 1',{exact:true}).waitFor();assert.equal(await page.locator('tbody tr').count(),4);
  await page.getByRole('row').filter({hasText:'Paciente fictício 1'}).locator('summary').click();await page.getByText('Contato confirmado',{exact:true}).waitFor();
  if(role==='admin'){
   await navigate('Financeiro');const finance=page.getByRole('region',{name:'Estimativas de recuperação'});
   await finance.getByText(/800,00/).waitFor();assert.equal(await page.locator('.patient-table').count(),0);
   await finance.getByRole('heading',{name:'Recuperação de agendamentos',exact:true}).waitFor();await finance.getByRole('heading',{name:'Recuperação de orçamentos',exact:true}).waitFor();
  }else assert.equal(await page.getByRole('button',{name:'Financeiro',exact:true}).count(),0);
  await navigate('Orçamentos em aberto');await page.getByText('ORC-FICTICIO',{exact:true}).waitFor();await page.getByText('Operador de orçamento',{exact:true}).first().waitFor();await page.locator('summary').click();await page.getByText('Recuperados',{exact:true}).last().waitFor();
  assert.equal(await page.getByRole('button',{name:'Kanban',exact:true}).count(),0);assert.equal(await page.locator('.patient-table tbody tr').count(),1);if(role==='operator')assert.equal(await page.getByText(/Bronze/).count(),0);
  await page.getByLabel('Resultado do contato de Paciente de orçamento fictício').selectOption('not_recovered');await page.getByText('Acompanhamento salvo.',{exact:true}).waitFor();assert.equal(await page.getByLabel('Resultado do contato de Paciente de orçamento fictício').inputValue(),'not_recovered');
  await navigate('Painel');assert.equal(await page.locator('.patient-table').count(),0);
  historyFailure=true;await navigate('Pacientes');await page.getByRole('alert').filter({hasText:'Não foi possível carregar o histórico'}).waitFor();
  await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();await page.getByText('Paciente fictício 1',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  console.log(role+': dashboard, queue, confirmed contacts, recovery author, history, finances, error/retry passed');
  await context.close();
 }}finally{await browser.close()}
})().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1)});
