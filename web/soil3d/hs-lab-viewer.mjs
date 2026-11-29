/** Self-contained HTML report from actually computed path results.
 * No network or external library. Compression-positive conventions.
 */
import {HS_LAB_VERSION} from './hs-lab.mjs';
const colors=['#0f766e','#2563eb','#b45309'];
const esc=v=>String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const fmt=(v,n=3)=>Number.isFinite(v)?v.toFixed(n):'—';
function chart(series,{x,y,xLabel,yLabel,logY=false}){
 const W=720,H=365,L=80,R=26,T=22,B=65,ww=W-L-R,hh=H-T-B;
 const xs=series.flatMap(s=>s.rows.map(x)),ys=series.flatMap(s=>s.rows.map(y));
 const xmin=Math.min(0,...xs),xmax=Math.max(...xs)*1.05||1,ymin=logY?Math.floor(Math.log10(Math.min(...ys))*10)/10:0,ymax=logY?Math.ceil(Math.log10(Math.max(...ys))*10)/10:Math.max(...ys)*1.05||1;
 const px=v=>L+(v-xmin)/(xmax-xmin||1)*ww,py=v=>T+hh-((logY?Math.log10(v):v)-ymin)/(ymax-ymin||1)*hh;
 let grid='';
 for(let i=0;i<=5;i++){
  const v=xmin+(xmax-xmin)*i/5,p=px(v);
  grid+='<line x1="'+p+'" y1="'+T+'" x2="'+p+'" y2="'+(T+hh)+'" stroke="#dbe4ee"/><text x="'+p+'" y="'+(T+hh+23)+'" text-anchor="middle">'+fmt(v,2)+'</text>';
  const w=ymin+(ymax-ymin)*i/5,raw=logY?10**w:w,q=py(raw);
  grid+='<line x1="'+L+'" y1="'+q+'" x2="'+(L+ww)+'" y2="'+q+'" stroke="#dbe4ee"/><text x="'+(L-10)+'" y="'+(q+4)+'" text-anchor="end">'+fmt(raw,logY?0:1)+'</text>';
 }
 const paths=series.map((s,i)=>'<polyline fill="none" stroke="'+colors[i]+'" stroke-width="2.7" stroke-linejoin="round" points="'+s.rows.map(r=>fmt(px(x(r)),3)+','+fmt(py(y(r)),3)).join(' ')+'"/>').join('');
 return '<svg role="img" aria-label="'+esc(yLabel+' versus '+xLabel)+'" viewBox="0 0 '+W+' '+H+'" xmlns="http://www.w3.org/2000/svg"><g font-size="12" fill="#475569">'+grid+'</g><rect x="'+L+'" y="'+T+'" width="'+ww+'" height="'+hh+'" fill="none" stroke="#94a3b8"/>'+paths+'<g fill="#334155" font-size="13"><text x="'+(L+ww/2)+'" y="'+(H-13)+'" text-anchor="middle">'+esc(xLabel)+'</text><text transform="translate(17 '+(T+hh/2)+') rotate(-90)" text-anchor="middle">'+esc(yLabel)+'</text></g></svg><div class="legend">'+series.map((s,i)=>'<span><i style="background:'+colors[i]+'"></i>'+esc(s.label)+'</span>').join('')+'</div>';
}
function table(headers,rows){
 return '<div class="table"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
export function renderHSLabHtml(study){
 if(study?.version!==HS_LAB_VERSION||study.triaxial?.length!==3||study.oedometer?.length!==3)throw Error('Invalid laboratory study');
 const a=study.material,tri=study.triaxial.map(x=>({label:"σ′3 = "+x.confiningStress+" kPa",rows:x.rows})),oed=study.oedometer.map(x=>({label:'OCR = '+x.initialOCR,rows:x.rows})),ref=study.triaxial[1],b=study.basis.strengthBenchmark;
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GeoFlow | HS Laboratory</title><style>'+
 ':root{color-scheme:light;font:15px/1.55 system-ui,sans-serif;color:#16243a;background:#edf2f7}*{box-sizing:border-box}body{margin:0}header{background:#14283d;color:#fff;padding:22px max(20px,calc((100vw - 1150px)/2))}header p{margin:.35rem 0;color:#b6cfdf}main{max-width:1190px;margin:0 auto;padding:20px}h1{font-size:1.6rem;margin:0}h2{font-size:1.15rem;margin:0 0 10px}p{margin:8px 0 14px}.notice{border-left:4px solid #b45309;padding:12px 15px;background:#fffbeb;color:#78350f;margin-bottom:16px;border-radius:4px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}section{background:white;border:1px solid #d5e0ec;border-radius:10px;padding:18px;margin-bottom:16px;min-width:0}svg{width:100%;height:auto;display:block}.legend{display:flex;gap:15px;flex-wrap:wrap;font-size:12px;color:#475569}.legend span{display:flex;align-items:center;gap:7px}.legend i{width:16px;height:3px;display:inline-block}.table{overflow-x:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:13px}td,th{padding:9px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap}td:first-child,th:first-child{text-align:left}th{background:#f1f5f9;font-weight:600}.meta{color:#52667e;font-size:13px}.param{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:12px}.param div{padding:10px;background:#f1f5f9;border-radius:6px}.param small{display:block;color:#52667e}.param strong{font-size:17px}a{color:#1d4ed8}@media(max-width:800px){.grid{grid-template-columns:1fr}main{padding:12px}section{padding:12px}}</style></head><body>'+
 '<header><h1>GeoFlow · HS Laboratory</h1><p>'+esc(study.version)+' / Effective stress / Offline computed report</p></header><main>'+
 '<div class="notice"><strong>Restricted research model.</strong> Drained triaxial compression and one-dimensional oedometer stress paths only. Not a full 3D Hardening Soil constitutive model, a site calibration, or a certified safety calculation. Large strain endpoints are stress-path diagnostics, not valid small-strain FE predictions.</div>'+
 '<section><h2>Material parameters</h2><div class="param">'+[['E50 ref (kPa)',a.E50ref],['Eoed ref (kPa)',a.Eoedref],['Eur ref (kPa)',a.Eurref],['p ref (kPa)',a.pref],["c′ (kPa)",a.c],["φ′ (deg)",a.phi],['m',a.m],['Rf',a.Rf],['νur',a.nuUr]].map(([k,v])=>'<div><small>'+esc(k)+'</small><strong>'+esc(v)+'</strong></div>').join('')+'</div><p class="meta">Explicit trial inputs; compression-positive stresses and strains. Curves contain '+study.substeps+' stress substeps per segment.</p></section>'+
 '<div class="grid"><section><h2>Drained triaxial loading and unloading</h2><p class="meta">0 → 50% qf → 20% qf → 50% qf → qf. Constant effective confinement.</p>'+
 chart(tri,{x:r=>100*r.axialStrain,y:r=>r.q,xLabel:'Axial compression strain (%)',yLabel:'Deviator stress q (kPa)'})+
 '</section><section><h2>Oedometer loading and OCR</h2><p class="meta">100 → 200 → 50 → 200 → 400 → 100 kPa. Vertical stress axis logarithmic.</p>'+
 chart(oed,{x:r=>100*r.verticalStrain,y:r=>r.stress,xLabel:'Vertical compression strain (%)',yLabel:'Effective vertical stress (kPa)',logY:true})+
 '</section></div>'+
 '<section><h2>Computed triaxial response</h2>'+table(['Confinement (kPa)','E50 (kPa)','Eur (kPa)','qf (kPa)','Axial failure stress (kPa)','Strain at qf (%)'],study.triaxial.map(x=>[x.confiningStress,fmt(x.parameters.E50,1),fmt(x.parameters.Eur,1),fmt(x.parameters.qf),fmt(x.parameters.failureAxialStress),fmt(100*x.rows.at(-1).axialStrain)]))+
 '<p class="meta">Public Bentley 3D benchmark axial compression strength: '+fmt(b.publishedAxialFailure3D,2)+' kPa. Analytical MC value: '+fmt(b.analyticalAxialFailure,5)+' kPa. '+(b.matchingStrengthInputs?'Current 100 kPa confinement uses the same strength inputs.':'Current strength inputs differ; no direct comparison.')+' This verifies strength only, not the native PLAXIS strain curve. <a href="'+esc(study.basis.source)+'">Public reference</a>.</p></section>'+
 '<section><h2>Computed oedometer memory</h2>'+table(['Initial OCR','Peak vertical strain (%)','Residual strain at 100 kPa (%)','Final Pc (kPa)'],study.oedometer.map(x=>[x.initialOCR,fmt(100*Math.max(...x.rows.map(r=>r.verticalStrain))),fmt(100*x.rows.at(-1).verticalStrain),fmt(x.rows.at(-1).preconsolidation,1)]))+
 '<p class="meta">Preconsolidation stress is a scalar vertical history. Plastic strain does not accumulate during sub-yield unloading or reloading in this model.</p></section>'+
 '<section><h2>Next constitutive gate</h2><p>General multiaxial shear and cap yield functions, independent hardening variables, plastic potential and dilatancy, stress integration with consistent tangent, then finite-element and coupled flow verification. Existing S6006 solver remains Mohr–Coulomb.</p></section></main></body></html>';
}
