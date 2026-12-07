const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const {normalize}=require('../backend/validation.cjs');
const {verifyApprovedScore}=require('../backend/approved-score.cjs');
const root=path.resolve(__dirname,'..');
const pack=JSON.parse(fs.readFileSync(path.join(root,'data/vggfax003.json'),'utf8'));
async function setup(browser,{mobile=false,legacy=null,enabled=true,delayFeature=false}={}){
 const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1100,height:1000}});
 let posts=0,share='';
 const errors=[];
 await context.addInitScript(({enabled,legacy})=>{
  window.PAGE302_RELEASES_ENABLED=false;window.PAGE302_EXPRESS_ENABLED=enabled;window.PAGE302_SCORES_API=location.origin;
  if(legacy && !sessionStorage.getItem('seeded')){localStorage.setItem('page302.progress.v1.003',JSON.stringify(legacy));sessionStorage.setItem('seeded','1');}
  Object.defineProperty(navigator,'share',{value:async payload=>{window.sharedText=payload.text;}});
 },{enabled,legacy});
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(delayFeature&&url.pathname==='/express.js')await new Promise(resolve=>setTimeout(resolve,250));
  if(url.hostname!=='localhost')return route.abort();
  if(url.pathname==='/data/vggfax-manifest.json')return route.fulfill({json:{packs:['003']}});
  if(url.pathname==='/api/submissions'){
   posts++;const data=route.request().postDataJSON();
   try{verifyApprovedScore(normalize(data),data,pack);return route.fulfill({json:{reference:'123456',packId:data.packId,score:data.score,initials:data.initials}});}
   catch(error){return route.fulfill({status:422,json:{error:error.message}});}
  }
  if(url.pathname.startsWith('/api/standing'))return route.fulfill({json:{topPercent:10,final:false}});
  if(url.pathname.startsWith('/api/challenges'))return route.fulfill({json:{packId:'003',serverTime:new Date().toISOString(),opensAt:'2020-01-01T00:00:00Z',closesAt:'2099-01-01T00:00:00Z',status:'open'}});
  const file=path.resolve(root,url.pathname.slice(1)||'index.html');
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
  const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.ttf':'font/ttf'};
  return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
 });
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
 await page.goto('http://localhost:8766');await page.waitForFunction(()=>progressReady);
 return {page,context,errors,posts:()=>posts};
}
async function settled(page){await page.evaluate(()=>window.page302Express?.settled());}
async function fill(page,slots){
 for(const slot of slots){
  await page.evaluate(slot=>{
   const position=squad[slot].split(' ')[0];
   const club=clubPool.find(c=>c.squad.some(p=>isEligibleRecord(p)&&p.positions.includes(position)&&!playerAlreadyUsed(p)));
   const player=club.squad.find(p=>isEligibleRecord(p)&&p.positions.includes(position)&&!playerAlreadyUsed(p));
   answerTargetSlot=slot;currentGame.totalGuesses++;applyAnswer(player,position,club.clubCode.slice(0,3),'',player.surname,true);
  },slot);
  await settled(page);
 }
}
async function stats(page){return page.evaluate(()=>({squad:squadDisplay,picks:progressPicks,score:currentGame.score,guesses:currentGame.totalGuesses,used:[...usedPeople]}));}
test('Quick VI submission freezes guesses and projected awarded points across Full continuation and reload',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const {page,posts,errors}=await setup(browser,{mobile:true});
  await page.click('#fullTab');await page.click('#playMode');await fill(page,[3,4]);
  await page.click('#expressTab');
  const slots=await page.locator('.positionPick:visible:not(:disabled)').evaluateAll(es=>es.map(e=>Number(e.dataset.slot)));
  await fill(page,slots);await settled(page);
  const before=await page.evaluate(()=>page302Express.state().completed.express);
  assert.equal(before.answers.length,6);assert.equal(before.guesses,8);
  assert.equal(before.answers.reduce((n,a)=>n+a.contributions.reduce((sum,c)=>sum+c.points,0),0),before.score);
  await page.fill('#quickInitials','QVI');await page.click('#submitQuickScore');
  await page.waitForFunction(()=>document.getElementById('submitQuickScore').textContent==='SAVED');
  assert.equal(posts(),1);
  await page.click('#continueFull');
  const remaining=await page.locator('.positionPick:not(:disabled)').evaluateAll(es=>es.map(e=>Number(e.dataset.slot)));
  await fill(page,remaining);await settled(page);
  const after=await page.evaluate(()=>page302Express.state().completed.express);
  assert.equal(after.guesses,8);assert.equal(after.score,before.score);assert.deepEqual(after.answers,before.answers);
  await page.reload();await page.waitForFunction(()=>progressReady);
  assert.equal(await page.evaluate(()=>page302Express.state().completed.express.requestId),before.requestId);
  assert.equal(posts(),1);assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
test('playable Express, Full continuation, sharing, locked submission and mobile recovery',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const {page,errors,posts}=await setup(browser);
  assert.equal(await page.locator('#modeChoice').isVisible(),true);
  assert.equal(await page.evaluate(()=>page302Express.state().activeMode),null);
  assert.equal(await page.locator('.teamPanel #modeChoice').count(),1);
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(await page.locator('.clubPick:visible').count(),pack.clubs.length);
  assert.equal(await page.evaluate(()=>window.scrollY),0);
  assert.equal(await page.locator('[role=tab][aria-selected=true]').count(),1);
  assert.equal(await page.locator('#squadBoard').isVisible(),false);
  assert.equal(await page.locator('#expressTab').isVisible(),true);
  await page.click('#fullTab');
  assert.equal(await page.locator('#modeChoice').isVisible(),true);
  assert.equal(await page.locator('#fullTab').getAttribute('aria-selected'),'true');
  assert.equal(await page.locator('#fullTab').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(0, 255, 255)');
  assert.deepEqual(await page.locator('#modeCards').evaluate(e=>[getComputedStyle(e,'::before').gridColumnStart,getComputedStyle(e,'::after').gridColumnStart,getComputedStyle(e,'::after').borderTopStyle]),['2','1','dashed']);
  assert.equal(await page.locator('.modeCard[aria-labelledby=fullTab]').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(0, 0, 0)');
  assert.equal(await page.locator('.modeCard[aria-labelledby=expressTab]').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.equal(await page.locator('#modeChoice').evaluate(e=>e.querySelector('h2').getBoundingClientRect().bottom<e.querySelector('#expressTab').getBoundingClientRect().top),true);
  assert.equal(await page.getByText('6 PLAYERS',{exact:true}).isVisible(),true);
  assert.equal(await page.getByText('11 PLAYERS',{exact:true}).isVisible(),true);
  assert.equal(await page.locator('#modeCards button:not([role=tab])').count(),1);
  assert.equal(await page.locator('#buildLabel').textContent(),'v4.1.84_002');
  await page.locator('#fullTab').press('ArrowLeft');
  assert.equal(await page.locator('#expressTab').getAttribute('aria-selected'),'true');
  assert.deepEqual(await page.locator('#modeCards').evaluate(e=>[getComputedStyle(e,'::before').gridColumnStart,getComputedStyle(e,'::after').gridColumnStart]),['1','2']);
  assert.equal(await page.locator('.modeCard[aria-labelledby=expressTab]').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(0, 0, 0)');
  const cards=await page.locator('.modeCard').evaluateAll(es=>es.map(e=>({w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})));
  assert.deepEqual(cards[0],cards[1]);
  fs.mkdirSync(path.join(root,'outputs/express'),{recursive:true});
  await page.screenshot({path:path.join(root,'outputs/express/choice-desktop.png'),fullPage:true});
  await page.setViewportSize({width:360,height:800});
  await page.getByText('MANAGER BONUS',{exact:true}).click();
  assert.equal(await page.locator('#fullTab').getAttribute('aria-selected'),'true');
  assert.equal(await page.locator('#modeChoice').isVisible(),true);
  await page.locator('.modeCard[aria-labelledby=expressTab]').click({position:{x:5,y:5}});
  assert.equal(await page.locator('#expressTab').getAttribute('aria-selected'),'true');
  assert.equal(await page.evaluate(()=>page302Express.state().activeMode),null);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator('.teamPanel').screenshot({path:path.join(root,'outputs/express/choice-mobile.png')});
  await page.setViewportSize({width:1100,height:1000});
  await page.click('#expressTab');await page.click('#playMode');await settled(page);
  assert.equal(await page.locator('.positionPick:visible').count(),6);
  assert.equal(await page.locator('#modeChoice').isVisible(),false);
  assert.equal(await page.locator('#expressTab').isVisible(),true);
  assert.equal(await page.locator('#expressTab').evaluate(e=>getComputedStyle(e).borderTopWidth),'0px');
  assert.equal(await page.locator('#expressTab').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(0, 0, 255)');
  assert.equal(await page.locator('.managerPick:visible').count(),0);
  assert.equal(await page.locator('.clubPick').count(),pack.clubs.length);
  assert.equal(await page.locator('#formationDisplay').isVisible(),false);
  assert.equal(await page.locator('#expressTab').textContent(),'QUICK VI');
  assert.equal(await page.locator('#fullTab').textContent(),'FULL XI');
  // Exercise a real pointer/keyboard answer.
  await page.click('.clubPick[data-club="CHE"]');if(await page.locator('.positionPick[data-slot="0"]').getAttribute('aria-pressed')!=='true')await page.click('.positionPick[data-slot="0"]');
  await page.fill('#answer','CECH');await page.press('#answer','Enter');await settled(page);
  assert.equal((await stats(page)).squad[0].name,'Petr Čech');
  await page.fill('#answer','TERR');
  await page.click('#fullTab');assert.equal(await page.inputValue('#answer'),'TERR');
  await page.click('#expressTab');assert.equal(await page.inputValue('#answer'),'TERR');
  await page.fill('#answer','');
  const six=await page.locator('.positionPick:visible:not(:disabled)').evaluateAll(es=>es.map(e=>Number(e.dataset.slot)));
  await fill(page,six);
  assert.equal(await page.locator('#expressCheckpoint').evaluate(e=>e.open),true);
  assert.equal(posts(),0);assert.equal(await page.evaluate(()=>scoreAttempt),null);
  assert.equal(await page.locator('#expressRarity .completeRow').count(),6);
  assert.equal(await page.locator('#expressTitle').evaluate(e=>getComputedStyle(e).textAlign),'center');
  assert.equal(await page.locator('#shareExpress svg').count(),1);
  await page.screenshot({path:path.join(root,'outputs/express/quick-result-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:path.join(root,'outputs/express/quick-result-mobile.png'),fullPage:true});
  assert.equal(await page.locator('#expressCheckpoint').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  await page.setViewportSize({width:1100,height:1000});
  await page.click('#shareExpress');
  const share=await page.evaluate(()=>window.sharedText);
  assert.match(share,/PAGE302 QUICK VI.*GAME #003/s);assert.ok(share.startsWith('Can you beat my score?\nPAGE302 QUICK VI / GAME #003\nSCORE: '));assert.equal(share.split('\n').length,5);assert.ok(share.endsWith('\nhttps://page302.co.uk/'));assert.doesNotMatch(share,/VI\/VI|NOT A RANKED/);assert.doesNotMatch(share,/Cech/i);
  const before=await stats(page);
  await page.click('#continueFull');await settled(page);
  assert.equal(await page.locator('#formationDisplay').isVisible(),true);
  assert.deepEqual(await stats(page),before);
  assert.equal(await page.locator('.positionPick:visible').count(),12);
  const remainder=await page.locator('.positionPick:visible:not(:disabled)').evaluateAll(es=>es.map(e=>Number(e.dataset.slot)));
  await fill(page,remainder);await page.waitForTimeout(100);
  assert.equal(await page.locator('#gameCompleteOverlay').isVisible(),true);
  await page.fill('#scoreInitials','TST');await page.click('#submitScoreButton');
  await page.waitForFunction(()=>scoreAttempt.saved);await settled(page);
  assert.equal(posts(),1);
  const submitted=await page.evaluate(()=>JSON.stringify(scoreAttempt));
  await page.click('#gameCompleteOverlay .completeDismiss');
  for(let i=0;i<10;i++){await page.click(i%2?'#fullTab':'#expressTab');if(i%2)await page.click('#gameCompleteOverlay .completeDismiss');}
  assert.equal(await page.evaluate(()=>JSON.stringify(scoreAttempt)),submitted);
  await page.click('#expressTab');
  assert.equal(await page.locator('#modeUndo,#modeChoiceButton,#expressCheckpointButton,#modeProgress').count(),0);
  await page.click('#reopenResults');await page.click('#shareExpress');await page.click('#viewSix');
  assert.equal(posts(),1);
  await settled(page);await page.reload();await page.waitForFunction(()=>progressReady);
  assert.equal(await page.locator('#modeChoice').isVisible(),false);
  assert.equal(await page.evaluate(()=>page302Express.state().activeMode),'express');
  assert.equal(Object.keys((await stats(page)).squad).length,12);
  assert.equal(await page.locator('#modeUndo,#modeChoiceButton,#expressCheckpointButton,#modeProgress').count(),0);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:path.join(root,'outputs/express/express-mobile.png'),fullPage:true});
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
test('hidden answers, two-tab stale writes, legacy migration and rollover',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const {page,context,errors}=await setup(browser,{mobile:true});
  await page.screenshot({path:path.join(root,'outputs/express/choice-mobile.png'),fullPage:true});
  await page.click('#fullTab');await page.click('#playMode');await settled(page);
  await fill(page,[12,3,4,1,6,7,10,0,2]);
  const before=await stats(page);
  await page.click('#expressTab');await settled(page);
  assert.equal(await page.locator('#fullInProgress').isVisible(),true);
  if(await page.locator('#expressCheckpoint').evaluate(e=>e.open))await page.click('#viewSix');
  await settled(page);
  const after=await stats(page);assert.equal(after.picks.length,before.picks.length);
  for(const hidden of [12,3,4])assert.deepEqual(after.squad[hidden],before.squad[hidden]);
  await page.click('#fullTab');assert.equal(Object.keys((await stats(page)).squad).length,9);
  const other=await context.newPage();await other.goto('http://localhost:8766');await other.waitForFunction(()=>progressReady);
  assert.equal(await other.locator('#modeChoice').isVisible(),false);await other.click('#expressTab');await settled(other);
  await page.waitForFunction(()=>document.getElementById('expressNotice').textContent.includes('ANOTHER TAB'));
  const stored=await other.evaluate(()=>localStorage.getItem('page302.progress.v2.003'));
  await page.evaluate(()=>saveGameProgress());await settled(page);
  assert.equal(await other.evaluate(()=>localStorage.getItem('page302.progress.v2.003')),stored);
  // A full view can export the original v1 contract for migration coverage.
  const legacy=await other.evaluate(()=>({version:1,pack:currentVggfax,signature:packSignature(),formation:currentGame.formation,picks:progressPicks,guesses:currentGame.totalGuesses,score:currentGame.score,attempt:null}));
  const migrated=await setup(browser,{legacy});
  assert.equal(await migrated.page.evaluate(()=>page302Express.state().activeMode),null);
  assert.deepEqual(await stats(migrated.page),await stats(other));
  await migrated.page.click('#expressTab');await migrated.page.click('#playMode');await settled(migrated.page);
  assert.ok(await migrated.page.evaluate(()=>localStorage.getItem('page302.progress.v1.003')));
  // Release rollover invalidates all tabs without moving old answers to a new pack.
  await migrated.page.evaluate(()=>{window.PAGE302_RELEASES_ENABLED=true;releaseState={enabled:true,currentPack:'004',currentRevision:'next'};});
  await migrated.page.waitForFunction(()=>document.getElementById('expressNotice').textContent.includes('DAILY PUZZLE CHANGED'));
  const frozen=await stats(migrated.page);await migrated.page.click('#fullTab');
  assert.deepEqual(await stats(migrated.page),frozen);
  assert.deepEqual(errors,[]);assert.deepEqual(migrated.errors,[]);
 }finally{await browser.close();}
});



test('corrupt saves are preserved, explicit reset recovers, and draft/browser history survive',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const {page,errors}=await setup(browser);
  await page.click('#expressTab');await page.click('#playMode');await settled(page);
  await fill(page,[0]);
  await page.fill('#answer','PARTIAL');await settled(page);
  await page.reload();await page.waitForFunction(()=>progressReady);assert.equal(await page.locator('#modeChoice').isVisible(),false);
  assert.equal(await page.inputValue('#answer'),'PARTIAL');
  await page.evaluate(()=>{history.pushState({page302Mode:'full'},'');history.pushState({page302Mode:'express'},'');history.back();});
  await page.waitForFunction(()=>page302Express.state().activeMode==='full');
  assert.equal(Object.keys((await stats(page)).squad).length,1);
  await settled(page);
  await page.evaluate(()=>{window.removeEventListener('pagehide',saveGameProgress);localStorage.setItem('page302.progress.v2.003','{"broken":true}');});
  await page.reload();await page.waitForFunction(()=>progressReady);
  assert.equal(await page.evaluate(()=>localStorage.getItem('page302.progress.v2.003')),'{"broken":true}');
  assert.equal(await page.locator('#modeRecovery').isVisible(),true);
  await page.click('#recoveryNewGame');await page.click('#confirmNewGame');
  await page.waitForFunction(()=>!document.getElementById('modeRecovery').hidden===false);
  await settled(page);await page.click('#expressTab');await page.click('#playMode');
  assert.equal(Object.keys((await stats(page)).squad).length,0);
  await fill(page,[0]);assert.equal(Object.keys((await stats(page)).squad).length,1);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});


test('slow feature script loads before any saved-game restoration',async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const {page,errors}=await setup(browser,{delayFeature:true});
  assert.equal(await page.locator('#modeChoice').isVisible(),true);
  assert.equal(await page.evaluate(()=>page302Express.state().activeMode),null);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
