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

export async function collectQuotePages(load:(page:number)=>Promise<{quotes:Quote[];total:number;page:number;excluded:number;sourceCount?:number}>,_concurrency=1){
 // O DrClick pode alterar o total enquanto a consulta está em andamento
 // (por exemplo, quando um orçamento deixa de estar aberto). Por isso,
 // o total informado não é usado como trava entre páginas.
 for(let attempt=1;attempt<=3;attempt++){
  const collected=new Map<string,Quote>();let excluded=0,page=1,hasDuplicates=false;
  while(page<=1667){
   const result=await load(page);
   if(result.page!==page)throw Error("A paginação do DrClick retornou uma página diferente da solicitada.");
   excluded+=result.excluded;
   for(const quote of result.quotes){
    if(collected.has(quote.id)){hasDuplicates=true;continue}
    collected.set(quote.id,quote);
   }
   // O endpoint usa seis registros por página. Página parcial ou vazia encerra a leitura.
   if((result.sourceCount??result.quotes.length)<6)break;
   page++;
  }
  if(page>1667)throw Error("Consulte um período menor para calcular todos os orçamentos.");
  if(!hasDuplicates)return {quotes:[...collected.values()],excluded};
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
