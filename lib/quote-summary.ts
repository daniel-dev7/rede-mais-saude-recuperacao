import type {Quote} from "./quotes.ts";

// Soma em centavos para evitar erros de arredondamento nos indicadores financeiros.
export function quoteSummary(quotes:Quote[],financial:boolean){
 const contacted=quotes.filter(q=>["contacted","no_response","recovered","not_recovered"].includes(q.contactStatus));
 const sum=(rows:Quote[])=>rows.reduce((total,q)=>total+Math.round((q.amount??0)*100),0)/100;
 return {openCount:quotes.length,contactedCount:contacted.length,...(financial?{openAmount:sum(quotes),contactedAmount:sum(contacted)}:{})};
}

export async function collectQuotePages(load:(page:number)=>Promise<{quotes:Quote[];total:number;page:number;excluded:number}>){
 const first=await load(1),pages=Math.max(1,Math.ceil(first.total/6));
 if(first.total>10000)throw Error("Consulte um período menor para calcular todos os orçamentos.");
 const results=[first];
 for(let page=2;page<=pages;page+=6){
  const batch=await Promise.all(Array.from({length:Math.min(6,pages-page+1)},(_,i)=>load(page+i)));
  if(batch.some(r=>r.total!==first.total))throw Error("Os orçamentos mudaram durante a consulta. Atualize a lista.");
  results.push(...batch);
 }
 const quotes=results.flatMap(r=>r.quotes);
 if(new Set(quotes.map(q=>q.id)).size!==quotes.length)throw Error("A paginação repetiu orçamentos. Atualize a lista.");
 return {quotes,excluded:results.reduce((sum,r)=>sum+r.excluded,0)};
}
