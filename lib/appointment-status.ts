export const appointmentStatuses:Record<string,string>={pending:"Pendente",rescheduled:"Reagendado",attended:"Compareceu",no_response:"Sem Resposta"};

// Old contact outcomes do not prove a rescheduling or attendance.
export function displayAppointmentStatus(status:string){
 return status==="contacted"||status==="opted_out"?"pending":status;
}
