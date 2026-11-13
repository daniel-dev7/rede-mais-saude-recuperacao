"use client";
import {useId,useMemo,useState} from "react";
import {chartDays,dailyChange,dayLabel,moneyValue} from "../lib/recovery-analytics";
export default function FinancialDailyChart({amounts,start,end,loading,error,onRetry}:{amounts:Map<string,number>;start:string;end:string;loading:boolean;error:string;onRetry:()=>void}){
 const [selected,setSelected]=useState<number|null>(null),[page,setPage]=useState(1);
 const id=useId(),days=useMemo(()=>chartDays(start,end),[start,end]);
 const points=(days??[]).map(day=>({day,amount:(amounts.get(day)??0)/100}));
 const index=Math.min(selected??Math.max(0,points.length-1),Math.max(0,points.length-1)),point=points[index];
 const maximum=Math.max(1,...points.map(item=>item.amount));
 const x=(i:number)=>85+(points.length<=1?314.5:i/(points.length-1)*629),y=(value:number)=>220-value/maximum*180;
 const path=points.map((item,i)=>`${i?"L":"M"}${x(i)},${y(item.amount)}`).join(" ");
 const change=index>0&&point?dailyChange(point.amount,points[index-1].amount):null;
 const pages=Math.max(1,Math.ceil(points.length/15)),currentPage=Math.min(page,pages),pagePoints=points.slice((currentPage-1)*15,currentPage*15);
 return <section className="surface insight-panel daily-chart" aria-label="Valor recuperado por dia" aria-busy={loading}>
  <div className="daily-chart-heading"><h2>Valor recuperado por dia</h2>
  </div>
  <p className="panel-description">{days?`${dayLabel(start)} a ${dayLabel(end)} · `:""}Valores agrupados pela data do pagamento.</p>
  <div className="daily-chart-content">
   {!days?<p className="quotes-state">Selecione um período completo de até 366 dias para visualizar a evolução diária.</p>:loading?<p className="quotes-state" role="status">Carregando os indicadores diários...</p>:error?<div className="notice" role="alert">{error}<button type="button" className="icon-button" onClick={onRetry}>Tentar novamente</button></div>:<>
    <div className="daily-reading" aria-live="polite"><div><span>{point?dayLabel(point.day):""} · Recebido</span><strong>{point?moneyValue(point.amount):"—"}</strong></div><div className="daily-change" data-direction={change?.direction??0}><span>{change?(change.direction>0?"↑ Crescimento":change.direction<0?"↓ Redução":"→ Estável"):"Primeiro dia do período"}</span><strong>{change?change.label:"Sem comparação anterior"}</strong></div></div>
    {points.every(item=>item.amount===0)&&<p className="panel-description">Nenhum recebimento registrado no período.</p>}
    <svg className="daily-line-chart" viewBox="0 0 740 258" role="img" aria-labelledby={id+"-title "+id+"-desc"}>
     <title id={id+"-title"}>Valor recuperado por dia</title><desc id={id+"-desc"}>Use o seletor de dia ou a tabela de valores para consultar cada ponto e sua variação.</desc>
     {[0,.5,1].map(fraction=><g key={fraction}><line x1="85" x2="714" y1={y(maximum*fraction)} y2={y(maximum*fraction)} className="chart-gridline"/><text x="77" y={y(maximum*fraction)+4} textAnchor="end">{(maximum*fraction).toLocaleString("pt-BR",{notation:"compact",maximumFractionDigits:1})}</text></g>)}
     <path d={path} className="chart-line"/>
     {points.length<=31&&points.map((item,i)=><circle key={item.day} cx={x(i)} cy={y(item.amount)} r="3" className="chart-dot"/>)}
     {point&&<><line x1={x(index)} x2={x(index)} y1="30" y2="220" className="chart-cursor"/><circle cx={x(index)} cy={y(point.amount)} r="6" className="chart-selected-dot"/></>}
     <text x="85" y="248">{start.slice(8,10)+"/"+start.slice(5,7)}</text><text x="714" y="248" textAnchor="end">{end.slice(8,10)+"/"+end.slice(5,7)}</text>
    </svg>
    <label className="daily-day-selector">Consultar dia: {point&&dayLabel(point.day)}<input type="range" aria-label="Dia do gráfico" aria-valuetext={point?`${dayLabel(point.day)}: ${moneyValue(point.amount)}`:undefined} min="0" max={Math.max(0,points.length-1)} value={index} disabled={points.length<=1} onChange={event=>setSelected(Number(event.target.value))}/></label>
    <details className="daily-data"><summary>Ver valores diários e variações</summary><div className="table-scroll" tabIndex={0} role="region" aria-label="Tabela de evolução diária"><table><caption>Recebido · {dayLabel(start)} a {dayLabel(end)}</caption><thead><tr><th scope="col">Dia</th><th scope="col">Valor recebido</th><th scope="col">Variação sobre o dia anterior</th></tr></thead><tbody>{pagePoints.map((item,offset)=>{
     const previous=points[(currentPage-1)*15+offset-1],delta=previous?dailyChange(item.amount,previous.amount):null;
     return <tr key={item.day}><th scope="row">{dayLabel(item.day)}</th><td>{moneyValue(item.amount)}</td><td>{delta?(delta.direction>0?"Crescimento: ":delta.direction<0?"Redução: ":"")+delta.label:"—"}</td></tr>;
    })}</tbody></table></div><div className="table-footer"><span>{points.length} dias · Página {currentPage} de {pages}</span><span><button className="icon-button" type="button" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Anterior</button><button className="icon-button" type="button" disabled={currentPage>=pages} onClick={()=>setPage(currentPage+1)}>Próxima</button></span></div></details>
   </>}
  </div>
 </section>;
}
