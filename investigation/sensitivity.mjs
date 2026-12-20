import { bankInputs } from '../teamg/drawdown.mjs';
import { runUnsaturatedBank } from '../web/soil3d/biot-bank-unsaturated.mjs';
import { run } from './plastic.mjs';
import { pathToFileURL } from 'node:url';

// Extra explicit breaks force vertices on the slope, at the toe and next to
// material interfaces. Split layers retain their original material IDs.
export function trial({level=0, k=1, ratio=2, storage=1, refine=1}={}) {
  const input=bankInputs('A','elastic',refine);
  // Large throughflow needs tighter relative fluid iterations for the
  // independent 1e-6 m³ absolute cumulative closure gate.
  if(k>10)input.tolerance=1e-9;
  const project=input.flow.mechanical.project;
  const breaks=[[],[89.5,97],[87,89.5,94.5,97]][level];
  let top=project.geometry.crestElevation;
  project.layers=project.layers.flatMap(layer=>{
    const additions=breaks.filter(y=>y<top && y>layer.bottomElevation)
      .sort((a,b)=>b-a).map(y=>({...layer,id:'split-'+Math.round(y*10),bottomElevation:y}));
    top=layer.bottomElevation;
    return [...additions,layer];
  });
  for (const h of input.flow.hydraulics) {
    h.kx*=k;
    h.kz*=k;
    h.ky=h.kx/ratio;
    h.Ss*=storage;
  }
  return input;
}

export const variants={
  base:{}, mid:{level:1}, fine:{level:2}, dt2:{refine:2}, dt4:{refine:4},
  low2:{k:.01},low:{k:.1},high:{k:10},high2:{k:100},
  iso:{ratio:1},aniso:{ratio:10},stiff:{storage:.1},soft:{storage:10}
};
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const keys=process.argv.length>2?process.argv.slice(2):Object.keys(variants);
  for (const id of keys){
    if(!Object.hasOwn(variants,id))throw Error('Unknown sensitivity case');
    await run('trial-'+id,trial(variants[id]),runUnsaturatedBank);
  }
}
