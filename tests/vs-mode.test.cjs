const {test}=require('node:test'),assert=require('node:assert/strict');
const {ScoreStore}=require('../backend/store.cjs'),{sqliteBinding}=require('../backend/sqlite-binding.cjs');
const rules=require('../backend/vs-rules.cjs');
function game(n,score=100,guesses=6){
 const counts={};return {requestId:'vs_test_request_'+String(n).padStart(5,'0'),packId:'003',gameMode:'express',initials:'AAA',score,guesses,
  answers:['GK','DF','DF','MD','MD','AT'].map((position,i)=>({personId:'player:'+n+'-'+i,name:'Player '+n+' '+i,position,
   clubs:['AAA'],contributions:[{recordId:'record-'+n+'-'+i,points:i===0?score:0}],rarity:'UNI',clubTier:1}))};
}
async function setup(){
 const {VSStore}=await import('../backend/cloudflare/vs-store.mjs');
 const local=new ScoreStore(':memory:',{now:()=>new Date('2026-12-03T12:00Z')});
 local.addPack({id:'003',formation:'4-4-2',revision:'test',opensAt:'2026-12-03',closesAt:'2026-12-04'});
 local.addPack({id:'004',formation:'4-4-2',revision:'test',opensAt:'2026-12-04',closesAt:'2026-12-05'});
 local.db.prepare('INSERT INTO release_schedule VALUES(?,?,?,?)').run('004','{}','test',local.now().toISOString());
 const vs=new VSStore(sqliteBinding(local.db),{now:()=>local.now()});
 const inputs=[];
 function save(n,score=100,guesses=6){const receipt=local.submit(game(n,score,guesses));inputs[n-1]={packId:'003',gameMode:'express',initials:receipt.initials,reference:receipt.reference};return inputs[n-1];}
 return {local,vs,inputs,save,id:'challenge_test_00000000000000000001'};
}
test('VS entries use initials and result codes, remain idempotent, and preserve leader snapshots',async()=>{
 const {local,vs,inputs,save,id}=await setup();
 try{
  save(1,100);save(2,200);save(3,300);
  const first=await vs.create({...inputs[0],challengeId:id});assert.equal(first.resultId,null);
  const intro=await vs.intro(id);assert.equal(intro.initials,'AAA');assert.equal(intro.score,undefined);assert.equal(intro.standings,undefined);
  await assert.rejects(vs.results(id,null,inputs[1]),{status:403});
  const [second,third]=await Promise.all([vs.enter(id,inputs[1]),vs.enter(id,inputs[2])]);
  assert.deepEqual(await vs.enter(id,inputs[1]),second);
  const result=await vs.results(id,second.resultId);assert.equal(result.matchup.opponent.id,first.participantId);
  assert.equal(result.matchup.entrant.score,200);assert.equal(result.standings[0].score,300);
  const last=await vs.results(id,third.resultId);assert.equal(last.matchup.opponent.id,second.participantId);
  assert.equal(last.standings.length,3);assert.equal(new Set(last.combined.selections.map(a=>a.personId)).size,6);
  const [tomorrowA,tomorrowB]=await Promise.all([vs.tomorrow(id,inputs[0]),vs.tomorrow(id,inputs[2])]);
  assert.equal(tomorrowA.id,tomorrowB.id);assert.equal(tomorrowA.gameMode,'express');assert.equal(tomorrowA.status,'scheduled');assert.equal(tomorrowA.count,0);
  await assert.rejects(vs.enter(tomorrowA.id,inputs[0]),{status:409});
  local.now=()=>new Date('2026-12-04');
  assert.equal((await vs.intro(tomorrowA.id)).status,'active');
  assert.equal((await vs.results(id,second.resultId)).matchup.entrant.score,200);
  assert.deepEqual(await vs.enter(id,inputs[1]),second);
  assert.equal((await vs.intro(id)).status,'closed');
  assert.equal(local.db.prepare('SELECT count(*) n FROM submissions').get().n,3);
 }finally{local.close();}
});
test('unlimited replays can create new challenges while each existing challenge entry stays immutable',async()=>{
 const {local,vs,inputs,save,id}=await setup();
 try{
  save(1);save(2);const first=await vs.create({...inputs[0],challengeId:id});
  save(4,999);
  assert.deepEqual(await vs.enter(id,inputs[0]),first);
  const secondId='challenge_test_00000000000000000002';
  await vs.create({...inputs[3],challengeId:secondId});
  assert.equal((await vs.results(secondId,null,inputs[3])).standings[0].score,999);
  assert.equal((await vs.results(id,null,inputs[0])).standings[0].score,100);
  local.now=()=>new Date('2026-12-04');await assert.rejects(vs.enter(id,inputs[1]),{status:409});
  assert.equal(local.db.prepare('SELECT count(*) n FROM vs_participants').get().n,2);
 }finally{local.close();}
});
test('ranking preserves competitive ties and uses guesses before operational time order',()=>{
 const rows=rules.standings([{id:'b',score:100,guesses:6,completedAt:'2'},{id:'a',score:100,guesses:6,completedAt:'1'},{id:'c',score:100,guesses:7,completedAt:'0'}]);
 assert.deepEqual(rows.map(r=>[r.id,r.rank]),[['a',1],['b',1],['c',3]]);
});
test('shared initials and codes are validated; forged scores and foreign carried results cannot alter a match',async()=>{
 const {local,vs,inputs,save,id}=await setup();
 try{
  save(1,100);save(2,200);save(3,300);
  await vs.create({...inputs[0],challengeId:id,score:9999999});
  await assert.rejects(vs.create({...inputs[2],challengeId:id}),{status:409});
  assert.equal((await vs.intro(id)).count,1);
  assert.deepEqual((await vs.intro(id)).players.map(p=>({...p})),[{initials:inputs[0].initials,reference:inputs[0].reference}]);
  await assert.rejects(vs.enter(id,{...inputs[1],initials:'BAD'}),{status:409});
  await assert.rejects(vs.enter(id,{...inputs[1],reference:'not-a-code'}),{status:400});
  await assert.rejects(vs.enter(id,{...inputs[1],players:[inputs[2]]}),{status:403});
  await assert.rejects(vs.enter(id,{...inputs[1],players:[inputs[0],inputs[0]]}),{status:400});
  const second=await vs.enter(id,{...inputs[1],players:[inputs[0]],score:9999999});
  const result=await vs.results(id,second.resultId);assert.equal(result.matchup.entrant.score,200);
  assert.equal(result.matchup.opponent.score,100);assert.equal(result.players.length,2);
  assert.ok(!JSON.stringify(result).includes('requestId'));
  assert.ok(!JSON.stringify(result).includes('identity'));
  assert.equal(local.db.prepare('SELECT count(*) n FROM vs_participants').get().n,2);
 }finally{local.close();}
});
test('combined assignment beats greedy choices, preserves shared credit, and matches exhaustive optimum',()=>{
 const answer=(slot,person,points)=>({slotId:slot,personId:person,name:person,points,clubSeasonId:'AAA',multiplier:1,rarity:'UNI'});
 const participants=[{id:'a',initials:'AAA',selections:[answer('DF1','x',10),answer('DF2','y',1)]},{id:'b',initials:'BBB',selections:[answer('DF1','z',9),answer('DF2','x',10)]}];
 assert.equal(rules.combined(participants).score,19);
 participants.push({...participants[1],id:'c'});
 assert.equal(rules.combined(participants).selections[0].contributors.length,2);
 for(let seed=1;seed<30;seed++){
  const group=Array.from({length:3},(_,p)=>({id:String(p),initials:'AAA',selections:Array.from({length:3},(_,s)=>answer('DF'+s,String((s+p)%4),(seed*(p+3)*(s+7))%29))}));
  let best=-Infinity;
  for(const a of group)for(const b of group)for(const c of group){const picks=[a.selections[0],b.selections[1],c.selections[2]];if(new Set(picks.map(p=>p.personId)).size===3)best=Math.max(best,picks.reduce((sum,p)=>sum+p.points,0));}
  assert.equal(rules.combined(group).score,best);
  assert.deepEqual(rules.combined(group),rules.combined(group.slice().reverse()));
 }
});
