// Exercise the actual calculator handler, solver and serializers without a
// public listener. No provider or browser credentials are involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {localApi} from '../scripts/v6-api.mjs';
import {generalModel,validateDemo} from '../web/examples.mjs';
import {balanceCheck,extract,report,vtk} from '../web/calculation-results.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const instruction='วิเคราะห์อัดตัวคายน้ำ กว้าง 7 เมตร หนา 6 เมตร E 12 MPa nu .29 q 41 kPa k 1e-8 m/s alpha .9 storage 2e-8 1/Pa ภายใน 12 วัน';
async function request(path,body,{method='POST',address='127.0.0.1',headers={},parts}={}) {
  const req=Readable.from(parts??[Buffer.from(JSON.stringify(body))]);
  Object.assign(req,{method,socket:{remoteAddress:address},
    headers:{host:'127.0.0.1:3000',origin:'http://127.0.0.1:3000','content-type':'application/json',...headers}});
  const res=new EventEmitter();
  res.writeHead=(status,headers)=>Object.assign(res,{status,headers});
  res.end=payload=>{res.body=JSON.parse(payload);};
  await localApi(req,res,root,path);
  assert.equal(res.headers['Cache-Control'],'no-store');
  assert.equal(res.headers['X-Content-Type-Options'],'nosniff');
  return res;
}

test('local calculator rejects off-origin requests, malformed payloads and extra fields',async()=>{
  for(const options of [
    {address:'192.0.2.4'},{method:'GET'},{headers:{origin:'https://example.invalid'}},
    {headers:{host:'example.invalid',origin:'http://example.invalid'}},{headers:{'content-type':'text/plain'}},
  ])assert.equal((await request('/api/plan',{instruction},options)).status,403);
  assert.equal((await request('/api/unknown',{})).status,404);
  assert.equal((await request('/api/plan',{instruction:'ก'.repeat(3000)})).status,413);
  assert.equal((await request('/api/plan',null,{parts:[Buffer.from([255])]})).status,422);
  for(const [path,body] of [
    ['/api/plan',{instruction,extra:true}],['/api/plan',{instruction:null}],
    ['/api/mcp',{tool:'create_project'}],['/api/solve',{id:'clay',values:{},model:{}}],
    ['/api/solve',{id:['clay'],values:{}}],['/api/solve',{id:'wall',values:null}],
  ])assert.equal((await request(path,body)).status,422);
});

test('split Thai UTF-8 produces the same engineering input as the editable calculator',async()=>{
  const parts=[...Buffer.from(JSON.stringify({instruction}))].map(b=>Buffer.from([b]));
  const {status,body:p}=await request('/api/plan',null,{parts});
  assert.equal(status,200);
  assert.equal(p.status,'READY');
  const values={length:6,width:7,modulus:12,nu:.29,k:1e-8,alpha:.9,storage:2e-8,load:41,days:12,steps:4,segments:6};
  assert.throws(()=>validateDemo(['clay'],values));
  const m=generalModel('clay',values);
  assert.deepEqual(m.materials,p.model.materials);
  assert.deepEqual(m.geometry.size,p.model.geometry.size);
  assert.deepEqual(m.loads,p.model.loads);
  assert.equal(m.stages[0].duration,p.model.stages[0].duration);
  const reply=await request('/api/solve',{id:'clay',values});
  assert.equal(reply.status,200,reply.body.error);
  const {result,model}=reply.body;
  assert.deepEqual(m,model);
  assert.equal(result.converged,true);
  const data=extract('clay',result),balance=balanceCheck('clay',model,result);
  assert.equal(data.rows.length,4);
  assert.equal(data.rows.at(-1)[0],12);
  assert.ok(data.rows.at(-1)[1]>0);
  assert.ok(balance.maxAbs<1e-6);
  const parsed=vtk({id:'clay',result});
  assert.match(parsed,/POINTS 35 double/);
  assert.match(parsed,/SCALARS excess_pressure_Pa double/);
  const html=report({id:'clay',title:'<Review> & ข้อมูล',values,balance,solver:result.engine,
    calculatedAt:result.calculatedAt,hash:result.sha256,elapsedMs:1,...data},1,'data:image/png;base64,');
  assert.match(html,/&lt;Review&gt; &amp; ข้อมูล/);
  assert.ok(html.includes(result.sha256));
});
