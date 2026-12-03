// Local-only integration check against Wrangler's actual Worker and D1 runtime.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn, execFileSync} = require('node:child_process');
const {ScoreStore} = require('../store.cjs');
const {seedReview, generateSubmissions} = require('../seed-review.cjs');
const cwd = __dirname;
const cli = process.env.PAGE302_WRANGLER || path.join(cwd, 'node_modules/wrangler/bin/wrangler.js');
const state = path.join(cwd, '.wrangler/runtime-check-vs-shared-codes');
const run = args => execFileSync(process.execPath, [cli, ...args], {cwd, encoding:'utf8'});
const quote = value => value === null ? 'NULL' : typeof value === 'number' ? String(value) : "'" + String(value).replaceAll("'", "''") + "'";
async function main() {
  fs.mkdirSync(state, {recursive:true});
  run(['d1','migrations','apply','DB','--local','--persist-to',state]);
  const store = new ScoreStore();
  const capacity=[];
  let sql = 'DELETE FROM vs_participants; DELETE FROM vs_challenges; DELETE FROM vs_squads; DELETE FROM release_events; DELETE FROM release_schedule; UPDATE release_control SET enabled=0,paused=0; DELETE FROM answers; DELETE FROM submissions; DELETE FROM publications; DELETE FROM packs;\n';
  try {
    seedReview(store);
    // Use a past pack for publication and a brief open window for submission checks.
    store.db.prepare('UPDATE packs SET formation=?,opens_at=?,closes_at=? WHERE id=?').run('4-3-3', new Date(Date.now()-3600000).toISOString(), new Date(Date.now()+3600000).toISOString(), '003');
    const {VSStore}=await import('./vs-store.mjs');
    const {sqliteBinding}=require('../sqlite-binding.cjs');
    const vs=new VSStore(sqliteBinding(store.db));
    for(const mode of ['full','express']){
      const packId=mode==='full'?'005':'006';
      store.addPack({id:packId,formation:'4-4-2',revision:'capacity',opensAt:new Date(Date.now()-3600000).toISOString(),closesAt:new Date(Date.now()+3600000).toISOString()});
      const codes=[];
      for(let n=1;n<=21;n++){
        const positions=mode==='express'?['GK','DF','DF','MD','MD','AT']:['GK','DF','DF','DF','DF','MD','MD','MD','MD','AT','AT','MAN'];
        const answers=positions.map((position,i)=>({personId:(position==='MAN'?'manager:':'player:')+n+'-'+i,name:'Selection '+n+' '+i,position,clubs:['AAA'],rarity:'UNI',clubTier:position==='MAN'?null:1,contributions:[{recordId:'record-'+n+'-'+i,points:n*10+i}]}));
        codes.push(store.submit({requestId:'runtime_capacity_'+mode+'_'+String(n).padStart(8,'0'),packId,gameMode:mode,initials:'AAA',answers,score:answers.reduce((sum,a)=>sum+a.contributions[0].points,0),guesses:positions.length+n}));
      }
      const id='runtime_capacity_'+mode+'_00000000000001';
      await vs.create({...codes[0],gameMode:mode,challengeId:id});
      for(let i=1;i<19;i++)await vs.enter(id,codes[i]);
      capacity.push({id,mode,codes});
    }
    for (const table of ['packs','submissions','answers','publications','vs_squads','vs_challenges','vs_participants']) {
      for (const row of store.db.prepare('SELECT * FROM '+table).all()) {
        sql += 'INSERT INTO '+table+' ('+Object.keys(row).join(',')+') VALUES ('+Object.values(row).map(quote).join(',')+');\n';
      }
    }
  } finally { store.close(); }
  const approved=JSON.stringify(JSON.parse(fs.readFileSync(path.join(cwd,'../../data/vggfax002.json'),'utf8')));
  sql += `INSERT INTO release_schedule VALUES('003',${quote(approved)},'runtime-approved',${quote(new Date().toISOString())});\n`;
  const fixture = path.join(state,'fixture.sql');
  fs.writeFileSync(fixture,sql);
  run(['d1','execute','DB','--local','--persist-to',state,'--file',fixture]);
  const child = spawn(process.execPath,[cli,'dev','--local','--port','8791','--persist-to',state],{cwd,stdio:['ignore','pipe','pipe']});
  let logs=''; child.stdout.on('data', b=>logs+=b); child.stderr.on('data', b=>logs+=b);
  const request = (route, options={}) => fetch('http://127.0.0.1:8791'+route, {headers:{Origin:'http://localhost:8080',...options.headers},...options});
  try {
    let ready=false;
    for(let i=0;i<100;i++) {
      try { if((await request('/api/results/latest')).ok){ready=true;break;} } catch {}
      if(child.exitCode!==null)throw Error(logs);
      await new Promise(r=>setTimeout(r,200));
    }
    assert.ok(ready,logs);
    const latestResponse=await request('/api/results/latest');
    assert.equal(latestResponse.headers.get('Access-Control-Allow-Origin'),'http://localhost:8080');
    const latest=await latestResponse.json(); assert.equal(latest.packId,'002'); assert.equal(latest.totalSubmissions,10);
    const matching=await (await request('/api/results/002?initials=VGG')).json(); assert.equal(matching.length,2);
    const detail=await (await request('/api/results/002?reference='+matching[0].reference)).json(); assert.equal(detail.length,1); assert.equal(detail[0].answers.length,12);
    const input={...generateSubmissions()[0],packId:'003',requestId:'runtime_check_submission',guesses:27};
    const post = data => request('/api/submissions',{method:'POST',headers:{Origin:'http://localhost:8080','Content-Type':'application/json'},body:JSON.stringify(data)});
    const savedResponse=await post(input); assert.equal(savedResponse.status,200); const saved=await savedResponse.json();
    assert.equal(saved.score,input.score); assert.equal(saved.guesses,27); assert.match(saved.reference,/^\d{6}$/);
    const vsBody={packId:input.packId,gameMode:'full',initials:saved.initials,reference:saved.reference,challengeId:'runtime_vs_challenge_0000000000001'};
    const vsPost=(path,body)=>request('/api/vs'+path,{method:'POST',headers:{Origin:'http://localhost:8080','Content-Type':'application/json'},body:JSON.stringify(body)});
    const vsCreated=await vsPost('',vsBody);assert.equal(vsCreated.status,200);const entry=await vsCreated.json();
    assert.equal(entry.resultId,null);
    const vsIntro=await (await request('/api/vs/'+vsBody.challengeId)).json();assert.equal(vsIntro.count,1);assert.equal(vsIntro.score,undefined);
    const vsView=await (await vsPost('/'+vsBody.challengeId+'/view',vsBody)).json();
    assert.equal(vsView.standings[0].score,input.score);assert.equal(vsView.combined.selections.length,12);
    assert.deepEqual(await (await vsPost('',vsBody)).json(),entry);
    for(const {id,mode,codes} of capacity){
      const responses=await Promise.all(codes.slice(19).map(code=>vsPost('/'+id+'/enter',{...code,players:codes.slice(0,19)})));
      assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
      const winner=responses.findIndex(r=>r.status===200),joined=await responses[winner].json();
      assert.equal((await responses[1-winner].json()).error,'CHALLENGE FULL · 20 ENTRIES');
      const full=await (await request('/api/vs/'+id)).json();assert.equal(full.count,20);assert.equal(full.acceptingEntries,false);
      const results=await (await request('/api/vs/'+id+'/results/'+joined.resultId)).json();
      assert.equal(results.standings.length,20);assert.equal(results.combined.selections.length,mode==='full'?12:6);
      assert.equal(results.matchup.entrant.resultVersion,20);
      assert.deepEqual(await (await vsPost('/'+id+'/enter',codes[19+winner])).json(),joined);
    }
    console.log('PASS: real Worker/D1 Full XI and Quick VI concurrent final-place submissions cap at 20, reject overflow, preserve retries and serve full results.');
    assert.equal((await post({...input,requestId:'runtime_forged_score',score:999999999})).status,422);
    assert.deepEqual(await (await post(input)).json(),saved);
    assert.equal((await post({...input,score:124})).status,409);
    assert.equal((await post({...input,requestId:'runtime_check_closed',packId:'002'})).status,409);
    assert.equal((await request('/api/results/003')).status,404);
    assert.equal((await request('/api/results/latest',{headers:{Origin:'https://unapproved.example'}})).status,403);
    assert.equal((await request('/api/submissions',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'})).status,400);
    assert.equal((await request('/api/submissions',{method:'POST',headers:{'Content-Type':'application/json'},body:'x'.repeat(32769)})).status,413);
    const rows=JSON.parse(run(['d1','execute','DB','--local','--persist-to',state,'--command',"SELECT (SELECT COUNT(*) FROM submissions WHERE pack_id='003') submissions, (SELECT COUNT(*) FROM answers JOIN submissions ON submissions.id=answers.submission_id WHERE pack_id='003') answers",'--json']));
    assert.equal(rows[0].results[0].submissions,1); assert.equal(rows[0].results[0].answers,12);
    // Test the actual Cron handler, D1 release calendar and frozen publication.
    const {scheduleSQL,adminSQL}=require('../../tools/release-scheduler.cjs');
    const time=Date.now(),iso=n=>new Date(time+n).toISOString();
    const payload=JSON.parse(fs.readFileSync(path.join(cwd,'../../data/vggfax003.json'),'utf8'));
    payload.packNumber='004';
    let releaseSql=`UPDATE packs SET closes_at=${quote(iso(-60000))} WHERE id IN ('003','005','006');\n`;
    releaseSql+=scheduleSQL([{packId:'004',formation:payload.formation,revision:'runtime-release',sha256:'runtime-release',payload:JSON.stringify(payload),opensAt:iso(-60000),closesAt:iso(3600000)}]);
    releaseSql+=adminSQL('enable',[]);
    const releaseFile=path.join(state,'release-fixture.sql');fs.writeFileSync(releaseFile,releaseSql);
    run(['d1','execute','DB','--local','--persist-to',state,'--file',releaseFile]);
    assert.equal((await (await request('/api/releases')).json()).currentPack,null);
    const future=await request('/api/packs/004');assert.equal(future.status,404);
    const trigger=()=>fetch('http://127.0.0.1:8791/cdn-cgi/local/scheduled?format=json&cron=*+*+*+*+*');
    const fired=await trigger();assert.equal(fired.status,200);assert.equal((await fired.json()).outcome,'ok');
    const manifest=await (await request('/api/releases')).json();assert.equal(manifest.currentPack,'004');
    assert.equal((await (await request('/api/packs/004')).json()).packNumber,'004');
    const final=await (await request('/api/results/latest')).json();assert.equal(final.packId,'003');assert.equal(final.totalSubmissions,1);
    await trigger();assert.deepEqual(await (await request('/api/results/latest')).json(),final);
    assert.equal((await post({...input,requestId:'runtime_scheduler_closed'})).status,409);
    assert.equal((await request('/api/packs/999')).status,404);
    // Exercise the real local rate-limit binding, not a mocked decision. Invalid
    // requests consume allowance too, without creating any scoreboard entries.
    let limited;
    for(let i=0;i<20;i++){
      const response=await request('/api/submissions',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'});
      if(response.status===429){limited=response;break;}
      assert.equal(response.status,400);
    }
    assert.ok(limited,'burst must reach the actual rate limiter');
    assert.equal(limited.headers.get('Retry-After'),'60');
    assert.equal((await request('/api/releases')).status,200);
    console.log('PASS: real submission rate limiter returns 429/Retry-After while release reads remain available.');
    console.log('PASS: actual Cron handler closes pack 003, publishes one frozen result, opens 004, hides unreleased content and retries safely.');
    console.log('PASS: actual Worker/D1 runtime, 10 closed results, lookup, 12 saved answers, unchanged score/guesses, retry, conflicts, closed pack, CORS and body validation.');
    console.log('PASS: actual Worker/D1 VS creation, immutable squad snapshot, code-referenced waiting results, combined assignment and idempotent retry.');
  } finally { child.kill(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
