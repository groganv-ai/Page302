const {test}=require('node:test'),assert=require('node:assert/strict');
const {ScoreStore}=require('../backend/store.cjs');
const {sqliteBinding}=require('../backend/sqlite-binding.cjs');
const {selectMode}=require('../backend/leaderboard.cjs');
function fixture(mode='full',id='mode_test_request_001'){
 const positions=mode==='express'?['GK','DF','DF','MD','MD','AT']:['GK','DF','DF','DF','DF','MD','MD','MD','MD','AT','AT','MAN'];
 const occurrence={};
 const answers=positions.map((position,i)=>{
  const name=position+' '+(occurrence[position]=(occurrence[position]||0)+1),tier=position==='MAN'?null:Math.min(i+1,5);
  return {personId:(position==='MAN'?'manager:':'player:')+name.toLowerCase(),name,position,clubs:['AAA'],rarity:'UNI',clubTier:tier,
   contributions:[{recordId:name,points:100*(tier?[0,13,8,5,3,1][tier]:1)}]};
 });
 return {requestId:id,packId:'003',gameMode:mode,initials:'AAA',answers,guesses:positions.length,score:answers.reduce((n,a)=>n+a.contributions[0].points,0)};
}
function setup(){
 const store=new ScoreStore(':memory:',{now:()=>new Date('2026-12-03T12:00Z')});
 store.addPack({id:'003',formation:'4-4-2',revision:'test',opensAt:'2026-12-03',closesAt:'2026-12-04'});
 const full=fixture(),pack={formation:'4-4-2',clubs:[{clubCode:'AAA',squad:full.answers.map(a=>({id:a.name,fullname:a.name,positions:[a.position],appearances:1}))}]};
 store.db.prepare('INSERT INTO release_schedule VALUES(?,?,?,?)').run('003',JSON.stringify(pack),'test',store.now().toISOString());
 return {store,full,quick:fixture('express','mode_test_request_002')};
}
test('both modes submit, retry after expiry, rank separately, and publish shared player percentages',async()=>{
 const {D1Store}=await import('../backend/cloudflare/d1-store.mjs');const {store,full,quick}=setup();
 const remote=new D1Store(sqliteBinding(store.db),{now:()=>store.now()});
 try{
  const fullReceipt=await remote.submit(full),quickReceipt=await remote.submit(quick);
  assert.equal(quickReceipt.score,quick.score);assert.deepEqual(await remote.submit(quick),quickReceipt);
  assert.equal(store.db.prepare('SELECT count(*) n FROM submissions').get().n,2);
  assert.equal((await remote.standing('003',quickReceipt.reference)).topPercent,10);
  store.now=()=>new Date('2026-12-04');
  await assert.rejects(remote.submit({...quick,requestId:'late_quick_request_0001'}),{status:409});
  assert.deepEqual(await remote.submit(quick),quickReceipt);
  const snapshot=await remote.finalize('003');
  assert.equal(snapshot.totalSubmissions,2);
  const fullResults=selectMode(snapshot,'full'),quickResults=selectMode(snapshot,'express');
  assert.equal(fullResults.results[0].rank,1);assert.equal(quickResults.results[0].rank,1);
  assert.equal(fullResults.results[0].answers.find(a=>a.name==='DF 3').percentage,50);
  assert.equal(fullResults.results[0].answers.find(a=>a.name==='GK 1').percentage,100);
  assert.equal(fullResults.results[0].answers.find(a=>a.position==='MAN').percentage,100);
  assert.equal(quickResults.results[0].answers.length,6);
  assert.equal(quickResults.results[0].rarityScore,100);
  assert.equal((await remote.latest('express')).totalSubmissions,1);
  assert.equal((await remote.find('003',{gameMode:'express',reference:fullReceipt.reference})).length,0);
  assert.deepEqual(await remote.finalize('003'),snapshot);
 }finally{store.close();}
});
test('Quick VI rejects invalid size, manager, formation, fabricated score and incorrect awarded tier',async()=>{
 const {D1Store}=await import('../backend/cloudflare/d1-store.mjs');const {store,quick}=setup();
 const remote=new D1Store(sqliteBinding(store.db),{now:()=>store.now()});
 try{
  for(const change of [x=>x.answers.pop(),x=>x.answers[5].position='MAN',x=>x.answers[1].position='GK',x=>x.score++,x=>x.answers[2].clubTier=1,x=>x.gameMode='unknown']){
   const bad=structuredClone(quick);change(bad);await assert.rejects(remote.submit(bad));
  }
  assert.equal(store.db.prepare('SELECT count(*) n FROM submissions').get().n,0);
 }finally{store.close();}
});
test('local publication uses the same combined pool and distinct competitive ranks',()=>{
 const {store,full,quick}=setup();
 try{
  store.submit(full);store.submit(quick);store.submit({...quick,requestId:'mode_test_request_003',guesses:8});
  store.now=()=>new Date('2026-12-04');store.finalize('003');
  assert.deepEqual(store.latest(25,'express').results.map(r=>r.rank),[1,2]);
  assert.equal(store.latest().results[0].answers.find(a=>a.name==='DF 3').percentage,100/3);
 }finally{store.close();}
});
