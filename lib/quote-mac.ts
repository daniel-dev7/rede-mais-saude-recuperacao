export const quoteBands=[{name:"Bronze",min:300,max:600},{name:"Prata",min:600,max:900},{name:"Ouro",min:900,max:1300},{name:"Diamante",min:1300,max:Infinity}];
export function quoteBand(amount:unknown){
 if(typeof amount!=="number"||!Number.isFinite(amount))return "Sem faixa definida";
 const cents=Math.round(amount*100)/100;
 return quoteBands.find(b=>cents>=b.min&&cents<b.max)?.name||"Sem faixa definida";
}
export function quoteLane(status:string,assigned=false){return ["recovered","partial_closed"].includes(status)?"recovered":["not_recovered","no_response"].includes(status)?"not_recovered":status==="contacted"||status==="partially_recovered"||assigned?"in_progress":"active"}

export function quoteDisplayStatus(status:string){return status==="no_response"?"not_recovered":status==="partial_closed"?"recovered":status==="partially_recovered"?"contacted":status}
