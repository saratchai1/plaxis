import {instrumentPanel} from './site-monitor.mjs';
import {text as t,icon} from './site-text.mjs';
import {section,plot,number,accent} from './site-svg.mjs';
import {day,fields,layerKeys,stageKeys,baseModel,options,problem,valid,sizes,checkResponse} from './site-model.mjs';

const $=id=>document.getElementById(id);
const inputColumn=document.querySelector('aside');
const compact=matchMedia('(max-width:590px)');
const buttons=['site-json','site-print','site-csv','site-evidence'];
const fmt=v=>Number(v.toPrecision(6)).toString();
const dayText=(seconds)=>number(seconds/day);
const mm=x=>fmt(x*1000);
const kpa=x=>fmt(x/1000);
const output=$('site-output');
let model=structuredClone(baseModel);
let source='synthetic',phase=model.stages.length-1,index=0;
let packet=null,pending=null,revision=0,issue=null;
let z={depth:4,nz:2};

const comparison=instrumentPanel($('monitoring'),()=>packet,save);

function renderText(){
  comparison.translate();
  document.title=t('title')+' · GeoFlow AI';
  for(const el of document.querySelectorAll('[data-i],[data-icon]')){
    const label=el.dataset.i?t(el.dataset.i):el.textContent.trim();
    el.innerHTML=(el.dataset.icon?icon(el.dataset.icon):'')+`<span>${label}</span>`;
  }
  $('site-mode').innerHTML=['plane_strain','3d'].map(k=>`<option value="${k}">${t(k)}</option>`).join('');
  $('site-jump').textContent=t('jump');
}

function field(obj,k,group='',i=0){
  const [min,max,factor=1,isInt]=fields[k];
  const id=group?`site-${group}-${i}-${k}`:`site-${k}`;
  const raw=obj[k];
  const value=Number.isFinite(raw)?String(Number((raw/factor).toPrecision(15))):'';
  const label=(group?`${t(group)} ${i+1} · `:'')+t(k);
  const lower=k==='alpha'?'0 < ':number(min/factor)+' ≤ ';
  const range=lower+t(k)+' ≤ '+number(max/factor);
  return `<label ${k==='storage'?'class="long"':''} for="${id}" title="${range}">${t(k)}
    <input id="${id}" type="number" min="${min/factor}" max="${max/factor}" required
      step="${isInt?1:'any'}" data-group="${group}" data-index="${i}" data-key="${k}"
      value="${value}" aria-label="${label}"></label>`;
}

function removeButton(group,i,disabled){
  const label=`${t('remove')} · ${t(group)} ${i+1}`;
  return `<button class="remove" data-remove="${group}" data-index="${i}" aria-label="${label}"
    title="${label}" ${disabled?'disabled':''}>${icon('remove',16)}</button>`;
}

function renderInputs(){
  $('site-mode').value=model.mode;
  $('geometry').innerHTML=options(model).map(k=>field(model,k)).join('');
  $('layers').innerHTML=model.layers.map((v,i)=>{
    const pos=i===0?' · '+t('base'):i===model.layers.length-1?' · '+t('surface'):'';
    return `<div class="soil" style="--soil:${accent(i)}">
      <div class="row"><b>${t('layer')} ${i+1}${pos}</b>${removeButton('layer',i,model.layers.length===1)}</div>
      <div class="values">${layerKeys.map(k=>field(v,k,'layer',i)).join('')}</div>
    </div>`;
  }).join('');
  $('stages').innerHTML=model.stages.map((v,i)=>`<div class="phase"><b>${i+1}</b>
    ${stageKeys.map(k=>field(v,k,'stage',i)).join('')}
    ${removeButton('stage',i,model.stages.length===1)}
  </div>`).join('');
  $('site-add-layer').disabled=model.layers.length>=12;
  $('site-add-stage').disabled=model.stages.length>=24;
  for(const el of inputColumn.querySelectorAll('input'))updateValidity(el);
}

function updateValidity(el){
  const {key,group,index:i}=el.dataset;
  const value=(group?model[group+'s'][i]:model)[key];
  el.setCustomValidity(valid(key,value)?'':t('invalid'));
  el.setAttribute('aria-invalid',String(!valid(key,value)));
}

