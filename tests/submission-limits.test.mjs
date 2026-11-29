import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../backend/cloudflare/worker.mjs';

const post=(ip='192.0.2.1',extra={})=>new Request('https://scores.test/api/submissions',{
 method:'POST',headers:{'Content-Type':'application/json',...(ip?{'CF-Connecting-IP':ip}:{}),...extra},body:'{'
});
const noDatabase={prepare(){throw Error('Unexpected database access')}};

test('submission gate limits attempts across changing caller headers before parsing or D1',async()=>{
 let time=0;const counts=new Map();const keys=[];
 const env={DB:noDatabase,SUBMISSION_LIMITER:{async limit({key}){
  keys.push(key);const bucket=key+':'+Math.floor(time/60000);
  const count=counts.get(bucket)||0;counts.set(bucket,count+1);return {success:count<10};
 }}};
 for(let i=0;i<10;i++)assert.equal((await worker.fetch(post(),env)).status,400);
 const blocked=await worker.fetch(post('192.0.2.1',{'X-Forwarded-For':'192.0.2.99','X-Real-IP':'192.0.2.98'}),env);
 assert.equal(blocked.status,429);assert.equal(blocked.headers.get('Retry-After'),'60');
 assert.equal(blocked.headers.get('Cache-Control'),'no-store');
 assert.match((await blocked.json()).error,/Wait a minute/);
 assert.equal(new Set(keys).size,1);
 assert.equal((await worker.fetch(post('192.0.2.2'),env)).status,400);
 time=60000;assert.equal((await worker.fetch(post(),env)).status,400);
});

test('missing IP shares a limited fallback; missing/broken binding fails closed',async()=>{
 let key;const env={DB:noDatabase,SUBMISSION_LIMITER:{async limit(input){key=input.key;return {success:false}}}};
 assert.equal((await worker.fetch(post(null),env)).status,429);assert.equal(key,'submissions:unknown');
 assert.equal((await worker.fetch(post(),{DB:noDatabase})).status,503);
 env.SUBMISSION_LIMITER.limit=async()=>{throw Error('private provider detail')};
 const failed=await worker.fetch(post(),env);assert.equal(failed.status,503);
 assert.deepEqual(await failed.json(),{error:'Service unavailable'});
});

test('preflight and unrelated routes never consume submission allowance',async()=>{
 const env={DB:noDatabase,ALLOWED_ORIGINS:'https://game.test',SUBMISSION_LIMITER:{limit(){throw Error('Must not run')}}};
 const options=await worker.fetch(new Request('https://scores.test/api/submissions',{method:'OPTIONS',headers:{Origin:'https://game.test'}}),env);
 assert.equal(options.status,204);
 assert.equal((await worker.fetch(new Request('https://scores.test/missing'),env)).status,404);
 assert.equal((await worker.fetch(post('192.0.2.1',{Origin:'https://bad.test'}),env)).status,403);
});

test('live and sandbox limits are isolated and have the reviewed threshold',()=>{
 const configs=['wrangler.jsonc','wrangler.testing.jsonc'].map(name=>JSON.parse(fs.readFileSync(new URL('../backend/cloudflare/'+name,import.meta.url),'utf8')));
 const limits=configs.map(c=>c.ratelimits.find(r=>r.name==='SUBMISSION_LIMITER'));
 for(const limit of limits)assert.deepEqual(limit.simple,{limit:10,period:60});
 assert.notEqual(limits[0].namespace_id,limits[1].namespace_id);
});
