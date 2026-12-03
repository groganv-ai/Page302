import leaderboard from '../leaderboard.cjs';
import vsRules from '../vs-rules.cjs';
import validation from '../validation.cjs';
import approvedScore from '../approved-score.cjs';
import statusHelpers from '../challenge-status.cjs';
const {normalize,ServiceError}=validation;
const fail=(status,message)=>{throw new ServiceError(status,message)};
export class D1Store {
 async challenge(packId){const pack=await this.query('SELECT * FROM packs WHERE id=?',packId).first();if(!pack)fail(404,'Unknown pack');return statusHelpers.challengeStatus(pack,this.now())}
 async standing(packId,reference){
  const published=await this.query('SELECT snapshot FROM publications WHERE pack_id=?',packId).first();
  if(published){const snapshot=JSON.parse(published.snapshot),result=snapshot.results.find(r=>r.reference===reference);if(!result)fail(404,'Result not found');return statusHelpers.standing(result.rank,leaderboard.selectMode(snapshot,result.gameMode||'full').totalSubmissions,true)}
  const result=await this.query('SELECT score,guesses,game_mode FROM submissions WHERE pack_id=? AND reference=?',packId,reference).first();if(!result)fail(404,'Result not found');
  const counts=await this.query('SELECT COUNT(*) AS total, SUM(CASE WHEN score>? OR (score=? AND guesses<?) THEN 1 ELSE 0 END) AS ahead FROM submissions WHERE pack_id=? AND game_mode=?',result.score,result.score,result.guesses,packId,result.game_mode).first();
  return statusHelpers.standing(1+Number(counts.ahead),Number(counts.total),false);
 }
 constructor(db,{now=()=>new Date(),reference}={}){this.db=db;this.now=now;this.reference=reference||(()=>{const limit=4294000000;let n;do{n=crypto.getRandomValues(new Uint32Array(1))[0]}while(n>=limit);return String(n%1000000).padStart(6,'0')});}
 query(sql,...values){return this.db.prepare(sql).bind(...values)}
 receipt(r){return {packId:r.pack_id,initials:r.initials,reference:r.reference,score:r.score,guesses:r.guesses,receivedAt:r.received_at}}
 async retry(requestId,payload){const r=await this.query('SELECT * FROM submissions WHERE request_id=?',requestId).first();if(!r)return null;if(r.payload!==payload)fail(409,'Request ID already used with different content');return this.receipt(r)}
 async submit(input){
  const data=normalize(input),payload=JSON.stringify(data);const existing=await this.retry(input.requestId,payload);
  if(existing){
   // Legacy receipt retries can supply the original selected-club ordering that
   // old normalized payloads did not retain. Verify before freezing a VS copy.
   const stored=await this.query('SELECT id FROM submissions WHERE request_id=?',input.requestId).first();
   if(!await this.query('SELECT 1 FROM vs_squads WHERE submission_id=?',stored.id).first()){
    const approved=await this.query('SELECT payload FROM release_schedule WHERE pack_id=?',data.packId).first();
    if(approved){
     const pack=JSON.parse(approved.payload);approvedScore.verifyApprovedScore(data,input,pack);
     await this.query('INSERT OR IGNORE INTO vs_squads VALUES(?,?)',stored.id,JSON.stringify(vsRules.snapshot(input,pack))).run();
    }
   }
   return existing;
  }
  const pack=await this.query('SELECT * FROM packs WHERE id=?',data.packId).first();if(!pack)fail(404,'Unknown pack');
  const timestamp=this.now().toISOString();if(timestamp<pack.opens_at||(pack.closes_at&&timestamp>=pack.closes_at)||pack.published_at)fail(409,'Pack is not open');
  const control=await this.query('SELECT enabled FROM release_control WHERE id=1').first();
  if(control?.enabled&&!await this.query("SELECT 1 FROM release_schedule s JOIN release_events e ON e.pack_id=s.pack_id AND e.action='open' AND e.status='done' WHERE s.pack_id=?",data.packId).first())fail(409,'Pack is not open');
  const counts=data.gameMode==='express'?{GK:1,DF:2,MD:2,AT:1,MAN:0}:{GK:1,DF:Number(pack.formation[0]),MD:Number(pack.formation[2]),AT:Number(pack.formation[4]),MAN:1};
  for(const [position,count] of Object.entries(counts))if(data.answers.filter(a=>a.position===position).length!==count)fail(400,'Squad does not match formation');
  // Only frozen administrator-approved content can authorize a new score.
  // Existing receipts above remain retryable, including after a pack closes.
  const approved=await this.query('SELECT payload FROM release_schedule WHERE pack_id=?',data.packId).first();
  let scoringPack;try{scoringPack=JSON.parse(approved?.payload)}catch{fail(503,'Approved scoring data is unavailable.')}
  if(scoringPack?.formation!==pack.formation)fail(503,'Approved scoring data is unavailable.');
  data.score=approvedScore.verifyApprovedScore(data,input,scoringPack);
  for(let attempt=0;attempt<100;attempt++){
   const reference=this.reference();if(!/^\d{6}$/.test(reference))fail(503,'Reference generation failed');
   // Recheck the live window at the write, including administrator changes made
   // after the initial read. Opening and closing instants are inclusive/exclusive.
   const statements=[this.query(`INSERT INTO submissions(pack_id,request_id,payload,initials,reference,score,guesses,received_at,game_mode)
    SELECT ?,?,?,?,?,?,?,?,? FROM packs p WHERE id=? AND published_at IS NULL
    AND opens_at<=? AND (closes_at='' OR closes_at>?)
    AND formation=? AND EXISTS(SELECT 1 FROM release_schedule s WHERE s.pack_id=p.id AND s.payload=?)
    AND ((SELECT enabled FROM release_control WHERE id=1)=0 OR EXISTS(
     SELECT 1 FROM release_schedule s JOIN release_events e ON e.pack_id=s.pack_id AND e.action='open' AND e.status='done' WHERE s.pack_id=p.id))`,data.packId,input.requestId,payload,data.initials,reference,data.score,data.guesses,timestamp,data.gameMode||'full',data.packId,timestamp,this.now().toISOString(),pack.formation,approved.payload)];
   data.answers.forEach((a,slot)=>statements.push(this.query('INSERT INTO answers SELECT id,?,?,?,?,?,? FROM submissions WHERE request_id=?',slot,a.personId,a.name,a.position,JSON.stringify(a.clubs),JSON.stringify(a.contributions),input.requestId)));
   statements.push(this.query('INSERT INTO vs_squads SELECT id,? FROM submissions WHERE request_id=?',JSON.stringify(vsRules.snapshot(input,scoringPack)),input.requestId));
   try{await this.db.batch(statements);const saved=await this.retry(input.requestId,payload);if(!saved)fail(409,'Pack is not open');return saved;}
   catch(error){if(error.status)throw error;const saved=await this.retry(input.requestId,payload);if(saved)return saved;
    // Retry only confirmed reference collisions; preserve other storage failures.
    if(!await this.query('SELECT 1 FROM submissions WHERE pack_id=? AND reference=?',data.packId,reference).first())throw error;
   }
  }fail(503,'Unable to allocate reference; retry later');
 }
 async latest(gameMode='full'){const row=await this.query('SELECT snapshot FROM publications JOIN packs ON packs.id=publications.pack_id ORDER BY closes_at DESC LIMIT 1').first();if(!row)return null;const pack=leaderboard.selectMode(JSON.parse(row.snapshot),gameMode);return {...pack,results:pack.results.filter(r=>r.rank<=25)}}
 async find(packId,{initials,reference,gameMode='full'}={}){const row=await this.query('SELECT snapshot FROM publications WHERE pack_id=?',packId).first();if(!row)fail(404,'Results not published');return leaderboard.selectMode(JSON.parse(row.snapshot),gameMode).results.filter(r=>(!initials||r.initials===initials.toUpperCase())&&(!reference||r.reference===reference))}
 async finalize(packId){
  const existing=await this.query('SELECT snapshot FROM publications WHERE pack_id=?',packId).first();if(existing)return JSON.parse(existing.snapshot);
  const pack=await this.query('SELECT * FROM packs WHERE id=?',packId).first();if(!pack)fail(404,'Unknown pack');if(!pack.closes_at||this.now().toISOString()<pack.closes_at)fail(409,'Pack is still open');
  // Freeze writes before reading the final rows. Failed publication can be retried;
  // public retrieval still requires the completed publications record.
  await this.query("UPDATE packs SET published_at='FINALIZING' WHERE id=? AND published_at IS NULL",packId).run();
  const {results:rows}=await this.query('SELECT * FROM submissions WHERE pack_id=? ORDER BY score DESC,guesses ASC,id ASC',packId).all();
  const results=leaderboard.publishResults(rows,row=>this.receipt(row));
  const publishedAt=this.now().toISOString();const snapshot={packId,formation:pack.formation,revision:pack.revision,publishedAt,totalSubmissions:rows.length,results};
  await this.db.batch([this.query('INSERT OR IGNORE INTO publications VALUES(?,?)',packId,JSON.stringify(snapshot)),this.query('UPDATE packs SET published_at=(SELECT json_extract(snapshot,\'$.publishedAt\') FROM publications WHERE pack_id=?) WHERE id=?',packId,packId)]);
  return JSON.parse((await this.query('SELECT snapshot FROM publications WHERE pack_id=?',packId).first()).snapshot);
 }
}
