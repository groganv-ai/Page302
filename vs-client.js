/* VS uses recorded game scores. Presentation never determines the result. */
(() => {
 const params=new URLSearchParams(location.search);
 let challengeId=params.get('vs'),matchId=params.get('match'),intro=null,result=null,revealTimer=null,run=0;
 let pendingJoin=Boolean(challengeId&&!matchId);
 let screen='';
 let sharedPlayers=readPlayers(),ownDetails=null;
 function readPlayers(){
  const value=new URLSearchParams(location.hash.slice(1)).get('players');
  if(!value)return [];
  const codes=value.split('.');if(codes.some(code=>!/^[A-Z]{3}\d{6}$/.test(code))||new Set(codes).size!==codes.length)return null;
  return codes.map(code=>({initials:code.slice(0,3),reference:code.slice(3)}));
 }
 function resultDetails(completed){const r=completed?.receipt;return r?{initials:r.initials,reference:r.reference}:null;}
 function setPending(value){pendingJoin=value;document.querySelectorAll('[data-vs-mode]').forEach(b=>b.querySelector('span').textContent=value?'REVEAL VS RESULT':'CHALLENGE A FRIEND');}
 const colors={UNI:'#ff00ff',SUB:'#00ffff',UTL:'#00ff00',ENG:'#ffff00',LEG:'#fff'};
 const modeName=mode=>mode==='express'?'QUICK VI':'FULL XI';
 const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
 const dialog=node('main',undefined,'vsDialog');dialog.id='vsDialog';dialog.hidden=true;dialog.open=false;dialog.setAttribute('aria-labelledby','vsTitle');
 let returnFocus=null,returnScroll=0;
 const chromeNodes=[...document.querySelectorAll('.pageHeader,.footerBar,.footerSocial,.copyright')].map(element=>{const marker=document.createComment('VS shared page chrome');element.before(marker);return {element,marker};});
 const footer=node('footer',undefined,'vsPageFooter');
 footer.addEventListener('click',event=>{if(!event.target.closest('.vsReopen'))dialog.close();},true);
 dialog.close=()=>{stop();dialog.hidden=true;dialog.open=false;for(const {element,marker} of chromeNodes)marker.after(element);document.body.classList.remove('vsPageOpen');window.scrollTo(0,returnScroll);returnFocus?.focus({preventScroll:true});};
 dialog.showModal=()=>{returnFocus=document.activeElement;returnScroll=scrollY;for(const {element} of chromeNodes){if(element.matches('.pageHeader'))dialog.prepend(element);else footer.append(element);}dialog.append(footer);dialog.hidden=false;dialog.open=true;document.body.classList.add('vsPageOpen');window.scrollTo(0,0);title.focus({preventScroll:true});};
 const title=node('h2','PAGE302 – VS','completeTitle');title.id='vsTitle';
 title.tabIndex=-1;
 const close=node('button','×','completeDismiss');close.type='button';close.setAttribute('aria-label','Close VS');
 const content=node('div',undefined,'vsContent'),status=node('p','','vsStatus');status.setAttribute('role','status');
 const header=node('div',undefined,'completeHeading');header.append(title,close);dialog.append(header,content,status);document.body.append(dialog);
 function stop(){run++;clearTimeout(revealTimer);}
 close.onclick=()=>{stop();dialog.close();};dialog.addEventListener('cancel',stop);
 function open(heading){stop();screen=heading;title.textContent=heading;content.replaceChildren();status.textContent='';if(!dialog.open)dialog.showModal();else{window.scrollTo(0,0);title.focus({preventScroll:true});}}
 const historyKey='page302.vs.history';
 function historyEntries(){try{return JSON.parse(localStorage.getItem(historyKey)||'[]');}catch{return [];}}
 const reopen=node('button','VS','vsReopen');reopen.type='button';reopen.hidden=!challengeId&&!historyEntries().length;document.querySelector('.footerBar').append(reopen);
 function remember(){
  if(!intro||!challengeId)return;
  const entries=historyEntries(),previous=entries.find(e=>e.id===challengeId);
  const entry={id:challengeId,mode:intro.gameMode,pack:intro.packId,details:ownDetails||previous?.details||null};
  try{localStorage.setItem(historyKey,JSON.stringify([entry,...entries.filter(e=>e.id!==challengeId)]));}catch{}
  reopen.hidden=false;
 }
 reopen.onclick=()=>{
  document.getElementById('expressCheckpoint')?.close();closeCompleteGame();
  const entries=historyEntries();if(!entries.length&&challengeId){load();return;}
  open('VS');for(const entry of entries)button(modeName(entry.mode)+' · #'+entry.pack,async()=>{
   challengeId=entry.id;matchId=null;sharedPlayers=[];ownDetails=entry.details;setPending(true);await load();
  });
 };
 function button(label,fn,parent=content){const b=node('button',label,'completeButton');b.type='button';b.onclick=async()=>{b.disabled=true;status.textContent='';try{await fn();}catch(e){status.textContent=e.message;}finally{b.disabled=false;}};parent.append(b);return b;}
 async function request(path,body){
  if(!scoresServiceUrl)throw Error('VS SERVICE UNAVAILABLE');
  const response=await fetch(scoresServiceUrl.replace(/\/$/,'')+'/api/vs'+path,{method:body?'POST':'GET',
   headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000),cache:'no-store'});
  const data=await response.json();if(!response.ok)throw Error(data.error||'CONNECTION FAILED · RETRY');return data;
 }
 function link(id=challengeId,match=null,players=[]){const url=new URL(location.href);url.search='';url.hash='';url.searchParams.set('vs',id);if(match)url.searchParams.set('match',match);
  if(players.length)url.hash='players='+players.map(p=>p.initials+p.reference).join('.');return url.href;}
 async function share(kind,id=challengeId,match=null){
  const shared=await request('/'+id);
  if(kind==='invite'&&shared.status==='closed')throw Error('CHALLENGE CLOSED');
  if(kind==='invite'&&shared.full){intro=shared;showFull();return;}
  const url=link(id,match,shared.players),mode=shared.gameMode;
  const text=kind==='result'?'⚔ PAGE302 – VS RESULT\n\nI’ve completed your challenge!\n\nOur squads are locked and the result is in.\n\nWho came out on top?':kind==='tomorrow'?'⚔ PAGE302 – PLAY TOMORROW\n\nA new day. A new squad. A new challenge.\n\nOur next VS match kicks off at midnight.':'⚔ PAGE302 – VS CHALLENGE\n\nI’ve picked my '+(mode==='express'?'VI':'XI')+'. Can you beat it?\n\nComplete your squad to reveal our head-to-head result.';
  try{if(navigator.share){await navigator.share({title:'PAGE302 – VS',text:text+'\n\n'+url});return;}}catch(e){if(e.name==='AbortError')return;}
  try{await navigator.clipboard.writeText(text+'\n\n'+url);status.textContent='LINK COPIED';}catch{
   const box=node('textarea');box.value=text+'\n\n'+url;box.readOnly=true;box.setAttribute('aria-label','Copy challenge link');content.append(box);box.focus();box.select();status.textContent='COPY THIS LINK';
  }
 }
 const completedKey=mode=>'page302.latestCompleted.'+currentVggfax+'.'+mode;
 window.page302RememberCompleted=function(mode,completed){
  try{localStorage.setItem(completedKey(mode),JSON.stringify({...completed,saving:false}));}catch{/* In-memory gameplay remains usable. */}
 };
 function currentCompletion(mode){return mode==='express'?page302Express.state()?.completed?.express:scoreAttempt;}
 function completion(mode){
  const current=currentCompletion(mode);if(current)return current;
  try{const saved=JSON.parse(localStorage.getItem(completedKey(mode)));return saved?.packId===currentVggfax?saved:null;}catch{return null;}
 }
 async function ensureSubmitted(mode){
  if(!currentCompletion(mode)){
   const saved=completion(mode);if(!saved||!/^[A-Z]{3}$/.test(saved.initials||''))throw Error('ENTER THREE INITIALS FOR YOUR LAST COMPLETED SQUAD');
   const response=await fetch(scoresServiceUrl.replace(/\/$/,'')+'/api/submissions',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...saved,gameMode:mode}),signal:AbortSignal.timeout(15000)});
   const receipt=await response.json();if(!response.ok)throw Error(receipt.error||'SUBMISSION FAILED · RETRY');
   if(receipt.packId!==saved.packId||receipt.score!==saved.score||!/^\d{6}$/.test(receipt.reference))throw Error('INVALID RECEIPT');
   saved.receipt=receipt;saved.saved=true;window.page302RememberCompleted(mode,saved);return saved;
  }
  if(mode==='express'){
   const completed=completion(mode);if(!completed)throw Error('COMPLETE YOUR QUICK VI FIRST');
   if(!completed.receipt){
    const initials=document.getElementById('quickInitials');if(!/^[a-z]{3}$/i.test(initials.value)){initials.focus();throw Error('ENTER THREE INITIALS AND SUBMIT YOUR SCORE');}
    await document.getElementById('quickSubmissionForm').onsubmit({preventDefault(){}});
   }
   const saved=completion(mode);if(!saved?.receipt)throw Error('SUBMIT YOUR SCORE FIRST');return saved;
  }
  if(!squadComplete())throw Error('COMPLETE YOUR FULL XI FIRST');
  if(!scoreAttempt?.saved)await submitCompletedScore({preventDefault(){}});
  if(!scoreAttempt?.saved)throw Error('ENTER THREE INITIALS AND SUBMIT YOUR SCORE');return scoreAttempt;
 }
 async function create(mode){
  const completed=await ensureSubmitted(mode),key='page302.vs.create.'+completed.requestId;
  let id=localStorage.getItem(key);if(!id){id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');localStorage.setItem(key,id);}
  ownDetails=resultDetails(completed);
  await request('',{challengeId:id,packId:completed.packId,gameMode:mode,...ownDetails});localStorage.removeItem(key);challengeId=id;matchId=null;setPending(false);
  document.getElementById('expressCheckpoint')?.close();closeCompleteGame();intro=await request('/'+id);
  sharedPlayers=intro.players;
  remember();
  await showWaiting();await share('invite');
 }
 async function join(details){
  ownDetails=details||resultDetails(await ensureSubmitted(intro.gameMode));
  const entry=await request('/'+challengeId+'/enter',{...ownDetails,players:sharedPlayers});matchId=entry.resultId;
  setPending(false);
  document.getElementById('expressCheckpoint')?.close();closeCompleteGame();
  result=await request('/'+challengeId+'/view',ownDetails);sharedPlayers=result.players;
  remember();
  if(result.matchup)showKickoff();else await showWaiting();
 }
 function useCode(){
  open('USE A CODE');content.append(node('p',modeName(intro.gameMode)+' · GAME #'+intro.packId));
  const form=node('form',undefined,'vsCodeForm');
  const initials=node('input'),code=node('input');
  initials.id='vsInitials';initials.maxLength=3;initials.required=true;initials.pattern='[A-Za-z]{3}';initials.autocomplete='off';
  code.id='vsCode';code.maxLength=6;code.required=true;code.pattern='[0-9]{6}';code.inputMode='numeric';code.autocomplete='off';
  for(const [input,label] of [[initials,'INITIALS'],[code,'CODE']]){const caption=node('label',label);caption.htmlFor=input.id;form.append(caption,input);}
  const saved=currentVggfax===intro.packId?resultDetails(completion(intro.gameMode)):null;
  if(saved){initials.value=saved.initials;code.value=saved.reference;}
  const submit=node('button','REVEAL','completeButton');submit.type='submit';form.append(submit);content.append(form);
  form.onsubmit=async event=>{event.preventDefault();if(!form.reportValidity())return;submit.disabled=true;status.textContent='';
   try{await join({initials:initials.value.trim().toUpperCase(),reference:code.value.trim()});}
   catch(e){if(e.message.startsWith('CHALLENGE FULL')){intro=await request('/'+challengeId);showFull();}else status.textContent=e.message;}
   finally{submit.disabled=false;}
  };
  button('BACK',load);initials.focus();
 }
 async function showWaiting(){
  if(intro.full){showFull();return;}
  open('AWAITING OPPONENT');content.append(node('p',modeName(intro.gameMode)));
  button('CHECK RESULTS',async()=>{
   const data=await request('/'+challengeId+'/view',ownDetails||sharedPlayers[0]);
   const latest=data.standings.filter(p=>p.opponentId).sort((a,b)=>b.resultVersion-a.resultVersion)[0];
   if(latest){matchId=latest.id;result=await request('/'+challengeId+'/results/'+latest.id);showKickoff();}else status.textContent='AWAITING OPPONENT';
  });
  if(intro.acceptingEntries)button('USE A CODE',useCode);
  if(intro.status!=='closed')button('INVITE ANOTHER',()=>share('invite'));
  button('PLAY TOMORROW',tomorrow);
 }
 async function tomorrow(){
  const next=await request('/'+challengeId+'/tomorrow',ownDetails||sharedPlayers.at(-1)||intro.players.at(-1));await share('tomorrow',next.id);
 }
 async function latestMatch(){
  const data=await request('/'+challengeId+'/view',intro.players[0]);
  const latest=data.standings.filter(p=>p.opponentId).sort((a,b)=>b.resultVersion-a.resultVersion)[0];
  if(!latest)throw Error('RESULTS NOT AVAILABLE YET');
  matchId=latest.id;result=await request('/'+challengeId+'/results/'+latest.id);sharedPlayers=result.players;
 }
 function showFull(){
  open('CHALLENGE FULL');content.append(node('p',intro.count+' OF '+intro.entryLimit+' ENTRIES'));
  button('VIEW RESULTS',async()=>{await latestMatch();showKickoff();});
  button('SHARE RESULTS',async()=>{await latestMatch();await share('result',challengeId,matchId);});
  button('START A NEW CHALLENGE',startNewChallenge);
 }
 async function startNewChallenge(){
  const mode=intro.gameMode;
  page302Express.choose(mode);
  const saved=completion(mode);
  if(saved&&/^[A-Z]{3}$/.test(saved.initials||'')){await create(mode);return;}
  // Starting another chain must not reset a squad or reuse somebody else's code.
  challengeId=null;matchId=null;sharedPlayers=[];ownDetails=null;setPending(false);
  const url=new URL(location.href);url.searchParams.delete('vs');url.searchParams.delete('match');url.hash='';history.replaceState(history.state,'',url);
  if(saved&&!currentCompletion(mode)){
   open('START A NEW CHALLENGE');
   const initials=node('input');initials.maxLength=3;initials.setAttribute('aria-label','Three initials');content.append(initials);
   button('CHALLENGE A FRIEND',async()=>{const value=initials.value.trim().toUpperCase();if(!/^[A-Z]{3}$/.test(value))throw Error('ENTER THREE INITIALS');saved.initials=value;window.page302RememberCompleted(mode,saved);await create(mode);});return;
  }
  dialog.close();
  if(saved){if(mode==='express')page302QuickResult.open();else completeGame({reopen:true});}
  else setStatus('COMPLETE YOUR SQUAD TO START A NEW CHALLENGE');
 }
 async function accept(){
  intro=await request('/'+challengeId);if(intro.full){showFull();return;}
  if(currentVggfax!==intro.packId)throw Error('THIS CHALLENGE USES A DIFFERENT DAILY PACK · RELOAD WHEN THAT PACK IS ACTIVE');
  page302Express.choose(intro.gameMode);
  const completed=completion(intro.gameMode);
  if(completed&&!currentCompletion(intro.gameMode)){
   open('YOUR LAST COMPLETED '+(intro.gameMode==='express'?'VI':'XI'));
   content.append(node('p',completed.score+' POINTS · '+completed.guesses+' GUESSES'));
   const initials=node('input');initials.maxLength=3;initials.value=completed.initials||'';initials.disabled=!!completed.initials;initials.setAttribute('aria-label','Three initials');content.append(initials);
   button('ENTER THIS SQUAD',async()=>{const value=initials.value.trim().toUpperCase();if(!/^[A-Z]{3}$/.test(value))throw Error('ENTER THREE INITIALS');completed.initials=value;window.page302RememberCompleted(intro.gameMode,completed);await join();});
   button('CONTINUE CURRENT GAME',()=>dialog.close());return;
  }
  if(completed){dialog.close();if(intro.gameMode==='express')page302QuickResult.open();else completeGame({reopen:true});return;}
  dialog.close();setStatus('VS CHALLENGE ACCEPTED · COMPLETE YOUR '+(intro.gameMode==='express'?'VI':'XI'));
 }
 async function load(){
  open('PAGE302 – VS');status.textContent='LOADING…';
  try{
   if(sharedPlayers===null)throw Error('SHARED RESULT NOT FOUND');
   intro=await request('/'+challengeId);
   if(!ownDetails)ownDetails=historyEntries().find(e=>e.id===challengeId)?.details||null;
   remember();
   // Validate carried references without accepting any URL-supplied scores.
   if(sharedPlayers.some(p=>!intro.players.some(actual=>actual.initials===p.initials&&actual.reference===p.reference)))throw Error('SHARED RESULT NOT FOUND');
   if(matchId){result=await request('/'+challengeId+'/results/'+matchId);showKickoff();return;}
   if(intro.status==='scheduled'){
    open('PAGE302 – NEXT MATCH');content.append(node('p',modeName(intro.gameMode)),node('p','KICK OFF AT '+new Date(intro.opensAt).toLocaleString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})));
    button('SHARE NEXT MATCH',()=>share('tomorrow'));button('CHECK KICK OFF',load);return;
   }
   const saved=ownDetails||(currentVggfax===intro.packId?resultDetails(completion(intro.gameMode)):null);
   if(saved&&intro.players.some(p=>p.initials===saved.initials&&p.reference===saved.reference)){
    ownDetails=saved;result=await request('/'+challengeId+'/view',saved);setPending(false);
    if(result.matchup){matchId=result.matchup.entrant.id;showKickoff();}else await showWaiting();return;
   }
   if(intro.full){showFull();return;}
   open(intro.status==='closed'?'CHALLENGE CLOSED':'YOU’VE BEEN CHALLENGED');
   if(intro.status==='closed')return;
   content.append(node('p',intro.initials||'BE THE FIRST TO FINISH','vsInitials'),node('p',modeName(intro.gameMode)));
   button('NEW GAME',accept);button('USE A CODE',useCode);
  }catch(e){status.textContent=e.message;button('RETRY',load);}
 }
 function showKickoff(){
  open('KICK OFF');
  content.append(node('p',modeName(intro.gameMode)+' · GAME #'+intro.packId),node('p',result.matchup.opponent.initials,'vsInitials'),node('p','CAN YOU TAKE THE LEAD?'));
  button('KICK OFF',reveal);button('SKIP TO RESULT',finalResult);
  if(intro.acceptingEntries)button('USE A CODE',useCode);
  pageSections(false);
 }
 function pointsColour(p){
  const modern=Number(intro.packId)>=9;
  const bands=p.position==='MAN'?(modern?[200,100,75,45]:[100,80,60,40]):(modern?[1300,975,585,326]:[1040,780,520,261]);
  return p.points>=bands[0]?'#ff00ff':p.points>=bands[1]?'#00ffff':p.points>=bands[2]?'#00ff00':p.points>=bands[3]?'#ffff00':'#fff';
 }
 function answerCard(p){
  const box=node('div',undefined,'answerFeedback vsAnswer'),ball=node('img',undefined,'feedbackBall');
  ball.src='assets/ball.svg';ball.alt='';
  const body=node('div');body.append(node('div',p.name,'playerName'));
  const rarity=node('div',p.rarity+' +'+p.basePoints,'feedbackRarity');rarity.style.color=colors[p.rarity];
  const club=node('div',p.clubSeason+' ×'+p.multiplier,'feedbackClub');club.style.color=p.position==='MAN'?'#fff':({13:'#ff00ff',8:'#00ffff',5:'#00ff00',3:'#ffff00',1:'#fff'}[p.multiplier]||'#fff');
  const points=node('div','+'+p.points+' PTS','feedbackPoints');points.style.color=pointsColour(p);points.hidden=true;
  body.append(rarity,club,points);box.append(ball,body);return box;
 }
 function comparisonBoard(a,b,complete=false){
  const board=node('div',undefined,'vsBoard'),rows=[];
  const names=node('div',undefined,'vsBoardRow vsBoardNames'),leftScore=node('strong',a.initials+' : '+(complete?a.score:0),'vsTeamScore vsTeamLeft'),rightScore=node('strong',b.initials+' : '+(complete?b.score:0),'vsTeamScore vsTeamRight');names.append(leftScore,node('span','VS'),rightScore);board.append(names);
  for(const left of a.selections){
   const right=b.selections.find(p=>p.slotId===left.slotId);
   const row=node('div',undefined,'vsBoardRow vsPending'),l=node('div','────────────','vsBoardSide'),position=node('div',left.position==='MAN'?'MN':left.position,'vsPosition'),r=node('div','────────────','vsBoardSide');
   row.setAttribute('aria-label',left.slotId);
   row.append(l,position,r);board.append(row);rows.push({row,l,r,position,left,right});
   if(complete){l.replaceChildren(squadPick(left));r.replaceChildren(squadPick(right));markWinner(rows.at(-1));}
  }
  return {board,rows,leftScore,rightScore};
 }
 function markWinner(entry){const {row,left,right,position}=entry;row.classList.remove('vsPending');row.classList.add(left.points===right.points?'vsPositionDraw':left.points>right.points?'vsLeftWon':'vsRightWon');position.setAttribute('aria-label',left.slotId+' '+(left.points===right.points?'draw':left.points>right.points?'left wins':'right wins'));}
 function compactPick(p){
  const line=node('div',undefined,'vsCompactPick');
  const records=Number(intro.packId)===Number(currentVggfax)&&typeof findLinkedRecords==='function'?findLinkedRecords(p.name,p.position==='MAN'):[];
  const surname=records[0]?.record?.surname||p.name.split(' ').at(-1);
  const club=node('span',p.clubs.join('/'),'vsCompactClub');club.style.color=p.position==='MAN'?'#fff':({13:'#ff00ff',8:'#00ffff',5:'#00ff00',3:'#ffff00',1:'#fff'}[p.multiplier]||'#fff');
  const rarity=node('span',p.rarity);rarity.style.color=colors[p.rarity];line.append(node('span',surname.toUpperCase(),'vsCompactName'),club,node('span','×'),rarity);line.title=p.name+' · '+p.clubSeason+' · '+p.points+' PTS';return line;
 }
 function squadPick(p){
  const details=node('details',undefined,'vsSquadPick'),summary=node('summary');summary.append(compactPick(p));
  const points=node('span',p.points+' PTS','vsCompactPoints');points.style.color=pointsColour(p);summary.append(points);
  const expanded=answerCard(p);expanded.querySelector('.feedbackPoints').hidden=false;details.append(summary,expanded);return details;
 }
 function reveal(){
  open('KICK OFF');const generation=run,{opponent:a,entrant:b}=result.matchup;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const {board,rows,leftScore,rightScore}=comparisonBoard(a,b);content.append(board);
  const updateScore=(left,right)=>{leftScore.textContent=a.initials+' : '+left;rightScore.textContent=b.initials+' : '+right;};
  board.querySelector('.vsBoardNames').setAttribute('aria-live','polite');
  const dock=node('div',undefined,'vsRevealDock'),message=node('p','', 'vsRevealMessage');
  const count=node('p','0 / '+rows.length+' REVEALED','vsRevealCount'),controls=node('div',undefined,'vsRevealControls');
  dock.append(message,count,controls);content.append(dock);
  let index=0,totalA=0,totalB=0,previousLead=0,awarded=false,paused=false,rightRevealed=false;
  const pause=button('PAUSE',()=>{paused=!paused;pause.textContent=paused?'PLAY':'PAUSE';clearTimeout(revealTimer);if(!paused)schedule();},controls);
  button('NEXT',()=>{clearTimeout(revealTimer);if(!awarded)award();advance();},controls);
  button('SKIP',finalResult,controls).setAttribute('aria-label','SKIP TO RESULT');
  pageSections(false);
  function schedule(){if(!paused)revealTimer=setTimeout(!rightRevealed?revealRight:awarded?advance:award,!rightRevealed?900:awarded?(index===rows.length-1?5000:3500):(rows[index].left.rarity==='UNI'||rows[index].right.rarity==='UNI'?2500:2000));}
  function revealRight(continueSequence=true){
   if(run!==generation||rightRevealed)return;rightRevealed=true;
   const {r,right}=rows[index];r.replaceChildren(answerCard(right));
   if(!reduced)r.querySelector('.feedbackBall').classList.add('hop');
   if(continueSequence)schedule();
  }
  function award(){
   if(run!==generation||awarded)return;revealRight(false);awarded=true;
   const {row,left,right}=rows[index],fromA=totalA,fromB=totalB;totalA+=left.points;totalB+=right.points;
   row.querySelectorAll('.vsAnswer').forEach(card=>{card.classList.add('vsAwarded');card.querySelector('.feedbackPoints').hidden=false;});
   const winningSide=left.points===right.points?null:rows[index][left.points>right.points?'l':'r'];
   if(winningSide)flashAnswerBall(winningSide.querySelector('.feedbackBall'),left.points>right.points?'#00ff00':'#00ffff');
   markWinner(rows[index]);
   if(reduced)updateScore(totalA,totalB);
   else{const started=performance.now()+700,toA=totalA,toB=totalB;const frame=now=>{
    if(run!==generation||totalA!==toA||totalB!==toB)return;const fraction=Math.max(0,Math.min(1,(now-started)/600));
    updateScore(Math.round(fromA+(toA-fromA)*fraction),Math.round(fromB+(toB-fromB)*fraction));
    if(fraction<1)requestAnimationFrame(frame);
   };requestAnimationFrame(frame);}
   const winner=left.points===right.points?'=':left.points>right.points?'◀':'▶';
   count.textContent=(index+1)+' / '+rows.length+' REVEALED';
   message.textContent=winner==='='?'POSITION DRAW':(winner==='◀'?a.initials:b.initials)+' WINS '+left.slotId;
   const lead=Math.sign(totalA-totalB);if(lead&&previousLead&&lead!==previousLead)message.textContent+=' · LEAD CHANGE!';if(lead)previousLead=lead;
   schedule();
  }
  function advance(){
   clearTimeout(revealTimer);if(run!==generation)return;
   const current=rows[index];current.row.classList.remove('vsActive');
   for(const [cell,p] of [[current.l,current.left],[current.r,current.right]])cell.replaceChildren(compactPick(p));
   index++;
   if(index===rows.length){
    if(a.score===b.score){message.textContent='LEVEL ON POINTS · GUESSES '+a.guesses+' : '+b.guesses;pause.disabled=true;controls.querySelectorAll('button').forEach(b=>{if(b.textContent==='NEXT')b.disabled=true;});revealTimer=setTimeout(()=>{if(run===generation)finalResult();},3000);}
    else finalResult();return;
   }
   tick();
  }
  function tick(){
   if(run!==generation)return;awarded=false;rightRevealed=false;const {row,l,r,left,right}=rows[index];
   row.classList.remove('vsPending');row.classList.add('vsActive');
   l.replaceChildren(answerCard(left));r.replaceChildren(node('span','…','vsAwaitingPick'));
   if(!reduced)row.querySelectorAll('.feedbackBall').forEach(ball=>ball.classList.add('hop'));
   message.textContent=index===rows.length-1?'FINAL POSITION':left.slotId+' · THE PICKS';
   row.scrollIntoView({block:'nearest',behavior:'instant'});schedule();
  }
  tick();
 }
 function selection(a,initials){
  const card=node('div',undefined,'vsSelection');card.style.setProperty('--rarity',colors[a.rarity]||'#fff');
  const usage=a.position==='MAN'?'#fff':({13:'#ff00ff',8:'#00ffff',5:'#00ff00',3:'#ffff00',1:'#fff'}[a.multiplier]||'#fff');
  const club=node('p',a.clubSeason);club.style.color=usage;
  const badges=node('p'),rarity=node('span',a.rarity==='UNI'?'UNICORN':a.rarity),multiplier=node('span','×'+a.multiplier);
  rarity.style.color=colors[a.rarity]||'#fff';multiplier.style.color=usage;badges.append(rarity,document.createTextNode(' · '),multiplier);
  card.append(node('p',initials,'vsOwner'),node('strong',a.name),club,badges,node('p',a.points+' PTS','vsPoints'));return card;
 }
 function finalResult(){
  const {entrant:a,opponent:b}=result.matchup;const comparison=b.score-a.score||a.guesses-b.guesses;
  const winner=comparison<0?a:comparison>0?b:null;
  open(!winner?'DRAW':a.score===b.score?winner.initials+' WINS ON GUESSES':winner.id===a.id&&a.resultVersion>2?'NEW LEADER!':winner.id===b.id&&a.resultVersion>2?'LEADER RETAINS TOP SPOT!':winner.initials+' WINS!');
  screen='final';
  if(result.full)content.append(node('p','CHALLENGE FULL · '+result.count+'/'+result.entryLimit+' ENTRIES'));
  const stats=node('table',undefined,'vsMatchStats');stats.setAttribute('aria-label','Match statistics');
  const heading=node('tr');
  for(const [player,cls] of [[b,'vsResultLeader'],[null,''],[a,'vsResultChallenger']]){
   const cell=node('th',undefined,cls);cell.scope='col';
   if(player){const name=node('span',undefined,'vsResultName');
    if(winner?.id===player.id){const ball=node('img',undefined,'vsWinnerBall');ball.src='assets/ball.svg';ball.alt='Winner';name.append(ball);}
    name.append(node('span',player.initials));cell.append(name);
   }heading.append(cell);
  }stats.append(heading);
  const metrics=p=>[p.score,p.guesses,p.selections.filter(s=>s.points>(p===a?b:a).selections.find(o=>o.slotId===s.slotId).points).length,p.selections.filter(s=>s.rarity==='UNI').length,new Set(p.selections.map(s=>s.clubSeasonId)).size];
  const left=metrics(b),right=metrics(a);
  ['POINTS','GUESSES','POSITIONS WON','UNICORNS','CLUBS USED'].forEach((label,i)=>{const row=node('tr'),name=node('th',label);name.scope='row';row.append(node('td',left[i],'vsResultLeader'),name,node('td',right[i],'vsResultChallenger'));stats.append(row);});content.append(stats);
  pageSections(true);
 }
 function pageSections(revealed){
  const {entrant:a,opponent:b}=result.matchup;
  function section(label){const box=node('section',undefined,'vsPageSection');box.append(node('h2',label));content.append(box);return box;}
  const league=section('LEAGUE TABLE'),combined=section(intro.gameMode==='express'?'COMBINED VI':'COMBINED XI');
  if(!revealed){league.append(node('p','AVAILABLE AFTER THE REVEAL'));combined.append(node('p','AVAILABLE AFTER THE REVEAL'));return;}
  if(result.standings.length>a.resultVersion)league.append(node('p','LATEST STANDINGS · MATCH ABOVE IS HISTORICAL'));
  const table=node('table',undefined,'vsStandings leaderboardTable'),thead=node('thead'),head=node('tr'),body=node('tbody');
  for(const label of ['POS','','SCORE','GUESSES',''])head.append(node('th',label));
  head.lastChild.className='wideCubes';head.lastChild.append(node('span','TEAM','resultTeamHeading'));thead.append(head);table.append(thead,body);
  for(const p of result.standings){
   const row=node('tr'),name=node('td'),toggle=node('button',p.initials,'resultName');toggle.type='button';toggle.setAttribute('aria-expanded','false');name.append(toggle);
   row.append(node('td',p.rank),name,node('td',p.score.toLocaleString('en-GB')),node('td',p.guesses));
   const cubes=node('td',undefined,'wideCubes'),strip=node('div',undefined,'resultStrip');
   for(const pick of p.selections)strip.append(resultCubes(scoreAnswer(pick),true));
   cubes.append(strip);row.append(cubes);body.append(row);
   toggle.onclick=()=>{
    const expanded=toggle.getAttribute('aria-expanded')==='true';toggle.setAttribute('aria-expanded',String(!expanded));
    if(expanded){row.nextElementSibling.remove();return;}
    const detail=node('tr',undefined,'vsLeagueDetail'),cell=node('td');cell.colSpan=5;
    const panel=node('div',undefined,'closedResultPanel'),heading=node('div',undefined,'closedHeading');heading.append(node('h2',p.initials));panel.append(heading,node('p','RANK #'+p.rank+' · SCORE '+p.score+' · GUESSES '+p.guesses,'closedMetrics'));
    for(const pick of p.selections){const points=node('span',pick.points+' PTS','vsDetailPoints');panel.append(resultAnswerRow(scoreAnswer(pick),points));}cell.append(panel);
    detail.append(cell);row.after(detail);
   };
  }
  league.append(table);button('REFRESH STANDINGS',async()=>{result=await request('/'+challengeId+'/results/'+a.id);finalResult();},league);
  combined.append(node('p','COMBINED SCORE · '+result.combined.score));
  const team=node('div',undefined,'vsCombinedTeam closedResultPanel');
  const contributor=p=>node('span',p.initials,p.id===b.id?'vsResultLeader':p.id===a.id?'vsResultChallenger':'');
  for(const s of result.combined.selections){
   const owners=node('span',undefined,'vsContributors');
   owners.append(node('span',s.points+' PTS','vsDetailPoints'));const names=node('span',undefined,'vsContributorNames');for(const p of s.contributors)names.append(contributor(p));owners.append(names);team.append(resultAnswerRow(scoreAnswer(s),owners));
  }
  combined.append(team);
  for(const p of result.combined.contributions){const contribution=node('p');contribution.append(contributor(p),document.createTextNode(' · '+p.count+' CONTRIBUTIONS'));combined.append(contribution);}
  const actions=section('SHARE');button('SEND RESULT BACK',()=>share('result',challengeId,a.id),actions);
  if(result.acceptingEntries)button('INVITE ANOTHER',()=>share('invite'),actions);
  if(result.full)button('START A NEW CHALLENGE',startNewChallenge,actions);
  button('PLAY TOMORROW',tomorrow,actions);
 }
 function scoreAnswer(p){return {...p,clubTier:[0,13,8,5,3,1].indexOf(p.multiplier),contributions:(p.clubs||[p.clubSeasonId]).map(()=>({}))};}

 function addAction(parent,mode){
  const b=node('button','','completeButton');b.append(node('span','CHALLENGE A FRIEND'));b.type='button';b.dataset.vsMode=mode;
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');icon.setAttribute('focusable','false');icon.setAttribute('class','vsChallengeIcon');
  icon.innerHTML='<path d="M3 3l5 1 12 12-4 4L4 8 3 3zm18 0-5 1L4 16l4 4L20 8l1-5zM2 16l6 6m8 0 6-6M5 19l-3 3m17-3 3 3"/>';b.prepend(icon);
  b.onclick=async()=>{b.disabled=true;try{if(pendingJoin&&challengeId&&intro?.gameMode===mode&&intro.packId===currentVggfax)await join();else await create(mode);}catch(e){
   if(e.message.startsWith('CHALLENGE FULL')){try{intro=await request('/'+challengeId);document.getElementById('expressCheckpoint')?.close();closeCompleteGame();showFull();}catch{status.textContent=e.message;}}
   else{const target=mode==='express'?document.getElementById('quickSubmissionStatus'):document.getElementById('scoreSubmissionStatus');target.textContent=e.message;}
  }finally{b.disabled=false;}};
  const share=parent.querySelector('.completeButtonShare');
  if(share){parent.replaceChild(b,share);parent.append(share);}else parent.append(b);
 }
 addAction(document.querySelector('#gameCompleteOverlay .completeButtons'),'full');addAction(document.querySelector('#expressCheckpoint .completeButtons'),'express');
 if(challengeId){
  const wait=setInterval(()=>{if(!progressReady)return;clearInterval(wait);load();},100);
  setPending(pendingJoin);
 }
 setInterval(async()=>{
  if(!dialog.open||document.hidden||screen!=='final'||!result?.matchup)return;
  const id=challengeId,entry=result.matchup.entrant.id;
  try{const latest=await request('/'+id+'/results/'+entry);
   if(dialog.open&&screen==='final'&&id===challengeId&&entry===result.matchup.entrant.id&&
    (latest.count!==result.count||latest.status!==result.status)){result=latest;finalResult();}
  }catch{/* Preserve the displayed result through a connection failure. */}
 },30000);
 // Keep the public test surface read-only except the normal UI entry points.
 window.page302VS={open:load};
})();
