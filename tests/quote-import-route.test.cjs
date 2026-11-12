const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=require('./helpers/load-ts.cjs');
const {IMPORT_OWNER_ID}=load('lib/import-access.ts');
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const quote={id:'00000000-0000-4000-8000-000000000002',code:'SYNTHETIC',patientId:null,patientName:'Paciente fictício',phone:null,createdAt:today+'T12:00:00Z',itemCount:1,amount:300};
function fixture({owner=true,role='admin',failUnit=false,failSave=false,sourceError='sensitive upstream details',sourceLoader}={}){
 Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service'});
 const calls={load:0,save:0,rows:[],secrets:[],audits:[]};
 const client={auth:{getUser:async()=>({data:{user:{id:owner?IMPORT_OWNER_ID:'synthetic-other',app_metadata:{}}},error:null})},from:table=>{
  const q={select:()=>q,eq:()=>q,order:()=>q,maybeSingle:async()=>({data:table==='operator_profiles'?{active:true,role}:null,error:null}),then:resolve=>resolve({data:table==='clinic_units'?[{id:'unit-a',name:'A'},{id:'unit-b',name:'B'}]:[{unit_id:'unit-a'}],error:null})};return q;
 }};
 const route=load('app/api/quotes/route.ts',{
  'next/server':{NextResponse:{json:(body,options)=>Response.json(body,options)}},
  '@supabase/supabase-js':{createClient:(url,key)=>{calls.secrets.push(key);return key==='synthetic-service'?{from:table=>({insert:async row=>{assert.equal(table,'audit_events');calls.audits.push(row);return {error:null}}}),rpc:async(name,args)=>{assert.equal(name,'save_imported_quotes');calls.save++;calls.rows=args.p_rows;assert.equal(args.p_operator_id,IMPORT_OWNER_ID);return {data:args.p_rows.length,error:failSave?{message:'sensitive database details'}:null}}}:client}},
  '../../../lib/drclick':{DRCLICK_CLINICS:{A:'clinic-a',B:'clinic-b'}},
  '../../../lib/quote-import':{...load('lib/quote-import.ts'),loadQuoteImport:async(...args)=>{const [clinic]=args;calls.load++;if(sourceLoader)return sourceLoader(...args);if(failUnit&&clinic==='clinic-b')throw Error(sourceError);return {quotes:[quote],excluded:0}}}
 });
 const request=(body={unit:'Todas',start:today,end:today})=>new Request('https://local.invalid/api/quotes',{method:'POST',headers:{authorization:'Bearer synthetic','Content-Type':'application/json'},body:JSON.stringify(body)});
 return {route,calls,request};
}
test('imports all authorized units in one save and repeated calls keep the same composite identities',async()=>{
 const {route,calls,request}=fixture();
 assert.equal((await route.POST(request())).status,200);
 assert.equal(calls.save,1);assert.equal(calls.load,2);assert.deepEqual(calls.rows.map(r=>r.unit_id),['unit-a','unit-b']);
 const first=JSON.stringify(calls.rows);await route.POST(request());assert.equal(JSON.stringify(calls.rows),first);
 assert.equal(calls.rows.every(r=>!('status' in r)&&!('contactHistory' in r)),true);
});
test('all units imports the populated clinic even when another clinic returns an empty first page without page metadata',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 Object.assign(process.env,{DRCLICK_API_BASE_URL:'https://drclick.invalid',DRCLICK_API_TOKEN:'synthetic'});
 global.fetch=async url=>{
  const clinic=url.searchParams.get('idclinica');
  return Response.json({success:true,data:clinic==='clinic-a'?{total:1,page:1,customer_quotes:[{idorcamento:quote.id,idclinica:clinic,status:'aberto',datacriacao:quote.createdAt,valorliquido:300}]}:{total:0,customer_quotes:[]}});
 };
 const {route,calls,request}=fixture({sourceLoader:load('lib/quote-import.ts').loadQuoteImport});
 const response=await route.POST(request());assert.equal(response.status,200);assert.equal(calls.load,2);assert.equal(calls.save,1);
 assert.equal(calls.rows.length,1);assert.equal(calls.rows[0].unit_id,'unit-a');assert.equal(calls.audits.length,0);
});
test('a failure in one unit prevents all writes and hides upstream details',async()=>{
 const {route,calls,request}=fixture({failUnit:true});const response=await route.POST(request());
 assert.equal(response.status,502);assert.equal(calls.save,0);assert.equal((await response.text()).includes('sensitive'),false);
 assert.equal(calls.audits.length,1);assert.equal(calls.audits[0].action,'quote_import_failed:code=IMPORT_UNEXPECTED:unit=unit-b');
});
test('pagination failure identifies the unit and reason without returning or auditing source content',async()=>{
 const {route,calls,request}=fixture({failUnit:true,sourceError:'Total de orçamentos ausente ou inválido na resposta do DrClick.'});
 const response=await route.POST(request()),body=await response.json();
 assert.equal(response.status,502);assert.equal(body.code,'SOURCE_TOTAL');assert.equal(body.unit,'B');assert.match(body.error,/total válido/);
 assert.equal(calls.save,0);assert.equal(calls.audits[0].action,'quote_import_failed:code=SOURCE_TOTAL:unit=unit-b');
});
test('only owner administrators can import and missing service credentials never write',async()=>{
 for(const options of [{owner:false},{role:'operator'}]){
  const {route,calls,request}=fixture(options);assert.equal((await route.POST(request())).status,403);assert.equal(calls.load,0);assert.equal(calls.save,0);
 }
 const {route,calls,request}=fixture();delete process.env.SUPABASE_SERVICE_ROLE_KEY;
 assert.equal((await route.POST(request())).status,503);assert.equal(calls.load,0);
});
test('invalid period is rejected before external access and save failure is sanitized',async()=>{
 let f=fixture();assert.equal((await f.route.POST(f.request({unit:'Todas',start:'2026-02-30',end:'2026-03-01'}))).status,400);assert.equal(f.calls.load,0);
 f=fixture({failSave:true});const response=await f.route.POST(f.request());assert.equal(response.status,502);assert.equal((await response.text()).includes('sensitive'),false);
});
