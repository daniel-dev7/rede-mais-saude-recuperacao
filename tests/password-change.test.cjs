const {test}=require('node:test');
const assert=require('node:assert/strict');
const {finishPasswordChange}=require('./helpers/load-ts.cjs')('lib/password-change.ts');
function fixture(pending=false){
 const calls={updates:0,logout:0};
 const client={auth:{getSession:async()=>({data:{session:{access_token:'synthetic-token'}},error:null}),getUser:async()=>({data:{user:{app_metadata:{must_change_password:pending}}},error:null}),updateUser:async()=>{calls.updates++;return {error:null}},signOut:async()=>{calls.logout++;return {error:null}}}};
 return {client,calls};
}
test('password is saved before logout and completion only follows successful logout',async()=>{
 const {client,calls}=fixture();let saved=false;
 client.auth.signOut=async()=>{assert.equal(saved,true);return {error:null}};
 await finishPasswordChange(client,'synthetic-password',false,()=>saved=true);
 assert.equal(calls.updates,1);assert.equal(saved,true);
});
test('failed logout reports that password is already saved and retry does not update again',async()=>{
 const {client,calls}=fixture();let saved=false;
 client.auth.signOut=async()=>({error:{message:'Synthetic failure'}});
 await assert.rejects(finishPasswordChange(client,'synthetic-password',false,()=>saved=true),/encerrar a sessão/);
 assert.equal(saved,true);
 client.auth.signOut=async()=>{calls.logout++;return {error:null}};
 await finishPasswordChange(client,'',saved,()=>assert.fail('must not save again'));
 assert.equal(calls.updates,1);assert.equal(calls.logout,1);
});
test('first access uses current server metadata and authenticated password API',async t=>{
 const {client,calls}=fixture(true);const original=global.fetch;t.after(()=>global.fetch=original);
 let requested=false;
 global.fetch=async(url,options)=>{assert.equal(url,'/api/auth/first-password');assert.equal(options.headers.Authorization,'Bearer synthetic-token');requested=true;return Response.json({ok:true})};
 await finishPasswordChange(client,'synthetic-password',false,()=>{});
 assert.equal(requested,true);assert.equal(calls.updates,0);assert.equal(calls.logout,1);
});
test('password API failure preserves the session and does not mark password saved',async t=>{
 const {client,calls}=fixture(true);const original=global.fetch;t.after(()=>global.fetch=original);
 global.fetch=async()=>Response.json({error:'Synthetic rejected password'},{status:400});
 await assert.rejects(finishPasswordChange(client,'synthetic-password',false,()=>assert.fail('must not mark saved')),/Synthetic rejected/);
 assert.equal(calls.logout,0);
});
test('expired session cannot save or logout',async()=>{
 const {client,calls}=fixture();client.auth.getSession=async()=>({data:{session:null},error:null});
 await assert.rejects(finishPasswordChange(client,'synthetic-password',false,()=>assert.fail('must not mark saved')),/Sessão expirada/);
 assert.equal(calls.updates,0);assert.equal(calls.logout,0);
});
