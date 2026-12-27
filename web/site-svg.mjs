import {text as t} from './site-text.mjs';

const colors = [
  ['#ddb077','#935f29'], ['#83b7ba','#266669'], ['#c4aec8','#804f87'],
  ['#adbf83','#556e36'], ['#e1a28c','#96462f'], ['#88adce','#336090']
];
export const accent = i => colors[i%colors.length][1];
export const number = x => Number(x.toPrecision(5)).toString();
const seq = n => Array.from({length:n},(_,i)=>i);
const numeric = (x,y,str,anchor='middle',size=14,color='#173b49',weight=500) =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" style="fill:${color}" font-weight="${weight}">${str}</text>`;
const line = (x1,y1,x2,y2,color='#446573',stroke=1,more='') =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${stroke}" ${more}/>`;
const rect = (x,y,w,h,fill) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const dim = (x,y,horizontal=false) =>
  line(x-4,y+4,x+4,y-4,'#536e79',1.6)+(horizontal?line(x,y-11,x,y+7):line(x-6,y,x+10,y));
const patterns = `<defs>
  <pattern id="grain" width="18" height="12" patternUnits="userSpaceOnUse">
    <circle r="1.1" cx="3" cy="4" fill="#64421f"/><circle r="1.4" cx="14" cy="10" fill="#64421f"/>
    <path d="M8 6h3" stroke="#64421f" stroke-width=".85"/>
  </pattern>
  <pattern id="lines" width="25" height="13" patternUnits="userSpaceOnUse">
    <path d="M0 4h10m3 0h6M9 10h15" stroke="#23444f" stroke-width="1.1"/>
  </pattern>
  <pattern id="footing" width="7" height="7" patternUnits="userSpaceOnUse">
    <path d="M0 7 7 0" stroke="#6e8490"/>
  </pattern>
</defs>`;

// The y-axis is positive upwards. Only the input profile is drawn here.
export function section(model,phase,showMesh,small) {
  const items = model.layers;
  const total = items.reduce((a,x)=>a+x.thickness,0);
  const W=small?476:760, H=390, top=82, available=W-(small?186:254);
  const scale=Math.min(available/model.width,242/total);
  const w=Math.max(70,model.width*scale), h=Math.max(100,total*scale);
  const left=small?78+(available-w)/2:124+(available-w)/2;
  const right=left+w, base=top+h, centre=left+w/2;
  const callout=small?W-83:W-112;
  const q=model.stages[phase].surcharge/1000;
  let out=patterns;
  const load='#a35514',drain='#176b96';
  out+=numeric(centre,25,`q = ${number(q)} kPa`,'middle',16,load,700);
  if(q>0){
    out+=line(left,39,right,39,load,1.8);
    const count=Math.max(2,Math.floor(w/34));
    for(const i of seq(count+1)){
      const x=left+i*w/count;
      out+=line(x,39,x,top-10,load,1.7);
      out+=`<path d="M${x-4} ${top-15}h8l-4 9z" fill="${load}"/>`;
    }
  }
  let y=base;
  for(const i of seq(items.length)){
    const layer=items[i], dy=h*layer.thickness/total;
    const [fill,stroke]=colors[i%colors.length];
    y-=dy;
    out+=rect(left,y,w,dy,fill);
    out+=`<g opacity=".27">${rect(left,y,w,dy,'url(#'+(i%2?'lines':'grain')+')')}</g>`;
    if(showMesh){
      out+='<g opacity=".45">';
      for(const j of seq(layer.cells-1)){
        const yy=y+(j+1)*dy/layer.cells;
        out+=line(left,yy,right,yy,'#213d46',.8);
      }
      out+='</g>';
    }
    if(i>0)out+=line(left,y+dy,right,y+dy,'#244652',1.8);
    const pos=base-h*(i+.5)/items.length;
    // Callouts follow layer order, spreading thin units vertically.
    const ly=items.length>4?top+242*(1-(i+.5)/items.length):pos;
    out+=`<path d="M${right} ${y+dy/2} h7 L${callout-9} ${ly}h7" fill="none" stroke="${stroke}" stroke-width="1.2"/>`;
    out+=`<circle cx="${right}" cy="${y+dy/2}" r="3" fill="${stroke}"/>`;
    if(items.length>4||h/items.length<42){
      out+=numeric(callout,ly+4,`L${i+1} · ${number(layer.thickness)} m`,'start',small?11:13,stroke,600);
    }else{
      out+=numeric(callout,ly-2,`${t('layer')} ${i+1}`,'start',15,stroke,700);
      out+=numeric(callout,ly+17,`${number(layer.thickness)} m`,'start',14);
    }
  }
  if(showMesh)for(const i of seq(model.nx-1)){
    const x=left+(i+1)*w/model.nx;
    out+=line(x,top,x,base,'#294951',1,'opacity=".65"');
  }
  out+=`<rect x="${left}" y="${top}" width="${w}" height="${h}" stroke="#24444f" fill="none" stroke-width="2"/>`;
  out+=line(left,top,right,top,drain,4);
  out+=line(left,top-4,right,top-4,drain,1,'stroke-dasharray="6 4"');
  out+=numeric(small?callout:W-116,top-12,t('drained'),'start',14,drain,600);
  out+=line(right+2,top-3,callout-3,top-14,drain,1.2);
  // Lateral rollers, impermeable base with vertical restraint.
  for(const x of [left-7,right+7])for(const j of seq(4)){
    out+=`<circle cx="${x}" cy="${top+h*(j+.5)/4}" r="4.8" stroke="#5d747f" stroke-width="1.2" fill="white"/>`;
  }
  for(const x of [left-13,right+13])out+=line(x,top,x,base,'#5d747f');
  out+=rect(left,base+3,w,10,'url(#footing)')+line(left,base+2,right,base+2);
  const dx=left-32,dy=base+28;
  out+=line(dx,top,dx,base)+dim(dx,base)+dim(dx,top);
  out+=`<g transform="translate(${dx-10} ${top+h/2}) rotate(-90)">${numeric(0,0,number(total)+' m')}</g>`;
  out+=line(left,dy,right,dy)+dim(left,dy,true)+dim(right,dy,true);
  out+=numeric(centre,dy+18,number(model.width)+' m');
  out+=`<path d="M26 363h28m-5-4 5 4-5 4m-23-4v-28m-4 5 4-5 4 5" fill="none" stroke="#54717e" stroke-width="1.5"/>`;
  out+=numeric(63,368,'x')+numeric(26,328,'y');
  out+=numeric(W-15,H-14,`y ×${number(h*model.width/(w*total))}`,'end',12,'#46606a');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('scale')}">${out}</svg>`;
}

