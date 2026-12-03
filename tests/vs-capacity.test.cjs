const {test}=require('node:test'),assert=require('node:assert/strict');
const {ScoreStore}=require('../backend/store.cjs'),{sqliteBinding}=require('../backend/sqlite-binding.cjs');
function game(mode,n){
 const positions=mode==='express'?['GK','DF','DF','MD','MD','AT']:['GK','DF','DF','DF','DF','MD','MD','MD','MD','AT','AT','MAN'];
 const answers=positions.map((position,i)=>({personId:(position==='MAN'?'manager:':'player:')+n+'-'+i,name:'Selection '+n+' '+i,position,
  clubs:['AAA'],rarity:'UNI',clubTier:position==='MAN'?null:1,contributions:[{recordId:'record-'+n+'-'+i,points:n*10+i}]}));
 return {requestId:'capacity_'+mode+'_'+String(n).padStart(16,'0'),packId:'003',gameMode:mode,initials:'AAA',answers,
  score:answers.reduce((sum,a)=>sum+a.contributions[0].points,0),guesses:positions.length+n};
}
for(const mode of ['full','express'])test(mode+' chain accepts 20, rejects 21, keeps sharing/retries, and starts a separate chain',async()=>{
 const {VSStore,MAX_ENTRIES}=await import('../backend/cloudflare/vs-store.mjs');
 const store=new ScoreStore(':memory:',{now:()=>new Date('2026-12-03T12:00Z')});
 store.addPack({id:'003',formation:'4-4-2',revision:'test',opensAt:'2026-12-03',closesAt:'2026-12-04'});
 const vs=new VSStore(sqliteBinding(store.db),{now:()=>store.now()});
 let queries=0;const q=vs.q.bind(vs);vs.q=(...args)=>{queries++;return q(...args);};
 const codes=Array.from({length:21},(_,i)=>({...store.submit(game(mode,i+1)),gameMode:mode}));
 const id='capacity_'+mode+'_challenge_00000000000001';
 try{
  assert.equal(MAX_ENTRIES,20);const entries=[await vs.create({...codes[0],challengeId:id})];
  for(let i=1;i<20;i++){
   queries=0;entries.push(await vs.enter(id,{...codes[i],players:codes.slice(0,i)}));
   assert.ok(queries<30,'Entry must stay below the free-tier query budget with headroom');
  }
  const full=await vs.intro(id);assert.equal(full.count,20);assert.equal(full.entryLimit,20);assert.equal(full.full,true);assert.equal(full.acceptingEntries,false);
  const before=store.db.prepare('SELECT * FROM vs_participants WHERE challenge_id=? ORDER BY result_version').all(id);
  await assert.rejects(vs.enter(id,{...codes[20],players:full.players}),{status:409,message:'CHALLENGE FULL · 20 ENTRIES'});
  assert.deepEqual(await vs.enter(id,{...codes[19],players:full.players}),entries[19]);
  assert.deepEqual(await vs.create({...codes[0],challengeId:id}),entries[0]);
  queries=0;const result=await vs.results(id,entries[19].resultId);assert.ok(queries<=10);
  assert.equal(result.standings.length,20);assert.equal(result.players.length,20);
  assert.equal(result.combined.selections.length,mode==='full'?12:6);
  assert.equal(result.combined.score,game(mode,20).score);
  assert.equal(new Set(result.combined.selections.map(a=>a.personId)).size,result.combined.selections.length);
  const nextId='capacity_'+mode+'_challenge_00000000000002';await vs.create({...codes[20],challengeId:nextId});
  assert.equal((await vs.intro(nextId)).count,1);assert.equal((await vs.intro(nextId)).acceptingEntries,true);
  assert.equal(store.db.prepare('SELECT count(*) n FROM submissions').get().n,21);
  assert.deepEqual(store.db.prepare('SELECT * FROM vs_participants WHERE challenge_id=? ORDER BY result_version').all(id),before);
  store.now=()=>new Date('2026-12-04');assert.equal((await vs.results(id,entries[19].resultId)).standings.length,20);
 }finally{store.close();}
});
for(const mode of ['full','express'])test(mode+' simultaneous entries compete atomically for the final place',async()=>{
 const {VSStore}=await import('../backend/cloudflare/vs-store.mjs');
 const store=new ScoreStore(':memory:',{now:()=>new Date('2026-12-03T12:00Z')});
 store.addPack({id:'003',formation:'4-4-2',revision:'test',opensAt:'2026-12-03',closesAt:'2026-12-04'});
 const vs=new VSStore(sqliteBinding(store.db),{now:()=>store.now()});
 const codes=Array.from({length:23},(_,i)=>({...store.submit(game(mode,i+1)),gameMode:mode}));
 const id='capacity_race_'+mode+'_000000000000001';
 try{
  await vs.create({...codes[0],challengeId:id});let previous;
  for(let i=1;i<19;i++)previous=await vs.enter(id,codes[i]);
  const outcomes=await Promise.allSettled(codes.slice(19).map(code=>vs.enter(id,{...code,players:codes.slice(0,19)})));
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  const rejected=outcomes.filter(r=>r.status==='rejected');assert.equal(rejected.length,3);
  for(const r of rejected)assert.equal(r.reason.message,'CHALLENGE FULL · 20 ENTRIES');
  assert.equal((await vs.intro(id)).count,20);
  const last=outcomes.find(r=>r.status==='fulfilled').value;
  const result=await vs.results(id,last.resultId);assert.equal(result.matchup.opponent.id,previous.participantId);
  assert.equal(result.matchup.entrant.resultVersion,20);
 }finally{store.close();}
});
