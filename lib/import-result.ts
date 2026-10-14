export type ImportUnitResult={unit:string;inserted?:number;patientIdsUpdated?:number;error?:string;databaseCode?:string|null};
export function importResultMessage(results:ImportUnitResult[],requestError?:string){
 const inserted=results.reduce((sum,r)=>sum+(r.inserted||0),0);
 const updated=results.reduce((sum,r)=>sum+(r.patientIdsUpdated||0),0);
 const failures=results.filter(r=>r.error).map(r=>`${r.unit}: ${r.error}${r.databaseCode?" (código "+r.databaseCode+")":""}`);
 if(requestError&&!failures.length)failures.push(requestError);
 return `Importação processada: ${inserted} novos registros e ${updated} IDs de pacientes recuperados. ${failures.length?"Falhas: "+failures.join("; "):"Todas as unidades concluídas."} Atualize a pesquisa para visualizar.`;
}
