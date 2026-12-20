import {trialUnsaturatedBank,runUnsaturatedBank} from './soil3d/biot-bank-unsaturated.mjs';
import {validateDemo} from './examples.mjs';

export function trialModel(v) {
  validateDemo('bank',v);
  const input=trialUnsaturatedBank(), total=v.days+v.hold;
  Object.assign(input.flow,{initialRiver:v.start,inlandHead:v.start,finalRiver:v.end,drawdownDays:v.days,durationDays:total});
  input.drawdownDt=Math.min(1,v.days/v.substeps);
  input.outputDays=Array.from({length:v.days===1?v.substeps+1:v.days+1},(_,i)=>v.days===1?i/v.substeps:i);
  for(let i=1;i<=v.hold;i++) input.outputDays.push(v.days+i);
  for(const h of input.flow.hydraulics) for(const k of ['kx','ky','kz']) h[k]*=v.scale;
  return input;
}

if (typeof self!=='undefined' && typeof window==='undefined') self.onmessage=({data})=>{
  try {
    const result=runUnsaturatedBank(trialModel(data),{onStep:step=>postMessage({step})});
    if(result.status!=='complete') throw Error(result.reason || result.status);
    postMessage({result});
  } catch(error) {postMessage({error:error.message});}
};
