const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');const {ScoreStore}=require('../backend/store.cjs'),{sqliteBinding}=require('../backend/sqlite-binding.cjs');
const root=path.resolve(__dirname,'..'),pack=JSON.parse(fs.readFileSync(path.join(root,'data/vggfax003.json'),'utf8'));
async function fixture(){
 const {default:worker}=await import('../backend/cloudflare/worker.mjs');
 const store=new ScoreStore();store.addPack({id:'003',formation:pack.formation,revision:'test',opensAt:'2000-01-01',closesAt:'2100-01-01'});
 store.addPack({id:'004',formation:pack.formation,revision:'next',opensAt:'2100-01-01',closesAt:'2100-01-02'});
 for(const id of ['003','004'])store.db.prepare('INSERT INTO release_schedule VALUES(?,?,?,?)').run(id,JSON.stringify(pack),'test',new Date().toISOString());
 const db=sqliteBinding(store.db),browser=await chromium.launch({channel:'msedge',headless:true}),errors=[];
 async function player(url='http://localhost:8766',mobile=false){
  const context=await browser.newContext({viewport:mobile?{width:360,height:800}:{width:1100,height:900},reducedMotion:'reduce'});
  await context.addInitScript(()=>{window.PAGE302_RELEASES_ENABLED=false;window.PAGE302_SCORES_API=location.origin;Object.defineProperty(navigator,'share',{value:async data=>window.sharedText=data.text});});
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.hostname!=='localhost')return route.abort();
   if(u.pathname==='/data/vggfax-manifest.json')return route.fulfill({json:{packs:['003']}});
   if(u.pathname.startsWith('/api/')){
    const method=route.request().method();const response=await worker.fetch(new Request(u.href,{method,headers:{'Content-Type':'application/json'},body:method==='POST'?route.request().postData():undefined}),{DB:db,SUBMISSION_LIMITER:{limit:async()=>({success:true})}});
    return route.fulfill({status:response.status,body:await response.text(),contentType:'application/json'});
   }
   const file=path.resolve(root,u.pathname.slice(1)||'index.html');if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
   const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.ttf':'font/ttf','.svg':'image/svg+xml'}[path.extname(file)];
   return route.fulfill({body:fs.readFileSync(file),contentType:type||'application/octet-stream'});
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>progressReady);return page;
 }
 return {store,browser,player,errors};
}
async function complete(page,mode,seed=0){
 const slots=await page.locator('.positionPick:visible:not(:disabled)').evaluateAll(es=>es.map(e=>Number(e.dataset.slot)));
 for(const slot of slots){await page.evaluate(({slot,seed})=>{
  const position=squad[slot].split(' ')[0],options=clubPool.flatMap(c=>c.squad.filter(p=>isEligibleRecord(p)&&p.positions.includes(position)&&!playerAlreadyUsed(p)).map(p=>({p,c})));
  const {p,c}=options[(seed*3)%options.length];currentGame.totalGuesses++;answerTargetSlot=slot;applyAnswer(p,position,c.clubCode.slice(0,3),'',p.surname,true);
 },{slot,seed});await page.evaluate(()=>page302Express.settled());}
 await page.fill(mode==='express'?'#quickInitials':'#scoreInitials','AAA');
}
test('Quick VI and Full XI leaderboard tabs share one player rarity pool',{timeout:60000},async()=>{
 const {store,browser,player,errors}=await fixture();
 try{
  const page=await player();await page.click('#expressTab');await page.click('#playMode');await complete(page,'express');await page.click('#submitQuickScore');
  await page.waitForFunction(()=>document.getElementById('submitQuickScore').textContent==='SAVED');
  await page.click('#continueFull');await complete(page,'full');await page.click('#submitScoreButton');await page.waitForFunction(()=>scoreAttempt.saved);
  await page.locator('#gameCompleteOverlay .completeDismiss').click();store.now=()=>new Date('2100-01-01');const snapshot=store.finalize('003');
  assert.equal(snapshot.totalSubmissions,2);await page.locator('.footerScores').click();await page.locator('#leaderboardRows button').waitFor();
  assert.match(await page.locator('#leaderboardTitle').textContent(),/FULL XI/);assert.equal(await page.locator('#leaderboardRows tr').count(),1);
  assert.equal(await page.locator('#leaderboard').evaluate(e=>e.previousElementSibling.className),'leaderboardModes');
  assert.deepEqual(await page.locator('.leaderboardModes [role=tab]').allTextContents(),['QUICK VI','FULL XI']);
  assert.equal(await page.locator('.leaderboardModes [data-mode=full]').getAttribute('aria-selected'),'true');
  assert.equal(await page.locator('.leaderboardModes [data-mode=full]').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(0, 0, 255)');
  await page.locator('.leaderboardModes button[data-mode=express]').click();await page.waitForFunction(()=>publishedPack?.gameMode==='express');
  assert.match(await page.locator('#leaderboardTitle').textContent(),/QUICK VI/);assert.equal(await page.locator('#leaderboardRows tr').count(),1);
  await page.locator('#leaderboardRows button').click();assert.equal(await page.locator('.closedAnswer').count(),6);
  assert.match(await page.locator('.closedMetrics').textContent(),/100.0%/);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();store.close();}
});
for(const mode of ['express','full'])test(mode+' VS create, accept, reveal, multiplayer, historical result, tomorrow and mobile layout',{timeout:60000},async()=>{
 const {store,browser,player,errors}=await fixture();
 try{
  const a=await player();await a.click(mode==='express'?'#expressTab':'#fullTab');await a.click('#playMode');await complete(a,mode);
  await a.click('[data-vs-mode="'+mode+'"]');await a.waitForFunction(()=>window.sharedText?.includes('VS CHALLENGE'));
  const invite=await a.evaluate(()=>window.sharedText),url=invite.split('\n').at(-1);
  await a.locator('#vsDialog .completeDismiss').click();await a.getByRole('button',{name:'VS',exact:true}).click();
  await a.getByRole('button',{name:(mode==='express'?'QUICK VI':'FULL XI')+' · #003',exact:true}).click();
  await a.getByRole('button',{name:'CHECK RESULTS',exact:true}).waitFor();
  await a.reload();await a.getByRole('button',{name:'VS',exact:true}).click();
  await a.getByRole('button',{name:(mode==='express'?'QUICK VI':'FULL XI')+' · #003',exact:true}).click();
  await a.getByRole('button',{name:'CHECK RESULTS',exact:true}).waitFor();
  assert.doesNotMatch(invite.split('\n').slice(0,-1).join('\n'),/SCORE|GUESSES/);assert.match(url,/\?vs=/);
  assert.equal(new URLSearchParams(new URL(url).hash.slice(1)).get('players').split('.').length,1);
  assert.equal(await a.evaluate(()=>localStorage.getItem('page302.player.v1')),null);
  const b=await player(url,true);await b.getByRole('button',{name:'NEW GAME',exact:true}).click();
  await b.waitForFunction(mode=>page302Express.state().activeMode===mode&&!document.getElementById('vsDialog').open,mode);
  await complete(b,mode,2);await b.click('[data-vs-mode="'+mode+'"]');await b.getByRole('button',{name:'KICK OFF',exact:true}).waitFor();
  assert.doesNotMatch(await b.locator('#vsDialog').textContent(),/PTS|GUESSES|POINTS/);
  await b.getByRole('button',{name:'KICK OFF',exact:true}).click();
  assert.equal(await b.locator('.vsActive').count(),1);assert.equal(await b.locator('.vsProgress').count(),0);
  assert.match(await b.locator('.vsRevealCount').textContent(),/^0 \/ /);
  assert.equal(await b.locator('.vsActive .vsAnswer').count(),1);
  await b.getByRole('button',{name:'PAUSE',exact:true}).click();await b.waitForTimeout(2600);assert.match(await b.locator('.vsRevealCount').textContent(),/^0 \/ /);
  assert.equal(await b.locator('.vsActive .vsAnswer').count(),1);
  await b.getByRole('button',{name:'PLAY',exact:true}).click();await b.locator('.vsActive .vsBoardSide:last-child .vsAnswer').waitFor();
  await b.getByRole('button',{name:'PAUSE',exact:true}).click();assert.equal(await b.locator('.vsActive .vsAnswer').count(),2);
  await b.getByRole('button',{name:'NEXT',exact:true}).click();assert.match(await b.locator('.vsRevealCount').textContent(),/^1 \/ /);
  assert.match(await b.locator('.vsActive .vsPosition').textContent(),/DF/);
  assert.equal(await b.locator('.vsBoardRow').nth(1).locator('.vsCompactPick').count(),2);
  assert.deepEqual(await b.locator('.vsBoardRow').nth(1).locator('.vsCompactName').evaluateAll(es=>es.map(e=>getComputedStyle(e).color)),['rgb(255, 255, 255)','rgb(255, 255, 255)']);
  const centres=await b.locator('.vsBoard').evaluate(board=>{
   const prior=board.querySelector('.vsCompactPick').getBoundingClientRect(),current=board.querySelector('.vsActive .vsAnswer>div').getBoundingClientRect();
   return [(prior.left+prior.right)/2,(current.left+current.right)/2];
  });
  assert.ok(Math.abs(centres[0]-centres[1])<=1,JSON.stringify(centres));
  assert.equal(await b.locator('#vsDialog .pageHeader').isVisible(),true);
  assert.equal(await b.locator('#vsDialog .footerBar').isVisible(),true);
  assert.equal(await b.locator('#vsDialog').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  fs.mkdirSync(path.join(root,'outputs/vs'),{recursive:true});await b.screenshot({path:path.join(root,'outputs/vs/'+mode+'-reveal-mobile.png'),fullPage:true});
  await b.getByRole('button',{name:'SKIP TO RESULT',exact:true}).click();
  assert.match(await b.locator('#vsDialog').textContent(),/GUESSES/);
  const skippedScore=await b.locator('.vsMatchStats tr').nth(1).textContent();
  const resultAlignment=await b.locator('.vsMatchStats').evaluate(table=>{
   const names=[...table.querySelectorAll('.vsResultName>span')];
   return names.map((name,i)=>{const n=name.getBoundingClientRect(),score=table.rows[1].cells[i===0?0:2].getBoundingClientRect();return Math.abs((n.left+n.right-score.left-score.right)/2);});
  });
  assert.ok(resultAlignment.every(delta=>delta<=1),JSON.stringify(resultAlignment));
  assert.equal(await b.locator('#vsDialog').evaluate(e=>e.tagName),'MAIN');
  assert.equal(await b.locator('.vsPageSection h2').allTextContents().then(v=>v.join(',')),'LEAGUE TABLE,'+(mode==='express'?'COMBINED VI':'COMBINED XI')+',SHARE');
  await b.locator('.vsStandings .resultName').first().click();
  assert.equal(await b.locator('.vsLeagueDetail .closedAnswer').count(),mode==='express'?6:12);
  await b.locator('.vsStandings .resultName').first().click();
  assert.equal(await b.locator('.vsLeagueDetail').count(),0);
  assert.equal(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  fs.mkdirSync(path.join(root,'outputs/vs'),{recursive:true});await b.screenshot({path:path.join(root,'outputs/vs/'+mode+'-mobile.png'),fullPage:true});
  await b.getByRole('button',{name:'SEND RESULT BACK',exact:true}).click();
  await b.waitForFunction(()=>window.sharedText?.includes('VS RESULT'));
  const resultText=await b.evaluate(()=>window.sharedText),resultUrl=resultText.split('\n').at(-1);assert.doesNotMatch(resultText.split('\n').slice(0,-1).join('\n'),/SCORE|GUESSES|WINS/);
  const twoCodes=new URLSearchParams(new URL(resultUrl).hash.slice(1)).get('players').split('.');assert.equal(twoCodes.length,2);
  assert.match(await b.locator('.vsCombinedTeam').locator('..').textContent(),/COMBINED SCORE/);
  assert.equal(await b.locator('.vsCombinedTeam .closedAnswer').count(),mode==='express'?6:12);
  await b.getByRole('button',{name:'PLAY TOMORROW',exact:true}).click();
  await b.waitForFunction(()=>window.sharedText.includes('PLAY TOMORROW'));
  const tomorrowUrl=await b.evaluate(()=>window.sharedText.split('\n').at(-1));
  const tomorrow=await player(tomorrowUrl,true);await tomorrow.getByRole('button',{name:'SHARE NEXT MATCH',exact:true}).waitFor();
  assert.match(await tomorrow.locator('#vsTitle').textContent(),/NEXT MATCH/);assert.equal(await tomorrow.locator('.vsSquadPick').count(),0);
  await b.getByRole('button',{name:'INVITE ANOTHER',exact:true}).click();await b.waitForFunction(()=>window.sharedText?.includes('VS CHALLENGE'));const groupInvite=await b.evaluate(()=>window.sharedText.split('\n').at(-1));
  assert.deepEqual(new URLSearchParams(new URL(groupInvite).hash.slice(1)).get('players').split('.'),twoCodes);
  const c=await player(groupInvite);await c.getByRole('button',{name:'NEW GAME',exact:true}).click();await c.waitForFunction(mode=>page302Express.state().activeMode===mode&&!document.getElementById('vsDialog').open,mode);await complete(c,mode,3);await c.click('[data-vs-mode="'+mode+'"]');await c.getByRole('button',{name:'KICK OFF',exact:true}).waitFor();
  assert.equal(await c.locator('#vsTitle').textContent(),'KICK OFF');await c.getByRole('button',{name:'SKIP TO RESULT',exact:true}).click();assert.equal(await c.locator('.vsStandings tr').count(),4);
  await c.getByRole('button',{name:'SEND RESULT BACK',exact:true}).click();await c.waitForFunction(()=>window.sharedText?.includes('VS RESULT'));const thirdUrl=await c.evaluate(()=>window.sharedText.split('\n').at(-1));
  const threeCodes=new URLSearchParams(new URL(thirdUrl).hash.slice(1)).get('players').split('.');assert.equal(threeCodes.length,3);assert.deepEqual(threeCodes.slice(0,2),twoCodes);
  const viewer=await player(thirdUrl,true);await viewer.getByRole('button',{name:'SKIP TO RESULT',exact:true}).click();
  assert.equal(await viewer.locator('.vsStandings tr').count(),4);
  assert.equal(await viewer.evaluate(()=>localStorage.getItem('page302.player.v1')),null);
  await a.goto(resultUrl);await a.getByRole('button',{name:'KICK OFF',exact:true}).click();for(let i=0;i<(mode==='express'?6:12);i++)await a.getByRole('button',{name:'NEXT',exact:true}).click();await a.getByRole('button',{name:'SEND RESULT BACK',exact:true}).waitFor();assert.match(await a.locator('#vsDialog').textContent(),/HISTORICAL/);
  assert.equal(await a.locator('.vsMatchStats tr').nth(1).textContent(),skippedScore);
  await a.screenshot({path:path.join(root,'outputs/vs/'+mode+'-desktop.png'),fullPage:true});
  assert.equal(store.db.prepare('SELECT count(*) n FROM submissions').get().n,3);assert.deepEqual(errors,[]);
  // Replaying the same day creates a fresh share from the latest completion.
  // Previously shared matchup rows and squads must remain unchanged.
  const original=store.db.prepare('SELECT id,submission_id,opponent_id FROM vs_participants ORDER BY id').all();
  await a.locator('#vsDialog .completeDismiss').click();await a.evaluate(()=>{void newGame();});await a.click('#confirmNewGame');
  await a.locator('#playMode').waitFor();await a.click(mode==='express'?'#expressTab':'#fullTab');await a.click('#playMode');await complete(a,mode,5);
  await a.evaluate(()=>window.sharedText='');await a.click('[data-vs-mode="'+mode+'"]');await a.waitForFunction(()=>window.sharedText?.includes('VS CHALLENGE'));
  const newUrl=await a.evaluate(()=>window.sharedText.split('\n').at(-1));assert.notEqual(newUrl,url);
  assert.equal(store.db.prepare('SELECT count(*) n FROM submissions').get().n,4);
  for(const old of original)assert.deepEqual(store.db.prepare('SELECT id,submission_id,opponent_id FROM vs_participants WHERE id=?').get(old.id),old);
  const {VSStore}=await import('../backend/cloudflare/vs-store.mjs');
  const otherId='latest_completed_challenge_00000001';
  const cInput=await c.evaluate(mode=>({...((mode==='express'?page302Express.state().completed.express:scoreAttempt).receipt),gameMode:mode}),mode);
  await new VSStore(sqliteBinding(store.db)).create({...cInput,challengeId:otherId});
  await a.locator('#vsDialog .completeDismiss').click();await a.evaluate(()=>{void newGame();});await a.click('#confirmNewGame');await a.click(mode==='express'?'#expressTab':'#fullTab');await a.click('#playMode');
  await a.evaluate(()=>{currentGame.totalGuesses=2;saveGameProgress();});await a.evaluate(()=>page302Express.settled());
  await a.goto('http://localhost:8766/?vs='+otherId);await a.getByRole('button',{name:'NEW GAME',exact:true}).click();
  await a.getByRole('button',{name:'ENTER THIS SQUAD',exact:true}).click();await a.getByRole('button',{name:'KICK OFF',exact:true}).waitFor();
  assert.equal(await a.evaluate(()=>currentGame.totalGuesses),2);assert.equal(await a.evaluate(()=>Object.keys(squadDisplay).length),0);
  assert.equal(store.db.prepare('SELECT count(*) n FROM submissions').get().n,4);
  assert.equal(await a.evaluate(()=>APP_BUILD),'v4.1.84_002');
  assert.equal(await a.locator('#buildLabel').textContent(),'v4.1.84_002');
 }finally{await browser.close();store.close();}
});
test('animated reveal replaces answers with points before totals rise',{timeout:30000},async()=>{
 const {store,browser,player,errors}=await fixture();
 try{
  const a=await player();await a.click('#expressTab');await a.click('#playMode');await complete(a,'express');await a.click('[data-vs-mode="express"]');await a.waitForFunction(()=>window.sharedText?.includes('VS CHALLENGE'));
  const b=await player(await a.evaluate(()=>window.sharedText.split('\n').at(-1)),true);
  await b.emulateMedia({reducedMotion:'no-preference'});
  await b.getByRole('button',{name:'NEW GAME',exact:true}).click();await b.waitForFunction(()=>page302Express.state().activeMode==='express'&&!document.getElementById('vsDialog').open);await complete(b,'express',2);await b.click('[data-vs-mode="express"]');
  await b.getByRole('button',{name:'KICK OFF',exact:true}).click();
  assert.equal(await b.locator('.vsActive .vsAnswer').count(),1);
  await b.locator('.vsActive .vsBoardSide:last-child .vsAnswer').waitFor();
  await b.locator('.vsActive .vsAwarded').first().waitFor();
  assert.equal(await b.locator('.vsActive .playerName').first().isVisible(),false);
  assert.equal(await b.locator('.vsActive .feedbackPoints').first().isVisible(),true);
  const awardAlignment=await b.locator('.vsActive .vsAwarded').evaluateAll(cards=>cards.map(card=>{
   const ball=card.querySelector('.feedbackBall').getBoundingClientRect(),points=card.querySelector('.feedbackPoints').getBoundingClientRect();
   return Math.abs((ball.top+ball.bottom-points.top-points.bottom)/2);
  }));
  assert.ok(awardAlignment.every(delta=>delta<=1),JSON.stringify(awardAlignment));
  assert.match(await b.locator('.vsTeamScore').first().textContent(),/: 0$/);
  await b.waitForFunction(()=>!document.querySelector('.vsTeamScore').textContent.endsWith(': 0'));
  await b.getByRole('button',{name:'PAUSE',exact:true}).click();
  for(const width of [320,360,390,430,540]){
   await b.setViewportSize({width,height:800});
   const collisions=await b.locator('.vsActive .vsAwarded').evaluateAll(cards=>cards.map(card=>{
    const ball=card.querySelector('.feedbackBall').getBoundingClientRect(),text=card.querySelector('div').getBoundingClientRect();
    return ball.left<text.right&&ball.right>text.left;
   }));
   assert.deepEqual(collisions,[false,false],'Icon overlaps text at '+width);
   assert.equal(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();store.close();}
});
for(const mode of ['express','full'])test(mode+' joins with a code from another browser without submitting again',{timeout:60000},async()=>{
 const {store,browser,player,errors}=await fixture();
 try{
  const creator=await player();await creator.click(mode==='express'?'#expressTab':'#fullTab');await creator.click('#playMode');await complete(creator,mode);
  await creator.click('[data-vs-mode="'+mode+'"]');await creator.waitForFunction(()=>window.sharedText?.includes('VS CHALLENGE'));
  const url=await creator.evaluate(()=>window.sharedText.split('\n').at(-1));
  const other=await player();await other.click(mode==='express'?'#expressTab':'#fullTab');await other.click('#playMode');await complete(other,mode,2);
  await other.click(mode==='express'?'#submitQuickScore':'#submitScoreButton');
  await other.waitForFunction(mode=>!!(mode==='express'?page302Express.state().completed.express:scoreAttempt)?.receipt,mode);
  const receipt=await other.evaluate(mode=>(mode==='express'?page302Express.state().completed.express:scoreAttempt).receipt,mode);
  const visitor=await player();await visitor.click(mode==='express'?'#expressTab':'#fullTab');await visitor.click('#playMode');
  await visitor.evaluate(()=>{currentGame.totalGuesses=3;saveGameProgress();});await visitor.evaluate(()=>page302Express.settled());
  await visitor.goto(url);await visitor.getByRole('button',{name:'USE A CODE',exact:true}).click();
  await visitor.getByLabel('INITIALS',{exact:true}).fill(receipt.initials.toLowerCase());await visitor.getByLabel('CODE',{exact:true}).fill('000000');
  await visitor.getByRole('button',{name:'REVEAL',exact:true}).click();await visitor.getByText('COMPLETED RESULT NOT FOUND FOR THIS PACK AND MODE',{exact:true}).waitFor();
  await visitor.getByLabel('CODE',{exact:true}).fill(receipt.reference);await visitor.getByRole('button',{name:'REVEAL',exact:true}).click();
  await visitor.getByRole('button',{name:'KICK OFF',exact:true}).waitFor();assert.equal(await visitor.evaluate(()=>currentGame.totalGuesses),3);
  await visitor.getByRole('button',{name:'SKIP TO RESULT',exact:true}).click();assert.equal(store.db.prepare('SELECT count(*) n FROM submissions').get().n,2);
  assert.equal(store.db.prepare('SELECT count(*) n FROM vs_participants').get().n,2);
  await visitor.reload();
  await visitor.getByRole('button',{name:'KICK OFF',exact:true}).waitFor();assert.equal(store.db.prepare('SELECT count(*) n FROM vs_participants').get().n,2);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();store.close();}
});
for(const mode of ['express','full'])test(mode+' full 20-entry chain shares results and starts fresh without losing the completed game',{timeout:60000},async()=>{
 const {store,browser,player,errors}=await fixture();
 const {VSStore}=await import('../backend/cloudflare/vs-store.mjs');const vs=new VSStore(sqliteBinding(store.db));
 try{
  const creator=await player();await creator.click(mode==='express'?'#expressTab':'#fullTab');await creator.click('#playMode');await complete(creator,mode);
  await creator.click('[data-vs-mode="'+mode+'"]');await creator.waitForFunction(()=>window.sharedText?.includes('VS CHALLENGE'));
  const url=await creator.evaluate(()=>window.sharedText.split('\n').at(-1)),id=new URL(url).searchParams.get('vs');
  const source=await creator.evaluate(mode=>mode==='express'?page302Express.state().completed.express:scoreAttempt,mode);
  for(let i=2;i<=19;i++){
   const receipt=store.submit({...source,requestId:'capacity_browser_'+mode+'_'+String(i).padStart(8,'0'),guesses:source.guesses+i});
   await vs.enter(id,receipt);
  }
  const last=await player(url,true),late=await player(url);
  for(const page of [last,late]){await page.getByRole('button',{name:'NEW GAME',exact:true}).click();await page.waitForFunction(mode=>page302Express.state().activeMode===mode&&!document.getElementById('vsDialog').open,mode);await complete(page,mode,2);}
  await last.click('[data-vs-mode="'+mode+'"]');await last.getByRole('button',{name:'SKIP TO RESULT',exact:true}).click();
  assert.match(await last.locator('#vsDialog').textContent(),/20\/20 ENTRIES/);
  assert.equal(await last.locator('.vsStandings tr').count(),21);assert.equal(await last.getByRole('button',{name:'INVITE ANOTHER',exact:true}).count(),0);
  await last.getByRole('button',{name:'SEND RESULT BACK',exact:true}).click();await last.waitForFunction(()=>window.sharedText?.includes('VS RESULT'));
  const shared=await last.evaluate(()=>window.sharedText.split('\n').at(-1));assert.ok(shared.length<512);
  assert.equal(new URLSearchParams(new URL(shared).hash.slice(1)).get('players').split('.').length,20);
  assert.equal(await last.locator('.vsCombinedTeam .closedAnswer').count(),mode==='express'?6:12);
  assert.equal(await last.locator('#vsDialog').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  fs.mkdirSync(path.join(root,'outputs/vs'),{recursive:true});await last.screenshot({path:path.join(root,'outputs/vs/'+mode+'-capacity-mobile.png'),fullPage:true});
  const original=store.db.prepare('SELECT * FROM vs_participants WHERE challenge_id=? ORDER BY result_version').all(id);
  // This player accepted at 19 but completed after the last place was taken.
  await late.click('[data-vs-mode="'+mode+'"]');await late.waitForFunction(()=>document.getElementById('vsTitle').textContent==='CHALLENGE FULL');
  assert.match(await late.locator('#vsDialog').textContent(),/20 OF 20 ENTRIES/);
  await late.getByRole('button',{name:'SHARE RESULTS',exact:true}).click();await late.waitForFunction(()=>window.sharedText?.includes('VS RESULT'));
  const saved=await late.evaluate(mode=>(mode==='express'?page302Express.state().completed.express:scoreAttempt).receipt,mode);
  await late.evaluate(()=>window.sharedText='');await late.getByRole('button',{name:'START A NEW CHALLENGE',exact:true}).click();
  await late.waitForFunction(()=>window.sharedText?.includes('VS CHALLENGE'));
  const nextUrl=await late.evaluate(()=>window.sharedText.split('\n').at(-1)),nextId=new URL(nextUrl).searchParams.get('vs');
  assert.notEqual(nextId,id);assert.equal((await vs.intro(nextId)).count,1);
  assert.equal((await vs.intro(nextId)).players[0].reference,saved.reference);
  assert.equal(store.db.prepare('SELECT count(*) n FROM submissions').get().n,21);
  // A full-chain visitor can share the results or continue their current progress.
  const visitor=await player();await visitor.click(mode==='express'?'#expressTab':'#fullTab');await visitor.click('#playMode');
  await visitor.evaluate(()=>{currentGame.totalGuesses=3;saveGameProgress();});await visitor.evaluate(()=>page302Express.settled());
  await visitor.goto(url);await visitor.waitForFunction(()=>document.getElementById('vsTitle').textContent==='CHALLENGE FULL');
  assert.equal(await visitor.getByRole('button',{name:'NEW GAME',exact:true}).count(),0);
  await visitor.getByRole('button',{name:'SHARE RESULTS',exact:true}).click();await visitor.waitForFunction(()=>window.sharedText?.includes('VS RESULT'));
  await visitor.getByRole('button',{name:'START A NEW CHALLENGE',exact:true}).click();assert.equal(await visitor.locator('#vsDialog').evaluate(e=>e.open),false);
  assert.equal(await visitor.evaluate(()=>currentGame.totalGuesses),3);assert.equal(new URL(visitor.url()).searchParams.has('vs'),false);
  // An existing entrant starts with their own completed squad; no extra submission.
  await last.evaluate(()=>window.sharedText='');await last.getByRole('button',{name:'START A NEW CHALLENGE',exact:true}).click();await last.waitForFunction(()=>window.sharedText?.includes('VS CHALLENGE'));
  assert.equal(store.db.prepare('SELECT count(*) n FROM submissions').get().n,21);
  assert.deepEqual(store.db.prepare('SELECT * FROM vs_participants WHERE challenge_id=? ORDER BY result_version').all(id),original);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();store.close();}
});
