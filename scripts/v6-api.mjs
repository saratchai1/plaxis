// Loopback-only, same-origin API. Accept bounded numeric form values only.
// No shell, file paths, free-form meshes, commands or tools chosen by client.
import {createRequire} from 'node:module';
import {runSite} from './site-api.mjs';
import {generalModel} from '../web/examples.mjs';

let busy=false;
async function health(root) {
  const sdk=createRequire(new URL('../mcp/package.json',import.meta.url));
  const {Client}=sdk('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport}=sdk('@modelcontextprotocol/sdk/client/stdio.js');
  const client=new Client({name:'local-workbench',version:'7.0.0-rc.1'});
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,args:['mcp/server.mjs'],cwd:root}),{timeout:8000});
    const {tools}=await client.listTools({}, {timeout:5000});
    return {registered:tools.length,checked:new Date().toISOString()};
  }finally {await client.close();}
}
async function solve(model,res) {
  const bridge=await import('../mcp/bridge.mjs');
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  res.on('close',cancel);
  try {
    return {model,result:await bridge.solve(model,controller.signal)};
  }finally{
    res.off('close',cancel);
  }
}
export async function localApi(req,res,root,pathname) {
  const reply=(status,body)=>{
    if(res.destroyed)return;
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(JSON.stringify(body));
  };
  const host=req.headers.host;
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
    !/^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/.test(host) ||
    req.headers.origin!=='http://'+host || req.method!=='POST' ||
    req.headers['content-type']!=='application/json') return reply(403,{error:'Local browser only'});
  if(!['/api/wall-export','/api/wall','/api/solve','/api/mcp','/api/plan','/api/site','/api/site-monitor','/api/contact'].includes(pathname))return reply(404,{error:'Unknown route'});
  const parts=[];
  let size=0;
  try{
    for await (const part of req) {
      size+=part.length;
      if(size>((pathname==='/api/site-monitor'||pathname==='/api/wall-export')?540*1024:pathname==='/api/wall'?65536:8192)) return reply(413,{error:'Payload too large'});
      parts.push(part);
    }
    if(busy)return reply(429,{error:'Calculation in progress'});
    busy=true;
    try{
      const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)));
      const keys={'/api/wall-export':['cases','checks'],'/api/wall':['model'],'/api/contact':['side','depth','E','nu','mu','n'],'/api/solve':['id','values'],'/api/mcp':[],'/api/plan':['instruction'],'/api/site':['model'],
        '/api/site-monitor':['model','site','datum','epoch','pressureID','settlementID','observations']}[pathname];
      if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).length!==keys.length || keys.some(k=>!Object.hasOwn(body,k))){
        return reply(422,{error:'Unexpected request fields'});
      }
      if(pathname==='/api/wall-export'||pathname==='/api/wall'||pathname==='/api/site'||pathname==='/api/site-monitor'||pathname==='/api/contact'){
        const controller=new AbortController();
        const cancel=()=>controller.abort();
        res.once('close',cancel);
        try {
          if(pathname==='/api/wall-export'){
            const {execute}=await import('../mcp/bridge.mjs');
            return reply(200,await execute(['-m','workflows.wall_export'],body,controller.signal));
          }
          if(pathname==='/api/wall'){
            const {runWall}=await import('./wall-api.mjs');
            return reply(200,await runWall(body.model,controller.signal));
          }
          if(pathname==='/api/contact'){
            if(!keys.every(key=>Number.isFinite(body[key]))) return reply(422,{error:'Numeric inputs required'});
            const {execute}=await import('../mcp/bridge.mjs');
            const packet=await execute(['-m','crossv6.square_live'],body,controller.signal);
            if(packet.designApproval!==false || packet.rock?.length!==96 || packet.travel?.length!==113 ||
               !keys.every(k=>packet.inputs?.[k]===body[k]))throw Error('Incomplete contact result');
            return reply(200,packet);
          }
          return reply(200,await runSite(body,pathname==='/api/site-monitor',controller.signal));
        } finally { res.off('close',cancel); }
      }
      const {id,values,instruction}=body;
      if(pathname==='/api/plan'){
        const {parseProblem}=await import('../workflows/planner.mjs');
        return reply(200,parseProblem(instruction));
      }
      const output=pathname==='/api/mcp' ? await health(root) : await solve(generalModel(id,values),res);
      reply(200,output);
    }finally{busy=false;}
  }catch(e){reply(422,{error:e.message});}
}
