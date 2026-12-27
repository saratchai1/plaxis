// Authorized loopback discovery only. Do not guess proprietary tool names.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const requireSDK = createRequire(new URL('../../mcp/package.json', import.meta.url));
const { Client } = requireSDK('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = requireSDK('@modelcontextprotocol/sdk/client/streamableHttp.js');

export function endpoint(address) {
  const url = new URL(address);
  if (!['127.0.0.1','[::1]'].includes(url.hostname) || !['http:','https:'].includes(url.protocol)
      || url.username || url.password || url.search || url.hash) {
    throw Error('Use local loopback only and supply credentials separately');
  }
  return url;
}

export async function discover(client) {
  const tools = [], seen = new Set();
  let cursor;
  do {
    const page = await client.listTools(cursor ? {cursor} : {});
    for (const {name, inputSchema, outputSchema, annotations} of page.tools) {
      if (!name || seen.has(name) || !inputSchema || seen.size>=1024) throw Error('Invalid tool catalog');
      seen.add(name);
      tools.push({name,inputSchema,outputSchema,readOnlyHint:annotations?.readOnlyHint});
    }
    cursor = page.nextCursor;
    if (cursor && !page.tools.length) throw Error('Invalid cursor');
  } while (cursor);
  return {server:client.getServerVersion(),tools,solverStatus:'PENDING_REVIEW'};
}

async function main() {
  const url=endpoint(process.argv[2]);
  const token=process.env.TELLUS_MCP_TOKEN;
  const client = new Client({name:'geoflow-discovery',version:'7.0.0-rc.1'});
  const transport=new StreamableHTTPClientTransport(url, {
    requestInit: {headers:token ? {Authorization:'Bearer '+token} : {},redirect:'error'}
  });
  try {
    await client.connect(transport);
    console.log(JSON.stringify(await discover(client),null,2));
  } finally {
    await client.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  main().catch(()=>{ console.error('MCP discovery unavailable. Check local endpoint, credentials and license.'); process.exitCode=2; });
}
