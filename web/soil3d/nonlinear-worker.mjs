import { runNonlinear } from './nonlinear-fem.mjs';
self.onmessage=event=>{
  let last=0;
  try{
    const result=runNonlinear(event.data,{onStep:v=>self.postMessage({type:'step',value:v}),onProgress:v=>{const now=Date.now();if(now-last>180){last=now;self.postMessage({type:'progress',value:v});}}});
    self.postMessage({type:'result',value:result});
  }catch(e){self.postMessage({type:'error',message:e.message||String(e)});}
};