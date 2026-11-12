import {moneyValue,recoveryComposition,type OriginSummary} from "../lib/recovery-analytics";

export default function RecoveryValueChart({summary,potential,recovered,loading,error}:{summary:OriginSummary;potential:number;recovered:number;loading:boolean;error:string}){
 const groups=recoveryComposition(potential,recovered,summary),maximum=Math.max(1,...groups.map(group=>group.amount));
 return <section className="surface insight-panel value-chart" aria-label="Valores de recuperação de agendamentos" aria-busy={loading}>
  <div className="section-title"><div><span className="eyebrow">RECUPERAÇÃO EM VALORES</span><h2>Recuperado e a recuperar</h2></div><span className="count-pill">Estimativa · R$</span></div>
  <p className="panel-description">Agendamentos da unidade e período selecionados. O valor a recuperar reúne os pendentes e sem resposta.</p>
  <div className="value-chart-body">
   {loading?<p role="status">Carregando valores de recuperação...</p>:error?<p role="status">Valores indisponíveis. Use a opção de tentar novamente ou reaplique os filtros.</p>:potential===0?<p>Sem valores de agendamentos para representar neste período.</p>:<>
    <div className="value-chart-total"><span>Potencial no período</span><strong>{moneyValue(potential)}</strong></div>
    <div className="value-chart-rows">{groups.map(group=><div className="value-chart-row" key={group.key}>
     <div><span>{group.label}</span><strong>{moneyValue(group.amount)}</strong></div>
     <div className="value-chart-track" aria-hidden="true"><span className={`series-${group.key}`} style={{width:`${group.amount/maximum*100}%`}}/></div>
    </div>)}</div>
   </>}
  </div>
  <p className="panel-description">Cada agendamento aparece uma vez. Somente comparecimentos confirmados pelo DrClick são recuperações. Reagendamento permanece pendente de comparecimento e atendimento não confirma pagamento.</p>
 </section>;
}
