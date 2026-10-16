"use client";
export default function ActivityTimeline({items}:{items:{id:string;label:string;createdAt:string;operatorName:string|null}[]}){
 return <details><summary>Histórico de contatos ({items.length})</summary>
  {items.length?<ol>{items.map(item=><li key={item.id}><strong>{item.label}</strong><div>Realizado por: <strong>{item.operatorName?.trim()||"Responsável não identificado"}</strong> · <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString("pt-BR",{timeZone:"America/Belem",dateStyle:"short",timeStyle:"short"})}</time></div></li>)}</ol>:<p className="panel-description">Nenhum contato registrado.</p>}
 </details>;
}
