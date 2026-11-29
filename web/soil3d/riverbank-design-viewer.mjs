/** Static offline evidence report. All numerical values come from the
 * supplied computed review; no hard-coded claim of design compliance. */
import {RIVERBANK_REVIEW_VERSION} from './riverbank-design-review.mjs';
const esc=v=>String(v??'—').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const fmt=(v,n=4)=>Number.isFinite(v)?v.toFixed(n):'—';
const sci=v=>Number.isFinite(v)?v.toExponential(3):'—';
function table(headers,rows){return '<div class="scroll"><table><thead><tr>'+headers.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
function graph(lines,{xLabel,yLabel}){
 const X=lines.flatMap(l=>l.points.map(p=>p[0])),Y=lines.flatMap(l=>l.points.map(p=>p[1]));
 if(!X.length||!Y.length||![...X,...Y].every(Number.isFinite))return '<p>ไม่มีข้อมูลกราฟ</p>';
 const W=760,H=300,L=62,R=22,T=18,B=51,x0=Math.min(...X),x1=Math.max(...X),y0=Math.min(...Y),y1=Math.max(...Y),dx=x1-x0||1,dy=y1-y0||1;
 const px=x=>L+(x-x0)/dx*(W-L-R),py=y=>H-B-(y-y0)/dy*(H-T-B);
 let grid='';
 for(let i=0;i<=5;i++){
  const x=x0+dx*i/5,y=y0+dy*i/5;
  grid+='<line x1="'+px(x)+'" x2="'+px(x)+'" y1="'+T+'" y2="'+(H-B)+'" stroke="#e2e8f0"/><text x="'+px(x)+'" y="'+(H-B+18)+'" text-anchor="middle">'+fmt(x,2)+'</text>';
  grid+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+py(y)+'" y2="'+py(y)+'" stroke="#e2e8f0"/><text x="'+(L-9)+'" y="'+(py(y)+4)+'" text-anchor="end">'+fmt(y,2)+'</text>';
 }
 const colors=['#0f766e','#1d4ed8','#b45309','#7c3aed'];
 const paths=lines.map((l,i)=>'<polyline fill="none" stroke="'+colors[i%4]+'" stroke-width="2.4" points="'+l.points.map(p=>px(p[0])+','+py(p[1])).join(' ')+'"/>').join('');
 return '<svg role="img" aria-label="'+esc(xLabel+' / '+yLabel)+'" viewBox="0 0 '+W+' '+H+'"><g font-size="11" fill="#475569">'+grid+'</g>'+paths+'<g fill="#334155" font-size="12"><text x="'+(L+(W-L-R)/2)+'" y="'+(H-9)+'" text-anchor="middle">'+esc(xLabel)+'</text><text transform="translate(14 '+((H-B+T)/2)+') rotate(-90)" text-anchor="middle">'+esc(yLabel)+'</text></g></svg><div class="legend">'+lines.map((l,i)=>'<span><i style="background:'+colors[i%4]+'"></i>'+esc(l.label)+'</span>').join('')+'</div>';
}
const state=v=>v.status==='blocked'?'รอข้อมูล':'คำนวณตามอินพุต (screening)';
function inputsTable(entries){
 return table(['รายการ','สถานะ','ผล / ข้อมูลที่ขาด'],entries.map(([label,r,value])=>[label,state(r),r.status==='blocked'?r.missing.join(', '):value]));
}
export function renderRiverbankReview(r){
 if(r?.version!==RIVERBANK_REVIEW_VERSION||r.readiness?.readyForDesign!==false)throw Error('Invalid review report');
 const p=r.stability.trialModel,sc=r.stability.cases.find(c=>c.id==='drawdown'),b=sc?.best,geo=r.source.geometry,trial=r.structural.trialBF1;
 const sectionGraph=b?graph([
  {label:'Ground profile (trial)',points:[[-8,p.toe],[0,p.toe],[(p.crest-p.toe)*p.ratio,p.crest],[(p.crest-p.toe)*p.ratio+10,p.crest]]},
  {label:'Minimum tested Spencer circle',points:Array.from({length:121},(_,i)=>{const x=b.x1+(b.x2-b.x1)*i/120;return [x,b.cy-Math.sqrt(Math.max(0,b.R*b.R-(x-b.cx)**2))];})},
  {label:'River level',points:[[-8,sc.river],[(p.crest-p.toe)*p.ratio+10,sc.river]]}
 ],{xLabel:'Cross-bank distance (m)',yLabel:'Elevation (m)'}):'<p>ไม่มีผิวเลื่อนที่ลู่เข้า</p>';
 const h=r.hydraulic,f=r.filter,beam=trial.beam;
 const beamGraph=graph([{label:'Trial BF1 bending moment',points:beam.spans.flatMap(s=>s.curve.map(v=>[v.x,v.moment]))}],{xLabel:'Beam station (m)',yLabel:'Moment (kN·m)'});
 const headRows=r.seepage.checkpoints.map(s=>[fmt(s.source.time,2),s.summary.elementCount,s.summary.activeAdjacentFaces,s.summary.fullyActiveSaturatedFaces,fmt(s.summary.maxGradient,5),fmt(s.summary.maxOutwardHeadGradientAtActiveAdjacent,5),fmt(s.summary.maxUpwardGradientAtFullyActiveSaturated,5),s.source.checkpointHash]);
 const demand=r.structural.demand;
 const demandHtml=demand.status==='blocked'?'<p class="blocked">แรงจริง BF1: '+esc(demand.missing.join(', '))+'</p>':table(['Load case','Type','M+ (kN·m)','M− (kN·m)','|V| (kN)','Basis'],demand.cases.map(c=>[c.name,c.kind,fmt(c.result.maxPositiveMoment),fmt(c.result.maxNegativeMoment),fmt(c.result.maxAbsShear),c.basis]));
 return '<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>S6006 Engineering Review v3.0</title><style>'+
 ':root{font:15px/1.6 system-ui,sans-serif;color:#17283e;background:#edf2f7; color-scheme:light}*{box-sizing:border-box}body{margin:0}header{padding:26px 24px;background:#162b42;color:#fff}header p{margin:5px 0;color:#c3d9e5}h1{font-size:1.7rem;margin:0}h2{font-size:1.24rem;margin:0 0 12px}h3{font-size:1.03rem;margin:20px 0 8px}main{max-width:1180px;margin:auto;padding:20px}section{padding:19px;border:1px solid #d5e0eb;background:white;border-radius:10px;margin-bottom:16px;min-width:0}.notice{border-left:4px solid #b45309;background:#fffbeb;color:#78350f;padding:12px 15px;margin-bottom:16px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}td,th{padding:9px 8px;text-align:left;border-bottom:1px solid #e2e8f0;vertical-align:top}th{background:#f1f5f9}p{margin:8px 0 12px}.meta{font-size:13px;color:#52677d}.blocked{color:#92400e}.legend{font-size:12px;display:flex;flex-wrap:wrap;gap:14px}.legend span{display:flex;align-items:center;gap:6px}.legend i{display:inline-block;width:18px;height:3px}svg{display:block;width:100%;height:auto}a{color:#1d4ed8}code{overflow-wrap:anywhere}@media(max-width:820px){.grid{grid-template-columns:1fr}main{padding:12px}section{padding:13px}}</style></head><body><header><h1>GeoFlow · S6006 Engineering Review</h1><p>'+esc(r.source.project)+'</p><p>'+esc(r.version)+' · Offline computed evidence</p></header><main>'+
 '<div class="notice"><strong>ยังไม่ใช่รายการคำนวณรับรองก่อสร้าง</strong> ผล Spencer ใช้รูปตัดและค่าดินทดลอง ผลความลาดชลศาสตร์มาจาก checkpoint ที่ผ่านการตรวจสมดุล แต่ไม่มีการรับรอง piping หรือความปลอดภัยของเขื่อน ค่าโครงสร้างทดลองแยกจากแรงจริงที่ยังขาด</div>'+
 '<section><h2>00 / ข้อมูลแบบและสถานะ</h2>'+table(['รายการ','ข้อมูลที่ทบทวน'],[['สัน / สันตีน',geo.crest+' / '+geo.toeCrown+' m'],['ลาด',geo.slopeHV+'H : 1V'],['ความหนาหิน / ช่วงขนาด',geo.armorThickness+' m / '+geo.nominalRockRange.join('–')+' m'],['ทรายขั้นต่ำ',geo.minimumSandThickness+' m'],['คาน BF1',r.source.bf1.widthMm+' × '+r.source.bf1.depthMm+' mm']])+ 
 '<p class="meta">ช่วงขนาดหินตามแบบไม่ใช่ D50 ที่วัดจริง และความหนาชั้นไม่ใช่ขนาดเม็ดหิน</p>'+table(['ระดับน้ำ','แบบ (m)','รายการคำนวณรูปตัด 8 (m)','ผลต่าง (m)'],['high','survey','low'].map(k=>[k,fmt(r.source.waterLevels.drawing[k],2),fmt(r.source.waterLevels.calculationSection8[k],2),fmt(r.waterDatumDifferences[k],2)]))+
 '<p><a href="'+esc(r.source.drawings.url)+'">แบบต้นฉบับ SD-02/SD-05</a> · <a href="'+esc(r.source.calculations.url)+'">รายการคำนวณต้นฉบับ</a> · ต้องกระทบยอด datum และสถานีก่อนใช้ผลจริง</p></section>'+
 '<section><h2>01 / เสถียรภาพรวม · Spencer</h2>'+table(['กรณีทดลอง','Spencer ต่ำสุดที่ทดสอบ','Bishop วงเดียวกัน','Refined วงเดิม','Force residual','Moment residual','วงลู่เข้า/ทดสอบ'],r.stability.cases.map(c=>[c.label,fmt(c.best?.fs,5),fmt(c.best?.bishop?.fs,5),fmt(c.refined?.fs,5),sci(c.best?.forceResidual),sci(c.best?.momentResidual),c.valid+'/'+c.tested]))+sectionGraph+
 '<p class="meta">'+esc(r.stability.scope)+'</p><p>FS ต้นฉบับ Slope/W: '+esc(r.source.reportedSlopeW.map(v=>v.case+' '+v.FS).join(' / '))+' — ไม่ใช่ผลที่ทำซ้ำแล้วและยังเปรียบเทียบตัวเลขตรงกันไม่ได้</p></section>'+
 '<section><h2>02 / หินเรียงและตีนเขื่อน</h2>'+inputsTable([['หินจากกระแสน้ำ',h.current,fmt(h.current.requiredDiameter)+' m'],['หินจากคลื่น',h.wave,fmt(h.wave.requiredDiameter)+' m'],['ตีนเขื่อนหลัง scour',h.toe,'embedment '+fmt(h.toe.remainingEmbedment)+' m / margin '+fmt(h.toe.margin)+' m']])+
 '<p class="meta">สมการขนาดหินถอดจากรายการคำนวณหน้า 2–3 ต้องยืนยันนิยามตัวประกอบ ข้อมูลเหตุการณ์น้ำ และ gradation; toe เป็นการตรวจเรขาคณิตจากระดับ scour ที่กำหนด ไม่ใช่การพยากรณ์การกัดเซาะ</p></section>'+
 '<section><h2>03 / การไหลซึมและชั้นกรอง</h2><p>ความลาดชลศาสตร์ที่ประกอบกลับจากแรงดันน้ำใน pressure tetrahedra:</p>'+
 (headRows.length?table(['Day','Tet4 pressure','Active-adjacent faces','Fully active + nonnegative p','Max |∇h|','Max outward −∇h·n (adjacent)','Max upward (fully active)','Checkpoint SHA'],headRows):'<p class="blocked">ยังไม่มี accepted coupled checkpoint</p>')+
 '<p class="meta">ความลาดแนวตั้งและแนวตั้งฉากผิวลาดเป็นคนละปริมาณ ไม่ใช่ Darcy discharge หรือค่า FS ของ piping; เครื่องหมาย — หมายถึงไม่มีหน้าที่เข้าเงื่อนไข</p>'+
 inputsTable([['Vertical heave',f.verticalHeave,'ratio '+fmt(f.verticalHeave.ratio)],['Granular filter',f.granular,'D15/D85 '+fmt(f.granular.retention)+' / D15/D15 '+fmt(f.granular.permeabilityProxy)],['Geotextile',f.geotextile,f.geotextile.meetsInputCriteria?'ตรงเกณฑ์อินพุตเท่านั้น':'ไม่ตรงเกณฑ์อินพุต']])+'</section>'+
 '<section><h2>04 / คาน BF1 และเสาเข็ม</h2><p>ตัวอย่างตรวจวิธี: คาน 250 × 500 mm, ช่วง 3 m แบบรองรับง่าย, cover 40 mm สมมติ, 1.4 เท่าน้ำหนักตัวคานเท่านั้น</p>'+
 table(['ค่าทดลอง','ผล'],[['Mu,self (kN·m)',fmt(beam.maxPositiveMoment)],['Vu,self (kN)',fmt(beam.maxAbsShear)],['As / As,min (mm²)',fmt(trial.section.As,2)+' / '+fmt(trial.section.AsMin,2)],['Av / Av,min (mm²)',fmt(trial.section.Av,2)+' / '+fmt(trial.section.AvMin,2)],['φMn ขั้นกลาง (kN·m)',fmt(trial.section.rawPhiMn)],['เพดานดัดใช้เทียบแรง',fmt(trial.section.usablePhiMn)],['เพดานเฉือนสำหรับ investigation (kN)',fmt(trial.section.usablePhiVn)]])+beamGraph+
 '<p class="meta">'+esc(trial.note)+'</p>'+demandHtml+inputsTable([['หน้าตัดยืนยันโดยผู้ใช้',r.structural.actualSection,'raw φMn '+fmt(r.structural.actualSection.rawPhiMn)+' kN·m'],['กำลังตามแกนเสาเข็ม',r.structural.pile,'resistance '+fmt(r.structural.pile.resistance)+' kN / demand '+fmt(r.structural.pile.demand)+' kN']])+'</section>'+
 '<section><h2>05 / สิ่งที่ยังต้องปิดก่อนใช้กับแบบจริง</h2>'+table(['Gate','สถานะ','รายการค้าง'],r.readiness.gates.map(g=>[g.name,g.status,g.remaining.join(' · ')]))+
 '<p><strong>พร้อมออกแบบเพื่อก่อสร้าง: ไม่</strong> · ไม่มี certified FS, piping safety, hydraulic approval หรือ structural approval</p></section></main></body></html>';
}
