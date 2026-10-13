export {attendanceMatches,type MissedAppointment as MissedCandidate} from "./recovery";

/** Pagina pelo identificador para manter a ordem mesmo quando a conciliação altera os status. */
export async function readAllById<T extends {id:string}>(read:(after:string|undefined,limit:number)=>Promise<T[]>,pageSize=500){
 const rows:T[]=[];let after:string|undefined;
 for(;;){
  const page=await read(after,pageSize);
  if(!page.length)break;
  const next=page[page.length-1].id;
  if(after!==undefined&&next<=after)throw new Error("Paginação sem progresso");
  rows.push(...page);after=next;
  // O servidor pode devolver menos itens que o solicitado. Continua até receber uma página vazia.
 }
 return rows;
}

export async function mapConcurrent<T,R>(items:readonly T[],limit:number,run:(item:T)=>Promise<R>):Promise<R[]>{
 const output:R[]=new Array(items.length);let cursor=0;
 await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(cursor<items.length){const index=cursor++;output[index]=await run(items[index])}}));
 return output;
}
