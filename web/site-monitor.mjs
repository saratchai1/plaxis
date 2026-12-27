// Inline observations only. The browser never asks the server to open a user path.
const labels = {
  title: ['Compare instruments', 'เปรียบเทียบกับข้อมูลเครื่องมือวัด'],
  site: ['Site code', 'รหัสพื้นที่'], datum: ['Vertical datum', 'หมุดอ้างอิงระดับ'],
  epoch: ['Start time (UTC)', 'เวลาเริ่มต้น (UTC)'],
  settlementID: ['Surface plate ID', 'รหัสแผ่นวัดที่ผิวดิน'],
  pressureID: ['Base piezometer ID', 'รหัสเครื่องวัดแรงดันน้ำที่ฐาน'],
  template: ['Blank CSV', 'แบบฟอร์ม CSV'], open: ['Compare CSV', 'เปรียบเทียบ CSV'],
  save: ['Save comparison', 'บันทึกผลเปรียบเทียบ'],
  scope: ['Use authorized data only. Fill value and positive uncertainty in the stated units. Classify every row as SYNTHETIC or MEASURED_FIELD. Exact station, datum and times are required. Only validation rows are scored.',
    'ใช้เฉพาะข้อมูลที่ได้รับอนุญาต กรอกค่าและความไม่แน่นอนที่เป็นบวกตามหน่วยที่ระบุ กำหนดทุกแถวเป็น SYNTHETIC หรือ MEASURED_FIELD ตำแหน่ง หมุดระดับ และเวลาต้องตรงกัน คำนวณสถิติเฉพาะแถว validation'],
  bad: ['Check instrument IDs, start time, sample spacing and CSV size.', 'ตรวจรหัสเครื่องมือ เวลาเริ่มต้น ระยะเวลาต่อขั้น และขนาด CSV'],
  busy: ['Recomputing the model and matching times…','กำลังคำนวณแบบจำลองซ้ำและจับคู่เวลา…'],
  notice: ['User-declared source. No design approval.', 'แหล่งข้อมูลระบุโดยผู้ใช้ ไม่ใช่การอนุมัติแบบ'],
  failed: ['Comparison rejected','ปฏิเสธการเปรียบเทียบ'],
};
const say = key => labels[key][document.documentElement.lang === 'th' ? 1 : 0];
const fields = ['site','datum','epoch','settlementID','pressureID'];
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const limit = 256 * 1024;

export function template(result, metadata) {
  const {site,datum,epoch,settlementID,pressureID} = metadata;
  const start=Date.parse(epoch);
  if(![site,datum,settlementID,pressureID].every(s=>typeof s==='string'&&idPattern.test(s))
    ||settlementID===pressureID||!Number.isFinite(start)||result.history.length<2)throw Error('metadata');
  const rows=['site,datum,instrument,x_m,y_m,z_m,quantity,timestamp,unit,value,uncertainty,split,classification'];
  for(const row of result.history){
    const elapsed=Math.round(row.time*1000);
    if(Math.abs(row.time-elapsed/1000)>1e-9)throw Error('Template requires millisecond alignment');
    const timestamp=new Date(start+elapsed).toISOString();
    if(timestamp.length!==24)throw Error('Time range');
    for(const [i,code,quantity,unit] of [[0,settlementID,'settlement','mm'],[1,pressureID,'excess_pressure','kPa']]){
      const [x,y,z=0]=result.observations[i];
      rows.push([site,datum,code,x,y,z,quantity,timestamp,unit,'','','validation',''].join(','));
    }
  }
  const csv=rows.join('\r\n')+'\r\n';
  if(new TextEncoder().encode(csv).length>limit)throw Error('Too many observations');
  return csv;
}

export function instrumentPanel(host,getPacket,save){
  let controller,report,generation=0;
  const get=k=>document.getElementById('monitor-'+k);
  const defaults=['DEMO-01','SYNTHETIC-LOCAL-01','2030-01-01T00:00','SP-01','P-01'];
  // Only known, static field names go into HTML. User values are applied as properties.
  host.innerHTML='<summary></summary><div class="monitor-fields">'+fields.map(k=>
    '<label><span></span><input id="monitor-'+k+'" '+(k==='epoch'?'type="datetime-local" step="1"':'maxlength="64"')+'></label>'
  ).join('')+'</div><p class="caption"></p><div class="monitor-actions">'+
    '<button id="monitor-template"></button><button id="monitor-open"></button><input id="monitor-file" type="file" accept=".csv" hidden>'+
    '<button id="monitor-save" disabled></button></div><p role="status" id="monitor-message"></p><div id="monitor-stats"></div>';
  function clear(){
    generation++;
    controller?.abort();
    controller=null;
    report=null;
    get('open').disabled=false;
    get('save').disabled=true;
    get('stats').replaceChildren();
    get('message').textContent='';
  }
  function translate(){
    host.querySelector('summary').textContent=say('title');
    host.querySelector('p.caption').textContent=say('scope');
    fields.forEach(k=>get(k).previousElementSibling.textContent=say(k));
    for(const name of ['template','open','save'])get(name).textContent=say(name);
    if(report)display(report);
  }
  function display(r){
    get('stats').replaceChildren();
    get('message').textContent=r.classification+' · '+say('notice');
    for(const ch of r.channels){
      const item=document.createElement('p');
      const factor=ch.unit==='Pa'?0.001:1000;
      item.textContent=ch.instrument+' · n='+ch.samples+' · RMSE '+(ch.rmse*factor).toPrecision(5)+' · MAE '+
        (ch.mae*factor).toPrecision(5)+' · Bias '+(ch.bias*factor).toPrecision(5)+(ch.unit==='Pa'?' kPa':' mm');
      get('stats').append(item);
    }
  }
  fields.forEach((k,i)=>{get(k).value=defaults[i];get(k).oninput=clear;});
  function metadata(){
    const meta=Object.fromEntries(fields.map(k=>[k,get(k).value]));
    meta.epoch=new Date(meta.epoch+'Z').toISOString();
    return meta;
  }
  get('template').onclick=()=>{
    try{save('observations.csv',template(getPacket().result,metadata()),'text/csv;charset=utf-8');}
    catch{get('message').textContent=say('bad');}
  };
  get('open').onclick=()=>get('file').click();
  get('save').onclick=()=>{if(report)save('comparison.json',JSON.stringify(report,null,2));};
  get('file').onchange=async e=>{
    const file=e.target.files[0],packet=getPacket();
    e.target.value='';
    if(!file||!packet)return;
    clear();
    const token=generation;
    try{
      if(file.size>limit)throw Error(say('bad'));
      get('open').disabled=true;
      get('message').textContent=say('busy');
      const observations=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      if(generation!==token)return;
      controller=new AbortController();
      const response=await fetch('/api/site-monitor',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...metadata(),observations,model:packet.model}),signal:controller.signal});
      const data=await response.json();
      if(generation!==token)return;
      if(!response.ok)throw Error(data.error);
      if(data.modelSha256!==packet.result.sha256||data.predictionSource!=='GEOFLOW_FEM'||
          data.designApproval!==false||data.scoredSplit!=='validation'||data.channels?.length!==2)throw Error('Provenance');
      display(data);
      report=data;
      get('save').disabled=false;
    }catch(err){
      if(generation===token)get('message').textContent=say('failed')+' · '+err.message;
    }finally{if(generation===token){get('open').disabled=false;controller=null;}}
  };
  translate();
  return {clear,translate};
}
