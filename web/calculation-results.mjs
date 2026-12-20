import {demos} from './examples.mjs';
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export const number=x=>Number(x.toPrecision(5)).toString();
const peak=a=>Math.max(...a.map(Math.abs));

// Retain the native solver record alongside extracted response histories.
export function extract(id, result) {
  let rows, elements;
  const metric = id==='wall'?'head_x_mm':id==='bank'?'maximum_norm_mm':'settlement_mm';
  let headers=['day',metric,'base_excess_kPa','relative_residual','balance_m3'];
  if(id==='bank'){
    const steps=result.steps.filter(x=>x.accepted);
    rows=result.snapshots.map(s=>{
      const step=steps.find(t=>Math.abs(t.time-s.time)<1e-9);
      return [s.time,s.maxDisplacement*1000,s.probePressure,s.time===0?result.initialAudit.mechanicalResidual:
        Math.max(step.mechanicalResidual,step.fluidRelative),s.cumulativeWaterBalance,s.river];
    });
    headers=['day',metric,'probe_pressure_kPa','relative_residual','cumulative_balance_m3','river_m'];
    elements=result.sizes.elements;
  }else if(id==='clay'){
    rows=result.states.map(s=>[s.time/86400,-1000*s.observations[0].u[1],s.observations[1].pressure/1000,
      s.relativeResidual,s.waterBalanceError]);
    elements=result.mesh.elements.length;
  }else{
    elements=result.depth.length-1;
    if(id==='drains'){
      headers[4]='balance_m';
      rows=result.history.map(s=>[s.time/86400,s.displacement[0]*1000,s.pressure.at(-1)/1000,s.residual,s.imbalance]);
    }else{
      headers=['stage',metric,id==='wall'?'peak_abs_moment_kNm':'peak_abs_axial_kN','relative_residual','balance_N'];
      rows=result.history.map(s=>[s.stage,s.displacement[0]*1000,peak(s.moment||s.axial)/1000,s.residual,s.imbalance]);
    }
  }
  if(!rows.length || !rows.flat().every(Number.isFinite)) throw Error('Missing or non-finite state');
  const residual = id==='bank' ? Math.max(rows[0][3],...result.steps.filter(s=>s.accepted)
    .map(s=>Math.max(s.mechanicalResidual,s.fluidRelative))) : peak(rows.map(row=>row[3]));
  return {rows,headers,elements,residual};
}

export function csv({headers,rows}) {
  return [headers,...rows].map(r=>r.join(',')).join('\r\n')+'\r\n';
}

// Bank displacements and pressure are not collocated. Export only the actual
// corner nodes on the linear pressure mesh, never guessed midpoint pressures.
export function vtk({id,result}) {
  let nodes,cells,cellType,vectors,pressure;
  if(id==='bank'){
    const s=result.snapshots.at(-1);
    nodes=result.mesh.pressureNodes;
    cells=result.mesh.pressureElements;
    cellType=10;
    vectors=nodes.map((_,i)=>s.displacement.slice(i*3,i*3+3));
    pressure=s.pressure.map(v=>v*1000);
  }else if(id==='clay'){
    nodes=result.mesh.nodes;
    cells=result.mesh.elements;
    cellType=9;
    const s=result.states.at(-1);
    vectors=s.u.map(v=>[...v,0]);
    pressure=s.pressure;
  }else{
    const s=result.history.at(-1);
    nodes=result.depth.map(z=>[0,-z,0]);
    cells=nodes.slice(1).map((_,i)=>[i,i+1]);
    cellType=3;
    vectors=s.displacement.map(v=>id==='wall'?[v,0,0]:[0,-v,0]);
    pressure=s.pressure;
  }
  const lines=['# vtk DataFile Version 3.0','GeoFlow AI '+id+' final state SI y up','ASCII','DATASET UNSTRUCTURED_GRID',
    'POINTS '+nodes.length+' double',...nodes.map(([x,y,z=0])=>[x,y,z].join(' ')),
    'CELLS '+cells.length+' '+cells.reduce((n,c)=>n+c.length+1,0),...cells.map(c=>[c.length,...c].join(' ')),
    'CELL_TYPES '+cells.length,...cells.map(()=>cellType),
    'POINT_DATA '+nodes.length,'VECTORS displacement_m double',...vectors.map(v=>v.join(' '))];
  if(pressure)lines.push('SCALARS '+(id==='bank'?'pressure_Pa':'excess_pressure_Pa')+' double 1','LOOKUP_TABLE default',...pressure);
  return lines.join('\n')+'\n';
}

