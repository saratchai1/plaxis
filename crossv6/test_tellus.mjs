import assert from 'node:assert/strict';
import test from 'node:test';
import {endpoint, discover} from './workstation/tellus.mjs';

test('Tellus discovery accepts loopback only', () => {
  assert.equal(endpoint('http://127.0.0.1:5260/mcp').port,'5260');
  for (const url of ['file:///tmp/a','https://example.org/mcp','http://127.0.0.1?token=x','https://user@127.0.0.1']) {
    assert.throws(()=>endpoint(url));
  }
});
test('MCP inventory reads all pages without calling a solver', async () => {
  const client={
    getServerVersion:()=>({name:'contract-fixture',version:'1'}),
    listTools:async ({cursor})=>({tools:[{name:cursor?'second':'first',inputSchema:{type:'object'}}],nextCursor:cursor?undefined:'2'})
  };
  const report=await discover(client);
  assert.equal(report.solverStatus,'PENDING_REVIEW');
  assert.deepEqual(report.tools.map(t=>t.name),['first','second']);
  await assert.rejects(discover({listTools:async()=>({tools:[],nextCursor:'1'})}));
});
