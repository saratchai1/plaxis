import {boreHeader, structureHeader, boreholes, profileProject, sectionRegister} from './site-records.mjs';
import {createAdvancedProject,normalizeAdvancedProject,advancedProjectKey} from './soil3d/advanced-project.mjs';
import {buildAdvancedMesh} from './soil3d/advanced-fem.mjs';
import {createAdvancedViewer} from './soil3d/advanced-viewer.mjs';
import {runVerificationBenchmarks} from './soil3d/advanced-validation.mjs';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '—').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n = x => !Number.isFinite(x) ? '—' : (Math.abs(x) < .001 && x !== 0 ? x.toExponential(3) : String(+x.toFixed(5)));
const table = (headers,rows) => '<div class="scroll"><table><thead><tr>' +
  headers.map(h=>'<th>'+esc(h)+'</th>').join('') + '</tr></thead><tbody>' +
  rows.map(row=>'<tr>'+row.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const stats = entries => entries.map(([label,value])=>'<div><span>'+esc(label)+'</span><b>'+esc(value)+'</b></div>').join('');
const history = [];
function audit(action,detail='') {
  history.unshift([new Date().toISOString(), action, detail]);
  if (history.length > 500) history.pop();
  $('trail').innerHTML = table(['UTC','Event','Details'],history);
}
function download(name, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.download = name + '.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
$('save-trail').onclick = () => download('geoflow-session',{columns:['UTC','event','details'],events:history});
const links = [...document.querySelectorAll('nav a')];
for (const a of links) {
  a.title = a.textContent;
  a.insertAdjacentHTML('afterbegin','<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="'+a.dataset.icon+'"/></svg>');
}
function route() {
  const current = links.find(a => a.hash && a.hash === location.hash) || links[0];
  for (const a of links) {
    if (!a.hash) continue;
    if (a === current) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
    $(a.hash.slice(1)).hidden = a !== current;
  }
  $('route').textContent = current.title;
  window.scrollTo(0,0);
}
window.addEventListener('hashchange',route);
route();
const viewer = createAdvancedViewer($('preview'));
let project, mesh;
function updateModel(next) {
  const model = normalizeAdvancedProject(next);
  const grid = buildAdvancedMesh(model);
  const changed=project && advancedProjectKey(project)!==advancedProjectKey(model);
  project = model; mesh = grid;
  $('phase-ids').textContent='Enabled phases · '+model.phases.filter(p=>p.enabled).map(p=>p.id).join(' → ');
  if (changed) {
    for (const key of ['bore','member']) {
      if (!$(key+'-save').disabled) {
        $(key+'-csv').oninput();
        $(key+'-status').textContent='Studio input changed. Recheck the records.';
      }
    }
  }
  $('project-name').textContent = model.name;
  $('basis').textContent = 'Layer bases in m · ' + (model.basis.layering === 'illustrative-horizontal' ? 'Illustrative layering' : 'User input');
  $('profile').innerHTML = model.layers.map(l=>{
    const m = model.materials.find(m=>m.id===l.materialId);
    return '<div class="layer"><i style="background:'+(/^#[0-9a-f]{6}$/i.test(m.color)?m.color:'#aaa')+'"></i><span>'+esc(m.name)+'</span><small>'+n(l.bottomElevation)+' m</small></div>';
  }).join('');
  $('phase').replaceChildren(...model.phases.filter(p=>p.enabled).map(p=>new Option(p.label.split(' · ')[0],p.id,false,p.id==='service')));
  $('stats').innerHTML = stats([['Element',model.analysis.elementType.toUpperCase()],['Nodes',mesh.nodes.length.toLocaleString()],['Elements',mesh.elements.length.toLocaleString()],['Active cases',$('phase').length]]);
  preview();
}
function preview() {
  const scenario = project.phases.find(p=>p.id===$('phase').value);
  viewer.setData({project,mesh,scenario});
  $('levels').innerHTML = [['River',scenario.riverLevel+' m'],['Groundwater',scenario.groundwaterLevel+' m'],['Surcharge',n(project.loads.surcharge*scenario.surchargeFactor)+' kPa']].map(([k,v])=>'<div class="row">'+k+'<b>'+esc(v)+'</b></div>').join('');
}
updateModel(createAdvancedProject());
audit('Opened',project.name);
window.addEventListener('message',e=>{
  if (e.origin !== location.origin || e.source !== $('studio').contentWindow || e.data?.type !== 'geoflow') return;
  if (e.data.project) {
    try { updateModel(e.data.project); }
    catch { $('project-name').textContent = 'Last valid inputs · check studio'; }
  }
  if (e.data.event) audit(e.data.event,e.data.detail);
});
$('phase').onchange = preview;
$('mesh').onchange = () => viewer.setOptions({mesh:$('mesh').checked});
for (const id of ['orbit','cut']) $(id).onclick = () => {
  if (id === 'orbit') viewer.reset(); else viewer.crossSection();
  for (const key of ['orbit','cut']) $(key).setAttribute('aria-pressed',String(id===key));
};
$('verify').onclick = () => {
  try {
    const result = runVerificationBenchmarks();
    $('checks').innerHTML = table(['Test','FEM','Reference','Unit','Error','Result'],result.checks.map(c=>[c.title,n(c.actual),n(c.expected),c.unit,n(c.error),c.passed?'Pass':'Fail']));
    audit('Reference tests',result.passed?'Passed':'Failed');
  } catch (e) { $('checks').textContent = e.message; audit('Verification failed',e.message); }
};

// Plot observations in their original time coordinates. Segments only connect computed samples.
function curve(samples,label) {
  if (samples.length<2 || !samples.flat().every(Number.isFinite)) return '';
  const y = samples.map(p=>p[1]), min = Math.min(...y), max = Math.max(...y);
  const points = samples.map(([t,v])=>[85+590*t/samples.at(-1)[0],190-155*(v-min)/(max-min||1)]);
  return '<svg class="curve" role="img" viewBox="0 0 710 232"><title>'+esc(label)+'</title><g fill="#345461" font-size="13">'+
    '<text x="85" y="18">'+esc(label)+'</text><text x="80" text-anchor="end" y="40">'+n(max)+'</text><text x="80" text-anchor="end" y="194">'+n(min)+'</text><text x="85" y="215">0</text><text x="380" y="215">Days</text><text x="675" text-anchor="end" y="215">'+n(samples.at(-1)[0])+'</text></g>'+
    '<path d="M85 30V190H675" stroke="#aac2c6" fill="none"/><polyline fill="none" stroke="#118173" stroke-width="2" points="'+points.join(' ')+'"/>'+
    points.map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="3" fill="#118173"/>').join('')+'</svg>';
}
function displayReports(reports) {
  if(reports.dailyViewer)
    $('playback').innerHTML='<a class="primary" target="_blank" rel="noopener" href="./workbench-data/day30.html">Scenario E · 3D playback, days 1–30 →</a>';
  const scenarios = ['teamg-drawdown','teamg-drawdown-plastic','teamg-drawdown-tight-BCDEF','teamg-drawdown-x2-ACE'].flatMap(k=>reports[k]?.scenarios || []);
  $('scenario').replaceChildren(...scenarios.map((s,i)=>new Option(s.id+' · '+s.days+' d · '+(s.mode==='tight'?'plastic retry':s.mode)+(s.refinement>1?' ×'+s.refinement:'')+' · '+s.status,i)));
  $('scenario').onchange = () => {
    const s = scenarios[$('scenario').selectedIndex];
    if (s?.status !== 'complete') { $('history').textContent = s?.reason || 'Scenario unavailable'; return; }
    $('history').innerHTML = '<p>'+esc(s.version)+(s.mode==='tight'?' · experimental retry with Krylov target 0.02 and limit 64':'')+' · '+esc(s.steps)+' steps · '+esc(s.calculatedAt)+'</p>' +
      curve(s.observations.map(x=>[x.day,x.maxDisplacement_mm]),'Maximum displacement (mm)')+
      table(['Day','River (m)','Probe p (kPa)','Excess vs river (kPa)','Max |u| (mm)','Max gradient','Balance (m³)','Plastic points','Max armor base (mm)','Max vertical compression (kPa)'],s.observations.map(x=>[x.day,...[x.river_m,x.probePressure_kPa,x.excessVsRiver_kPa,x.maxDisplacement_mm,x.maxGradient,x.balance_m3,x.plasticPoints,x.maxArmorBaseMovement_mm,x.maxVerticalCompression_kPa].map(n)]));
  };
  $('scenario').onchange();
  const runs = ['benchmark-baseline','benchmark-summary'].map(k=>reports[k]).filter(Boolean);
  const release = reports['v7-development'];
  const readiness = reports['benchmark-readiness']?.tasks || [];
  $('track').onchange = () => {
    $('tier').value='';
    $('tier').onchange();
  };
  $('tier').onchange = () => {
    const track=$('track').value;
    $('tier').hidden=track==='C';
    if (track==='C') {
      const trials=reports['v6-isolation']?.rows||[];
      $('bench-title').textContent='Offline MCP trials';
      $('bench-note').textContent='Synthetic verification of a deterministic rules client. No live AI provider score. Each case uses an isolated solver, agent and grader.';
      $('scores').hidden=true;
      $('environment').parentNode.hidden=true;
      $('tasks').innerHTML=table(['Problem','Client','Outcome','MCP calls','Time (s)','Relative error'],trials.map(r=>[r.family,r.agent,r.status,r.calls,n(r.runtime),n(r.relativeError)]));
      return;
    }
    const tier = $('tier').value;
    const team = tier==='TEAMG';
    $('bench-title').textContent = team ? 'TEAMG GeoBench' : 'GeoFEM-Bench';
    $('scores').hidden = team;
    $('environment').parentNode.hidden = team;
    if (team) {
      const cases = reports['teamg-catalog']?.cases || [];
      $('bench-note').textContent = cases.length+' definitions · '+(release ? release.teamg.count+' executed in '+release.release+' · ' : '')+'Synthetic cases do not represent actual projects.';
      $('tasks').innerHTML = table(['Case','Category','Data','Solver','Scope'],cases.map(c=>[c.id,c.category,c.classification,c.solver,c.scope]));
      return;
    }
    const partial=reports['numerical-tier-'+tier.toLowerCase()];
    const published=track==='B' ? release?.trackB : release?.trackA;
    const run=published || (track==='B' ? reports['v6-track-b'] : reports['benchmark-summary'] || partial || runs.at(-1));
    if (!run) { $('bench-note').textContent = 'No local benchmark report'; for(const k of ['scores','tasks','environment','trends']) $(k).replaceChildren(); return; }
    const tasks = run.tasks.filter(t=>!tier||t.tier===tier);
    $('bench-note').textContent = (published?'GeoFlow '+release.release+' · ':'')+'GeoFEM-Bench v'+run.version+' · '+run.commit.slice(0,10)+' · '+run.mode+' · '+run.timestamp+' · '+tasks.filter(t=>t.status==='GRADED').length+' of '+tasks.length+' graded. Local numerical scores only. Some tasks use reduced models. Tier C has three field cases, insufficient for broad validation. No external leaderboard, blind agent ranking or design approval is inferred. '+(run.scope||'');
    $('scores').innerHTML = stats(['overall','A','B','C'].map(key=>[key==='overall'?'Overall':'Tier '+key,key==='overall'&&run.tasks.length!==54?'—':n(run.scores?.[key])]));
    $('tasks').innerHTML = table(['Task','Tier','Status','Score','Run (s)','Peak KiB','Elements','DOF','Details'],tasks.map(t=>{
      const errors = Object.entries(t.errors||{}).map(([k,e])=>k+' abs '+n(e?.absolute)+' '+(e?.unit||'')+' rel '+n(e?.relative)).join(', ');
      return [t.title||t.id,t.tier,t.status,n(t.score),n(t.runtime_s),n(t.peak_rss_kib),t.elements,t.dofs,errors||t.reason||readiness.find(r=>r.id===t.id)?.gap];
    }));
    $('tasks').querySelectorAll('tbody tr').forEach(tr=>{
      const details=tr.lastChild;
      if (details.textContent.length<80) return;
      const item=document.createElement('details'), summary=document.createElement('summary');
      summary.textContent='Inspect';
      item.append(summary,details.textContent);
      details.replaceChildren(item);
    });
    $('environment').textContent = JSON.stringify(run.environment,null,2);
    const tiers=['a','b','c'].map(t=>reports['numerical-tier-'+t]).filter(Boolean);
    const series=(track==='B'?[reports['v6-track-b'],published]:[...runs,...tiers,published]).filter(Boolean).sort((a,b)=>a.timestamp.localeCompare(b.timestamp));
    $('trends').innerHTML = table(['Run','Tasks','Overall','A','B','C'],series.map(r=>[r.timestamp,r.tasks.length,r.tasks.length===54?n(r.scores?.overall):'—',...['A','B','C'].map(k=>n(r.scores?.[k]))]));
  };
  $('tier').onchange();
}
fetch('./workbench-data/summary.json').then(r=>r.json()).then(displayReports).catch(()=>displayReports({}));

async function assistant() {
  const {parseIntent} = await import('./intent.mjs');
  let job, worker, evidence;
  function end() {
    worker?.terminate(); worker=null;
    $('cancel').hidden = true;
    $('solve').disabled = !job;
  }
  function parse() {
    end(); evidence=null; job=null;
    $('answer').textContent=''; $('evidence').hidden=true; $('solve').disabled=true;
    const text=$('prompt').value;
    const result=parseIntent(text);
    const names = {thickness_m:'H (m)',E_Pa:'E (Pa)',nu:'ν',k_m_s:'k (m/s)',surcharge_Pa:'q (Pa)',duration_s:'Duration (s)',drop_m:'Drop (m)'};
    const missing = result.missing.map(k=>names[k]||k);
    const warnings = [...result.errors,...(missing.length?['Required inputs: '+missing.join(', ')]:[])];
    $('parsed').innerHTML='<div class="row stats">'+stats(Object.entries(result.parameters).map(([k,v])=>[names[k]||k,v]))+'</div>'+
      (warnings.length?'<p class="warning">'+esc(warnings.join(' · '))+'</p>':'')+
      '<details><summary>Parsed job</summary><pre>'+esc(JSON.stringify(result,null,2))+'</pre></details>';
    $('to-drawdown').hidden = result.analysis!=='drawdown';
    if (result.analysis==='consolidation' && !result.missing.length && !result.errors.length) {
      job={text,parameters:result.parameters}; $('solve').disabled=false;
    }
  }
  $('prompt').oninput=parse;
  $('cancel').onclick=()=>{end(); $('answer').textContent='Cancelled'; audit('Column cancelled');};
  $('evidence').onclick=()=>download('biot-column',evidence);
  $('solve').onclick=()=>{
    if (!job||worker) return;
    worker=new Worker('./column-worker.mjs',{type:'module'});
    $('solve').disabled=true; $('cancel').hidden=false; $('evidence').hidden=true;
    $('answer').textContent='Running mesh and time-step checks…';
    const task = worker;
    const failure = e=>{if(worker!==task)return; end(); $('answer').textContent=e; audit('Column failed',e);};
    worker.onerror=e=>failure(e.message);
    worker.onmessage=({data})=>{
      if(worker!==task)return;
      if (data.error) return failure(data.error);
      evidence=data; end(); $('evidence').hidden=false;
      const samples=data.refined.samples;
      const rows=['coarse','spatial','refined'].map(k=>[data[k].config.layers,data[k].solution.steps,n(data[k].samples.at(-1).settlement_mm)]);
      $('answer').innerHTML='<p>'+esc(data.formulation)+' '+esc(data.release)+'</p>'+curve(samples.map(s=>[s.day,s.settlement_mm]),'Settlement (mm)')+
        table(['Layers','Steps','Final settlement (mm)'],rows)+table(['Day','FEM (mm)','Reference (mm)','Difference (mm)','Balance (m)','Force residual (kN)'],samples.map(s=>Object.values(s).map(n)));
      audit('Column solved',n(samples.at(-1).settlement_mm)+' mm · research only');
    };
    worker.postMessage(job);
  };
  parse();
}
assistant().catch(error=>{$('parsed').textContent='Assistant unavailable. '+error.message;});

$('comparison').onchange=async event=>{
  const file=event.target.files[0];
  if (!file) return;
  const content=$('compared');
  content.replaceChildren();
  try {
    if (file.size>2_000_000) throw Error('2 MB limit');
    const report=JSON.parse(await file.text());
    if (report.schema==='geotechnical-comparison-report/1') {
      content.innerHTML='<p>'+esc(report.mode)+' · '+esc(report.caseId)+' · '+esc(report.phaseId)+'</p>'+
        table(['Quantity','Unit','Sample',report.candidateRun.software,report.referenceRun.software,'Difference','Limit','Within tolerance'],
          report.rows.map(r=>[r.quantity,r.unit,r.sampleId,n(r.candidate),n(r.reference),n(r.signedDifference),n(r.allowedAbsoluteDifference),r.withinTolerance]));
    } else if (report.overall?.agents && report.overall?.comparisons) {
      content.innerHTML=['overall','A','B','C'].filter(key=>report[key]).map(key=>{
        const {agents,comparisons}=report[key];
        return '<h3>'+key+'</h3>'+
          table(['Agent','Score','Trials','Completion','Failures'],Object.entries(agents).map(([name,r])=>[name,n(r.score),r.trials,n(r.completion_rate),JSON.stringify(r.failures)]))+
          table(['Left','Right','Mean difference','95% bootstrap interval'],comparisons.map(r=>[r.left,r.right,n(r.mean_difference),r.bootstrap_95?.map(n).join(' to ')]));
      }).join('');
    } else throw Error('Unsupported comparison format');
    audit('Opened comparison','Unverified import');
  } catch(error) {content.textContent='Could not display report. '+error.message;}
};

const examples = {
  bore:[boreHeader,
    'SYNTHETIC,Trial,Local,Trial-MSL,BH1,0,0,101,0,2,sand-fill',
    'SYNTHETIC,Trial,Local,Trial-MSL,BH1,0,0,101,2,7,cl-medium',
    'SYNTHETIC,Trial,Local,Trial-MSL,BH1,0,0,101,7,15,cl-very-stiff',
    'SYNTHETIC,Trial,Local,Trial-MSL,BH1,0,0,101,15,23,cl-hard'],
  member:[structureHeader,
    'B1,beam,SYNTHETIC,service,drawdown,35,101,0,35,101,10,30,300,600',
    'P1,pile,SYNTHETIC,initial,drawdown,35,101,0,35,81,0,30,400,400'],
};
let logs;
function drawBorehole() {
  const log=logs.get($('hole').value), head=log[0];
  $('datum').value='';
  $('mapping-status').textContent='';
  $('location').textContent=head.crs+' · E '+n(head.easting_m)+' m, N '+n(head.northing_m)+' m · '+head.vertical_datum;
  const selections=[];
  const colors=['#c99559','#91bec3','#b77658','#528e9b','#ae996d'];
  $('strata').replaceChildren(...log.map((row,i)=>{
    const block=document.createElement('div');
    block.style.flexGrow=String((row.base_depth_m-row.top_depth_m)/log.at(-1).base_depth_m);
    block.title=row.soil_code+' · '+n(row.top_m)+' to '+n(row.base_m)+' m';
    const select=document.createElement('select');
    select.setAttribute('aria-label','Layer '+(i+1)+' material');
    select.add(new Option('Choose material',''));
    for (const m of project.materials) select.add(new Option(m.name,m.id,false,m.id===row.soil_code));
    select.onchange=()=>{
      block.style.background=project.materials.find(m=>m.id===select.value)?.color || colors[i%colors.length];
      $('mapping-status').textContent='';
    };
    select.onchange();
    selections.push(select);
    return block;
  }));
  $('intervals').innerHTML=table(['Soil','Top depth (m)','Base depth (m)','Top elev. (m)','Base elev. (m)','Model material'],
    log.map(r=>[r.soil_code,...[r.top_depth_m,r.base_depth_m,r.top_m,r.base_m].map(n),'']));
  $('intervals').querySelectorAll('tbody tr').forEach((row,i)=>row.lastChild.append(selections[i]));
  $('bore-project').onclick=()=>{
    try {
      const model=profileProject(project,log,selections.map(s=>s.value),$('datum').value.trim());
      download('trial-horizontal-project',{format:'riverbank-geotechnical-project',project:model,createdAt:new Date().toISOString()});
      $('mapping-status').textContent='Trial project saved. Open in 3D studio to review and run.';
      audit('Exported trial horizontal project',model.name);
    } catch(error) { $('mapping-status').textContent=error.message; }
  };
}
$('hole').onchange=drawBorehole;

for (const key of ['bore','member']) {
  const input=$(key+'-csv'), save=$(key+'-save'), status=$(key+'-status');
  input.value=examples[key][0]+'\n';
  input.oninput=()=>{
    status.textContent=''; save.disabled=true; save.onclick=null;
    if (key==='bore') $('log-panel').hidden=true;
    else $('members').replaceChildren();
  };
  $(key+'-example').onclick=()=>{
    input.value=examples[key].join('\n'); input.oninput();
  };
  $(key+'-file').onchange=async e=>{
    const file=e.target.files[0];
    if (!file) return;
    input.oninput();
    try {
      if (file.size>1_000_000) throw Error('Use files of at most 1 MB.');
      input.value=await file.text();
      input.oninput();
    } catch(error) { status.textContent=error.message; }
    e.target.value='';
  };
  $(key+'-plot').onclick=()=>{
    input.oninput();
    try {
      let result;
      if (key==='bore') {
        logs=boreholes(input.value);
        result={schema:'geoflow-borelogs/1',units:'m',sourceCSV:input.value,records:[...logs.values()].flat()};
        $('hole').replaceChildren(...[...logs.keys()].map(id=>new Option(id,id)));
        drawBorehole();
        $('log-panel').hidden=false;
        status.textContent=logs.size+' borehole(s) · '+result.records.length+' intervals. Elevation = ground − depth.';
      } else {
        result=sectionRegister(project,input.value);
        $('members').innerHTML=table(['Member','Type','Length (m)','Area (m²)','I (m⁴)','EA (N)','EI (N·m²)','Active phases'],
          result.members.map(r=>[r.id,r.type,...[r.length_m,r.A_m2,r.I_m4,r.EA_N,r.EI_Nm2].map(n),r.activePhases.join(', ')]));
        status.textContent=result.analysis;
      }
      save.disabled=false;
      save.onclick=()=>download('geoflow-'+key,{...result,timestamp:new Date().toISOString()});
      audit('Validated '+key+' input',status.textContent);
    } catch(error) {status.textContent=error.message;}
  };
}

import {mountCalculator} from './calculator.mjs';
mountCalculator({audit,table,stats});
