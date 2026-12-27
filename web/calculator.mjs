import {demos,validateDemo,generalModel} from './examples.mjs';
import {extract,balanceCheck,number,csv,vtk,report} from './calculation-results.mjs';
import {trialModel} from './calculation-bank.mjs';

const $=id=>document.getElementById('calc-'+id);

async function local(path,body,signal) {
  const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  if(!(response.headers.get('content-type')||'').includes('application/json')) throw Error('Open http://127.0.0.1:3000 after npm run dev');
  const data=await response.json();
  if(!response.ok)throw Error(data.error);
  return data;
}

function bank(v,signal,progress) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./calculation-bank.mjs',import.meta.url),{type:'module'});
    signal.addEventListener('abort',()=>{worker.terminate();reject(Error('Cancelled'));},{once:true});
    worker.onerror=e=>{worker.terminate();reject(Error(e.message));};
    worker.onmessage=({data})=>{
      if(data.step){progress(data.step);return;}
      worker.terminate();
      if(data.error)reject(Error(data.error));
      else resolve({result:data.result});
    };
    worker.postMessage(v);
  });
}

function save(name,body,type='application/octet-stream'){
  const a=document.createElement('a');
  a.download=name;
  a.href=URL.createObjectURL(body instanceof Blob?body:new Blob([body],{type}));
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

function chart(records,index){
  const canvas=$('plot'), ctx=canvas.getContext('2d');
  const width=Math.min(660, Math.max(300,canvas.clientWidth || 660));
  const left=width<470 ? 82 : 98, right=width-20;
  canvas.width=width*2;
  ctx.setTransform(2,0,0,2,0,0);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,width,316);
  const [current]=records,all=records.flatMap(r=>r.rows);
  const top=Math.max(0,...all.map(row=>row[index]));
  const base=Math.min(0,...all.map(row=>row[index]));
  const scale=(top-base)||1, last=Math.max(...all.map(row=>row[0]));
  const start=current.headers[0]==='stage'?1:0;
  const x=v=>last===start?(left+right)/2:left+(right-left)*(v-start)/(last-start), y=v=>260-199*(v-base)/scale;
  ctx.fillStyle='#143c4a';ctx.font='bold 15px sans-serif';ctx.textAlign='left';
  const title=current.title+' · '+current.headers[index].replaceAll('_',' ');
  ctx.fillText(title,8,25,width-16);
  ctx.font='13px sans-serif';ctx.fillStyle='#5c727b';
  for(let i=0;i<=4;i++) {
    const v=base+scale*i/4;
    ctx.beginPath();ctx.strokeStyle='#dde8ed';
    ctx.moveTo(left,y(v));ctx.lineTo(right,y(v));ctx.stroke();
    ctx.textAlign='right';ctx.fillText(number(v),left-10,y(v)+4,left-14);
  }
  const ticks=current.headers[0]==='stage'?last:5;
  ctx.textAlign='center';
  for(let i=start;i<=ticks;i++)ctx.fillText(number(last*i/ticks),x(last*i/ticks),279);
  ctx.fillText(current.headers[0],(left+right)/2,307);
  for(let j=records.length-1;j>=0;j--){
    const {rows}=records[j];
    ctx.beginPath();ctx.lineWidth=2.8;
    ctx.strokeStyle=ctx.fillStyle=j?'#ce6a28':'#007e73';
    ctx.setLineDash(j?[5,5]:[]);
    for(const row of rows)ctx.lineTo(x(row[0]),y(row[index]));
    ctx.stroke();ctx.setLineDash([]);
    for(const row of rows){
      ctx.beginPath();ctx.arc(x(row[0]),y(row[index]),rows.length>40?2:3.3,0,Math.PI*2);ctx.fill();
    }
    ctx.lineWidth=1;
  }
}

