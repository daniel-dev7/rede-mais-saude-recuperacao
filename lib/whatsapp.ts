/** Padroniza o número para o link wa.me; não envia mensagens. */
export function whatsappPhone(value:unknown):string|null{
 if(typeof value!=="string")return null;
 const digits=value.replace(/\D/g,"");
 if([10,11].includes(digits.length)&&!/^0+$/.test(digits))return "55"+digits;
 if([12,13].includes(digits.length)&&digits.startsWith("55")&&!/^0+$/.test(digits.slice(2)))return digits;
 return null;
}
export function whatsappUrl(phone:unknown,message:string){
 const normalized=whatsappPhone(phone);
 return normalized?"https://wa.me/"+normalized+"?text="+encodeURIComponent(message):null;
}
