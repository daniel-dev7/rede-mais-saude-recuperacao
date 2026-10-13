const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
module.exports=function loadTS(file,mocks={},cache=new Map()){
 const filename=path.resolve(file);
 if(cache.has(filename))return cache.get(filename).exports;
 const mod={exports:{}};cache.set(filename,mod);
 const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const localRequire=name=>{
  if(Object.hasOwn(mocks,name))return mocks[name];
  if(name==='server-only')return {};
  if(name.startsWith('.'))return loadTS(path.resolve(path.dirname(filename),name)+'.ts',mocks,cache);
  return require(name);
 };
 new Function('require','module','exports',source)(localRequire,mod,mod.exports);
 return mod.exports;
};
