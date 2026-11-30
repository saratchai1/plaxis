/** Visualization only. Between checkpoints never label frames as solved FEM states. */
export function sampleTimeline(states, day, mode='smooth') {
  if(!Array.isArray(states)||states.length<2||states.some((s,i)=>!Number.isFinite(s.time)||(i>0&&s.time<=states[i-1].time))) throw Error('Invalid accepted time checkpoints');
  if(!Number.isFinite(day)||day<states[0].time||day>states.at(-1).time||!['smooth','accepted'].includes(mode)) throw Error('Timeline outside available results');
  let i=states.findLastIndex(s=>s.time<=day+1e-9), a=states[i];
  if(mode==='accepted'||Math.abs(a.time-day)<=1e-9||i===states.length-1) return {index:i,state:a,preview:false};
  const b=states[i+1], t=(day-a.time)/(b.time-a.time), mix=(x,y)=>x+(y-x)*t, blend=(x,y)=>{if(!Array.isArray(x)||!Array.isArray(y)||x.length!==y.length)throw Error('Incompatible timeline fields');return x.map((v,j)=>mix(v,y[j]))};
  const u=blend(a.u,b.u), fields={};
  for(const [key,f] of Object.entries(a.fields)){
    const g=b.fields[key];if(!g||f.basis!==g.basis||f.unit!==g.unit)throw Error('Incompatible timeline fields');
    // Plastic history is never interpolated: the controller uses accepted mode for it.
    if(key==='plastic'||key==='increment'){fields[key]=f;continue;}
    fields[key]={...f,values:blend(f.values,g.values)};
  }
  fields.u={...fields.u,values:Array.from({length:u.length/3},(_,j)=>1000*Math.hypot(u[3*j],u[3*j+1],u[3*j+2]))};
  fields.uy={...fields.uy,values:u.filter((_,j)=>j%3===1).map(v=>1000*v)};
  return {index:i,preview:true,state:{...a,id:'preview-'+day,label:'Day '+day.toFixed(1)+' · INTERPOLATED PREVIEW',time:day,preview:true,between:[a.time,b.time],u,fields,plastic:null,water:mix(a.water,b.water),max:Math.max(...fields.u.values),residual:undefined,desc:'VISUAL INTERPOLATION ONLY · between accepted FEM days '+a.time+' and '+b.time+' · not a solved or equilibrium-verified state; plasticity and export disabled'}};
}

export function installTimeline({getDataset,getIndex,onFrame,canSmooth}) {
  const $=id=>document.getElementById(id), slider=$('timeSlider'), mode=$('timeMode'), play=$('timePlay'), label=$('timeLabel'), speed=$('timeSpeed'), loop=$('timeLoop');
  let frame=null, timer=null, cursor=1, indices=[], start=1,end=30,last=0,accum=0;
  function stop(){if(timer!==null)clearInterval(timer);timer=null;play.textContent='▶ Play';play.setAttribute('aria-pressed','false');}
  function clear(){stop();frame=null;indices=[];}
  function show(day){
    if(!indices.length)return;
    day=Math.min(end,Math.max(start,day));
    const states=getDataset().states, result=sampleTimeline(states,day,mode.value);
    cursor=result.preview?day:result.state.time;frame=result.preview?result.state:null;
    slider.value=String(cursor);label.textContent=result.preview?'Day '+cursor.toFixed(1)+' / '+end+' · VISUAL INTERPOLATION ('+frame.between.join(' → ')+')':'Day '+cursor+' / '+end+' · ACCEPTED FEM CHECKPOINT';
    label.className=result.preview?'warn':'small';onFrame(result.index);
  }
  function reset(){
    clear();const d=getDataset(), s=d.states;
    if(d.kind==='coupled'&&s.every((x,i)=>Number.isFinite(x.time)&&(!i||x.time>s[i-1].time)))indices=s.map((x,i)=>i).filter(i=>s[i].time>=1&&s[i].time<=30);
    $('timeline').hidden=indices.length<2;
    if(indices.length<2){indices=[];return;}
    start=s[indices[0]].time;end=s[indices.at(-1)].time;slider.min=String(start);slider.max=String(end);
    $('timeTicks').textContent='Accepted FEM days: '+indices.map(i=>s[i].time).join(' · ');
    selectStage(getIndex());enforce();
  }
  function selectStage(i){
    stop();frame=null;if(!indices.length)return;
    let t=getDataset().states[i].time;cursor=Math.max(start,Math.min(end,t));slider.value=String(cursor);
    label.textContent='Day '+t+' · ACCEPTED FEM CHECKPOINT'+(t<start||t>end?' (outside playback range)':'');label.className='small';
  }
  function enforce(){if(indices.length&&mode.value==='smooth'&&!canSmooth()){stop();mode.value='accepted';if(frame)show(cursor);$('timeNote').textContent='Plastic points / localization require accepted FEM checkpoints. Smooth preview is unavailable for this field or view.';}else if(indices.length){$('timeNote').textContent=mode.value==='smooth'?'Smooth preview interpolates visual fields only. Intermediate days are NOT new FEM solutions; export disabled on preview frames.':'Only accepted FEM checkpoints. Speed scales checkpoint playback; no interpolated numerical values.';}}
  function seek(day){stop();enforce();show(day);}
  function step(dir){stop();enforce();const s=getDataset().states, next=dir>0?indices.find(i=>s[i].time>cursor+1e-9):[...indices].reverse().find(i=>s[i].time<cursor-1e-9);if(next!==undefined)show(s[next].time);}
  function tick(){
    let now=performance.now(), dt=Math.min(.25,(now-last)/1000);last=now;
    const rate=Number(speed.value);
    if(mode.value==='smooth')show(Math.min(end,cursor+dt*2*rate));
    else{accum+=dt*rate;if(accum<.8)return;accum=0;const s=getDataset().states, next=indices.find(i=>s[i].time>cursor+1e-9);if(next!==undefined)show(s[next].time);}
    if(cursor>=end-1e-9){if(loop.checked)show(start);else stop();}
  }
  play.onclick=()=>{if(timer!==null){stop();return;}if(!indices.length)return;enforce();if(cursor>=end-1e-9||getDataset().states[getIndex()].time<start)show(start);last=performance.now();accum=0;timer=setInterval(tick,100);play.textContent='❚❚ Pause';play.setAttribute('aria-pressed','true');};
  slider.oninput=()=>seek(Number(slider.value));mode.onchange=()=>{stop();enforce();if(indices.length)show(cursor);};
  $('timeReset').onclick=()=>seek(start);$('timePrev').onclick=()=>step(-1);$('timeNext').onclick=()=>step(1);
  return {get frame(){return frame},get playing(){return timer!==null},get day(){return cursor},clear,reset,selectStage,enforce,stop};
}
