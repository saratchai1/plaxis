// Quantities cross this boundary in SI. No implicit engineering units.
const fields = [
  ['thickness_m', 'H|thickness|หนา|ความหนา', {m:1,mm:.001,เมตร:1}],
  ['E_Pa', 'E|modulus|โมดูลัส', {Pa:1,kPa:1e3,MPa:1e6}],
  ['nu', 'nu|ν|poisson', {'':1}],
  ['k_m_s', 'k|permeability|สัมประสิทธิ์การซึมผ่าน', {'m/s':1,'m/d':1/86400}],
  ['surcharge_Pa', 'q|surcharge|น้ำหนักบรรทุก', {Pa:1,kPa:1e3,MPa:1e6}],
  ['duration_s', 'duration|time|ภายใน|ระยะเวลา', {s:1,h:3600,d:86400,day:86400,days:86400,วัน:86400}],
  ['drop_m', 'drop|ลดระดับน้ำ', {m:1,เมตร:1}]
];
export function parseIntent(text) {
  if(typeof text!=='string'||text.length>8000) throw Error('Invalid instruction');
  const column=/consolidation|settlement|ทรุดตัว/i.test(text);
  const bank=/drawdown|ลดระดับน้ำ/i.test(text);
  const analysis=column===bank?'unknown':column?'consolidation':'drawdown';
  const errors=[],parameters={};
  if(analysis==='unknown') errors.push('Choose one supported analysis');
  if(column && /unsaturated|undrained|multilayer|multi-layer|double drainage|creep|ramp load|ไม่อิ่มตัว|หลายชั้น/i.test(text))
    errors.push('Unsupported column assumptions');
  const remaining=text.split('');
  for(const [key,labels,scale] of fields){
    const re=new RegExp('(?:^|[^a-zA-Z0-9_])(?:'+labels+')\\s*(?:[=:]\\s*)?([+-]?(?:\\d*\\.)?\\d+(?:e[+-]?\\d+)?)\\s*([a-zA-Z/ก-๙]*)(?=$|[\\s,;])','gi');
    for(const match of text.matchAll(re)){
      remaining.fill(' ',match.index,match.index+match[0].length);
      const unit=match[2],value=Number(match[1])*scale[unit];
      if(Object.hasOwn(parameters,key)) errors.push('Duplicate '+key);
      if(!Object.hasOwn(scale,unit)||!Number.isFinite(value)||value<=0||(key==='nu'&&value>=.499))
        errors.push('Invalid value or unit for '+key);
      else parameters[key]=value;
    }
  }
  if (/[0-9๐-๙=]/.test(remaining.join(''))) errors.push('Unparsed number or assignment');
  if(parameters.duration_s!==undefined&&(parameters.duration_s<1||parameters.duration_s>3.16e9))
    errors.push('Unsupported duration');
  const required=analysis==='drawdown'?['drop_m','duration_s']:fields.slice(0,6).map(f=>f[0]);
  for(const k in parameters) if(!required.includes(k))errors.push('Conflicting input '+k);
  return {analysis,parameters,missing:required.filter(k=>!(k in parameters)),errors};
}
