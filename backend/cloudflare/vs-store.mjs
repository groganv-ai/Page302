import rules from '../vs-rules.cjs';
export const MAX_ENTRIES=20;
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
export async function routeVS(store,method,path,input={}){
 const parts=path.split('/').filter(Boolean),id=parts[2],action=parts[3];
 if(method==='POST'&&path==='/api/vs')return store.create(input);
 if(!id||!/^[-\w]{32,64}$/.test(id))fail(404,'CHALLENGE NOT FOUND');
 if(method==='GET'&&!action)return store.intro(id);
 if(method==='GET'&&action==='results'&&parts[4])return store.results(id,parts[4]);
 if(method==='POST'&&action==='enter')return store.enter(id,input);
 if(method==='POST'&&action==='view')return store.results(id,null,input);
 if(method==='POST'&&action==='tomorrow')return store.tomorrow(id,input);
 fail(404,'CHALLENGE NOT FOUND');
}
function details(value){
 if(!value||typeof value.initials!=='string'||!/^[A-Z]{3}$/.test(value.initials)||typeof value.reference!=='string'||!/^\d{6}$/.test(value.reference))fail(400,'Initials and result code required');
 return {initials:value.initials,reference:value.reference};
}
export class VSStore{
 constructor(db,{now=()=>new Date()}={}){this.db=db;this.now=now;}
 q(sql,...args){return this.db.prepare(sql).bind(...args);}
 async challenge(id){
  const c=await this.q('SELECT c.*,p.opens_at,p.closes_at,p.formation,p.published_at FROM vs_challenges c JOIN packs p ON p.id=c.pack_id WHERE c.id=?',id).first();
  if(!c)fail(404,'CHALLENGE NOT FOUND');return c;
 }
 async intro(id){
  const c=await this.challenge(id),now=this.now().toISOString();
  const leader=await this.q('SELECT s.initials FROM vs_participants v JOIN submissions s ON s.id=v.submission_id WHERE v.challenge_id=? ORDER BY s.score DESC,s.guesses ASC,v.completed_at ASC,v.result_version ASC LIMIT 1',id).first();
  const {results:players}=await this.q('SELECT s.initials,s.reference FROM vs_participants v JOIN submissions s ON s.id=v.submission_id WHERE v.challenge_id=? ORDER BY v.result_version',id).all();
  const next=await this.q('SELECT id FROM vs_challenges WHERE parent_id=?',id).first();
  const control=await this.q('SELECT enabled FROM release_control WHERE id=1').first();
  const opened=!control?.enabled||await this.q("SELECT 1 FROM release_events WHERE pack_id=? AND action='open' AND status='done'",c.pack_id).first();
  const status=now>=c.closes_at||c.published_at?'closed':now<c.opens_at||!opened?'scheduled':'active';
  return {id,packId:c.pack_id,gameMode:c.game_mode,opensAt:c.opens_at,expiresAt:c.closes_at,serverTime:now,
   status,initials:leader?.initials||null,count:players.length,entryLimit:MAX_ENTRIES,full:players.length>=MAX_ENTRIES,
   acceptingEntries:status==='active'&&players.length<MAX_ENTRIES,players,nextChallengeId:next?.id||null};
 }
 async completed(packId,gameMode,value){
  const code=details(value);
  const s=await this.q('SELECT s.* FROM submissions s JOIN vs_squads q ON q.submission_id=s.id WHERE s.pack_id=? AND s.game_mode=? AND s.initials=? AND s.reference=?',packId,gameMode,code.initials,code.reference).first();
  if(!s)fail(409,'COMPLETED RESULT NOT FOUND FOR THIS PACK AND MODE');
  return s;
 }
 async member(id,value){
  const code=details(value);
  const member=await this.q('SELECT v.id,v.opponent_id FROM vs_participants v JOIN submissions s ON s.id=v.submission_id WHERE v.challenge_id=? AND s.initials=? AND s.reference=?',id,code.initials,code.reference).first();
  if(!member)fail(403,'Complete your squad to reveal the result');return member;
 }
 entryStatement(id,submissionId,creatorOnly=false){
  const now=this.now().toISOString();
  return this.q(`INSERT INTO vs_participants(id,challenge_id,submission_id,completed_at,opponent_id,result_version)
   SELECT ?,c.id,?,?,(SELECT v.id FROM vs_participants v JOIN submissions s ON s.id=v.submission_id
    WHERE v.challenge_id=c.id ORDER BY s.score DESC,s.guesses ASC,v.completed_at ASC,v.result_version ASC LIMIT 1),
    (SELECT count(*)+1 FROM vs_participants WHERE challenge_id=c.id)
   FROM vs_challenges c JOIN packs p ON p.id=c.pack_id JOIN submissions entrant ON entrant.id=?
   WHERE c.id=? AND entrant.pack_id=c.pack_id AND entrant.game_mode=c.game_mode
   AND (?=0 OR c.creator_submission_id=entrant.id)
   AND p.opens_at<=? AND p.closes_at>? AND p.published_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM vs_participants WHERE challenge_id=c.id AND submission_id=?)
   AND (SELECT count(*) FROM vs_participants WHERE challenge_id=c.id)<?
   AND ((SELECT enabled FROM release_control WHERE id=1)=0 OR EXISTS(SELECT 1 FROM release_events WHERE pack_id=p.id AND action='open' AND status='done'))`,
   crypto.randomUUID(),submissionId,now,submissionId,id,creatorOnly?1:0,now,now,submissionId,MAX_ENTRIES);
 }
 async create(input){
  if(!/^\d{3,}$/.test(input.packId||'')||!['full','express'].includes(input.gameMode))fail(400,'Pack and game mode required');
  const s=await this.completed(input.packId,input.gameMode,input),id=input.challengeId;
  if(typeof id!=='string'||!/^[-\w]{32,64}$/.test(id))fail(400,'Invalid challenge ID');
  const now=this.now().toISOString();
  await this.db.batch([
   this.q(`INSERT OR IGNORE INTO vs_challenges(id,pack_id,game_mode,creator_submission_id,created_at)
    SELECT ?,id,?,?,? FROM packs WHERE id=? AND opens_at<=? AND closes_at>? AND published_at IS NULL`,id,s.game_mode,s.id,now,s.pack_id,now,now),
   this.entryStatement(id,s.id,true)
  ]);
  const c=await this.q('SELECT * FROM vs_challenges WHERE id=?',id).first();
  if(!c)fail(409,'CHALLENGE CLOSED');if(c.creator_submission_id!==s.id||c.pack_id!==s.pack_id||c.game_mode!==s.game_mode)fail(409,'Challenge ID already used');
  return this.enter(id,input);
 }
 async enter(id,input){
  const c=await this.challenge(id),s=await this.completed(c.pack_id,c.game_mode,input);
  // Every carried-forward code must already belong to this competition. The
  // latest entrant is appended server-side, never supplied with arbitrary scores.
  if(input.players!==undefined){
   if(!Array.isArray(input.players)||input.players.length>MAX_ENTRIES)fail(400,'Invalid shared results');
   const seen=new Set();for(const value of input.players){const code=details(value),key=code.reference;if(seen.has(key))fail(400,'Duplicate shared result');seen.add(key);await this.member(id,code);}
  }
  await this.entryStatement(id,s.id).run();
  const entry=await this.q('SELECT * FROM vs_participants WHERE challenge_id=? AND submission_id=?',id,s.id).first();
  if(!entry){
   const count=await this.q('SELECT count(*) n FROM vs_participants WHERE challenge_id=?',id).first();
   if(count.n>=MAX_ENTRIES)fail(409,'CHALLENGE FULL · 20 ENTRIES');
   fail(409,'CHALLENGE CLOSED OR GAME MODE DOES NOT MATCH');
  }
  return {challengeId:id,participantId:entry.id,resultId:entry.opponent_id?entry.id:null};
 }
 async results(id,resultId,input={}){
  const intro=await this.intro(id);
  let own=null;
  if(!resultId){
   own=await this.member(id,input);
  }
  const {results:rows}=await this.q(`SELECT v.*,s.initials,s.score,s.guesses,q.snapshot
   FROM vs_participants v JOIN submissions s ON s.id=v.submission_id JOIN vs_squads q ON q.submission_id=s.id
   WHERE challenge_id=? ORDER BY result_version`,id).all();
  const participants=rows.map(r=>({id:r.id,initials:r.initials,score:r.score,guesses:r.guesses,completedAt:r.completed_at,
   opponentId:r.opponent_id,resultVersion:r.result_version,selections:JSON.parse(r.snapshot)}));
  const entrant=participants.find(p=>p.id===(resultId||own.id));
  if(!entrant)fail(404,'RESULT NOT FOUND');
  const opponent=participants.find(p=>p.id===entrant.opponentId)||null;
  return {...intro,matchup:opponent?{entrant,opponent}:null,participantId:own?.id||null,
   standings:rules.standings(participants),combined:rules.combined(participants)};
 }
 async tomorrow(id,input){
  const c=await this.challenge(id);await this.member(id,input);
  const nextId=crypto.randomUUID();
  await this.q(`INSERT OR IGNORE INTO vs_challenges(id,pack_id,game_mode,created_at,parent_id)
   SELECT ?,p.id,?,?,? FROM packs p JOIN release_schedule s ON s.pack_id=p.id
   WHERE p.opens_at>=? ORDER BY p.opens_at,p.id LIMIT 1`,nextId,c.game_mode,this.now().toISOString(),id,c.closes_at).run();
  const next=await this.q('SELECT id FROM vs_challenges WHERE parent_id=?',id).first();
  if(!next)fail(409,'NEXT MATCH NOT SCHEDULED YET');return this.intro(next.id);
 }
}