export function report(record,lang,figure,word=false) {
  const {id,title,values,balance,solver,hash,calculatedAt,elapsedMs,headers,rows,elements,residual}=record;
  const demo=demos[id], t=(en,th)=>[en,th][lang];
  const paragraphs=[
    title, 'GeoFlow AI · 6.0.0-rc.1 · '+demo.title[lang],
    t('Research calculation • engineering review required','การคำนวณเพื่อการศึกษา • ต้องให้วิศวกรตรวจสอบ'),
    demo.scope[lang], demo.method+' · '+solver+' · '+calculatedAt+' · '+number(elapsedMs)+' ms',
    'SHA-256 '+hash,
    t('Input parameters','ข้อมูลนำเข้า'),
    ...Object.entries(demo.fields).map(([k,field])=>field[lang]+' = '+values[k]+' '+field[2]),
    elements+' '+t('elements','เอลิเมนต์')+' · '+t('Max relative residual','เศษเหลือสัมพัทธ์สูงสุด')+' = '+number(residual),
    t('Peak balance error','ความคลาดเคลื่อนสมดุลสูงสุด')+' ('+balance.quantity+') = '+number(balance.maxAbs)+' '+balance.unit,
    t('Solved states','ผลการคำนวณตามขั้น'),
    headers.join('  /  '),...rows.map(row=>row.map(number).join('  /  ')),
    t('Retain the JSON record for full inputs, mesh and convergence history. Sensitivity and field validation require separate studies.',
      'เก็บไฟล์ JSON เพื่ออ้างอิงข้อมูลนำเข้า เมช และประวัติการลู่เข้า ต้องวิเคราะห์ความไวและตรวจสอบข้อมูลภาคสนามแยกต่างหาก'),
    t('Reviewer and date ____________________','ผู้ตรวจสอบและวันที่ ____________________')
  ];
  if(word)return docx(paragraphs);
  return '<!doctype html><html lang="'+(lang?'th':'en')+'"><meta charset="utf-8"><title>'+esc(title)+'</title>'+
    '<style>body{font:15px/1.45 Arial,sans-serif;color:#143a43;margin:4% auto;max-width:760px;overflow-wrap:anywhere}p{margin:6px}img{max-width:100%}h2{color:#087768}</style>'+
    paragraphs.map((p,i)=>i===0?'<h1>'+esc(p)+'</h1>':(i===6||i===9+Object.keys(demo.fields).length?
      '<h2>'+esc(p)+'</h2>':'<p>'+esc(p)+'</p>')).join('')+'<img alt="FEM" src="'+figure+'"></html>';
}

// Minimal uncompressed Office Open XML package. No macros or external links.
function docx(paragraphs) {
  const files={
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml':'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+
      paragraphs.map((p,i)=>'<w:p><w:r>'+(i===0?'<w:rPr><w:b/></w:rPr>':'')+'<w:t>'+esc(p)+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>'
  };
  const u16=x=>[x&255,(x>>>8)&255], u32=x=>[...u16(x),...u16(x>>>16)];
  const filesOut=[], directory=[];
  let offset=0;
  const encode=text=>new TextEncoder().encode(text);
  for(const [name,xml] of Object.entries(files)){
    const data=encode(xml), path=encode(name);
    let crc=-1;
    for(const b of data) {
      crc^=b;
      for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const common=[20,0,0,0,0,0,0,0,33,0,...u32(~crc),...u32(data.length),...u32(data.length),...u16(path.length),0,0];
    const header=new Uint8Array([...u32(0x04034b50),...common,...path]);
    directory.push(...u32(0x02014b50),20,0,...common,...Array(10).fill(0),...u32(offset),...path);
    filesOut.push(header,data);
    offset+=header.length+data.length;
  }
  return new Blob([...filesOut,new Uint8Array(directory),new Uint8Array([...u32(0x06054b50),0,0,0,0,3,0,3,0,...u32(directory.length),...u32(offset),0,0])],
    {type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}

// Independent re-sum of reactions or water-volume ledger at every saved state.
// Absolute residuals are reported in engineering units with no pass/fail claim
// about the validity of the model, its field parameters or mesh resolution.
export function balanceCheck(id,model,result) {
  const sum=values=>values.reduce((a,b)=>a+b,0);
  let values,unit;
  if(id==='bank'){
    unit='m³';
    values=result.snapshots.map(s=>s.retentionChange+s.compressionChange+s.strainStorageChange-
      (s.riverNetInflow+s.inlandNetInflow+s.exposedDrainInflow-s.exposedDrainOutflow));
  }else if(id==='drains'){
    unit='m';let drained=0;
    values=result.history.map(s=>{
      drained+=s.surfaceDrainage+s.radialDrainage;
      return s.displacement[0]-drained;
    });
  }else if(id==='clay'){
    unit='N';
    values=result.states.map(s=>sum(s.reactions.map(r=>r[1]))+model.loads[0].traction[1]*model.geometry.size[0]);
  }else{
    unit='N';
    values=result.history.map((s,i)=>sum(s.reaction)+model.stages[i].force+(model.stages[i].load??0)*model.length);
  }
  const maxAbs=peak(values);
  if(!Number.isFinite(maxAbs))throw Error('Invalid balance ledger');
  return {quantity:unit==='N'?'force':'water',unit,maxAbs,values};
}
