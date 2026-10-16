export const appointmentStatuses:Record<string,string>={pending:"Pendente",rescheduled:"Reagendado",attended:"Compareceu",no_response:"Sem Resposta"};

// Os resultados antigos de contato não comprovam reagendamento ou comparecimento.
export function displayAppointmentStatus(status:string){
 return status==="contacted"||status==="opted_out"?"pending":status;
}
