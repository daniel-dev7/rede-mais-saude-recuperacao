/** Conta proprietária confirmada; o cargo de administrador sozinho não libera importação. */
export const IMPORT_OWNER_ID="bfdcf3a9-331f-4541-a5d5-94026aef5b6c";
export function isImportOwner(userId:string|undefined){return userId===IMPORT_OWNER_ID}
