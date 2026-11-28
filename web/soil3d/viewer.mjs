/** Dependency-free, depth-sorted 3D surface renderer. Coordinates: x cross-bank,
 * y elevation, z longitudinal. All numerical fields come from the FEM result. */
export function createViewer(canvas, {onSelect = () => {}, onLegend = () => {}} = {}) {
  const ctx = canvas.getContext('2d');
  let project, mesh, result, scenario;
  let field = 'material', showMesh = false, deform = false, exaggeration = 50, showWater = true;
  let yaw = -0.72, pitch = 0.43, zoom = 1, pan = [0, 0], section = false;
  let width = 900, height = 570, selected = -1, projected = [], dirty = false, lastLegend = null;
  const pointers = new Map();
  let pointerStart = null;
  const palette = [[42,92,167],[47,155,193],[75,185,164],[196,209,112],[239,167,77],[206,83,65]];
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const rgb = (c,a=1) => `rgba(${c.map(v=>Math.round(v)).join(',')},${a})`;
  function scalarColor(value,max) {
    if (value === null || !Number.isFinite(value)) return [157,163,171];
    const t=clamp(value/Math.max(max,1e-15),0,1)*(palette.length-1),i=Math.floor(t),u=t-i;
    return palette[i].map((c,k)=>c*(1-u)+(palette[Math.min(i+1,palette.length-1)][k])*u);
  }
  function fitData() {
    const b=mesh?.bounds;
    if(!b)return {center:[0,0,0],scale:1};
    const center=b.min.map((v,i)=>(v+b.max[i])/2);
    const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    const screen=[];
    for(const x of[b.min[0],b.max[0]])for(const y of[b.min[1],b.max[1]])for(const z of[b.min[2],b.max[2]]){
      const dx=x-center[0],dy=y-center[1],dz=z-center[2];
      screen.push([dx*cy-dz*sy,-dx*sy*sp+dy*cp-dz*cy*sp]);
    }
    const spanX=Math.max(...screen.map(p=>p[0]))-Math.min(...screen.map(p=>p[0]));
    const spanY=Math.max(...screen.map(p=>p[1]))-Math.min(...screen.map(p=>p[1]));
    return {center,scale:Math.min(Math.max(width-85,120)/Math.max(spanX,1),Math.max(height-105,120)/Math.max(spanY,1))*zoom};
  }
  function camera(point, data=fitData()) {
    const [x,y,z]=point.map((v,i)=>v-data.center[i]);
    const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    return {x:width*.5+(x*cy-z*sy)*data.scale+pan[0],y:height*.51-(-x*sy*sp+y*cp-z*cy*sp)*data.scale+pan[1],depth:x*sy*cp+y*sp+z*cy*cp};
  }
  function normal(points) {
    const a=points[1].map((v,i)=>v-points[0][i]),b=points[2].map((v,i)=>v-points[0][i]);
    const n=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],length=Math.hypot(...n)||1;
    return n.map(v=>v/length);
  }
  function sceneFaces(data) {
    let scalarMax=0;
    if(result&&field==='displacement')scalarMax=Math.max(...result.magnitude.filter(Number.isFinite))*1000;
    if(result&&field==='utilization')scalarMax=Math.max(1,...result.utilization.filter(v=>typeof v==='number'&&Number.isFinite(v)));
    const current=mesh.nodes.map((node,i)=>node.map((v,k)=>v+(deform&&result?(result.displacements[i]?.[k]||0)*exaggeration:0)));
    projected=current.map(p=>camera(p,data));
    const faces=[];
    for(const face of mesh.surface){
      if(section&&(face.kind!=='end'||Math.abs(mesh.nodes[face.nodes[0]][2]-mesh.bounds.max[2])>1e-5))continue;
      const coords=face.nodes.map(i=>current[i]),points=face.nodes.map(i=>projected[i]);
      let color;
      if(result&&field==='displacement'){const v=face.nodes.reduce((s,i)=>s+result.magnitude[i]*1000,0)/3;color=scalarColor(v,scalarMax);}
      else if(result&&field==='utilization')color=scalarColor(result.utilization[face.element],scalarMax);
      else {const avgY=coords.reduce((s,v)=>s+v[1],0)/3;const t=(avgY-mesh.bounds.min[1])/(mesh.bounds.max[1]-mesh.bounds.min[1]||1);const avgX=face.nodes.reduce((s,i)=>s+mesh.nodes[i][0],0)/3;const run=(project.geometry.crestElevation-project.geometry.toeElevation)*project.geometry.slopeHV;const isRiprap=face.kind==='top'&&avgX>0&&avgX<run&&project.geometry.rockThickness>0;color=isRiprap?[119,130,127]:face.kind==='top'?[184,167,125]:[171+30*t,131+26*t,91+16*t];}
      const n=normal(coords),shade=.78+.22*Math.abs(n[0]*-.4+n[1]*.8+n[2]*.45);
      faces.push({points,color:rgb(color.map(v=>v*shade)),depth:points.reduce((s,p)=>s+p.depth,0)/3,stroke:showMesh?'rgba(28,52,67,.28)':null});
    }
    if(field==='material'&&project){
      const g=project.geometry,run=(g.crestElevation-g.toeElevation)*g.slopeHV,z=mesh.bounds.max[2]+.012;
      // Context veneers are visualization only; the FEM mesh remains homogeneous.
      const add=(verts,color,stroke=null)=>{const p=verts.map(v=>camera(v,data));faces.push({points:p,color,stroke,depth:p.reduce((s,a)=>s+a.depth,0)/p.length+.02});};
      if(section){
        const normalLength=Math.sqrt(1+g.slopeHV*g.slopeHV),nx=-1/normalLength,ny=g.slopeHV/normalLength;
        const layerPoint=(x,y,depth)=>[x-nx*depth,y-ny*depth,z];
        add([layerPoint(0,g.toeElevation,0),layerPoint(run,g.crestElevation,0),layerPoint(run,g.crestElevation,g.rockThickness),layerPoint(0,g.toeElevation,g.rockThickness)],'#727c7e');
        add([layerPoint(0,g.toeElevation,g.rockThickness),layerPoint(run,g.crestElevation,g.rockThickness),layerPoint(run,g.crestElevation,g.rockThickness+g.sandThickness),layerPoint(0,g.toeElevation,g.rockThickness+g.sandThickness)],'#e0ca95');
      }else if(g.rockThickness>0){
        const count=Math.max(8,Math.min(32,Math.ceil(run/1.8))),along=Math.max(5,Math.min(14,Math.ceil(g.segmentLength/1.6)));
        for(let ix=0;ix<count;ix++)for(let iz=0;iz<along;iz++){
          const x1=run*ix/count,x2=run*(ix+1)/count,z1=g.segmentLength*iz/along,z2=g.segmentLength*(iz+1)/along;
          const shade=105+((ix*17+iz*29)%40);
          add([[x1,g.toeElevation+x1/g.slopeHV+.035,z1],[x2,g.toeElevation+x2/g.slopeHV+.035,z1],[x2,g.toeElevation+x2/g.slopeHV+.035,z2],[x1,g.toeElevation+x1/g.slopeHV+.035,z2]],rgb([shade,shade+7,shade+5]),'rgba(255,255,255,.14)');
        }
      }
      // A small prism at the toe is context from the drawing, not a distinct FE body.
      const toeTop=g.toeElevation+.06,toeBottom=g.toeElevation-g.toeEmbedment;
      add([[-g.rockThickness,toeTop,z],[g.rockThickness,toeTop,z],[g.rockThickness,toeBottom,z],[-g.rockThickness,toeBottom,z]],'#727878');
      if(!section&&project.loads.surcharge>0){
        const loads=project.loads,x1=run+loads.surchargeOffset,x2=x1+loads.surchargeWidth,z1=(g.segmentLength-loads.surchargeLength)/2,z2=z1+loads.surchargeLength;
        add([[x1,g.crestElevation+.06,z1],[x2,g.crestElevation+.06,z1],[x2,g.crestElevation+.06,z2],[x1,g.crestElevation+.06,z2]],'rgba(184,113,61,.42)','#ad7956');
      }
    }
    if(showWater&&project&&scenario){
      const g=project.geometry,level=scenario.riverLevel,run=(g.crestElevation-g.toeElevation)*g.slopeHV;
      if(level>g.toeElevation){
        const waterX=clamp((level-g.toeElevation)*g.slopeHV,0,run),z=section?g.segmentLength+.04:0;
        const verts=section?[[-g.riverBench,g.toeElevation,z],[0,g.toeElevation,z],[waterX,level,z],[-g.riverBench,level,z]]:[[-g.riverBench,level,0],[waterX,level,0],[waterX,level,g.segmentLength],[-g.riverBench,level,g.segmentLength]];
        const points=verts.map(v=>camera(v,data));faces.push({points,color:'rgba(66,154,171,.35)',stroke:'rgba(73,139,153,.6)',depth:points.reduce((s,p)=>s+p.depth,0)/points.length+.06,water:true});
      }
    }
    faces.sort((a,b)=>a.depth-b.depth);
    lastLegend={field,max:scalarMax,unit:field==='displacement'?'mm':field==='utilization'?'ratio':'',hasResults:!!result};
    onLegend(lastLegend);
    return faces;
  }
  function path(points){ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();}
  function label(text,point,{color='#506973',align='center'}={}) {
    ctx.font='13px system-ui, sans-serif';ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillStyle='rgba(250,251,249,.93)';
    const w=ctx.measureText(text).width;const left=align==='left'?point.x-5:point.x-w/2-5;ctx.fillRect(left,point.y-10,w+10,20);ctx.fillStyle=color;ctx.fillText(text,point.x,point.y);
  }
  function drawAnnotations(data){
    const g=project.geometry,z=mesh.bounds.max[2]+.1;
    const toe=camera([0,g.toeElevation,z],data),crest=camera([(g.crestElevation-g.toeElevation)*g.slopeHV,g.crestElevation,z],data);
    label(`Toe +${g.toeElevation.toFixed(2)} m`,{x:toe.x-10,y:toe.y+24});
    label(`Crest +${g.crestElevation.toFixed(2)} m`,{x:crest.x,y:crest.y-19});
    if(scenario&&showWater){const p=camera([mesh.bounds.min[0],scenario.riverLevel,z],data);label(`น้ำ +${scenario.riverLevel.toFixed(2)} m`,{x:p.x-4,y:p.y-16},{color:'#327e92'});}
    if(field==='material'&&!section&&project.loads.surcharge>0){
      const l=project.loads,run=(g.crestElevation-g.toeElevation)*g.slopeHV,x0=run+l.surchargeOffset,z0=(g.segmentLength-l.surchargeLength)/2;
      for(const fx of[.12,.5,.88])for(const fz of[.15,.85]){
        const end=camera([x0+l.surchargeWidth*fx,g.crestElevation+.12,z0+l.surchargeLength*fz],data);
        const start=camera([x0+l.surchargeWidth*fx,g.crestElevation+2.5,z0+l.surchargeLength*fz],data);
        const angle=Math.atan2(end.y-start.y,end.x-start.x),size=5;
        ctx.strokeStyle='#a36943';ctx.fillStyle='#a36943';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(start.x,start.y);ctx.lineTo(end.x,end.y);ctx.stroke();ctx.beginPath();ctx.moveTo(end.x,end.y);ctx.lineTo(end.x-size*Math.cos(angle-.5),end.y-size*Math.sin(angle-.5));ctx.lineTo(end.x-size*Math.cos(angle+.5),end.y-size*Math.sin(angle+.5));ctx.closePath();ctx.fill();
      }
      const loadLabel=camera([x0+l.surchargeWidth/2,g.crestElevation+3.2,g.segmentLength/2],data);
      label(`q = ${l.surcharge.toFixed(1)} kPa · ${l.surchargeWidth} × ${l.surchargeLength} m`,loadLabel,{color:'#915b37'});
    }
    const a=camera([mesh.bounds.min[0],mesh.bounds.min[1]-.8,z],data),b=camera([mesh.bounds.max[0],mesh.bounds.min[1]-.8,z],data);
    ctx.strokeStyle='#b7c2c8';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
    for(const p of [a,b]){ctx.beginPath();ctx.moveTo(p.x-3,p.y-4);ctx.lineTo(p.x+3,p.y+4);ctx.stroke();}
    label(`${(mesh.bounds.max[0]-mesh.bounds.min[0]).toFixed(1)} m`,{x:(a.x+b.x)/2,y:(a.y+b.y)/2+14});
    const origin={x:46,y:height-49},axisLength=26;
    const center=fitData().center,base=camera(center,data);
    for(const [index,color,name]of[[0,'#bf715d','X'],[1,'#719177','Y'],[2,'#668cac','Z']]){
      const p=[...center];p[index]+=1;const v=camera(p,data),len=Math.hypot(v.x-base.x,v.y-base.y)||1;
      const x=origin.x+(v.x-base.x)/len*axisLength,y=origin.y+(v.y-base.y)/len*axisLength;
      ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(origin.x,origin.y);ctx.lineTo(x,y);ctx.stroke();ctx.fillStyle=color;ctx.font='11px system-ui';ctx.fillText(name,x+(x-origin.x)*.25,y+(y-origin.y)*.25);
    }
    if(selected>=0&&projected[selected]){const p=projected[selected];ctx.strokeStyle='#245dbe';ctx.fillStyle='#fff';ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);ctx.fill();ctx.stroke();label(`Node ${selected+1}`,{x:p.x,y:p.y-18},{color:'#245dbe'});}
    const plotted=field==='material'||!result?'วัสดุประกอบภาพ · FEM ดินเนื้อเดียว':field==='displacement'?`Δu 0–${lastLegend.max.toFixed(3)} mm`:`Local M–C 0–${lastLegend.max.toFixed(3)} · ไม่ใช่ FoS`;
    const caption=`${scenario?.label||''} | ${plotted}${deform&&result?` | รูปทรงขยาย Δu ×${exaggeration}`:' | รูปทรงเดิม'}`;
    ctx.font='12px system-ui, sans-serif';ctx.textAlign='center';ctx.textBaseline='bottom';ctx.fillStyle='#58717b';ctx.fillText(caption,width/2,height-4,width-25);
  }
  function draw(){
    dirty=false;if(!ctx||!mesh||!project)return;
    ctx.clearRect(0,0,width,height);
    const gradient=ctx.createLinearGradient(0,0,0,height);gradient.addColorStop(0,'#f8faf9');gradient.addColorStop(1,'#eaf0ef');ctx.fillStyle=gradient;ctx.fillRect(0,0,width,height);
    ctx.strokeStyle='rgba(105,132,140,.075)';ctx.lineWidth=1;for(let x=0;x<width;x+=36){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,height);ctx.stroke();}for(let y=0;y<height;y+=36){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke();}
    const data=fitData();for(const face of sceneFaces(data)){path(face.points);ctx.fillStyle=face.color;ctx.fill();if(face.stroke){ctx.strokeStyle=face.stroke;ctx.lineWidth=.65;ctx.stroke();}}
    drawAnnotations(data);
  }
  function requestDraw(){if(!dirty){dirty=true;requestAnimationFrame(draw);}}
  function resize(){const rect=canvas.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,2);width=Math.max(1,rect.width);height=Math.max(1,rect.height);canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);requestDraw();}
  const observer=new ResizeObserver(resize);observer.observe(canvas);
  function select(x,y){let best=-1,distance=15;for(let i=0;i<projected.length;i++){if(section&&Math.abs(mesh.nodes[i][2]-mesh.bounds.max[2])>1e-6)continue;const p=projected[i],d=Math.hypot(x-p.x,y-p.y);if(d<distance){best=i;distance=d;}}selected=best;onSelect(best<0?null:{index:best,coordinates:mesh.nodes[best],displacement:result?.displacements?.[best]||null,magnitudeMm:result?result.magnitude[best]*1000:null});requestDraw();}
  canvas.addEventListener('contextmenu',event=>event.preventDefault());
  canvas.addEventListener('pointerdown',event=>{canvas.setPointerCapture(event.pointerId);pointers.set(event.pointerId,[event.clientX,event.clientY]);pointerStart={x:event.clientX,y:event.clientY,moved:false};});
  canvas.addEventListener('pointermove',event=>{
    if(!pointers.has(event.pointerId))return;const previous=pointers.get(event.pointerId),dx=event.clientX-previous[0],dy=event.clientY-previous[1];
    if(pointerStart&&Math.hypot(event.clientX-pointerStart.x,event.clientY-pointerStart.y)>4)pointerStart.moved=true;
    if(pointers.size===2){const other=[...pointers.entries()].find(([id])=>id!==event.pointerId)?.[1];if(other){const old=Math.hypot(previous[0]-other[0],previous[1]-other[1]),now=Math.hypot(event.clientX-other[0],event.clientY-other[1]);if(old>2)zoom=clamp(zoom*now/old,.35,4);pan[0]+=dx/2;pan[1]+=dy/2;}}
    else if(event.shiftKey||event.buttons===2||section){pan[0]+=dx;pan[1]+=dy;}
    else{yaw+=dx*.007;pitch=clamp(pitch+dy*.005,-.22,1.25);}
    pointers.set(event.pointerId,[event.clientX,event.clientY]);requestDraw();
  });
  canvas.addEventListener('pointerup',event=>{if(pointerStart&&!pointerStart.moved&&pointers.size===1){const rect=canvas.getBoundingClientRect();select(event.clientX-rect.left,event.clientY-rect.top);}pointers.delete(event.pointerId);pointerStart=null;});
  canvas.addEventListener('pointercancel',event=>{pointers.delete(event.pointerId);pointerStart=null;});
  canvas.addEventListener('wheel',event=>{event.preventDefault();zoom=clamp(zoom*Math.exp(-event.deltaY*.0011),.35,4);requestDraw();},{passive:false});
  canvas.addEventListener('keydown',event=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','0'].includes(event.key)){event.preventDefault();if(event.key==='ArrowLeft')yaw-=.13;if(event.key==='ArrowRight')yaw+=.13;if(event.key==='ArrowUp')pitch=clamp(pitch+.1,-.22,1.25);if(event.key==='ArrowDown')pitch=clamp(pitch-.1,-.22,1.25);if(event.key==='+'||event.key==='=')zoom=clamp(zoom*1.1,.35,4);if(event.key==='-')zoom=clamp(zoom/1.1,.35,4);if(event.key==='0'){yaw=-.72;pitch=.43;zoom=1;pan=[0,0];section=false;}requestDraw();}});
  return {
    setData(data){project=data.project;mesh=data.mesh;result=data.result||null;scenario=data.scenario||null;selected=-1;requestDraw();},
    setOptions(options){if(options.field)field=options.field;if(typeof options.mesh==='boolean')showMesh=options.mesh;if(typeof options.deform==='boolean')deform=options.deform;if(typeof options.water==='boolean')showWater=options.water;if(Number.isFinite(options.exaggeration))exaggeration=options.exaggeration;requestDraw();},
    reset(){yaw=-.72;pitch=.43;zoom=1;pan=[0,0];section=false;requestDraw();},
    crossSection(){section=true;yaw=0;pitch=0;zoom=1;pan=[0,0];requestDraw();},
    zoomBy(factor){zoom=clamp(zoom*factor,.35,4);requestDraw();},
    snapshot(){draw();return canvas.toDataURL('image/png');},
    destroy(){observer.disconnect();},
  };
}
