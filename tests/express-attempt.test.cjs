const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const model=require('../express-attempt.js');
const context={puzzleId:'002',signature:'pack-signature',fullFormation:'4-3-3',attemptId:'test-attempt'};
const source=fs.readFileSync(path.join(__dirname,'../script.js'),'utf8')
 .replace(/document\s*\.getElementById\("answer"\)\s*\.addEventListener[\s\S]*$/, '');
const pack=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/vggfax002.json'),'utf8'));
function engine() {
 const ctx=vm.createContext({console:{log(){}},setTimeout(){},
  document:{getElementById(){return {value:'',focus(){},select(){}}}},pack});
 vm.runInContext(source,ctx);
 vm.runInContext(`clubPool=pack.clubs;currentVggfax=pack.packNumber;
 currentGame.formation=pack.formation;buildSquad();
 refreshScreen=function(){};setStatus=function(){};clearPendingAnswer=function(){};`,ctx);
 return ctx;
}
function fixture() {
 const ctx=engine();
 const picks=JSON.parse(vm.runInContext(`JSON.stringify(squad.map((row,slot)=>({position:row.split(' ')[0],slot}))
 .filter(p=>p.position).reverse().map(({position,slot})=>{
 const club=clubPool.find(c=>c.squad.some(p=>isEligibleRecord(p)&&p.positions.includes(position)&&!playerAlreadyUsed(p)));
 const player=club.squad.find(p=>isEligibleRecord(p)&&p.positions.includes(position)&&!playerAlreadyUsed(p));
 answerTargetSlot=slot;applyAnswer(player,position,club.clubCode.slice(0,3),'',player.surname,true);
 return {name:player.fullname,position,slot,club:club.clubCode.slice(0,3)};
 }))`,ctx));
 const score=vm.runInContext('currentGame.score',ctx);
 const record={version:1,pack:context.puzzleId,signature:context.signature,formation:context.fullFormation,
 picks,guesses:15,score,attempt:null};
 const resolve=pick=>({name:pick.name,position:pick.position,
 personId:(pick.position==='MAN'?'manager:':'player:')+pick.name.normalize('NFKC').trim().toLocaleLowerCase('en-GB')});
 return {record,resolve,attempt:model.migrateLegacy(record,context,resolve)};
}
function replay(answers) {
 const ctx=engine();ctx.answers=answers;
 return vm.runInContext(`for(const a of answers){
 const club=getClubByCode(a.club),player=club.squad.find(p=>p.fullname===a.name);
 const before=Object.keys(squadDisplay).length;
 answerTargetSlot=null;applyAnswer(player,a.position,a.club,'',player.surname,true);
 if(Object.keys(squadDisplay).length!==before+1)throw Error('Rejected answer');
 } currentGame.score;`,ctx);
}
test('new attempts require explicit mode selection; all formations have stable six-slot projection',()=>{
 for(const fullFormation of ['4-4-2','4-3-3','5-4-1','4-5-1']){
  const a=model.createAttempt({...context,fullFormation});
  assert.equal(a.activeMode,null);assert.equal(model.getFullSlots(a).length,12);
  assert.ok(model.getExpressSlots().every(id=>model.getFullSlots(a).includes(id)));
  assert.equal(model.isExpressComplete(a),false);assert.equal(model.canSubmitLeaderboard(a),false);
 }
});
test('legacy migration retains every answer, pick order and manager at legacy index 12',()=>{
 const {record,attempt}=fixture();
 assert.equal(attempt.activeMode,null);assert.equal(Object.keys(attempt.answersBySlotId).length,12);
 assert.equal(attempt.answerOrder[0],'MAN1');
 assert.equal(attempt.answersBySlotId.MAN1.name,record.picks[0].name);
 assert.equal(model.isFullComplete(attempt),true);
 assert.equal(model.getScore(attempt,'full',replay),record.score);
});
test('ten mode switches and JSON roundtrip preserve answers and submission metadata',()=>{
 let {attempt}=fixture();attempt.submission={requestId:'preserved',saved:false};attempt.submittedAt='2026-12-02T10:00:00Z';
 const before=JSON.stringify(attempt.answersBySlotId);
 for(let i=0;i<10;i++)attempt=model.setMode(attempt,i%2?'full':'express',attempt.revision,attempt.puzzleId);
 attempt=JSON.parse(JSON.stringify(attempt));model.validateAttempt(attempt);
 assert.equal(JSON.stringify(attempt.answersBySlotId),before);
 assert.equal(attempt.submission.requestId,'preserved');assert.equal(attempt.submittedAt,'2026-12-02T10:00:00Z');
 assert.equal(model.canSubmitLeaderboard(attempt),false);
});
test('Express uses stable slots, excludes hidden answers and replays existing scoring in acceptance order',()=>{
 const {attempt}=fixture();
 const six=model.getVisibleAnswers(attempt,'express');
 assert.deepEqual(six.map(a=>a.slotId),['GK1','DF1','DF2','MD1','MD2','AT1']);
 assert.equal(six.some(a=>a.position==='MAN'),false);
 const expected=replay(model.orderedAnswers(attempt,'express'));
 assert.equal(model.getScore(attempt,'express',replay),expected);
 const before=JSON.stringify(attempt);
 model.getScore(attempt,'express',replay);
 assert.equal(JSON.stringify(attempt),before);
 const changed=structuredClone(attempt);changed.answersBySlotId.MAN1.score=999999;
 assert.equal(model.getScore(changed,'express',replay),expected);
 assert.notEqual(expected,six.reduce((sum,a)=>sum+(a.score||0),0));
});
test('each complete mode can submit to its own leaderboard without a second receipt',()=>{
 let {attempt}=fixture();
 attempt=model.setMode(attempt,'express',0,context.puzzleId);
 assert.equal(model.isExpressComplete(attempt),true);assert.equal(model.canSubmitLeaderboard(attempt),true);
 attempt.completed={express:{receipt:{reference:'123456'}}};assert.equal(model.canSubmitLeaderboard(attempt),false);
 attempt=model.setMode(attempt,'full',1,context.puzzleId);
 assert.equal(model.canSubmitLeaderboard(attempt),true);
 delete attempt.answersBySlotId.MAN1;attempt.answerOrder=attempt.answerOrder.filter(id=>id!=='MAN1');
 assert.equal(model.canSubmitLeaderboard(attempt),false);
});
test('formation conflicts, stale revisions and changed puzzles fail without mutation',()=>{
 const {attempt}=fixture(),before=JSON.stringify(attempt);
 assert.throws(()=>model.setFormation(attempt,'4-4-2',0,context.puzzleId),/conflicts/);
 assert.throws(()=>model.setMode(attempt,'express',1,context.puzzleId),/Stale/);
 assert.throws(()=>model.setMode(attempt,'express',0,'003'),/Puzzle changed/);
 assert.equal(JSON.stringify(attempt),before);
});
test('migration rejects invalid slots, duplicate people and changed puzzles without modifying original',()=>{
 const {record,resolve}=fixture(),before=JSON.stringify(record);
 assert.throws(()=>model.migrateLegacy(record,{...context,puzzleId:'003'},resolve),/match/);
 const invalid=structuredClone(record);invalid.picks[0].slot=11;
 assert.throws(()=>model.migrateLegacy(invalid,context,resolve),/slot/);
 assert.throws(()=>model.migrateLegacy(record,context,p=>({...resolve(p),personId:'player:same'})),/Duplicate/);
 assert.equal(JSON.stringify(record),before);
});
test('legacy submission request survives but a local saved flag is not proof of a receipt',()=>{
 const {record,resolve}=fixture();
 record.attempt={requestId:'existing-request',saved:true,saving:true,receipt:{reference:'123456'}};
 const attempt=model.migrateLegacy(record,context,resolve);
 assert.equal(attempt.submission.requestId,'existing-request');
 assert.equal(attempt.submission.saved,false);assert.equal(attempt.submittedAt,null);
 assert.equal(record.attempt.saved,true);
});
