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
  const $=id=>document.getElementById(id), slider=$('timeSlider'), play=$('timePlay'), label=$('timeLabel'), speed=$('timeSpeed'), loop=$('timeLoop');
  let frame=null, timer=null, cursor=1, indices=[], start=1, end=30, last=0, endpointElapsed=0, phase='ready';

  function controls(){
    const blocked=!indices.length||!canSmooth();
    play.disabled=slider.disabled=$('timeReset').disabled=blocked;
    $('timePrev').disabled=blocked||cursor<=start;
    $('timeNext').disabled=blocked||cursor>=end;
    play.textContent=timer!==null?'❚❚ Pause':phase==='paused'?'▶ Resume':phase==='complete'?'↻ Replay 1 → 30':'▶ Play 1 → 30';
    play.setAttribute('aria-pressed',String(timer!==null));
  }
  function stop(nextPhase='ready'){
    if(timer!==null)clearInterval(timer);
    timer=null;phase=nextPhase;controls();
  }
  function clear(){stop();frame=null;indices=[];controls();}
  function describe(s){
    slider.value=String(Math.max(start,Math.min(end,cursor)));
    label.textContent='Day '+(Number.isInteger(cursor)?cursor:cursor.toFixed(1))+' / '+end;
    const detail=$('timeFrameLabel');
    if(detail){
      detail.textContent=s.preview?'Visual interpolation · between saved FEM days '+s.between.join(' → '):'Saved FEM result · day '+s.time+(s.time<start||s.time>end?' (outside animation range)':'');
      detail.className=s.preview?'small preview-label':'small';
    }
    controls();
  }
  function show(day,acceptedOnly=false){
    if(!indices.length)return;
    day=Math.min(end,Math.max(start,day));
    const result=sampleTimeline(getDataset().states,day,acceptedOnly?'accepted':'smooth');
    cursor=result.preview?day:result.state.time;frame=result.preview?result.state:null;
    describe(result.state);onFrame(result.index);
  }
  function reset(){
    clear();const d=getDataset(),s=d.states;
    if(d.kind==='coupled'&&s.every((x,i)=>Number.isFinite(x.time)&&(!i||x.time>s[i-1].time)))indices=s.map((x,i)=>i).filter(i=>s[i].time>=1&&s[i].time<=30);
    // This player promises a complete day 1–30 sequence, never extrapolated time.
    if(indices.length<2||s[indices[0]].time!==1||s[indices.at(-1)].time!==30)indices=[];
    $('timeline').hidden=!indices.length;
    if(!indices.length){controls();return;}
    start=1;end=30;slider.min=String(start);slider.max=String(end);
    $('timeTicks').textContent='1 → 2 → 3 → … → 30 days · saved FEM results: '+indices.map(i=>s[i].time).join(', ');
    show(start);enforce();
  }
  function selectStage(i){
    stop();frame=null;if(!indices.length)return;
    const s=getDataset().states[i];cursor=s.time;describe(s);
  }
  function enforce(){
    if(!indices.length)return;
    if(!canSmooth()){
      stop();if(frame)show(cursor,true);
      $('timeNote').textContent='Day-by-day animation is paused for plastic history or localization. Select displacement, pressure or another continuous field, turn off plastic points and leave volume view to enable Play. Saved FEM states remain available in the stage selector.';
    }else{
      $('timeNote').textContent='Play starts at day 1 and runs continuously to day 30. Pause / Resume continues from the same time. 1× = 1 day per second. Between saved results the moving image is visual interpolation, not a new FEM solution; probe and export are disabled for those frames.';
    }
    controls();
  }
  function seek(day){
    stop();enforce();if(!indices.length||!canSmooth())return;
    show(day);phase=cursor>=end?'complete':'ready';controls();
  }
  function step(dir){
    seek(dir>0?Math.floor(cursor+1e-9)+1:Math.ceil(cursor-1e-9)-1);
  }
  function tick(){
    if(!canSmooth()){enforce();return;}
    const now=performance.now(),dt=Math.max(0,Math.min(.25,(now-last)/1000));last=now;
    const rate=Number(speed.value)||1;
    if(cursor>=end){
      if(!loop.checked){stop('complete');return;}
      endpointElapsed+=dt*rate;
      // Paint the final frame before looping; do not overwrite day 30 in the same tick.
      if(endpointElapsed>=.6){show(start);endpointElapsed=0;}
      return;
    }
    // Render every integer day, even after a slow frame or at 4× playback speed.
    const nextDay=Math.floor(cursor+1e-9)+1;
    let next=Math.min(end,nextDay,cursor+dt*rate);
    if(Math.abs(next-Math.round(next))<1e-9)next=Math.round(next);
    show(next);
    if(cursor===end){endpointElapsed=0;if(!loop.checked)stop('complete');}
  }
  play.onclick=()=>{
    if(timer!==null){stop('paused');return;}
    enforce();if(!indices.length||!canSmooth())return;
    // A fresh Play always means the full sequence; only Resume keeps a paused time.
    if(phase!=='paused'||cursor>=end)show(start);
    phase='playing';last=performance.now();endpointElapsed=0;
    timer=setInterval(tick,50);controls();
  };
  slider.oninput=()=>seek(Number(slider.value));
  $('timeReset').onclick=()=>seek(start);$('timePrev').onclick=()=>step(-1);$('timeNext').onclick=()=>step(1);
  return {get frame(){return frame},get playing(){return timer!==null},get day(){return cursor},clear,reset,selectStage,enforce,stop};
}
