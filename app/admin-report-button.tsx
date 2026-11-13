"use client";
import {useRef,useState} from "react";
import {FileDown} from "lucide-react";
import type {QuoteDashboardResponse} from "../lib/quote-dashboard";
import {quoteDashboardReportHtml} from "../lib/quote-dashboard-report";

export default function AdminReportButton({result,unit,disabled}:{result:QuoteDashboardResponse|null;unit:string;disabled:boolean}){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const pending=useRef(false);
 function generate(){
  if(pending.current||disabled||!result?.financial)return;
  pending.current=true;setBusy(true);setError('');
  let report:Window|null=null;
  try{
   const html=quoteDashboardReportHtml(result,unit);
   report=window.open('','_blank');
   if(!report)throw Error('Permita a abertura de uma nova aba neste site e tente gerar o relatório novamente.');
   report.opener=null;
   report.document.open();report.document.write(html);report.document.close();
   report.focus();report.print();
  }catch(cause){report?.close();setError(cause instanceof Error?cause.message:'Não foi possível gerar o relatório. Tente novamente.');}
  finally{pending.current=false;setBusy(false);}
 }
 return <div className="admin-report-action"><button type="button" className="primary-btn admin-report-button" disabled={disabled||busy||!result?.financial||result.quotes.status!=="ready"} aria-busy={busy} title="Usa o período e a unidade aplicados. Na impressão, escolha Salvar como PDF." onClick={generate}><FileDown size={18} strokeWidth={1.8} aria-hidden="true"/><span>Gerar Relatório</span></button><p className="a-help">Usa o período e a unidade aplicados. Na impressão, escolha Salvar como PDF.</p>{error&&<p className="notice" role="alert">{error}</p>}</div>;
}