function refreshStatus(){
  const invalid=problem(model);
  const state=$('site-state');
  const error=issue||invalid;
  state.dataset.state=error?'error':pending?'busy':packet?'solved':'ready';
  state.textContent=error?(issue?.detail||t(error)):t(state.dataset.state);
  $('source').textContent=t(source);
  $('site-run').disabled=!!(pending||invalid);
  $('site-run').innerHTML=icon('run',19)+t(pending?'running':'run');
  $('site-json').disabled=!!invalid;
  $('site-jump').hidden=!packet;
  for(const id of buttons.slice(1))$(id).disabled=!packet;
}

function renderSection(){
  const error=problem(model);
  const holder=$('site-section'),key=$('diagram-key'),campaign=$('campaign');
  if(error && error!=='overflow'){
    holder.textContent=t(error);
    key.replaceChildren();
    campaign.replaceChildren();
    return;
  }
  holder.innerHTML=section(model,phase,$('show-mesh').checked,compact.matches);
  const {nodes,elements}=sizes(model);
  const spatial=model.mode==='3d';
  key.innerHTML=`<span><b>${spatial?'H8':'Q4'}</b> · ${t('scale')}</span>
    <span>${spatial?'z = '+number(model.depth)+' m':t('unitWidth')}</span>
    <span><b>${elements}</b> ${t('elements')}</span><span><b>${nodes}</b> ${t('nodes')}</span>`;
  let elapsed=0;
  campaign.innerHTML=model.stages.map((v,i)=>{
    const start=dayText(elapsed);
    elapsed+=v.duration;
    return `<button data-stage="${i}" aria-pressed="${phase===i}">
      <strong>${t('stage')} ${i+1} · ${kpa(v.surcharge)} kPa</strong>
      ${t('day')} ${start}–${dayText(elapsed)}</button>`;
  }).join('')+`<small>${t('totalDays')} ${dayText(elapsed)} ${t('days')}</small>`;
}

function renderTime(){
  const history=packet.result.history;
  const row=history[index];
  phase=row.stage-1;
  $('site-metrics').innerHTML=`
    <div class="metric"><span>${t('settlement')}</span><strong>${mm(row.settlement)} <small>mm</small></strong></div>
    <div class="metric"><span>${t('pressure')}</span><strong>${kpa(row.pressure)} <small>kPa</small></strong></div>`;
  $('site-plot').innerHTML=plot(history,index,compact.matches);
  $('site-time').max=history.length-1;
  $('site-time').value=index;
  $('site-time').disabled=history.length===1;
  $('prev').disabled=index===0;
  $('next').disabled=index===history.length-1;
  $('elapsed').value=`${t('day')} ${dayText(row.time)} · ${t('stage')} ${row.stage}`;
  $('site-time').setAttribute('aria-valuetext',$('elapsed').value);
  renderSection();
}

