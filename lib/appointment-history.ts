export type AppointmentContact={id:string;appointment_id:string;outcome:string;marker:string|null;created_at:string;operator_name:string|null};
export function recordedContact(event:AppointmentContact){
 return !["whatsapp_opened","whatsapp_open_requested","attendance_confirmed"].includes(event.outcome)&&event.marker!=="platform_status:pending";
}
export function recoveryAuthor(events:AppointmentContact[]){
 const latest=(items:AppointmentContact[])=>[...items].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id))[0]??null;
 return latest(events.filter(e=>e.outcome==="rescheduled"))??latest(events.filter(e=>e.marker==="platform_status:attended"));
}
export function contactLabel(event:AppointmentContact){
 const status=event.marker?.replace("platform_status:","");
 if(status==="attended")return "Comparecimento registrado";
 if(status==="pending")return "Retorno a Pendente";
 if(event.marker==="system_attendance")return "Comparecimento confirmado pelo DrClick";
 const labels:Record<string,string>={whatsapp_opened:"Abertura do WhatsApp",whatsapp_open_requested:"Abertura do WhatsApp solicitada",contacted:"Contato confirmado",no_response:"Sem Resposta",rescheduled:"Reagendamento registrado",opted_out:"Recusa de contato"};
 return labels[event.outcome]||"Registro de contato";
}
export function belongsToContacts(status:string,events:AppointmentContact[]){return status==="attended"||events.some(event=>recordedContact(event)||event.marker==="system_attendance")}
