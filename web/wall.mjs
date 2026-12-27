const $=id=>document.getElementById(id), day=86400;
const base=await (await fetch('./wall-default.json')).json();
const clone=structuredClone;
let model=clone(base),lang='th',result=null,index=0,stage=1,field='profile',zoom=true,scale=0,run=null,timer;
const t=(th,en)=>lang==='th'?th:en;
const f=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const colors=['#caae87','#839db4','#9c8991','#dcc685','#aa919a','#cfa56d','#928992','#c09b64'];
const btn=(id,text,cls='')=>'<button type="button" id="'+id+'" class="'+cls+'">'+text+'</button>';
function bind(id,fn){if($(id))$(id).onclick=fn}
function download(name,data,type='application/json'){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
const at=(o,path)=>path.split('.').reduce((a,k)=>a[k],o);
function input(path,label,unit='',factor=1){
 const val=at(model,path);
 return '<label>'+esc(label)+' '+unit+'<input type="number" step="any" data-path="'+path+'" data-factor="'+factor+'" value="'+(val==null?'':Number((val/factor).toPrecision(8)))+'"></label>'
}
function table(head,rows){return '<div class="scroll"><table><thead><tr>'+head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function stop(){clearInterval(timer);timer=null}
function invalidate(){
 stop();run?.abort();run=null;result=null;field='profile';scale=0;index=0;
 $('outputs').innerHTML='';$('audit').innerHTML='';$('notice').textContent='';
 // RESET_ALTERNATIVES
 status('ready');
}
function status(kind,message=''){
 $('status').className=kind==='error'?'err':'tag';$('status').dataset.state=kind;
 $('status').textContent=message||({ready:t('แบบร่าง','Draft'),busy:t('กำลังคำนวณ…','Solving…'),done:t('คำนวณแล้ว','Solved')})[kind];
 $('solve').disabled=kind==='busy';$('cancel').hidden=kind!=='busy';
}
function update(el){
 const parts=el.dataset.path.split('.'),k=parts.pop(),o=at(model,parts.join('.'));
 if(el.value===''&&['insideHead','surcharge','bottomHead'].includes(k))delete o[k];else if(el.value==='')o[k]=null;else o[k]=el.valueAsNumber*Number(el.dataset.factor);
 invalidate();refresh();
}
function editor(){
 const w=(k,label,unit='m',factor=1)=>input('wall.'+k,label,unit,factor);
 $('editor').innerHTML='<h2>'+t('01　หน้าตัด','01　Section')+'</h2><div class="grid">'+
 w('height',t('ความสูง','Height'))+w('depth',t('ฝังลึก','Depth'))+w('width',t('กว้างฐาน','Width'))+w('baseThickness',t('หนาฐาน','Thickness'))+
 w('friction','μ','')+input('mesh.reach',t('ขอบเขต','Reach'),'m')+'</div>'+
 '<details><summary>'+t('วัสดุและรอยต่อ','Structure & contact')+'</summary><div class="grid">'+w('E','E','GPa',1e9)+w('area','A','m²')+w('inertia','I','m⁴')+w('unitWeight','γ','kN/m³',1000)+w('kn','kn','MN/m³',1e6)+w('kt','kt','MN/m³',1e6)+'</div></details>'+
 '<h3>'+t('ชั้นดินจากบนลงล่าง','Layers from grade')+'</h3>'+model.layers.map((l,i)=>{
 const p='layers.'+i+'.',a=l.material;
 return '<details data-layer="'+i+'"><summary><i class="dot" style="background:'+colors[i%8]+'"></i>L'+(i+1)+' · '+esc(a.law.replaceAll('_',' '))+'</summary><div class="grid">'+input(p+'bottom',t('ลึกถึง','Bottom'),'m')+input(p+'saturatedWeight','γsat','kN/m³',1000)+
 Object.keys(a).filter(k=>!['law','k','alpha','initialPressure'].includes(k)).map(k=>{
 const stress=['E','E50Ref','EoedRef','EurRef','pRef','pc','c'].includes(k);
 return input(p+'material.'+k,k,stress?'kPa':['phi','psi'].includes(k)?'°':'',stress?1000:1);
 }).join('')+input(p+'material.k.0','kx','m/s')+input(p+'material.k.1','ky','m/s')+'</div><div class="row"><button data-split="'+i+'">'+t('แบ่งชั้น','Split')+'</button><button data-remove="'+i+'">'+t('ลบ','Delete')+'</button></div></details>'
 }).join('')+'<details><summary>Mesh</summary><div class="grid">'+['side','base','vertical'].map(k=>input('mesh.'+k,k)).join('')+'</div></details><div id="phases"></div>';
 $('editor').oninput=e=>{if(e.target.dataset.path)update(e.target)};
 $('editor').onclick=e=>{
 const d=e.target.dataset;
 if(d.split!=null&&model.layers.length<12){
 const i=+d.split,l=clone(model.layers[i]);l.bottom=((model.layers[i-1]?.bottom??model.wall.depth)+l.bottom)/2;model.layers.splice(i,0,l);
 }else if(d.remove!=null&&model.layers.length>1)model.layers.splice(+d.remove,1);else return;
 invalidate();editor();refresh();
 };
 phases();
}
function phases(){
 const s=model.stages[stage],prefix='stages.'+stage+'.';
 const field=(k,n,u,factor=1)=>input(prefix+k,n,u,factor);
 $('phases').innerHTML='<h3>'+t('02　ขั้นก่อสร้างและน้ำ','02　Stages & water')+'</h3><label>'+t('แก้ขั้นที่','Edit stage')+'<select id="phase">'+model.stages.map((v,i)=>'<option value="'+i+'" '+(i===stage?'selected':'')+'>'+(i+1)+' · '+(i?t('ขั้นโหลด','Load'):t('ก่อสร้าง','Construction'))+'</option>').join('')+'</select></label><div class="grid">'+
 field('duration',t('ระยะ','Time'),t('วัน','days'),day)+field('steps',t('ขั้นย่อย','Steps'),'')+
 (stage?field('head',t('นอก','Outside'),'m')+field('insideHead',t('ใน','Inside'),'m')+field('surcharge',t('น้ำหนักเพิ่ม','Surcharge'),'kPa',1000):'')+
 field('bottomHead',t('น้ำขอบล่าง','Basal head'),'m')+'</div><p class="note">'+t('ว่าง = ฐานทึบน้ำ · โหลดเสริมและน้ำด้านในเริ่มที่ศูนย์ในแต่ละขั้นถ้าเว้นว่าง','Blank basal head seals base. Missing interior depth and surcharge default to zero per stage.')+'</p>'+
 (stage?'<label><input type="checkbox" id="ramp" '+(s.ramp?'checked':'')+'> '+t('เพิ่มหรือลดเชิงเส้น','Linear ramp')+'</label>':'')+'<div class="row">'+btn('add',t('＋ เพิ่มขั้น','＋ Insert'))+(stage?btn('drop',t('ลบขั้น','Delete')):'')+'</div>'+
 '<label><input type="checkbox" id="static" '+(model.staticCheck?'checked':'')+'> '+t('ตรวจสมดุลสถิตขั้นสุดท้าย','Final static check')+'</label>'+
 '<label><input type="checkbox" id="search" '+(model.failureSearch?'checked':'')+'> '+t('ลดกำลังและตรวจโซนเฉือน','Reduction & shear zones')+'</label>'+
 (model.failureSearch?'<div class="grid">'+Object.keys(model.failureSearch).map(k=>input('failureSearch.'+k,k)).join('')+'</div>':'');
 $('phase').onchange=e=>{stage=+e.target.value;phases();if(result)index=result.states.findLastIndex(v=>v.stage===stage);refresh()};
 if(stage)$('ramp').onchange=e=>{s.ramp=e.target.checked;invalidate();refresh()};
 $('static').onchange=e=>{model.staticCheck=e.target.checked;invalidate();refresh()};
 $('search').onchange=e=>{
 if(e.target.checked)model.failureSearch={maximum:3,step:.5,tolerance:.025,drift:.01,localization:.0001};else delete model.failureSearch;
 invalidate();phases();refresh();
 };
 $('add').disabled=model.stages.length>=16;
 bind('add',()=>{model.stages.splice(stage+1,0,clone(s));stage++;invalidate();phases();refresh()});
 bind('drop',()=>{model.stages.splice(stage,1);stage--;invalidate();phases();refresh()});
}
function timeline(){
 const states=result?.states;
 $('timeline').innerHTML='<div class="row">'+model.stages.map((v,i)=>'<button data-stage="'+i+'" class="'+(i===(states?.[index]?.stage??stage)?'active':'')+'">'+(i+1)+' · '+f(v.duration/day,1)+t(' วัน',' d')+'</button>').join('')+'</div>'+
 (states?'<input aria-label="Time" id="time" type="range" min="0" max="'+(states.length-1)+'" value="'+index+'"><div class="row">'+btn('play',timer?'Ⅱ':'▶')+'<b>'+t('วันที่ ','Day ')+f(states[index].time/day,2)+'</b>　 H '+f(states[index].head)+' / '+f(states[index].insideHead)+' m　 q '+f(states[index].surcharge/1000)+' kPa</div>':'<p class="note">'+t('เลือกขั้นเพื่อแก้ระดับน้ำและน้ำหนักบรรทุก','Select a stage to edit water and load')+'</p>');
 $('timeline').onclick=e=>{if(e.target.dataset.stage!=null){stop();stage=+e.target.dataset.stage;phases();if(states)index=states.findLastIndex(s=>s.stage===stage);refresh()}};
 if(states){
 $('time').oninput=e=>{stop();index=+e.target.value;refresh(true)};
 $('time').onchange=()=>refresh();
 bind('play',()=>{if(timer){stop();refresh();return}timer=setInterval(()=>{index=(index+1)%states.length;refresh()},600);refresh()});
 }
}
function geometry(){
 const w=model.wall,b=w.width,h=w.height,d=w.depth;
 const extent=zoom?Math.max(b+2,4):model.mesh.reach;
 const depth=zoom?Math.max(d+2.5,4):model.layers.at(-1).bottom;
 const sx=748/(2*extent+b),sy=347/(depth+h+1);
 return {x:u=>60+(extent+u)*sx,y:v=>32+(h+1-v)*sy,sx,sy,b,h,d,extent,depth}
}
function scene(){
 const {x,y,sx,sy,b,h,d,extent,depth}=geometry();
 const state=result?.states[index],s=state||model.stages[stage],water=s.head||0,inside=s.insideHead||0;
 let svg='<svg viewBox="0 0 860 420" role="img" aria-label="Section" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="window"><rect x="60" y="30" width="748" height="350"/></clipPath></defs><g clip-path="url(#window)">';
 const rect=(l,top,r,bot,c)=>'<rect x="'+x(l)+'" y="'+y(top)+'" width="'+(r-l)*sx+'" height="'+Math.max(0,(top-bot)*sy)+'" fill="'+c+'"/>';
 const text=(u,v,label,fill='#173d4e',anchor='start')=>'<text x="'+u+'" y="'+v+'" fill="'+fill+'" font-size="14" text-anchor="'+anchor+'">'+esc(label)+'</text>';
 let z=0;
 for(const [i,l] of model.layers.entries()){
 svg+=rect(-extent,-z,b+extent,-l.bottom,colors[i%8]);
 if((l.bottom-z)*sy>19)svg+=text(80,y(-z)+18,'L'+(i+1)+'　'+f(l.bottom)+' m');
 z=l.bottom;
 }
 svg+=rect(0,0,b,-d,'#f6fafb')+rect(-extent,inside,0,0,'#75c8ea')+rect(0,water,b+extent,0,'#75c8ea');
 if(water)svg+=text(792,y(water)-8,'H '+f(water)+' m','#096287','end');
 // FIELDS
 svg+=rect(0,h,Math.min(model.wall.area,b),-d,'#30495b')+rect(0,-d+model.wall.baseThickness,b,-d,'#30495b');
 svg+='</g>';
 for(let k=0;k<=depth;k+=depth>12?5:1)svg+=text(51,y(-k)+5,-k+' m','#537184','end');
 svg+=text(60,19,t('รูปตัด · ขยายแกนตามกรอบ','Section · axes scaled independently'))+text(808,19,'B '+f(b)+' m　 H '+f(h)+' m','#006c65','end');
 svg+=text(60,402,'−'+f(extent,1)+' m')+text(808,402,'+'+f(extent+b,1)+' m','#173d4e','end');
 const handle=(k,u,v)=>'<circle data-drag="'+k+'" cx="'+x(u)+'" cy="'+y(v)+'" r="8" stroke="white" stroke-width="2" fill="#00776b"/>';
 if(!state){
 svg+=handle('width',b,-d)+handle('height',0,h)+handle('depth',0,-d);
 model.layers.forEach((l,i)=>{if(l.bottom<=depth)svg+=handle('bottom'+i,b+extent*.8,-l.bottom)});
 }
 $('scene').innerHTML=svg+'</svg>';
 $('scene').onpointerdown=e=>{
 const k=e.target.dataset.drag;if(!k)return;
 const a=e.currentTarget,ctm=a.firstChild.getScreenCTM().inverse(),point=ev=>new DOMPoint(ev.clientX,ev.clientY).matrixTransform(ctm);
 const start=point(e);a.setPointerCapture(e.pointerId);
 const path=k.startsWith('bottom')?'layers.'+k.slice(6)+'.bottom':'wall.'+k;
 const val=at(model,path),el=document.querySelector('[data-path="'+path+'"]');
 a.onpointermove=ev=>{const p=point(ev);el.value=f(Math.max(.05,val+(k==='width'?(p.x-start.x)/sx:(k==='height'?-1:1)*(p.y-start.y)/sy)));update(el)};
 a.onlostpointercapture=()=>{a.onpointermove=null};
 };
}
function refresh(scrub=false){
 if(!scrub)timeline();
 $('tools').innerHTML=btn('zoom',zoom?t('เต็มหน้าตัด','Full depth'):t('ขยายฐาน','Footing'))+'<span id="fields"></span>';
 bind('zoom',()=>{zoom=!zoom;refresh()});
 $('legend').textContent=t('ลากจุดสีเขียวเพื่อแก้รูปตัด · x ขวา y ขึ้น','Drag handles to edit · x right, y up');
 $('facts').innerHTML='<h2>'+t('ข้อมูลโครงการ','Project')+'</h2><small>'+t('ความกว้างฐาน','Base width')+'</small><output>'+f(model.wall.width)+' m</output><small>'+t('ชั้นดิน','Layers')+'</small><output>'+model.layers.length+'</output><p class="note">'+t('ต้นแบบนวนคร BH-3 · ค่าชั้นดินบางส่วนเป็นค่าประมาณ ตรวจสอบก่อนใช้','Nava Nakorn BH-3 template · includes assumed soil inputs. Check before use.')+'</p>';
 // RESULTS
 scene();
}
async function calculate(m,signal){
 const resp=await fetch('/api/wall',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:m}),signal});
 const r=await resp.json();if(!resp.ok)throw Error(r.error);
 return r;
}
async function solve(){
 invalidate();
 const ctrl=new AbortController();run=ctrl;status('busy');
 try{
 const r=await calculate(model,ctrl.signal);if(run!==ctrl)return;
 result=r;index=r.states.length-1;status('done');refresh();
 }catch(e){if(run===ctrl)status('error',e.message)}finally{if(run===ctrl)run=null}
}
function render(){
 document.documentElement.lang=lang;
 $('actions').innerHTML=btn('lang',t('EN','ไทย'))+btn('reset',t('เริ่มใหม่','Reset'))+btn('load',t('เปิด','Open'))+btn('save',t('บันทึก','Save'))+btn('cancel',t('ยกเลิก','Cancel'))+btn('solve',t('▶ คำนวณ','▶ Solve'),'primary');
 $('title').innerHTML='<div><h1>'+t('กำแพงป้องกันน้ำท่วม','Flood wall')+'</h1><small>Plane strain · SI · '+t('ต้นแบบนวนคร','Nava Nakorn template')+'</small></div><span id="status" role="status"></span>';
 $('foot').textContent=t('ใช้ศึกษาทางเลือกเท่านั้น · ยังไม่มีการรับรองความปลอดภัยหรือ Global FS','For comparative studies only · No design approval or verified global FS');
 $('agent').innerHTML='<div id="notice"></div>';
 bind('lang',()=>{lang=lang==='th'?'en':'th';render()});
 bind('solve',solve);bind('cancel',()=>{invalidate();refresh()});
 bind('reset',()=>{invalidate();model=clone(base);stage=1;render()});
 bind('save',()=>download('wall.json',JSON.stringify(model,null,2)));bind('load',()=>$('open').click());
 $('open').onchange=async e=>{
 try{const m=JSON.parse(await e.target.files[0].text());validateProject(m);invalidate();model=m;stage=0;render()}
 catch(err){status('error',err.message)}finally{e.target.value=''}
 };
 editor();refresh();status(run?'busy':result?'done':'ready');
 // ASSISTANT
}
function validateProject(m){
 if(m?.analysis!=='flood_wall'||m.units!=='SI'||!m.wall||!m.mesh||!Array.isArray(m.stages)||!m.stages.length||m.stages.length>16||!Array.isArray(m.layers)||!m.layers.length||m.layers.length>12||m.layers.some(l=>!['mohr_coulomb','hardening_soil','soft_soil'].includes(l?.material?.law)||!Array.isArray(l.material.k)))throw Error(t('ไฟล์โครงการไม่ถูกต้อง','Invalid project'));
 for(const l of m.layers)for(const k of Object.keys(l.material))if(!/^[a-zA-Z][a-zA-Z0-9]*$/.test(k))throw Error('Invalid key');
 const check=v=>{if(v&&typeof v==='object')Object.values(v).forEach(check);else if(typeof v==='string'&&!/^[a-zA-Z_]+$/.test(v))throw Error('Invalid field')};
 check(m);
}
render();