function renderChecks(){
  const r=packet.result;
  const end=r.history.at(-1);
  const peak=k=>Math.max(...r.history.map(row=>Math.abs(row[k]))).toExponential(3);
  const delta=(base,value)=>{
    const diff=value-base;
    return base===0?'':`<small> (${diff>0?'+':''}${fmt(diff/Math.abs(base)*100)}%)</small>`;
  };
  const maximum=(v,k,format,unit)=>{
    const d=v.differences[k];
    return format(d.maxAbs)+' '+unit+' · '+t('day')+' '+dayText(d.atTime);
  };
  const rows=[['original',end],['refined',r.study.mesh],['timed',r.study.time]];
  $('checks').innerHTML=`
    <h2>${icon('chart')}${t('checks')} · ${t('day')} ${dayText(end.time)}</h2>
    <table>
      <thead><tr><th>${t('case')}</th><th>${t('settlement')}<br>mm</th><th>${t('pressure')}<br>kPa</th></tr></thead>
      <tbody>${rows.map(([k,v])=>`<tr><td>${t(k)}</td>
        <td>${mm(v.settlement)}${v===end?'':delta(end.settlement,v.settlement)}</td>
        <td>${kpa(v.pressure)}${v===end?'':delta(end.pressure,v.pressure)}</td></tr>`).join('')}</tbody>
    </table>
    <p>${t('deltaNote')}</p>
    <p class="caution">${t('refinementNote')}</p>
    <details id="peak-differences">
      <summary>${t('historyPeak')}</summary>
      <table>
        <thead><tr><th>${t('case')}</th><th>${t('settlement')}</th><th>${t('pressure')}</th></tr></thead>
        <tbody>${rows.slice(1).map(([k,v])=>`<tr><td>${t(k)}</td>
          <td>${maximum(v,'settlement',mm,'mm')}</td><td>${maximum(v,'pressure',kpa,'kPa')}</td>
          </tr>`).join('')}</tbody>
      </table>
    </details>
    <div class="record-line">
      <p>${t('force')}<strong>${peak('forceBalanceError')} N</strong></p>
      <p>${t('water')}<strong>${peak('waterBalanceError')} m³</strong></p>
      <p>${t('residual')}<strong>${peak('relativeResidual')}</strong></p>
      <p>${t('outflow')}<strong>${fmt(r.cumulativeOutflow)} m³</strong></p>
    </div>
    <p>${t('scopeNote')}</p><p>${t('historyNote')}</p>`;
  for(const warning of r.warnings){
    const el=document.createElement('p');
    const reference=warning.startsWith('mesh:')?t('refined'):warning.startsWith('time:')?t('timed'):t('original');
    const message=warning.includes('Vertical strain')?t('strainWarning'):
      warning.includes('Negative excess')?t('pressureWarning'):warning;
    el.className='caution';
    el.textContent=t('warning')+' · '+reference+' · '+message;
    $('checks').append(el);
  }
  $('provenance').textContent=`${r.engine} · ${r.mesh.dof} DOF · ${r.calculatedAt} · SHA-256 ${r.sha256}`;
}

function render(){
  refreshStatus();
  output.hidden=!packet;
  $('guide').hidden=!!packet;
  if(packet){
    output.dataset.final=String(packet.result.history.at(-1).settlement*1000);
    renderTime();
    renderChecks();
  }else{
    delete output.dataset.final;
    for(const id of ['site-metrics','site-plot','checks','provenance','elapsed'])$(id).replaceChildren();
    renderSection();
  }
}

// Any edit invalidates both the last result and any request currently in flight.
function invalidate(){
  comparison.clear();
  pending?.abort();
  pending=null;
  revision++;
  packet=null;
  issue=null;
}

function changed(rebuild=false){
  invalidate();
  source='edited';
  if(rebuild)renderInputs();
  render();
}

async function run(){
  if(problem(model)||pending)return;
  invalidate();
  const token=revision;
  pending=new AbortController();
  render();
  try{
    const response=await fetch('/api/site',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model}),signal:pending.signal});
    const data=await response.json();
    if(token!==revision)return;
    if(!response.ok)throw new Error(data.error||t('rejected'));
    if(!checkResponse(model,data))throw new Error(t('badResult'));
    packet=data;
    index=packet.result.history.length-1;
  }catch(err){
    if(token!==revision)return;
    issue={detail:t('rejected')+' · '+err.message};
  }finally{
    if(token===revision){
      pending=null;
      render();
      if(packet && output.getBoundingClientRect().top>innerHeight*.72)output.scrollIntoView({block:'start'});
    }
  }
}

