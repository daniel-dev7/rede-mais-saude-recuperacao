import type {Quote} from "./quotes.ts";

// Soma em centavos para evitar erros de arredondamento nos indicadores financeiros.
export function quoteSummary(quotes:Quote[],financial:boolean){
 const contacted=quotes.filter(q=>["contacted","no_response","recovered","not_recovered","partially_recovered","partial_closed"].includes(q.contactStatus));
 const recovered=quotes.filter(q=>q.contactStatus==="recovered"&&Number(q.receivedAmount)>0);
 const partial=quotes.filter(q=>["partially_recovered","partial_closed"].includes(q.contactStatus)&&Number(q.receivedAmount)>0);
 const sum=(rows:Quote[])=>rows.reduce((total,q)=>total+Math.round((q.amount??0)*100),0)/100;
 return {openCount:quotes.length,contactedCount:contacted.length,recoveredCount:recovered.length,partialCount:partial.length,...(financial?{openAmount:quotes.reduce((s,q)=>s+Math.round((q.negotiatedAmount??q.amount??0)*100),0)/100,contactedAmount:sum(contacted),recoveredAmount:quotes.reduce((s,q)=>s+Math.round((q.receivedAmount??0)*100),0)/100,remainingAmount:quotes.reduce((s,q)=>s+Math.round((q.remainingAmount??Math.max(0,(q.negotiatedAmount??q.amount??0)-(q.receivedAmount??0)))*100),0)/100,discountAmount:quotes.reduce((s,q)=>s+Math.round((q.discountAmount??0)*100),0)/100,closedAmount:quotes.reduce((s,q)=>s+Math.round((q.closedAmount??0)*100),0)/100}:{})};
}

export async function mapConcurrent<T,R>(items:T[],concurrency:number,load:(item:T)=>Promise<R>):Promise<R[]>{
 if(!Number.isSafeInteger(concurrency)||concurrency<1)throw Error("Limite de consultas inválido.");
 const results:R[]=new Array(items.length);let next=0,failed=false;
 await Promise.all(Array.from({length:Math.min(concurrency,items.length)},async()=>{
  while(!failed&&next<items.length){const index=next++;try{results[index]=await load(items[index])}catch(error){failed=true;throw error}}
 }));
 return results;
}

export async function collectQuotePages(load:(page:number)=>Promise<{quotes:Quote[];total:number;page:number;excluded:number;sourceCount?:number}>,concurrency=3){
 if(!Number.isSafeInteger(concurrency)||concurrency<1)throw Error("Limite de consultas inválido.");
 // O DrClick pode alterar o total enquanto a consulta está em andamento
 // (por exemplo, quando um orçamento deixa de estar aberto). Por isso,
 // o total informado não é usado como trava entre páginas.
 for(let attempt=1;attempt<=3;attempt++){
  const first=await load(1);
  if(first.page!==1)throw Error("A paginação do DrClick retornou uma página diferente da solicitada.");
  if(first.total>10000)throw Error("Consulte um período menor para calcular todos os orçamentos.");
  // Uma primeira página curta só encerra a leitura quando o total também cabe nela.
  // Do contrário, aceitar o resultado omitiria orçamentos sem aviso.
  if(first.sourceCount!==undefined&&first.sourceCount<6&&first.total>first.sourceCount)
   throw Error("Não foi possível carregar todos os orçamentos do DrClick.");
  const results=[first];let page=2,finished=(first.sourceCount??first.quotes.length)<6,unstable=false;
  while(!finished&&page<=1667){
   const pages=Array.from({length:Math.min(concurrency,1667-page+1)},(_,index)=>page+index);
   const batch=await mapConcurrent(pages,concurrency,async currentPage=>{
    const result=await load(currentPage);
    if(result.page!==currentPage)throw Error("A paginação do DrClick retornou uma página diferente da solicitada.");
    if(result.total>10000)throw Error("Consulte um período menor para calcular todos os orçamentos.");
    return result;
   });
   let partial=false;
   for(const result of batch){
    const sourceCount=result.sourceCount??result.quotes.length;
    if(partial&&sourceCount>0)unstable=true;
    if(sourceCount<6)partial=true;
    results.push(result);
   }
   finished=partial;
   page+=pages.length;
  }
  if(!finished&&page>1667)throw Error("Consulte um período menor para calcular todos os orçamentos.");
  const collected=new Map<string,Quote>();let hasDuplicates=unstable;
  for(const result of results){
   for(const quote of result.quotes){
    if(collected.has(quote.id)){hasDuplicates=true;continue}
    collected.set(quote.id,quote);
   }
  }
  if(!hasDuplicates)return {quotes:[...collected.values()],excluded:results.reduce((sum,result)=>sum+result.excluded,0)};
  // Duplicatas indicam que a lista mudou de posição durante a paginação.
  // Reinicia a leitura para tentar obter uma sequência estável.
 }
 throw Error("Os orçamentos continuam mudando durante a consulta. Tente novamente em alguns minutos ou importe outra unidade.");
}

// Agregado financeiro sem nomes, telefones ou identificação de pacientes.
export function quoteDailySummary(quotes:Quote[]){
 const groups=new Map<string,Quote[]>();
 const formatter=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Belem",year:"numeric",month:"2-digit",day:"2-digit"});
 for(const quote of quotes){const day=formatter.format(new Date(quote.createdAt));const group=groups.get(day)||[];group.push(quote);groups.set(day,group)}
 return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([day,rows])=>({day,...quoteSummary(rows,true)}));
}
