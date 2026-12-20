// Dry prescribed circle. m, kN/m³, kPa, degrees. No surface search.
import { makeSlices, bishop } from '../web/soil3d/stability-kernel.mjs';
const config=JSON.parse(process.argv[2]);
const {length, sag, crest, phi, gamma, ratio, slices}=config;
const profile={toe:0,crest,ratio,base:-10,river:-10,head:-10,q:0,gw:9.81,
  layers:[{basis:'effective',dry:gamma,sat:gamma,c:0,phi,bottom:-10}]};
const cut=makeSlices(profile,0,length,sag,slices);
if(!cut) throw Error('Circle does not intersect correctly');
const result=bishop(cut.slices);
if(!result.ok) throw Error(result.reason);
console.log(JSON.stringify(result));