function save(name,text,type='application/json'){
  const url=URL.createObjectURL(new Blob([text],{type}));
  const link=document.createElement('a');
  link.href=url;
  link.download='GeoFlow-'+name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

async function openProject(){
  const input=$('site-open'),file=input.files[0];
  input.value='';
  if(!file)return;
  invalidate();
  const token=revision;
  render();
  try{
    if(file.size>8192)throw new Error('size');
    const parsed=JSON.parse(await file.text());
    if(token!==revision)return;
    const error=problem(parsed);
    if(error){issue=error;render();return;}
    model=parsed;
    phase=model.stages.length-1;
    z={depth:model.depth??4,nz:model.nz??2};
    source='imported';
    renderInputs();
    render();
  }catch{
    if(token===revision){issue='schema';render();}
  }
}

inputColumn.addEventListener('input',e=>{
  const el=e.target;
  if(!el.dataset.key)return;
  const {group,index:i,key}=el.dataset;
  const target=group?model[group+'s'][i]:model;
  target[key]=el.valueAsNumber*(fields[key][2]??1);
  updateValidity(el);
  if(group==='stage')phase=Number(i);
  changed();
});
$('site-mode').addEventListener('change',e=>{
  model.mode=e.target.value;
  if(model.mode==='3d')Object.assign(model,z);
  else{
    z={depth:model.depth,nz:model.nz};
    delete model.depth;
    delete model.nz;
  }
  changed(true);
});
$('site-add-layer').addEventListener('click',()=>{
  if(model.layers.length>=12)return;
  model.layers.push({...baseModel.layers[1]});
  changed(true);
  $('site-layer-'+(model.layers.length-1)+'-thickness').focus();
});
$('site-add-stage').addEventListener('click',()=>{
  if(model.stages.length>=24)return;
  phase=model.stages.length;
  model.stages.push({...baseModel.stages[0],surcharge:model.stages.at(-1).surcharge});
  changed(true);
  $('site-stage-'+phase+'-duration').focus();
});
inputColumn.addEventListener('click',e=>{
  const button=e.target.closest('[data-remove]');
  if(!button||button.disabled)return;
  const rows=model[button.dataset.remove+'s'];
  rows.splice(Number(button.dataset.index),1);
  phase=Math.min(phase,model.stages.length-1);
  changed(true);
});
$('show-mesh').addEventListener('change',renderSection);
$('campaign').addEventListener('click',e=>{
  const b=e.target.closest('button[data-stage]');
  if(!b)return;
  phase=Number(b.dataset.stage);
  if(packet){
    index=packet.result.history.findLastIndex(s=>s.stage===phase+1);
    renderTime();
  }else renderSection();
  $('campaign').querySelector('[aria-pressed=true]').focus({preventScroll:true});
});
$('site-plot').addEventListener('click',event=>{
  if(!packet)return;
  const svg=$('site-plot').querySelector('svg');
  const pt=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
  const {start,end}=svg.dataset;
  const history=packet.result.history;
  const desired=(pt.x-start)/(end-start)*history.at(-1).time;
  index=history.reduce((best,s,i)=>Math.abs(s.time-desired)<Math.abs(history[best].time-desired)?i:best,0);
  renderTime();
});
$('site-time').addEventListener('input',e=>{if(packet){index=Number(e.target.value);renderTime();}});
$('prev').addEventListener('click',()=>{if(packet&&index>0){index--;renderTime();}});
$('next').addEventListener('click',()=>{if(packet&&index<packet.result.history.length-1){index++;renderTime();}});
$('site-run').addEventListener('click',run);
$('site-lang').addEventListener('change',e=>{
  document.documentElement.lang=e.target.value;
  renderText();
  renderInputs();
  render();
});
$('site-browse').addEventListener('click',()=>$('site-open').click());
$('site-open').addEventListener('change',openProject);
$('site-json').addEventListener('click',()=>{
  if(!problem(model))save('site.json',JSON.stringify(model,null,2));
});
$('site-evidence').addEventListener('click',()=>{
  if(packet)save('evidence.json',JSON.stringify(packet,null,2));
});
$('site-csv').addEventListener('click',()=>{
  if(!packet)return;
  const rows=['model_sha256,time_s,stage,q_Pa,settlement_m_positive_down,base_excess_Pa,relative_residual,force_error_N,water_error_m3,outflow_m3'];
  for(const v of packet.result.history)rows.push([packet.result.sha256,v.time,v.stage,v.surcharge,
    v.settlement,v.pressure,v.relativeResidual,v.forceBalanceError,v.waterBalanceError,v.outflow].join(','));
  save('history.csv',rows.join('\r\n')+'\r\n','text/csv;charset=utf-8');
});
$('site-print').addEventListener('click',()=>{if(packet)window.print();});
compact.addEventListener('change',()=>{if(packet)renderTime();else renderSection();});
const jump=document.createElement('a');
jump.id='site-jump';
jump.href='#site-output';
$('site-state').before(jump);
renderText();
renderInputs();
render();
