const {test,expect}=require('@playwright/test');
async function setup(page,{role='admin',statuses=[],count=7,amounts=[],assignmentReadFailure=false}={}){
 const id='00000000-0000-4000-8000-000000000001';
 const user={id,email:'teste@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
 const exp=Math.floor(Date.now()/1000)+3600;
 const token=[{alg:'HS256',typ:'JWT'},{sub:id,exp},'synthetic'].map(v=>Buffer.from(typeof v==='string'?v:JSON.stringify(v)).toString('base64url')).join('.');
 await page.addInitScript(({user,token,exp})=>localStorage.setItem('sb-test-auth-token',JSON.stringify({access_token:token,refresh_token:'synthetic',expires_at:exp,token_type:'bearer',user})),{user,token,exp});
 await page.route('https://test.supabase.invalid/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname.startsWith('/auth/'))return route.fulfill({json:user});
  if(url.pathname.endsWith('/operator_profiles'))return route.fulfill({json:{display_name:'Operador fictício',role,active:true}});
  if(url.pathname.endsWith('/clinic_units'))return route.fulfill({json:[{name:'Unidade fictícia'}]});
  if(url.pathname.endsWith('/rpc/active_patient_contact_assignments')&&assignmentReadFailure)return route.fulfill({status:403,json:{message:'Denied',code:'42501'}});
  return route.fulfill({json:[]});
 });
 await page.route('**/api/admin/**',route=>route.fulfill({json:{users:[]}}));
 const quotes=Array.from({length:count},(_,i)=>({id:`00000000-0000-4000-8000-${String(i+2).padStart(12,'0')}`,code:`SYN-${i+1}`,patientName:`Paciente fictício ${i+1}`,unitName:'Unidade fictícia',unitId:'unit-test',phone:null,createdAt:'2026-10-15T12:00:00Z',itemCount:1,contactStatus:i===1?'recovered':i===2?'not_recovered':'pending',contactBlocked:i===0,...(role==='admin'?{amount:amounts[i]??500}:{}),contactHistory:[]}));
 for(const [index,status] of statuses.entries())if(status)quotes[index].contactStatus=status;
 const calls={get:0,patch:0};
 await page.route('**/api/quotes**',async route=>{
  if(route.request().method()==='PATCH'){
   calls.patch++;const body=route.request().postDataJSON(),quote=quotes.find(q=>q.id===body.quoteId);
   expect(body.unit).toBe('Unidade fictícia');expect(body.expectedStatus).toBe(quote.contactStatus);quote.contactStatus=body.status;
   return route.fulfill({json:{success:true}});
  }
  calls.get++;const page=Number(new URL(route.request().url()).searchParams.get('page'));
  const board=new URL(route.request().url()).searchParams.get('view')==='kanban';
  const category=new URL(route.request().url()).searchParams.get('category');
  const selected=category?quotes.filter(q=>category==='Ouro'?q.amount>=900&&q.amount<1300:category==='Bronze'?q.amount>=300&&q.amount<600:false):quotes;
  return route.fulfill({json:{quotes:board?selected:selected.slice((page-1)*6,page*6),total:selected.length,excluded:0,summary:{openCount:7,contactedCount:2,recoveredCount:1,...(role==='admin'?{openAmount:3500,contactedAmount:1000,recoveredAmount:500}:{})}}});
 });
 await page.goto('/');await expect(page.getByRole('heading',{name:'Painel de recuperação',exact:true})).toBeVisible();
 const menu=page.getByRole('button',{name:'Abrir menu',exact:true});if(await menu.isVisible())await menu.click();
 await page.getByRole('button',{name:'Orçamentos em aberto',exact:true}).click();
 await expect(page.getByRole('button',{name:'Consultar orçamentos'})).toBeEnabled();return calls;
}
test('list and board share search, pagination and persisted contact outcomes',async({page})=>{
 const calls=await setup(page);await expect(page.locator('.patient-table tbody tr')).toHaveCount(6);
 const before=calls.get;await page.getByRole('button',{name:'Kanban',exact:true}).click();
 await expect(page.locator('.mac-card')).toHaveCount(7);expect(calls.get).toBeGreaterThan(before);
 await expect(page.getByRole('button',{name:'Kanban',exact:true})).toHaveAttribute('aria-pressed','true');
 const card=page.locator('.mac-card').filter({has:page.getByRole('heading',{name:'Paciente fictício 1',exact:true})});
 await expect(card.getByRole('button',{name:'WhatsApp'})).toBeDisabled();
 await card.getByRole('combobox').selectOption('not_recovered');
 await expect(page.locator('.mac-lane-not_recovered').getByRole('heading',{name:'Paciente fictício 1',exact:true})).toBeVisible();expect(calls.patch).toBe(1);
 await page.getByLabel('Buscar paciente ou código no período').fill('SYN-7');
 await expect(page.locator('.mac-card')).toHaveCount(1);await expect(page.getByRole('heading',{name:'Paciente fictício 7',exact:true})).toBeVisible();
 await expect(page.getByRole('navigation',{name:'Paginação de A recuperar / em atendimento'}).getByRole('button',{name:'Próxima',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Limpar busca'}).click();
 await page.getByRole('button',{name:'Lista',exact:true}).click();await expect(page.locator('.patient-table tbody tr')).toHaveCount(6);
 await page.getByRole('button',{name:'Próxima',exact:true}).click();await expect(page.locator('.patient-table tbody tr')).toHaveCount(1);
});
test('administrator can update quotes when assignment lookup fails and sees the lookup warning',async({page})=>{
 const calls=await setup(page,{assignmentReadFailure:true});
 await expect(page.getByRole('alert')).toContainText('Como administrador, você ainda pode interagir');
 const outcome=page.getByRole('combobox',{name:'Resultado do contato de Paciente fictício 1'});
 await expect(outcome).toBeEnabled();await outcome.selectOption('not_recovered');
 await expect.poll(()=>calls.patch).toBe(1);
});
test('board paginates each lane and searches beyond the current page',async({page})=>{
 const calls=await setup(page,{count:16,statuses:Array(16).fill('pending')});
 await page.getByRole('button',{name:'Kanban',exact:true}).click();
 const lane=page.locator('.mac-lane-active');
 await expect(lane.locator('.mac-card')).toHaveCount(6);
 await expect(lane.getByRole('status')).toHaveText('Página 1 de 3 · 1–6 de 16');
 await expect(lane.getByRole('button',{name:'Anterior',exact:true})).toBeDisabled();
 const before=calls.get;
 await lane.getByRole('button',{name:'Próxima',exact:true}).click();
 await expect(lane.getByRole('heading',{name:'Paciente fictício 7',exact:true})).toBeVisible();
 await lane.getByRole('button',{name:'Próxima',exact:true}).click();
 await expect(lane.locator('.mac-card')).toHaveCount(4);
 await expect(lane.getByRole('status')).toHaveText('Página 3 de 3 · 13–16 de 16');
 await expect(lane.getByRole('button',{name:'Próxima',exact:true})).toBeDisabled();
 expect(calls.get).toBe(before);
 await page.getByLabel('Buscar paciente ou código no período').fill('SYN-1');
 await expect(lane.getByRole('status')).toHaveText('Página 1 de 2 · 1–6 de 8');
 await page.getByLabel('Buscar paciente ou código no período').fill('SYN-16');
 await expect(lane.locator('.mac-card')).toHaveCount(1);
 await expect(lane.getByRole('heading',{name:'Paciente fictício 16',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Limpar busca'}).click();
 await expect(lane.getByRole('status')).toHaveText('Página 1 de 3 · 1–6 de 16');
 await lane.getByRole('button',{name:'Próxima',exact:true}).click();
 const card=lane.locator('.mac-card').first();
 await card.getByRole('combobox').selectOption('not_recovered');
 await expect(page.locator('.mac-lane-not_recovered .mac-card')).toHaveCount(1);
 await expect(lane.getByRole('status')).toHaveText('Página 1 de 3 · 1–6 de 15');
 expect(calls.patch).toBe(1);
});

test('operator board supports keyboard and receipt amounts on mobile',async({page})=>{
 await page.setViewportSize({width:390,height:844});await setup(page,{role:'operator'});
 const toggle=page.getByRole('button',{name:'Kanban',exact:true});await toggle.focus();await page.keyboard.press('Enter');
 await expect(page.locator('.mac-card')).toHaveCount(7);await expect(page.locator('.mac-board')).toContainText('Recebido: R$');
 await expect(page.getByRole('combobox',{name:'Categoria',exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await expect(page.getByText('A Lista mostra seis orçamentos por página. O Kanban mostra seis orçamentos por página em cada coluna. A busca abrange todo o período e as unidades selecionadas.')).toBeVisible();
});

test('category selector filters both views and resets list pagination',async({page})=>{
 await setup(page,{count:16,amounts:[...Array(7).fill(950),...Array(9).fill(500)],statuses:Array(16).fill('pending')});
 const category=page.getByRole('combobox',{name:'Categoria',exact:true});
 await expect(category).toHaveValue('');
 await page.getByRole('button',{name:'Próxima',exact:true}).click();
 await expect(page.locator('.table-footer')).toContainText('Página 2 de 3');
 await category.selectOption('Ouro');
 await expect(page.locator('.table-footer')).toContainText('Página 1 de 2 · 7 orçamentos');
 await expect(page.locator('.patient-table tbody tr')).toHaveCount(6);
 await page.getByRole('button',{name:'Próxima',exact:true}).click();
 await expect(page.locator('.patient-table tbody tr')).toHaveCount(1);
 await page.getByRole('button',{name:'Kanban',exact:true}).click();
 const lane=page.locator('.mac-lane-active');
 await expect(lane.getByRole('status')).toHaveText('Página 1 de 2 · 1–6 de 7');
 await lane.getByRole('button',{name:'Próxima',exact:true}).click();
 await expect(lane.locator('.mac-card')).toHaveCount(1);
 await category.selectOption('Bronze');
 await expect(lane.getByRole('status')).toHaveText('Página 1 de 2 · 1–6 de 9');
 await expect(lane.getByRole('heading',{name:'Paciente fictício 8',exact:true})).toBeVisible();
 await category.selectOption('');
 await expect(lane.getByRole('status')).toHaveText('Página 1 de 3 · 1–6 de 16');
});

test('contacted quotes remain visible when switching between list and kanban',async({page})=>{
 const calls=await setup(page,{statuses:['contacted','no_response','pending','recovered','not_recovered','contacted','contacted']});
 const result=page.getByRole('combobox',{name:'Resultado do contato de Paciente fictício 1',exact:true});
 await expect(result).toHaveValue('contacted');
 const before=calls.get;
 await page.getByRole('button',{name:'Kanban',exact:true}).click();
 await expect(page.locator('.mac-card')).toHaveCount(7);
 for(const number of [1,2,3,6,7])await expect(page.locator('.mac-lane-active').getByRole('heading',{name:`Paciente fictício ${number}`,exact:true})).toBeVisible();
 await expect(result).toHaveValue('contacted');
 expect(calls.get).toBeGreaterThan(before);
 await page.getByRole('button',{name:'Lista',exact:true}).click();
 await expect(result).toHaveValue('contacted');
 await page.getByRole('button',{name:'Próxima',exact:true}).click();
 await expect(page.getByRole('combobox',{name:'Resultado do contato de Paciente fictício 7',exact:true})).toHaveValue('contacted');
 await page.getByRole('button',{name:'Kanban',exact:true}).click();
 await expect(page.locator('.mac-lane-active').getByRole('heading',{name:'Paciente fictício 7',exact:true})).toBeVisible();
 expect(calls.patch).toBe(0);
});

test('operator records a discount and a partial receipt through the settlement dialog',async({page})=>{
 const calls=await setup(page,{role:'operator',statuses:Array(7).fill('pending')});
 let state={original:1000,negotiated:1000,received:0,balance:1000,discount:0,closedPartial:false,version:0,status:'pending',receipts:[],history:[]};const operations=[];
 await page.route('**/api/quotes/settlement**',route=>{
  if(route.request().method()==='POST'){
   const body=route.request().postDataJSON();operations.push(body);
   if(body.action==='negotiate'){expect(body.version).toBe(0);expect(body.payload.amount).toBe(800);state={...state,negotiated:800,discount:200,balance:800,version:1,status:'contacted'}}
   else{expect(body.action).toBe('receive');expect(body.version).toBe(1);expect(body.payload.amount).toBe(300);state={...state,received:300,balance:500,version:2,status:'partially_recovered',receipts:[{id:body.requestId,amount:300,received_on:body.payload.receivedOn,operator_name:'Operador fictício',voided_at:null,void_reason:null,created_at:new Date().toISOString()}]}}
  }
  return route.fulfill({json:{settlement:state}});
 });
 await page.getByRole('button',{name:'Desconto e recebimentos',exact:true}).first().click();
 const dialog=page.getByRole('dialog',{name:'Desconto e recebimentos'});await expect(dialog).toBeVisible();
 await dialog.getByRole('textbox',{name:'Valor negociado',exact:true}).fill('800');await dialog.getByRole('textbox',{name:'Motivo da alteração'}).fill('Desconto combinado');
 await dialog.getByRole('button',{name:'Salvar negociação'}).click();await expect(dialog).toContainText('R$ 200,00');
 await dialog.getByRole('textbox',{name:'Valor do recebimento'}).fill('300');await dialog.getByRole('button',{name:'Registrar recebimento'}).click();
 await expect(dialog).toContainText('R$ 500,00');await expect(dialog.getByRole('cell',{name:'R$ 300,00',exact:true})).toBeVisible();
 expect(operations).toHaveLength(2);expect(operations[0].requestId).not.toBe(operations[1].requestId);expect(calls.patch).toBe(0);
 await dialog.getByRole('button',{name:'Fechar',exact:true}).click();await expect(dialog).not.toBeVisible();
});
