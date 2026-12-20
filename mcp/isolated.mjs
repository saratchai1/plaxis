/** Stateless allowlist for an externally isolated evaluation runner.
 * The supervising evaluator owns the complete stdio transcript. */
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {CallToolRequestSchema,ListToolsRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {solveModel} from './bridge.mjs';

const server=new Server({name:'geoflow-general',version:'6.0.0-rc.1'},{capabilities:{tools:{}}});
server.setRequestHandler(ListToolsRequestSchema,()=>({tools:[solveModel.spec]}));
server.setRequestHandler(CallToolRequestSchema,({params},{signal})=>{
  if(params.name!=='solve_model') return {isError:true,content:[{type:'text',text:'UNSUPPORTED_CAPABILITY'}]};
  return solveModel.invoke(params.arguments??{},signal);
});
await server.connect(new StdioServerTransport());
