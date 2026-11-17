"use client";
import ActivityTimeline from "./activity-timeline";
import {quoteContactStatuses,type QuoteContact} from "../lib/quotes";
export default function QuoteHistory({events}:{events:QuoteContact[]}){
 const recovered=events.find(event=>event.action==="status_updated"&&event.status==="recovered");
 return <div className="appointment-history">
  {recovered&&<p className="panel-description">Recuperação registrada por <strong>{recovered.operator_name?.trim()||"Responsável não identificado"}</strong></p>}
  <ActivityTimeline items={events.map(event=>({id:event.id,label:event.action==="reset_contact"?`Atendimento reiniciado pelo administrador · Motivo: ${event.reason||"Não informado"}`:event.action==="whatsapp_open_requested"?"Abertura do WhatsApp solicitada":quoteContactStatuses[event.status]||"Resultado do contato registrado",createdAt:event.created_at,operatorName:event.operator_name}))}/>
 </div>;
}
