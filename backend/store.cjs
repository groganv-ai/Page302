const leaderboard = require('./leaderboard.cjs');
const vsRules = require('./vs-rules.cjs');
const { DatabaseSync } = require('node:sqlite');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomInt } = require('node:crypto');
const {normalize,ServiceError}=require('./validation.cjs');

const reject = (message, status = 400) => { throw new ServiceError(status, message); };
const text = (value, max = 100) => typeof value === 'string' && value.length > 0 && value.length <= max;

class ScoreStore {
  challenge(packId) {
    const pack=this.db.prepare('SELECT * FROM packs WHERE id=?').get(packId);
    if(!pack)reject('Unknown pack',404);
    return require('./challenge-status.cjs').challengeStatus(pack,this.now());
  }
  standing(packId,reference) {
    const published=this.db.prepare('SELECT snapshot FROM publications WHERE pack_id=?').get(packId);
    if(published){
      const snapshot=JSON.parse(published.snapshot),result=snapshot.results.find(r=>r.reference===reference);
      if(!result)reject('Result not found',404);
      return require('./challenge-status.cjs').standing(result.rank,leaderboard.selectMode(snapshot,result.gameMode||'full').totalSubmissions,true);
    }
    const result=this.db.prepare('SELECT score,guesses,game_mode FROM submissions WHERE pack_id=? AND reference=?').get(packId,reference);
    if(!result)reject('Result not found',404);
    const counts=this.db.prepare('SELECT COUNT(*) AS total, SUM(CASE WHEN score>? OR (score=? AND guesses<?) THEN 1 ELSE 0 END) AS ahead FROM submissions WHERE pack_id=? AND game_mode=?').get(result.score,result.score,result.guesses,packId,result.game_mode);
    return require('./challenge-status.cjs').standing(1+Number(counts.ahead),Number(counts.total),false);
  }
  constructor(file = ':memory:', options = {}) {
    this.db = new DatabaseSync(file);
    this.db.exec(readFileSync(join(__dirname, 'schema.sql'), 'utf8'));
    this.db.exec(readFileSync(join(__dirname, 'cloudflare/migrations/0002_release_scheduler.sql'), 'utf8'));
    if(!this.db.prepare('PRAGMA table_info(submissions)').all().some(c=>c.name==='game_mode')) this.db.exec(readFileSync(join(__dirname,'cloudflare/migrations/0005_game_modes.sql'),'utf8'));
    this.db.exec('PRAGMA busy_timeout=5000');
    if(!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='vs_challenges'").get())this.db.exec(readFileSync(join(__dirname,'cloudflare/migrations/0006_vs_mode.sql'),'utf8'));
    this.now = options.now || (() => new Date());
    this.reference = options.reference || (() => String(randomInt(0, 1000000)).padStart(6, '0'));
  }
  close() { this.db.close(); }
  addPack(pack) {
    if (!/^\d{3,}$/.test(pack.id) || !['4-4-2','4-3-3','5-4-1','4-5-1'].includes(pack.formation) || !text(pack.revision)) reject('Invalid pack');
    const opens = new Date(pack.opensAt), closes = pack.closesAt == null ? null : new Date(pack.closesAt);
    if (!Number.isFinite(+opens) || (closes && (!Number.isFinite(+closes) || opens >= closes))) reject('Invalid pack window');
    // Empty closes_at means an explicitly open-ended pack, preserving the existing schema.
    this.db.prepare('INSERT INTO packs(id,formation,opens_at,closes_at,revision) VALUES(?,?,?,?,?)').run(pack.id, pack.formation, opens.toISOString(), closes ? closes.toISOString() : '', pack.revision);
  }
  normalize(input) { return normalize(input); }
  receipt(row) { return {packId:row.pack_id, initials:row.initials, reference:row.reference, score:row.score, guesses:row.guesses, receivedAt:row.received_at}; }
  submit(input) {
    const data = this.normalize(input), payload = JSON.stringify(data);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db.prepare('SELECT * FROM submissions WHERE request_id=?').get(input.requestId);
      if (existing) {
        if (existing.payload !== payload) reject('Request ID already used with different content',409);
        this.db.exec('COMMIT'); return this.receipt(existing);
      }
      const pack = this.db.prepare('SELECT * FROM packs WHERE id=?').get(data.packId);
      if (!pack) reject('Unknown pack',404);
      const timestamp = this.now().toISOString();
      if (timestamp < pack.opens_at || (pack.closes_at && timestamp >= pack.closes_at) || pack.published_at) reject('Pack is not open',409);
      if (this.db.prepare('SELECT enabled FROM release_control WHERE id=1').get()?.enabled &&
          !this.db.prepare("SELECT 1 FROM release_schedule s JOIN release_events e ON e.pack_id=s.pack_id AND e.action='open' AND e.status='done' WHERE s.pack_id=?").get(data.packId)) reject('Pack is not open',409);
      const counts = data.gameMode==='express'?{GK:1,DF:2,MD:2,AT:1,MAN:0}:{GK:1,DF:Number(pack.formation[0]),MD:Number(pack.formation[2]),AT:Number(pack.formation[4]),MAN:1};
      for (const [position,count] of Object.entries(counts)) if (data.answers.filter(a=>a.position===position).length !== count) reject('Squad does not match formation');
      let reference;
      for (let attempt=0; attempt<100; attempt++) {
        const candidate = this.reference();
        if (!/^\d{6}$/.test(candidate)) reject('Reference generation failed',503);
        if (!this.db.prepare('SELECT 1 FROM submissions WHERE pack_id=? AND reference=?').get(data.packId,candidate)) { reference=candidate; break; }
      }
      if (!reference) reject('Unable to allocate reference; retry later',503);
      const inserted = this.db.prepare('INSERT INTO submissions(pack_id,request_id,payload,initials,reference,score,guesses,received_at,game_mode) VALUES(?,?,?,?,?,?,?,?,?)').run(data.packId,input.requestId,payload,data.initials,reference,data.score,data.guesses,timestamp,data.gameMode||'full');
      const insert = this.db.prepare('INSERT INTO answers VALUES(?,?,?,?,?,?,?)');
      data.answers.forEach((a,slot)=>insert.run(inserted.lastInsertRowid,slot,a.personId,a.name,a.position,JSON.stringify(a.clubs),JSON.stringify(a.contributions)));
      const approved=this.db.prepare('SELECT payload FROM release_schedule WHERE pack_id=?').get(data.packId);
      this.db.prepare('INSERT INTO vs_squads VALUES(?,?)').run(inserted.lastInsertRowid,JSON.stringify(vsRules.snapshot(input,approved?JSON.parse(approved.payload):null)));
      const row = this.db.prepare('SELECT * FROM submissions WHERE id=?').get(inserted.lastInsertRowid);
      this.db.exec('COMMIT'); return this.receipt(row);
    } catch(error) { this.db.exec('ROLLBACK'); throw error; }
  }
  finalize(packId) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const previous=this.db.prepare('SELECT snapshot FROM publications WHERE pack_id=?').get(packId);
      if(previous) { this.db.exec('COMMIT'); return JSON.parse(previous.snapshot); }
      const pack=this.db.prepare('SELECT * FROM packs WHERE id=?').get(packId);
      if(!pack) reject('Unknown pack',404);
      if(!pack.closes_at || this.now().toISOString()<pack.closes_at) reject('Pack is still open',409);
      const rows=this.db.prepare('SELECT * FROM submissions WHERE pack_id=? ORDER BY score DESC,guesses ASC,id ASC').all(packId);
      const results=leaderboard.publishResults(rows,row=>this.receipt(row));
      const publishedAt=this.now().toISOString();
      const snapshot={packId,formation:pack.formation,revision:pack.revision,publishedAt,totalSubmissions:rows.length,results};
      this.db.prepare('INSERT INTO publications VALUES(?,?)').run(packId,JSON.stringify(snapshot));
      this.db.prepare('UPDATE packs SET published_at=? WHERE id=?').run(publishedAt,packId);
      this.db.exec('COMMIT');return snapshot;
    } catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  latest(limit = 25, gameMode = 'full') {
    const row=this.db.prepare('SELECT snapshot FROM publications JOIN packs ON packs.id=publications.pack_id ORDER BY closes_at DESC LIMIT 1').get();
    if(!row)return null;
    const snapshot=leaderboard.selectMode(JSON.parse(row.snapshot),gameMode);
    return {...snapshot,results:snapshot.results.filter(r=>r.rank<=limit)};
  }
  find(packId, {initials,reference,gameMode='full'}={}) {
    const row=this.db.prepare('SELECT snapshot FROM publications WHERE pack_id=?').get(packId);
    if(!row)reject('Results not published',404);
    const snapshot=JSON.parse(row.snapshot);
    return snapshot.results.filter(r=>(!initials||r.initials===initials.toUpperCase())&&(!reference||r.reference===reference));
  }
}
module.exports={ScoreStore,ServiceError};

