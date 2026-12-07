/* Express is a view of the existing full daily attempt. No separate score engine. */
(() => {
 if (window.PAGE302_EXPRESS_ENABLED === false) return;
 const model=Page302Attempt;
 let attempt=null, persistedRevision=0, persistence=Promise.resolve(), conflict=false, recovery=false;
 let rendering=false, replaying=false, checkpointShown=false, resetTarget=null;
 const draftByMode={express:null,full:null};
 const input=document.getElementById('answer');
 const key=()=> 'page302.progress.v2.'+currentVggfax;
 const clone=value=>JSON.parse(JSON.stringify(value));
 const slotIds=()=>{const ids=model.getFullSlots({fullFormation:currentGame.formation});return [...ids.slice(0,11),null,'MAN1'];};
 const active=()=>attempt?.activeMode;
 const express=()=>active()==='express';
 const dailyValid=()=>!window.PAGE302_RELEASES_ENABLED || !!releaseState &&
  (!releaseState.enabled || releaseState.currentPack===currentVggfax && releaseState.currentRevision===playedReleaseRevision);
 const locked=()=>currentGame.gameOver || !!scoreAttempt?.initials || !!attempt?.submittedAt;
 const visible=slot=>!express() || model.getExpressSlots().includes(slotIds()[slot]);
 function storageRead(){try{return JSON.parse(localStorage.getItem(key()));}catch{return null;}}
 function fresh(){return model.createAttempt({puzzleId:currentVggfax,signature:packSignature(),
  fullFormation:currentGame.formation,attemptId:typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')});}
 function capture(){
  if(!attempt)return null;
  const ids=slotIds(),next={...attempt,answersBySlotId:{},answerOrder:[],guesses:currentGame.totalGuesses};
  for(const pick of progressPicks){
   const id=ids[pick.slot],answer=squadDisplay[pick.slot];
   if(!id||!answer)throw Error('Accepted answer is missing');
   next.answersBySlotId[id]={...clone(answer),slotId:id,club:pick.club,acceptedAt:pick.acceptedAt||null};
   next.answerOrder.push(id);
  }
  next.fullScore=currentGame.score;
  next.submission=scoreAttempt?{...clone(scoreAttempt),saving:false}:null;
  next.submittedAt=attempt.submittedAt || (scoreAttempt?.saved ? new Date().toISOString():null);
  next.drafts=clone(draftByMode);
  next.completed=clone(attempt.completed||{});
  if(countSix()===6&&!next.completed.express){
   const view=projection('express');
   next.completed.express={requestId:Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''),packId:currentVggfax,gameMode:'express',
    score:view.score,guesses:currentGame.totalGuesses,initials:null,
    answers:Object.keys(view.display).sort((a,b)=>a-b).map(k=>({...clone(view.display[k]),submissionOrder:progressPicks.findIndex(p=>p.slot===Number(k))}))};
  }
  if(active())next.drafts[active()]=draft();
  if(window.page302RememberCompleted){
   if(next.completed.express)window.page302RememberCompleted('express',next.completed.express);
   if(next.submission&&squadComplete())window.page302RememberCompleted('full',next.submission);
  }
  return model.validateAttempt(next);
 }
 function draft(){return {text:input.value,slot:selectedTeamSlot,club:selectedTeamClub};}
 function restoreDraft(value){
  input.value=typeof value?.text==='string'?value.text:'';
  selectedTeamSlot=Number.isInteger(value?.slot)&&visible(value.slot)&&squad[value.slot]&&!squadDisplay[value.slot]?value.slot:null;
  selectedTeamClub=typeof value?.club==='string'&&getClubByCode(value.club)?value.club:null;
  answerTargetSlot=null;
 }
 function showRecovery(message){
  recovery=true;input.disabled=true;
  document.getElementById('expressNotice').textContent=message;
  document.getElementById('modeRecoveryText').textContent=message;
  document.getElementById('modeRecovery').hidden=false;
 }
 function checkFresh(){
  if(conflict||recovery||!dailyValid())return false;
  const stored=storageRead();
  if(stored && (stored.revision>persistedRevision || stored.attemptId!==attempt?.attemptId)){
   conflict=true;
   showRecovery('PROGRESS CHANGED IN ANOTHER TAB · RELOAD TO CONTINUE. YOUR LOCAL ANSWERS ARE KEPT FOR RECOVERY.');
   try{localStorage.setItem('page302.recovery.'+attempt.attemptId,JSON.stringify(capture()));}catch{}
   return false;
  }
  return true;
 }
 const oldSave=saveGameProgress;
 window.removeEventListener('pagehide',oldSave);
 saveGameProgress=function(){
  if(!progressReady||restoringProgress||replaying||rendering||!attempt||recovery||conflict)return persistence;
  const snapshot=capture(),saveKey=key(),identity=attempt.attemptId;
  attempt=snapshot;
  persistence=persistence.then(async()=>{
   const write=()=>{
    if(attempt?.attemptId!==identity||recovery||conflict)return;
    let current;
    try{current=JSON.parse(localStorage.getItem(saveKey));}catch{}
    const resetting=resetTarget?.nextId===identity;
    if(current && ((current.revision||0)!==persistedRevision || current.attemptId!==(resetting?resetTarget.previousId:identity))){
     conflict=true;showRecovery('PROGRESS CHANGED IN ANOTHER TAB · RELOAD TO CONTINUE');
     try{localStorage.setItem('page302.recovery.'+identity,JSON.stringify(snapshot));}catch{}
     return;
    }
    snapshot.revision=persistedRevision+1;
    try{
     localStorage.setItem(saveKey,JSON.stringify(snapshot));
     persistedRevision=snapshot.revision;resetTarget=null;
     if(attempt?.attemptId===identity)attempt.revision=persistedRevision;
    }catch{document.getElementById('expressNotice').textContent='STORAGE UNAVAILABLE · KEEP THIS TAB OPEN TO PRESERVE YOUR TEAM';}
   };
   if(navigator.locks)await navigator.locks.request(saveKey,write);
   else {
    // Do not perform unsafe competing writes on browsers without Web Locks.
    document.getElementById('expressNotice').textContent='SAVING UNAVAILABLE IN THIS BROWSER · KEEP THIS TAB OPEN';
   }
  }).catch(()=>showRecovery('PROGRESS COULD NOT BE SAVED · KEEP THIS TAB OPEN'));
  return persistence;
 };
 window.addEventListener('pagehide',saveGameProgress);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)saveGameProgress();});
 window.addEventListener('storage',event=>{if(event.key===key()&&attempt)checkFresh();});
 const oldRecord=recordGamePick;
 recordGamePick=function(...args){oldRecord(...args);if(!restoringProgress)progressPicks.at(-1).acceptedAt=new Date().toISOString();};

 function projection(mode=active()){
  const usage={},display={},savedUsage=clubUsage;
  let score=0;
  try{
   clubUsage=usage;
   for(const pick of progressPicks){
    if(mode==='express'&&!model.getExpressSlots().includes(slotIds()[pick.slot]))continue;
    const original=squadDisplay[pick.slot];
    if(!original)continue;
    const player=getClubByCode(pick.club)?.squad.find(p=>p.fullname===pick.name&&p.positions.includes(pick.position));
    if(!isEligibleRecord(player))throw Error('Player data changed');
    const links=findLinkedRecords(player.fullname,pick.position==='MAN');
    let tier=null,points;
    if(pick.position==='MAN')points=calculateMultiManagerScore(links);
    else{
     usage[pick.club]=(usage[pick.club]||0)+1;
     tier=getClubTier(pick.club);
     points=calculateMultiClubPlayerScore(getRarity(player),tier,links.length);
    }
    display[pick.slot]={...original,score:points,clubTier:tier,
     contributions:original.contributions.map(c=>({...c,points:points/links.length}))};score+=points;
   }
  }finally{clubUsage=savedUsage;}
  return {usage,display,score};
 }
 function inView(callback){
  if(!express()||rendering)return callback();
  const view=projection(),saved={display:squadDisplay,usage:clubUsage,score:currentGame.score};
  rendering=true;squadDisplay=view.display;clubUsage=view.usage;currentGame.score=view.score;
  try{return callback();}finally{squadDisplay=saved.display;clubUsage=saved.usage;currentGame.score=saved.score;rendering=false;}
 }
 for(const name of ['drawScore','drawClubTitle','showAcceptedAnswer']){
  const original=window[name];window[name]=function(...args){return inView(()=>original.apply(this,args));};
 }
 const drawTeam=drawSquad;
 drawSquad=function(){
  inView(drawTeam);
  document.querySelectorAll('.positionPick').forEach(button=>{
   button.hidden=!visible(Number(button.dataset.slot));
   if(!active()||conflict||recovery)button.disabled=true;
  });
  drawModeStatus();
 };
 const drawFormationBefore=drawFormation;
 drawFormation=function(){drawFormationBefore();document.getElementById('formationDisplay').hidden=express();};
 function countSix(){return slotIds().filter((id,i)=>model.getExpressSlots().includes(id)&&squadDisplay[i]).length;}
 let selectedMode="express";
 function selectMode(mode){if(choice.hidden){choose(mode);return;}selectedMode=mode;drawModeStatus();}
 function drawModeStatus(){
  if(!attempt)return;
  const tabs=document.querySelector('.modeTabs');
  const tabParent=choice.hidden?choice.parentElement:document.getElementById('modeCards');
  if(tabs.parentElement!==tabParent){
   if(choice.hidden)choice.before(tabs);else tabParent.prepend(tabs);
  }
  tabs.hidden=recovery;
  document.getElementById('squadBoard').hidden=!choice.hidden||!active();
  document.querySelector('.modeStatus').hidden=!choice.hidden||!active();
  document.getElementById('fullInProgress').hidden=!express()||Object.keys(squadDisplay).length===countSix();
  document.querySelectorAll('[data-play-mode]').forEach(button=>{
   const selected=button.dataset.playMode===(choice.hidden?active():selectedMode);button.setAttribute('aria-selected',String(selected));
   button.tabIndex=selected?0:-1;
   button.setAttribute('aria-controls',choice.hidden?'squadBoard':'modeCards');
  });
  choice.querySelectorAll('.modeCard').forEach(card=>{
   card.classList.toggle('isSelected',card.getAttribute('aria-labelledby')===(selectedMode==='express'?'expressTab':'fullTab'));
  });
  document.getElementById('modeCards').dataset.selected=selectedMode;
  document.dispatchEvent(new Event('page302modechange'));
 }
 const submit=submitAnswer;
 submitAnswer=function(){if(!attempt||!active()||!checkFresh()||locked())return;return submit();};
 const apply=applyAnswer;
 applyAnswer=function(...args){
  if(!restoringProgress && (!active()||!checkFresh()||locked()||
     !hasVisiblePosition(args[1],answerTargetSlot)))return;
  const result=apply.apply(this,args);
  if(!restoringProgress){
   attempt=capture();saveGameProgress();drawModeStatus();
   if(express()&&countSix()===6&&!checkpointShown){checkpointShown=true;showCheckpoint();}
  }
  return result;
 };
 function hasVisiblePosition(position,target){
  return squad.some((row,i)=>row===position+'  --------'&&visible(i)&&(target===null||target===i));
 }
 const freePosition=hasFreePosition;
 hasFreePosition=function(position){return restoringProgress?freePosition(position):hasVisiblePosition(position,null);};
 const fullComplete=completeGame;
 completeGame=function(options={}){
  if(restoringProgress||replaying||!active()||!dailyValid())return;
  if(express()){if(countSix()===6&&!checkpointShown){checkpointShown=true;showCheckpoint();}return;}
  if(!squadComplete() || gameComplete&&!options.reopen)return;
  const result=fullComplete();saveGameProgress();drawModeStatus();return result;
 };
 // Full submission payloads always come from the canonical full engine state.
 const prepare=prepareScoreSubmission;
 prepareScoreSubmission=function(){if(active()!=='full'||!squadComplete()||!dailyValid())return;return prepare();};
 const send=submitCompletedScore;
 document.getElementById('scoreSubmissionForm').removeEventListener('submit',send);
 submitCompletedScore=async function(event){
  if(active()!=='full'||!squadComplete()||!checkFresh()){event.preventDefault();return;}
  return send(event);
 };
 document.getElementById('scoreSubmissionForm').addEventListener('submit',submitCompletedScore);
 const shareFull=shareResult;
 shareResult=function(){return express()?shareExpress():shareFull();};

 function replay(picks,guesses){
  const refresh=refreshScreen,status=setStatus,accepted=acceptedTeamAnswer,complete=squadComplete;
  restoringProgress=true;replaying=true;
  try{
   refreshScreen=()=>{};setStatus=()=>{};acceptedTeamAnswer=()=>{};squadComplete=()=>false;
   squadDisplay={};clubUsage={};usedPeople=new Set();currentGame.score=0;currentGame.totalGuesses=guesses;
   currentGame.gameOver=false;gameComplete=false;lastSquadIndex=-1;lastPlayer=null;lastClubCode=null;lastRarity=null;buildSquad();
   for(const pick of picks){
    const player=getClubByCode(pick.club)?.squad.find(p=>p.fullname===pick.name&&p.positions.includes(pick.position));
    if(!isEligibleRecord(player)||!Number.isInteger(pick.slot)||squad[pick.slot]!==pick.position+'  --------')throw Error('Invalid saved answer');
    const before=Object.keys(squadDisplay).length;answerTargetSlot=pick.slot;
    apply(player,pick.position,pick.club,'',player.surname,true);
    if(Object.keys(squadDisplay).length!==before+1)throw Error('Rejected saved answer');
   }
   progressPicks=clone(picks);
  }finally{
   refreshScreen=refresh;setStatus=status;acceptedTeamAnswer=accepted;squadComplete=complete;
   restoringProgress=false;replaying=false;answerTargetSlot=null;
  }
 }
 restoreGameProgress=function(){
  progressReady=false;
  attempt=fresh();persistedRevision=0;conflict=false;recovery=false;checkpointShown=false;
  let stored;
  try{
   const raw=localStorage.getItem(key());
   if(raw!==null){stored=JSON.parse(raw);model.validateAttempt(stored);
    if(stored.puzzleId!==currentVggfax||stored.signature!==packSignature()||stored.fullFormation!==currentGame.formation)throw Error('Puzzle data changed');
   }else{
    const legacyRaw=localStorage.getItem(progressKey());
    if(legacyRaw!==null){
     const legacy=JSON.parse(legacyRaw);
     stored=model.migrateLegacy(legacy,{puzzleId:currentVggfax,signature:packSignature(),fullFormation:currentGame.formation,attemptId:attempt.attemptId},pick=>{
      const player=getClubByCode(pick.club)?.squad.find(p=>p.fullname===pick.name&&p.positions.includes(pick.position));
      if(!isEligibleRecord(player))throw Error('Invalid saved player');
      return {name:player.fullname,position:pick.position,personId:(pick.position==='MAN'?'manager:':'player:')+normalizePersonName(player.fullname)};
     });
     stored.fullScore=legacy.score;
    }
   }
   if(stored){
    const ids=slotIds(),picks=stored.answerOrder.map(id=>{const a=stored.answersBySlotId[id];return {name:a.name,position:a.position,club:a.club,slot:ids.indexOf(id),acceptedAt:a.acceptedAt||null};});
    replay(picks,stored.guesses);
    if(currentGame.score!==stored.fullScore)throw Error('Saved score changed');
    attempt=stored;persistedRevision=stored.revision;
    for(const mode of ['express','full'])draftByMode[mode]=stored.drafts?.[mode]||null;
    // Preserve idempotent request identity, but require a fresh receipt from the server.
    if(stored.submission && squadComplete()){
     const previous=attempt.activeMode;attempt.activeMode='full';prepare();
     const saved=stored.submission;
     if(saved.fingerprint!==scoreAttempt.fingerprint || !/^[\w-]{16,80}$/.test(saved.requestId) ||
        saved.initials!==null&&!/^[A-Z]{3}$/.test(saved.initials))throw Error('Invalid submission recovery');
     scoreAttempt.requestId=saved.requestId;scoreAttempt.initials=saved.initials;attempt.activeMode=previous;
     document.getElementById('scoreInitials').value=saved.initials||'';
     document.getElementById('scoreInitials').disabled=!!saved.initials;
     scoreMessage('RESTORED RESULT · SUBMIT TO CONFIRM YOUR RECEIPT');
    }
    currentGame.gameOver=!!stored.submittedAt||!!scoreAttempt?.initials;
    gameComplete=currentGame.gameOver;
   }
  }catch(error){
   // Keep the original storage record intact for recovery.
   if(error.name==='SecurityError'){document.getElementById('expressNotice').textContent='STORAGE UNAVAILABLE · KEEP THIS TAB OPEN';}
   else {replay([],0);attempt=fresh();scoreAttempt=null;showRecovery('SAVED PROGRESS NEEDS RECOVERY · ORIGINAL SAVE KEPT. RELOAD OR SELECT NEW GAME TO START AGAIN.');}
  }
  progressReady=true;
  restoreDraft(active()?draftByMode[active()]:null);
  choice.hidden=!!active()&&!recovery;
  input.disabled=locked()||!dailyValid()||recovery;
  refreshScreen();
  if(!active()||recovery)showChoice(false);
  else if(active()==='full'&&squadComplete()){completeGame({reopen:true});closeCompleteGame();}
 };
 resetProgressTracking=function(){
  const previous=storageRead();
  progressPicks=[];attempt=fresh();persistedRevision=previous?.revision||0;conflict=false;recovery=false;checkpointShown=false;
  // Explicit New Game replaces the old attempt under the same Web Lock used for saves.
  resetTarget={nextId:attempt.attemptId,previousId:previous?.attemptId};
  document.getElementById('modeRecovery').hidden=true;
  draftByMode.express=null;draftByMode.full=null;scoreAttempt=null;
  progressReady=true;checkpoint.close();document.getElementById('expressNotice').textContent='';
  refreshScreen();showChoice(false);saveGameProgress();
 };
 const startNewGame=newGame;
 newGame=async function(...args){
  const wasReady=progressReady;progressReady=false;
  try{return await startNewGame.apply(this,args);}finally{progressReady=wasReady;saveGameProgress();}
 };
 function showChoice(resume){
  document.getElementById('modeChoiceBack').hidden=!active();
  document.getElementById('modeResume').hidden=!resume||recovery;
  document.getElementById('continueMode').textContent='CONTINUE '+(express()?'QUICK VI':'FULL XI');
  document.getElementById('modeCards').hidden=resume||recovery;
  selectedMode=active()||'express';
  choice.hidden=false;
  drawModeStatus();
 }
 function choose(mode){
  if(recovery||conflict||!dailyValid())return;
  if(!checkFresh())return;
  const previousMode=active();
  if(active())draftByMode[active()]=draft();
  const previous=draft();
  clearPendingAnswer();closeCompleteGame();checkpoint.close();choice.hidden=true;
  attempt.activeMode=mode;checkpointShown=false;
  // Keep an in-flight surname and club across tabs; preserve hidden slot selection in its mode draft.
  const saved=draftByMode[mode];
  restoreDraft(previous.text?{...previous,slot:visible(previous.slot)?previous.slot:null}:saved||previous);
  if(previousMode==='express'&&mode==='full'&&selectedTeamSlot===null&&!input.value)selectedTeamSlot=squad.findIndex((row,i)=>row&&visible(i)&&!squadDisplay[i]);
  if(selectedTeamSlot===-1)selectedTeamSlot=null;
  input.disabled=locked()||!dailyValid();
  refreshScreen();saveGameProgress();
  history.replaceState({...history.state,page302Mode:mode},'');
  if(mode==='full'&&squadComplete())completeGame({reopen:true});
 }
 const choice=document.createElement('section');choice.id='modeChoice';choice.hidden=true;choice.setAttribute('aria-labelledby','modeChoiceTitle');
 choice.innerHTML='<h2 id="modeChoiceTitle" tabindex="-1">CHOOSE YOUR GAME</h2><p>SAME DAILY PUZZLE. SAME CLUBS. SAME SCORING.</p><p class="modeShared">DAILY LEADERBOARD IN BOTH MODES</p><div id="modeRecovery" hidden><p id="modeRecoveryText"></p><button type="button" id="recoveryNewGame">NEW GAME</button></div><div id="modeResume" hidden><button id="continueMode" type="button"></button><button id="changeMode" type="button">CHOOSE MODE</button></div><div id="modeCards"><div class="modeComparison"><section class="modeCard" aria-labelledby="expressTab"><p>6 PLAYERS</p><p>NO MANAGER</p></section><section class="modeCard" aria-labelledby="fullTab"><p>11 PLAYERS</p><p>MANAGER BONUS</p></section></div><button type="button" id="playMode">PLAY</button></div><button type="button" id="modeChoiceBack" hidden>BACK</button>';
 document.getElementById('squadBoard').before(choice);
 document.getElementById('squadBoard').hidden=true;
 document.getElementById('recoveryNewGame').onclick=async()=>{choice.hidden=true;await newGame();if(recovery)showChoice(false);};
 document.getElementById('playMode').onclick=()=>choose(selectedMode);
 document.getElementById('continueMode').onclick=()=>choose(active());
 document.getElementById('changeMode').onclick=()=>{document.getElementById('modeCards').hidden=false;document.getElementById('modeResume').hidden=true;document.getElementById('modeChoiceBack').hidden=false;};
 document.getElementById('modeChoiceBack').onclick=()=>{choice.hidden=true;drawModeStatus();};
 const header=document.querySelector('.teamPanel .panelHeader');
 header.hidden=true;
 header.classList.add('modeTabs');header.setAttribute('role','tablist');header.setAttribute('aria-label','Squad mode');
 header.innerHTML='<button type="button" id="expressTab" role="tab" data-play-mode="express" aria-controls="squadBoard">QUICK VI</button><button type="button" id="fullTab" role="tab" data-play-mode="full" aria-controls="squadBoard">FULL XI</button>';
 document.getElementById('squadBoard').setAttribute('role','tabpanel');
 document.getElementById('squadBoard').setAttribute('aria-labelledby','expressTab fullTab');
 header.querySelectorAll('button').forEach(button=>{
  button.onclick=()=>selectMode(button.dataset.playMode);
  button.onkeydown=event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
   event.preventDefault();const mode=event.key==='Home'?'express':event.key==='End'?'full':button.dataset.playMode==='express'?'full':'express';
   selectMode(mode);document.querySelector('[data-play-mode="'+mode+'"]').focus();
  }};
 });
 choice.querySelectorAll('.modeCard').forEach(card=>{
  card.onclick=()=>{
   const tab=document.getElementById(card.getAttribute('aria-labelledby'));
   tab.click();tab.focus({preventScroll:true});
  };
 });
 const status=document.createElement('div');status.className='modeStatus';status.hidden=true;
 status.innerHTML='<span id="fullInProgress" hidden>FULL XI IN PROGRESS</span><p id="expressNotice" role="status"></p>';
 document.querySelector('.teamPanel').append(status);
 const checkpoint=document.createElement('dialog');checkpoint.id='expressCheckpoint';checkpoint.setAttribute('aria-labelledby','expressTitle');
 checkpoint.innerHTML="<div class=\"completeHeading\"><h2 id=\"expressTitle\" class=\"completeTitle\" tabindex=\"-1\">6 FROM 6. CAN YOU GO 11 FROM 11?</h2><button type=\"button\" class=\"completeDismiss\" id=\"closeQuickResult\" aria-label=\"Close Quick VI result\">×</button></div><div id=\"quickGameNumber\" class=\"completeGameNumber\"></div><div class=\"completeScoreLabel\">QUICK VI SCORE</div><div id=\"expressScore\"></div><div id=\"expressRarity\"></div><div class=\"divider\"></div><p class=\"quickResultNote\">QUICK VI SCORES ARE NOT ENTERED ON THE LEADERBOARD.</p><div class=\"completeButtons\"><button type=\"button\" id=\"shareExpress\" class=\"completeButton completeButtonShare\"><svg class=\"quickShareIcon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M8 10l8-5M8 14l8 5\"/><circle cx=\"5\" cy=\"12\" r=\"3\"/><circle cx=\"19\" cy=\"4\" r=\"3\"/><circle cx=\"19\" cy=\"20\" r=\"3\"/></svg><span>SHARE</span></button><button type=\"button\" id=\"continueFull\" class=\"completeButton completePlayAgain\">CONTINUE TO FULL XI</button></div><button type=\"button\" id=\"viewSix\" class=\"completeButton\">VIEW MY VI</button><p id=\"expressShareStatus\" role=\"status\"></p>";
 document.body.append(checkpoint);
 document.querySelector('.quickResultNote').textContent='QUICK VI DAILY LEADERBOARD';
 const quickForm=document.createElement('form');quickForm.id='quickSubmissionForm';
 quickForm.innerHTML='<label for="quickInitials">ENTER 3 LETTERS TO SUBMIT YOUR SCORE</label><input id="quickInitials" maxlength="3" pattern="[A-Za-z]{3}" autocomplete="off" aria-label="Three initials" required><button id="submitQuickScore" type="submit">SUBMIT SCORE</button><p id="quickSubmissionStatus" role="status"></p>';
 document.querySelector('.quickResultNote').after(quickForm);
 function quickStatus(message){document.getElementById('quickSubmissionStatus').textContent=message;}
 quickForm.onsubmit=async event=>{
  event.preventDefault();if(!checkFresh())return;
  attempt=capture();const completed=attempt.completed?.express;
  if(!completed||completed.saving)return;
  const initials=document.getElementById('quickInitials').value.trim().toUpperCase();
  if(!/^[A-Z]{3}$/.test(initials)){quickStatus('ENTER THREE LETTERS');return;}
  if(completed.initials&&completed.initials!==initials){quickStatus('KEEP THE ORIGINAL INITIALS WHEN RETRYING');return;}
  completed.initials=initials;await saveGameProgress();
  const button=document.getElementById('submitQuickScore');button.disabled=true;
  document.getElementById('quickInitials').disabled=true;quickStatus('SAVING YOUR SCORE…');
  try{
   if(!scoresServiceUrl)throw Error('Score service unavailable');
   const response=await fetch(scoresServiceUrl.replace(/\/$/,'')+'/api/submissions',{
    method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),body:JSON.stringify(completed)});
   const receipt=await response.json();if(!response.ok)throw Error(receipt.error||'Unable to save');
   if(receipt.packId!==completed.packId||receipt.score!==completed.score||receipt.initials!==initials||!/^\d{6}$/.test(receipt.reference))throw Error('Invalid receipt');
   attempt.completed.express.receipt=receipt;await saveGameProgress();
   button.textContent='SAVED';quickStatus(initials+' · '+receipt.reference);
  }catch(error){button.disabled=false;button.textContent='RETRY SUBMISSION';quickStatus(error.message+' · RETRY WITH THE SAME INITIALS');}
 };
 function showCheckpoint(){
  if(!express()||countSix()!==6||!dailyValid())return;
  attempt=capture();saveGameProgress();
  const completed=attempt.completed.express;
  const view=projection();document.getElementById('expressScore').textContent=completed.score;
  document.getElementById('quickInitials').value=completed.initials||'';
  document.getElementById('quickInitials').disabled=!!completed.initials;
  document.getElementById('submitQuickScore').disabled=!!completed.receipt;
  document.getElementById('submitQuickScore').textContent=completed.receipt?'SAVED':'SUBMIT SCORE';
  quickStatus(completed.receipt?completed.initials+' · '+completed.receipt.reference:'');
  document.getElementById('quickGameNumber').textContent='GAME #'+currentVggfax+' · QUICK VI';
  buildCompleteGrid('expressRarity',squad.map((line,index)=>view.display[index]?line:''),view.display);
  if(!checkpoint.open)checkpoint.showModal();
  document.getElementById('expressTitle').focus();
 }
 async function shareExpress(){
  if(!express()||countSix()!==6||!dailyValid())return;
  const view=projection();
  const text='Can you beat my score?\nPAGE302 QUICK VI / GAME #'+currentVggfax+'\nSCORE: '+view.score+'\n'+
   slotIds().map((id,i)=>view.display[i]?getRarityEmoji(view.display[i].rarity):'').filter(Boolean).join('')+
   '\nhttps://page302.co.uk/';
  try{if(navigator.share)await navigator.share({text});else await navigator.clipboard.writeText(text);
   document.getElementById('expressShareStatus').textContent=navigator.share?'SHARED':'COPIED';
  }catch(error){if(error.name!=='AbortError')document.getElementById('expressShareStatus').textContent='SHARING UNAVAILABLE · TRY AGAIN';}
 }
 document.getElementById('shareExpress').onclick=shareExpress;
 document.getElementById('continueFull').onclick=()=>choose('full');
 document.getElementById('viewSix').onclick=()=>checkpoint.close();
 document.getElementById('closeQuickResult').onclick=()=>checkpoint.close();
 window.page302QuickResult={available:()=>express()&&countSix()===6&&dailyValid(),open:showCheckpoint};
 input.addEventListener('input',()=>saveGameProgress());
 window.addEventListener('popstate',event=>{if(event.state?.page302Mode&&active())choose(event.state.page302Mode);});
 setInterval(()=>{
  if(!dailyValid()){checkpoint.close();choice.hidden=true;input.disabled=true;
   document.getElementById('expressNotice').textContent='DAILY PUZZLE CHANGED · SELECT NEW GAME';}
 },1000);
 // Test/debug surface exposes snapshots, never mutable canonical state.
 window.page302Express={state:()=>attempt?clone(capture()):null,settled:()=>persistence,choose,
  score:()=>express()?projection().score:currentGame.score};
})();
