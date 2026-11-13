"use client";

import {useMemo,useState} from "react";
import {moneyValue} from "../lib/recovery-analytics";
import type {OperatorReceiptSeries} from "../lib/quote-dashboard";
import {DailyVolumeChart} from "./analytics/charts";

const title="Evolução diária da recuperação por operador";
const description="Valores pela data do recebimento e pelo operador que registrou cada pagamento. Inclui parcelas e exclui estornos.";
const colors=["#147c71","#3476bb","#ad731c","#8a5caf","#b24c67","#536f32"];

export default function OperatorReceiptChart({days,receipts,onRetry}:{days:string[];receipts?:OperatorReceiptSeries;onRetry:()=>void}){
 const [operator,setOperator]=useState("");
 const operators=useMemo(()=>{
  const groups=new Map<string,{id:string;name:string;amounts:Map<string,number>}>();
  if(receipts?.status==="ready"){
   for(const row of receipts.rows){
    const group=groups.get(row.operatorId)??{id:row.operatorId,name:row.name,amounts:new Map()};
    group.amounts.set(row.day,row.amount);
    groups.set(row.operatorId,group);
   }
  }
  return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,"pt-BR")||a.id.localeCompare(b.id));
 },[receipts]);
 if(receipts?.status!=="ready"||operators.length===0){
  return <section className="surface a-card" aria-label={title}>
   <div className="a-card-heading"><div><h3>{title}</h3><p>{description}</p></div></div>
   {receipts?.status==="ready"?<p className="a-chart-empty">Nenhum recebimento registrado no período selecionado.</p>:
    <div className="notice" role="alert">Não foi possível consultar os recebimentos por operador. <button className="a-text-button" type="button" onClick={onRetry}>Tentar novamente</button></div>}
  </section>;
 }
 const series=operators.map((item,index)=>({
  id:item.id,
  label:operators.some(other=>other.id!==item.id&&other.name===item.name)?item.name+" ("+(index+1)+")":item.name,
  color:colors[index%colors.length],
  values:days.map(day=>item.amounts.get(day)??0),
 }));
 return <DailyVolumeChart title={title} description={description} days={days} format={moneyValue}
  series={series.filter(item=>!operator||item.id===operator)}
  control={<label className="a-select-label">Operador<select value={operator} onChange={event=>setOperator(event.target.value)}>
   <option value="">Todos os operadores</option>
   {series.map(item=><option value={item.id} key={item.id}>{item.label}</option>)}
  </select></label>}/>;
}
