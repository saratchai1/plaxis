import {problem,checkResponse} from '../web/site-model.mjs';

// Do not expose unrestricted general.solve or application paths to HTTP callers.
export async function runSite(body,monitor,signal){
  const {model}=body;
  const issue=problem(model);
  if(issue)throw Error('Invalid site model: '+issue);
  const {solve,execute}=await import('../mcp/bridge.mjs');
  if(!monitor){
    const result=await solve({...model,analysis:'site_study'},signal);
    const packet={model,result};
    if(!checkResponse(model,packet))throw Error('Incomplete site calculation');
    return packet;
  }
  const {site,datum,epoch,settlementID,pressureID,observations}=body;
  if(![site,datum,epoch,settlementID,pressureID].every(v=>typeof v==='string'&&v.length>0&&v.length<=64)
    ||settlementID===pressureID||typeof observations!=='string'||Buffer.byteLength(observations)>256*1024
    ||!observations.isWellFormed())throw Error('Invalid observation metadata or size');
  const instruments=[{instrument:settlementID,quantity:'settlement'},{instrument:pressureID,quantity:'excess_pressure'}];
  const predictions={site,datum,epoch,instruments,model};
  const report=await execute(['-I','mcp/v7_monitor.py'],{predictions,observations},signal);
  if(report.designApproval!==false||report.modelSha256!==report.solver?.modelSha256||
     report.predictionSource!=='GEOFLOW_FEM'||report.channels?.length!==2)throw Error('Monitoring evidence mismatch');
  return report;
}
