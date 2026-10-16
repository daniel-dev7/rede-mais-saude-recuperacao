import {recoveryOrigins,type recoveryOriginSummary} from "../lib/recovery-origin";

type Segment={label:string;value:number;tone:string};
const number=(value:number)=>value.toLocaleString("pt-BR");
const percent=(value:number,total:number)=>total?value/total*100:0;
const percentage=(value:number,total:number)=>percent(value,total).toLocaleString("pt-BR",{maximumFractionDigits:1})+"%";
const money=(value:number)=>value.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});

function Donut({segments,total,label,center,caption,unavailable}:{segments:Segment[];total:number;label:string;center:string;caption:string;unavailable:boolean}){
 let offset=0;
 return <div className="chart-donut-layout"><div className="chart-donut-wrap">
  {unavailable?<div className="chart-donut-placeholder" aria-hidden="true"/>:<svg className="chart-donut" viewBox="0 0 200 200" role="img" aria-label={label+": "+segments.map(segment=>`${segment.label}, ${number(segment.value)}, ${percentage(segment.value,total)}`).join("; ")}>
   <circle className="chart-ring-track" cx="100" cy="100" r="78" fill="none" strokeWidth="20"/>
   {segments.map(segment=>{const size=percent(segment.value,total),start=offset;offset+=size;return <circle key={segment.label} className={"chart-tone-"+segment.tone} cx="100" cy="100" r="78" fill="none" stroke="currentColor" strokeWidth="20" pathLength="100" strokeDasharray={`${size} ${100-size}`} strokeDashoffset={-start} transform="rotate(-90 100 100)"/>})}
  </svg>}
  <div className="chart-donut-center"><strong>{unavailable?"—":center}</strong><span>{caption}</span></div>
 </div><ul className="chart-legend">{segments.map(segment=><li key={segment.label}><span className={"chart-key chart-tone-"+segment.tone} aria-hidden="true"/><div><span className="chart-legend-label">{segment.label}</span><strong className="chart-legend-value">{unavailable?"—":number(segment.value)}</strong><span className="chart-legend-percent">{unavailable?"—":percentage(segment.value,total)}</span></div></li>)}</ul></div>;
}

function Bars({segments,total,label,unavailable,financial=false}:{segments:Segment[];total:number;label:string;unavailable:boolean;financial?:boolean}){
 return <div className="chart-bars" role="img" aria-label={unavailable?label+": dados indisponíveis":label+": "+segments.map(segment=>`${segment.label}, ${financial?money(segment.value):number(segment.value)}, ${percentage(segment.value,total)}`).join("; ")}>
  {segments.map(segment=><div className={"chart-bar-row chart-tone-"+segment.tone} key={segment.label}><div className="chart-bar-label"><span>{segment.label}</span><strong>{unavailable?"—":financial?money(segment.value):number(segment.value)}</strong></div><div className="chart-bar-track"><div className="chart-bar-fill" style={{width:(unavailable?0:Math.min(100,percent(segment.value,total)))+"%"}}/></div><span className="chart-bar-percent">{unavailable?"—":percentage(segment.value,total)}</span></div>)}
 </div>;
}

