import type {Quote} from "./quotes.ts";

// Soma em centavos para evitar erros de arredondamento nos indicadores financeiros.
export function quoteSummary(quotes:Quote[],financial:boolean){
 const contacted=quotes.filter(q=>["contacted","no_response","recovered","not_recovered"].includes(q.contactStatus));
 const sum=(rows:Quote[])=>rows.reduce((total,q)=>total+Math.round((q.amount??0)*100),0)/100;
 return {openCount:quotes.length,contactedCount:contacted.length,...(financial?{openAmount:sum(quotes),contactedAmount:sum(contacted)}:{})};
}

export async function mapConcurrent<T,R>(items:T[],concurrency:number,load:(item:T)=>Promise<R>):Promise<R[]>{
 if(!Number.isSafeInteger(concurrency)||concurrency<1)throw Error("Limite de consultas inválido.");
 const results:R[]=new Array(items.length);let next=0,failed=false;
 await Promise.all(Array.from({length:Math.min(concurrency,items.length)},async()=>{
  while(!failed&&next<items.length){const index=next++;try{results[index]=await load(items[index])}catch(error){failed=true;throw error}}
 }));
 return results;
}

export async function collectQuotePages(load:(page:number)=>Promise<{quotes:Quote[];total:number;page:number;excluded:number;sourceCount?:number}>,concurrency=6){
 const first=await load(1),pages=Math.max(1,Math.ceil(first.total/6));
 if(first.total>10000)throw Error("Consulte um período menor para calcular todos os orçamentos.");
 // Assim que uma consulta termina, inicia a próxima sem esperar as outras páginas.
 const remaining=await mapConcurrent(Array.from({length:pages-1},(_,i)=>i+2),concurrency,async page=>{
  const result=await load(page);
  if(result.total!==first.total)throw Error("Os orçamentos mudaram durante a consulta. Atualize a lista.");
  return result;
 });
 const results=[first,...remaining];
 if(results.every(r=>r.sourceCount!==undefined)&&results.reduce((sum,r)=>sum+r.sourceCount!,0)!==first.total)throw Error("A consulta não retornou todos os orçamentos. Tente novamente.");
 const quotes=results.flatMap(r=>r.quotes);
 if(new Set(quotes.map(q=>q.id)).size!==quotes.length)throw Error("A paginação repetiu orçamentos. Atualize a lista.");
 return {quotes,excluded:results.reduce((sum,r)=>sum+r.excluded,0)};
}

// Agregado financeiro sem nomes, telefones ou identificação de pacientes.
export function quoteDailySummary(quotes:Quote[]){
 const groups=new Map<string,Quote[]>();
 const formatter=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"});
 for(const quote of quotes){const day=formatter.format(new Date(quote.createdAt));const group=groups.get(day)||[];group.push(quote);groups.set(day,group)}
 return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([day,rows])=>({day,...quoteSummary(rows,true)}));
}
