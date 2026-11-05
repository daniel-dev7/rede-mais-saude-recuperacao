import {QuoteResponseError} from "./quotes";
const issues:Record<string,{code:string;message:string}>={
 "Resposta de orçamentos inválida.":{code:"SOURCE_ENVELOPE",message:"O DrClick retornou um formato de resposta não reconhecido."},
 "Lista de orçamentos ausente na resposta do DrClick.":{code:"SOURCE_LIST",message:"O DrClick não retornou a lista de orçamentos no formato esperado."},
 "Total de orçamentos ausente ou inválido na resposta do DrClick.":{code:"SOURCE_TOTAL",message:"O DrClick não informou um total válido de orçamentos."},
 "Página de orçamentos ausente ou diferente da solicitada ao DrClick.":{code:"SOURCE_PAGE",message:"A paginação retornada pelo DrClick não corresponde à página solicitada."},
 "A consulta não retornou todos os orçamentos. Tente novamente.":{code:"SOURCE_INCOMPLETE",message:"O DrClick retornou menos ou mais registros que o total informado. Nenhum orçamento desta tentativa foi salvo."},
 "Os orçamentos mudaram durante a consulta. Atualize a lista.":{code:"SOURCE_CHANGED",message:"O total no DrClick mudou durante a consulta. Tente importar uma unidade por vez."},
 "A paginação repetiu orçamentos. Atualize a lista.":{code:"SOURCE_DUPLICATE",message:"O DrClick repetiu orçamentos entre páginas. Nenhum orçamento desta tentativa foi salvo."},
 "Consulte um período menor para calcular todos os orçamentos.":{code:"SOURCE_LIMIT",message:"O período excede o limite de registros. Selecione menos dias ou uma unidade."},
 "Configuração DrClick inválida.":{code:"SOURCE_CONFIG",message:"Configuração DrClick inválida."},
 "Credencial DrClick não configurada.":{code:"SOURCE_CREDENTIAL",message:"Credencial DrClick não configurada."},
 "Tempo limite ou falha de conexão com o DrClick.":{code:"SOURCE_TIMEOUT",message:"O DrClick não respondeu após as tentativas. Tente novamente mais tarde; se persistir, contate o suporte da integração."},
 "DrClick recusou a credencial ou a permissão de orçamentos.":{code:"SOURCE_ACCESS",message:"DrClick recusou a credencial ou a permissão de orçamentos."},
 "DrClick indisponível para consultar orçamentos.":{code:"SOURCE_HTTP",message:"DrClick indisponível para consultar orçamentos."},
 "DrClick retornou uma resposta inválida.":{code:"SOURCE_JSON",message:"DrClick retornou uma resposta inválida."},
 "DrClick retornou orçamentos fora do período solicitado.":{code:"SOURCE_PERIOD",message:"DrClick retornou orçamentos fora do período solicitado."},
 "DrClick retornou datas de orçamento inválidas.":{code:"SOURCE_DATE",message:"DrClick retornou datas de orçamento inválidas."},
 "Não foi possível salvar a importação. Verifique a estrutura de importação no banco.":{code:"DATABASE_SAVE",message:"Não foi possível salvar a importação. Verifique a estrutura de importação no banco."},
};
export function quoteImportIssue(error:unknown):{code:string;message:string;shape?:string}{
 if(error instanceof Error){
  const http=error.message.match(/^DrClick respondeu HTTP (\\d{3}) ao consultar orçamentos\\.$/);
  if(http)return {code:`SOURCE_HTTP_${http[1]}`,message:`DrClick respondeu HTTP ${http[1]}. Precisamos verificar a resposta da API.`};
  if(Object.hasOwn(issues,error.message))return {...issues[error.message],...(error instanceof QuoteResponseError?{shape:error.shape}:{})};
  if(error.name==="TimeoutError")return {code:"IMPORT_TIMEOUT",message:"O período excedeu o tempo disponível para importar. Reduza o intervalo de datas e importe em etapas."};
  if(error.name==="AbortError")return {code:"IMPORT_ABORTED",message:"A importação foi interrompida antes de ser concluída. Consulte a lista e tente novamente."};
 }
 return {code:"IMPORT_UNEXPECTED",message:"Não foi possível confirmar a importação. Consulte os registros salvos e tente novamente; a reimportação não duplica orçamentos."};
}
export class QuoteUnitImportError extends Error{
 constructor(readonly unitName:string,readonly unitId:string,readonly issue:ReturnType<typeof quoteImportIssue>){super(issue.message)}
}