export default function DashboardCharts({total,stages,recovered,potential,recoveredValue,summary,financial,loading,loadingOrigin,error,onRetry}:{total:number;stages:{label:string;count:number}[];recovered:number;potential:number;recoveredValue:number;summary:ReturnType<typeof recoveryOriginSummary>;financial:boolean;loading:boolean;loadingOrigin:boolean;error:string;onRetry:()=>void}){
 const origins=Object.entries(recoveryOrigins).map(([key,label])=>({label,value:summary[key as keyof typeof summary].count,tone:key}));
 const amounts=Object.entries(recoveryOrigins).map(([key,label])=>({label,value:summary[key as keyof typeof summary].amount,tone:key}));
 const originUnavailable=loadingOrigin||Boolean(error);
 const tone:Record<string,string>={Pendente:"pending",Reagendado:"active",Compareceu:"passive","Sem Resposta":"unknown"};
 return <div className="dashboard-chart-grid">
  <section className="surface insight-panel dashboard-chart-panel" aria-label="Situação dos agendamentos" aria-busy={loading}><span className="eyebrow">CARTEIRA DO PERÍODO</span><h2>Situação dos agendamentos</h2><p className="chart-description">{loading?"Consultando agendamentos…":`${number(total)} faltosos no período selecionado`}</p><Bars segments={stages.map(stage=>({label:stage.label,value:stage.count,tone:tone[stage.label]||"unknown"}))} total={total} label="Distribuição por status" unavailable={loading}/>{!loading&&!total&&<p className="chart-empty">Nenhum agendamento neste período. Ajuste os filtros.</p>}</section>
  <section className="surface insight-panel dashboard-chart-panel" aria-label="Taxa de recuperação" aria-busy={loading}><span className="eyebrow">RETORNO AO ATENDIMENTO</span><h2>Taxa de recuperação</h2><p className="chart-description">Reagendados e comparecimentos sobre o total de faltosos.</p><Donut segments={[{label:"Recuperados",value:recovered,tone:"active"},{label:"A recuperar",value:Math.max(0,total-recovered),tone:"unknown"}]} total={total} label="Taxa de recuperação" center={percentage(recovered,total)} caption="recuperados" unavailable={loading}/></section>
  <section className="surface insight-panel dashboard-chart-panel" aria-label="Origem da recuperação de agendamentos" aria-busy={loadingOrigin}><span className="eyebrow">ATIVA E PASSIVA</span><h2>Origem das recuperações</h2><p className="chart-description">Participação de cada origem no total de agendamentos recuperados.</p><Donut segments={origins} total={recovered} label="Distribuição por origem" center={number(recovered)} caption="recuperados" unavailable={originUnavailable}/>
   {loadingOrigin&&<p role="status" className="panel-description">Consultando a origem das recuperações...</p>}
   {error&&<div role="alert" className="notice">{error} <button type="button" className="icon-button" onClick={onRetry}>Tentar novamente</button></div>}
   {!originUnavailable&&!recovered&&<p className="chart-empty">Nenhuma recuperação registrada neste período.</p>}
   <p className="chart-description">Ativa: reagendamento registrado na plataforma. Passiva: retorno confirmado pelo DrClick sem esse registro. Sem evidência suficiente: origem não identificada.</p>
  </section>
  {financial&&<><section className="surface insight-panel dashboard-chart-panel" aria-label="Valores estimados por origem" aria-busy={loadingOrigin}><span className="eyebrow">ESTIMATIVA POR ORIGEM</span><h2>Valor da recuperação ativa e passiva</h2><p className="chart-description">Cada barra representa a participação no valor recuperado estimado.</p><Bars segments={amounts} total={recoveredValue} label="Valores estimados por origem" unavailable={originUnavailable} financial/><p className="chart-description">Valores de consultas, sem confirmação de pagamento. Origens não identificadas permanecem separadas.</p></section>
   <section className="surface insight-panel dashboard-chart-panel dashboard-chart-wide" aria-label="Potencial e recuperação estimada" aria-busy={loading}><span className="eyebrow">POTENCIAL FINANCEIRO</span><h2>Potencial e recuperação estimada</h2><p className="chart-description">Comparação com o valor potencial de todos os agendamentos filtrados.</p><Bars segments={[{label:"Valor potencial",value:potential,tone:"unknown"},{label:"Valor recuperado (estimado)",value:recoveredValue,tone:"active"}]} total={potential} label="Potencial e recuperação estimada" unavailable={loading} financial/><p className="chart-description">Reagendamentos e comparecimentos não confirmam pagamento. Valores exclusivos do administrador.</p></section></>}
 </div>;
}