// Shared time axis. Markers show the computed states; line segments are visual guides.
export function plot(history,index,small) {
  const W=small?420:760,H=268,l=75,r=W-24;
  const last=history.at(-1).time;
  const x=time=>l+(r-l)*time/last;
  const current=x(history[index].time);
  let svg='';
  for(const [key,scale,top,color,unit] of [
    ['settlement',1000,15,'#006e64','mm'],['pressure',.001,133,'#196598','kPa']
  ]){
    const values=history.map(s=>s[key]*scale);
    const lo=Math.min(0,...values), hi=Math.max(0,...values);
    const span=(hi-lo)||1;
    const y=value=>top+85-(value-lo)*85/span;
    for(const i of seq(3)){
      const tick=lo+span*i/2;
      const label=Number(tick.toPrecision(3));
      svg+=line(l,y(tick),r,y(tick),'#d3e1e4');
      svg+=numeric(l-10,y(tick)+4,String(label),'end',12,'#405d68');
    }
    svg+=numeric(l-10,top+27,unit,'end',12,color,650);
    let points='',marks='';
    for(const [i,s] of history.entries()){
      const sx=x(s.time),sy=y(values[i]);
      points+=`${sx},${sy} `;
      if(history.length<100)marks+=`<circle cx="${sx}" cy="${sy}" r="2" fill="${color}"/>`;
      if(i&&s.stage!==history[i-1].stage){
        const xp=x(history[i-1].time);
        svg+=line(xp,top,xp,top+85,'#9c7437',1,'stroke-dasharray="3 4"');
      }
    }
    svg+=`<polyline fill="none" stroke="${color}" stroke-width="2.4" points="${points}"/>${marks}`;
    svg+=line(current,top,current,top+85,color,1.2);
    svg+=`<circle cx="${current}" cy="${y(values[index])}" r="4.5" stroke="white" stroke-width="1.5" fill="${color}"/>`;
  }
  for(const i of seq(5)){
    const time=last*i/4;
    svg+=numeric(x(time),239,number(time/86400),i===4?'end':'middle',12,'#3a5a6b');
  }
  svg+=numeric((l+r)/2,259,t('days'),'middle',13);
  return `<svg data-start="${l}" data-end="${r}" role="img" aria-label="${t('settlement')} · ${t('pressure')}" viewBox="0 0 ${W} ${H}">${svg}</svg>`;
}