export function mountCalculator({audit,table,stats}) {
  let lang=0,id='clay',current,previous,controller,hasViewer=false;
  const t=(en,th)=>lang?th:en;
  const text=(key,en,th)=>{$(key).textContent=t(en,th);};
  const state=(mode,detail)=>{$('state').dataset.state=mode;$('state').textContent=detail;};
  const form=()=>({id,title:$('title').value.trim(),values:Object.fromEntries(
    Object.keys(demos[id].fields).map(k=>[k,$('value-'+k).valueAsNumber]))});
  function checkedForm(){
    const draft=form();
    if(!draft.title || /[\x00-\x1f]/.test(draft.title))throw Error(t('Project name required','กรุณาตั้งชื่อโครงการ'));
    validateDemo(id,draft.values);
    return draft;
  }
  function draftPanel(){
    try{
      const {values}=checkedForm();
      $('input').querySelector('pre').textContent=JSON.stringify(id==='bank'?trialModel(values):generalModel(id,values),null,2);
    }catch(e){$('input').querySelector('pre').textContent=e.message;}
  }
  function invalidate(){
    if(current)previous=current;
    current=null;
    $('output').hidden=$('export').hidden=true;
    state('draft',t('Run to calculate the current inputs.','กดคำนวณเพื่อวิเคราะห์ข้อมูลล่าสุด'));
    if($('input').open)draftPanel();
  }
  function fields(v={},title){
    const demo=demos[id];
    $('template').value=id;
    $('assist').hidden=id!=='clay';
    $('method').textContent=demo.method;
    $('title').value=title??demo.title[lang];
    $('scope').textContent=demo.scope[lang];
    $('bank-link').hidden=id!=='bank'||!hasViewer;
    $('kind').textContent=id==='bank'?t('Trial inputs','ข้อมูลทดลอง'):t('Synthetic','ข้อมูลสังเคราะห์');
    $('fields').replaceChildren(...Object.entries(demo.fields).map(([key,spec])=>{
      const label=document.createElement('label'),unit=document.createElement('small'),input=document.createElement('input');
      unit.textContent=spec[2];
      Object.assign(input,{id:'calc-value-'+key,type:'number',value:v[key]??spec[3],
        min:spec[4],max:spec[5],step:spec[6]?1:'any',required:true});
      label.append(unit,spec[lang],input);
      return label;
    }));
    if($('input').open)draftPanel();
  }
  function newProject(next,values,title){
    invalidate(); previous=null; id=next;
    fields(values,title);
    audit('Draft',id);
  }
  function draw(){
    const overlay=previous&&$('overlay').checked;
    chart(overlay?[current,previous]:[current],Number($('series').value));
  }
  function show(){
    const {headers,rows,hash,residual,elements,elapsedMs}=current, end=rows.at(-1);
    $('output').hidden=$('export').hidden=false;
    state('solved',t('Converged','ลู่เข้าแล้ว')+' · '+elements+' '+t('elements','เอลิเมนต์')+' · '+rows.length+' '+t('states','สถานะ')+' · '+number(elapsedMs/1000)+' s');
    const label=id==='wall'?t('Wall head','หัวผนัง'):id==='bank'?t('Peak movement','เคลื่อนสูงสุด'):t('Settlement','การทรุดตัว');
    $('stats').innerHTML=stats([[label,number(end[1])+' mm'],[headers[2].replaceAll('_',' '),number(end[2])],
      [t('Max relative residual','เศษเหลือสูงสุด'),residual.toExponential(2)]]);
    $('stats').dataset.final=end[1];
    $('series').replaceChildren(...headers.flatMap((h,i)=>[1,2,5].includes(i)?[new Option(h.replaceAll('_',' '),i)]:[]));
    $('compare').hidden=!previous;
    if(previous){
      const changes=Object.keys(current.values).filter(k=>previous.values[k]!==current.values[k])
        .map(k=>demos[id].fields[k][lang]+' '+previous.values[k]+' → '+current.values[k]);
      $('compare').querySelector('span').textContent=t('Previous','ครั้งก่อน')+' · '+(changes.join(', ')||previous.title);
    }
    $('check').textContent=t('Final state','สถานะสุดท้าย')+' · '+end[0]+' '+headers[0]+' · '+headers[4]+' = '+end[4].toExponential(3)+
      ' · SHA-256 '+hash.slice(0,12)+' · '+t('Dots are solved states. Lines guide the eye. Engineering review required.','จุดคือผลที่คำนวณ เส้นใช้เชื่อมจุด ต้องให้วิศวกรตรวจสอบ');
    const balance=current.balance;
    $('check').textContent+=' '+t('Peak balance error','ความคลาดเคลื่อนสมดุลสูงสุด')+' ('+balance.quantity+') = '+balance.maxAbs.toExponential(3)+' '+balance.unit;
    $('table').innerHTML=table(headers,rows.map(row=>row.map(number)));
    draw();
  }
  function language(){
    $('template').replaceChildren(...Object.entries(demos).map(([k,d],i)=>new Option('0'+(i+1)+'   '+d.title[lang],k)));
    $('template').value=id;
    text('caption','Local solver · Research preview','คำนวณภายในเครื่อง · เพื่อการศึกษา');
    text('heading','Calculation workspace','พื้นที่คำนวณวิศวกรรม');
    text('mcp','Test MCP','ทดสอบ MCP');
    text('assist-button','Fill from text','กรอกจากข้อความ');
    $('assist').querySelector('summary').textContent=t('Consolidation assistant','ผู้ช่วยวิเคราะห์การอัดตัวคายน้ำ');
    $('assist-text').placeholder=t('Describe consolidation','ระบุข้อมูลการอัดตัวคายน้ำ');
    text('label','Project name','ชื่อโครงการ');
    text('run','Run calculation','เริ่มคำนวณ');text('stop','Stop','ยกเลิก');text('reset','Reset','ค่าเริ่มต้น');
    text('save','Save inputs','บันทึกข้อมูล');text('load','Open project','เปิดโครงการ');
    text('summary','Response history','ผลการคำนวณตามขั้น');
    text('bank-link','Compare six S6006 scenarios →','เปรียบเทียบ S6006 ทั้งหกกรณี →');
    $('input').querySelector('summary').textContent=t('Inspect solver inputs','ตรวจสอบข้อมูลนำเข้าของตัวแก้สมการ');
    $('export').querySelector('h2').textContent=t('Calculation report','รายงานผลคำนวณ');
    const nav=document.querySelector('nav [href="#calculate"]');
    nav.lastChild.textContent=nav.title=t('Calculations','การคำนวณ');
    if(location.hash==='#calculate')document.getElementById('route').textContent=nav.title;
    $('form').closest('section').lang=lang?'th':'en';
  }
  $('form').oninput=invalidate;
  $('input').ontoggle=()=>{if($('input').open)draftPanel();};
  $('lang').onchange=()=>{
    const {values,title}=form(),auto=title===demos[id].title[lang];
    lang=Number($('lang').value); language(); fields(values,auto&&!current?undefined:title);
    if(current) show();else invalidate();
  };
  $('template').onchange=()=>newProject($('template').value);
  $('reset').onclick=()=>newProject(id);
  $('save').onclick=()=>{
    try{
      save(id+'-project.json',JSON.stringify({schema:'geoflow-demo/1',...checkedForm()},null,2),'application/json');
    }catch(e){state('error',e.message);}
  };
  $('load').onclick=()=>$('file').click();
  $('file').onchange=async()=>{
    const file=$('file').files[0];$('file').value='';
    if(!file)return;
    try{
      if(file.size>8192)throw Error('Max 8 KiB');
      const project=JSON.parse(await file.text());
      if(controller)return;
      if(project.schema!=='geoflow-demo/1'||typeof project.title!=='string'||project.title.length>80)throw Error('Expected geoflow-demo/1');
      validateDemo(project.id,project.values);
      newProject(project.id,project.values,project.title);
    }catch(e){state('error',e.message);}
  };
  $('stop').onclick=()=>controller?.abort();
  $('form').onsubmit=async e=>{
    e.preventDefault();
    if(controller)return;
    invalidate();
    controller=new AbortController();
    const {signal}=controller, began=performance.now();
    const controls=[...$('form').elements,$('template'),$('lang'),$('load'),$('save'),$('mcp'),$('assist-button')].filter(x=>x!==$('stop'));
    for(const c of controls)c.disabled=true;
    $('stop').hidden=false;
    const steps=[];
    try{
      const input=checkedForm(), label=t('Calculating…','กำลังคำนวณ…');
      state('busy',label);audit('Started',id);
      const {result,model}=id==='bank'?await bank(input.values,signal,step=>{
        steps.push(step);
        state('busy',label+' '+number(step.time)+' d');
      }):await local('solve',{id,values:input.values},signal);
      const hash=result.inputHash??result.sha256??result.provenance.input_sha256;
      current={...input,model,result,hash,...extract(id,result),balance:balanceCheck(id,model,result),version:'7.0.0-rc.1',description:demos[id].scope,
        calculatedAt:result.calculatedAt??result.provenance?.calculatedUTC??new Date().toISOString(),
        elapsedMs:performance.now()-began,solver:result.engine??result.version??result.provenance.solver};
      show();audit('Solved',id+' · '+hash);
    }catch(e){
      invalidate();
      const error=signal.aborted?t('Cancelled','ยกเลิกแล้ว'):e.message;
      audit('Stopped',id+' · '+error);
      state('error',error);
      if(steps.length){
        const record=document.createElement('button');
        record.textContent=t('Save step log','บันทึกขั้นตอน');
        record.onclick=()=>save('bank-failure.json',JSON.stringify({steps,error,model:trialModel(form().values)}));
        $('state').append(' ',record);
      }
    }finally{
      for(const c of controls)c.disabled=false;
      $('stop').hidden=true;
      controller=null;
    }
  };
  $('assist-button').onclick=async()=>{
    try {
      const answer=await local('plan',{instruction:$('assist-text').value});
      if(controller||id!=='clay')return;
      if(answer.status!=='READY'||answer.analysis!=='consolidation'){
        throw Error(t('Specify consolidation. Check','ระบุการอัดตัวคายน้ำ ตรวจสอบ')+' '+[...answer.errors,...answer.missing].join(', '));
      }
      const {H,W,E,nu,k,alpha,storage,q,duration}=answer.parametersSI;
      const values={length:H,width:W,modulus:E/1e6,nu,k,alpha,storage,load:q/1000,days:duration/86400,
        steps:$('value-steps').valueAsNumber,segments:$('value-segments').valueAsNumber};
      validateDemo(id,values);
      invalidate();fields(values,$('title').value);
      state('draft',answer.assumptions.join(' '));
      audit('Assistant','Biot SI parameters extracted. Review required.');
    }catch(e){$('assist-note').textContent=e.message;return;}
    $('assist-note').textContent=t('Check parameters and existing discretization before running.','ตรวจสอบข้อมูล ขนาดเมชและขั้นเวลาก่อนคำนวณ');
  };
  $('mcp').onclick=async()=>{
    $('status').hidden=false;text('status','Connecting…','กำลังเชื่อมต่อ…');
    $('mcp').disabled=true;
    try{
      const {registered,checked}=await local('mcp',{});
      $('status').textContent=t('MCP stdio handshake passed. Registered tools','ทดสอบการเชื่อมต่อ MCP สำเร็จ จำนวนเครื่องมือที่ลงทะเบียน')+' '+registered+' · '+checked;
      audit('MCP stdio',checked);
    }catch(e){$('status').textContent=e.message;}
    finally{$('mcp').disabled=false;}
  };
  $('series').onchange=$('overlay').onchange=draw;
  new ResizeObserver(()=>{
    if(current && !$('output').hidden && $('plot').clientWidth)draw();
  }).observe($('plot'));
  for(const fmt of ['HTML','PDF','DOCX','CSV','JSON','VTK','PNG']){
    const b=document.createElement('button');b.textContent=fmt;
    b.onclick=()=>{
      const filename=id+'-'+current.hash.slice(0,8)+'.'+fmt.toLowerCase();
      if(fmt==='PNG')$('plot').toBlob(blob=>save(filename,blob));
      else if(fmt==='JSON')save(filename,JSON.stringify(current),'application/json');
      else if(fmt==='CSV')save(filename,csv(current),'text/csv');
      else if(fmt==='VTK')save(filename,vtk(current),'text/plain');
      else if(fmt==='DOCX')save(filename,report(current,lang,null,true));
      else{
        chart([current],Number($('series').value));
        const html=report(current,lang,$('plot').toDataURL());
        draw();
        if(fmt==='PDF'){
          const preview=window.open('','_blank');
          if(!preview)return;
          preview.opener=null;
          preview.document.write(html);preview.document.close();
          preview.onload=()=>preview.print();
        }else save(filename,html,'text/html');
      }
      audit('Export',filename);
    };
    $('export').querySelector('.tools').append(b);
  }
  language();newProject(id);
  fetch('./workbench-data/comparison.html',{method:'HEAD'}).then(r=>{
    if(!r.ok)return;
    hasViewer=true;
    $('bank-link').hidden=id!=='bank';
    document.getElementById('comparison-bank-link').hidden=false;
  }).catch(()=>{});
}
