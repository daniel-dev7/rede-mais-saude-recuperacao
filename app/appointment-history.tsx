"use client";
import {contactLabel,recoveryAuthor,type AppointmentContact} from "../lib/appointment-history";
import ActivityTimeline from "./activity-timeline";
export default function AppointmentHistory({events}:{events:AppointmentContact[]}){
 const author=recoveryAuthor(events);
 return <div className="appointment-history">
  <p className="panel-description">{author?<>{author.outcome==="rescheduled"?"Recuperação registrada por ":"Comparecimento registrado por "}<strong>{author.operator_name?.trim()||"Responsável não identificado"}</strong></>:"Sem autoria de recuperação registrada na plataforma"}</p>
  <ActivityTimeline items={events.map(event=>({id:event.id,label:contactLabel(event),createdAt:event.created_at,operatorName:event.marker==="system_attendance"?"Integração DrClick":event.operator_name}))}/>
 </div>;
}
