const compare=(a,b)=>b.score-a.score||a.guesses-b.guesses;
function standings(participants){
 const sorted=participants.slice().sort((a,b)=>compare(a,b)||a.completedAt.localeCompare(b.completedAt)||a.id.localeCompare(b.id));
 let rank=0;return sorted.map((p,i)=>{if(!i||compare(p,sorted[i-1]))rank=i+1;return {...p,rank};});
}
function snapshot(input,pack){
 const counts={};
 return input.answers.map((answer,index)=>{
  const club=pack?.clubs.find(c=>c.clubCode.slice(0,3)===answer.clubs[0]);
  const record=club?.squad.find(p=>p.id===answer.contributions.find(c=>club.squad.some(r=>r.id===c.recordId))?.recordId);
  const points=answer.contributions.reduce((sum,c)=>sum+c.points,0);
  const multiplier=answer.position==='MAN'?answer.clubs.length:[0,13,8,5,3,1][answer.clubTier];
  return {slotId:answer.position+(counts[answer.position]=(counts[answer.position]||0)+1),position:answer.position,
   personId:answer.personId,name:answer.name,clubSeasonId:record?.clubSeasonId||club?.clubCode||answer.clubs[0],
   clubSeason:club?club.club+' '+club.season:answer.clubs[0],clubs:answer.clubs,rarity:answer.rarity,
   basePoints:(Number(input.packId)>=9?{UNI:200,SUB:100,UTL:75,ENG:45,LEG:25}:{UNI:100,SUB:80,UTL:60,ENG:40,LEG:20})[answer.rarity],multiplier,points,
   order:Number.isSafeInteger(answer.submissionOrder)&&answer.submissionOrder>=0?answer.submissionOrder:null};
 }).sort((a,b)=>['GK','DF','MD','AT','MAN'].indexOf(a.position)-['GK','DF','MD','AT','MAN'].indexOf(b.position)||Number(a.slotId.match(/\d+$/)[0])-Number(b.slotId.match(/\d+$/)[0]));
}
// Rectangular Hungarian assignment: slots are rows, unique people are columns.
// Sorted candidates and strict comparisons give stable tie resolution.
function combined(participants){
 if(!participants.length)return {selections:[],score:0,contributions:[]};
 const slots=participants[0].selections.map(a=>a.slotId);
 const people=[...new Set(participants.flatMap(p=>p.selections.map(a=>a.personId.replace(/^(player|manager):/,''))))].sort();
 const candidates=slots.map(slot=>{
  const map=new Map();
  for(const p of participants.slice().sort((a,b)=>a.id.localeCompare(b.id)))for(const a of p.selections.filter(a=>a.slotId===slot)){
   const key=a.personId.replace(/^(player|manager):/,''),old=map.get(key);
   const signature=x=>JSON.stringify([x.personId,x.clubSeasonId,x.points,x.multiplier,x.rarity]);
   if(!old||a.points>old.points||a.points===old.points&&signature(a)<signature(old))map.set(key,{...a,contributors:[{id:p.id,initials:p.initials}]});
   else if(signature(a)===signature(old))old.contributors.push({id:p.id,initials:p.initials});
  }return map;
 });
 const n=slots.length,m=people.length,blocked=1e12,u=Array(n+1).fill(0),v=Array(m+1).fill(0),p=Array(m+1).fill(0),way=Array(m+1).fill(0);
 for(let i=1;i<=n;i++){
  p[0]=i;let j0=0;const min=Array(m+1).fill(Infinity),used=Array(m+1).fill(false);
  do{
   used[j0]=true;const i0=p[j0];let delta=Infinity,j1=0;
   for(let j=1;j<=m;j++)if(!used[j]){
    const a=candidates[i0-1].get(people[j-1]),cost=(a?-a.points:blocked)-u[i0]-v[j];
    if(cost<min[j]){min[j]=cost;way[j]=j0;}if(min[j]<delta){delta=min[j];j1=j;}
   }
   for(let j=0;j<=m;j++)if(used[j]){u[p[j]]+=delta;v[j]-=delta;}else min[j]-=delta;
   j0=j1;
  }while(p[j0]!==0);
  do{const j1=way[j0];p[j0]=p[j1];j0=j1;}while(j0);
 }
 const selections=Array(n);
 for(let j=1;j<=m;j++)if(p[j])selections[p[j]-1]=candidates[p[j]-1].get(people[j-1]);
 if(selections.some(a=>!a))throw Error('No valid combined squad');
 return {selections,score:selections.reduce((sum,a)=>sum+a.points,0),
  contributions:participants.slice().sort((a,b)=>a.id.localeCompare(b.id)).map(p=>({id:p.id,initials:p.initials,count:selections.filter(a=>a.contributors.some(c=>c.id===p.id)).length}))};
}
module.exports={compare,standings,snapshot,combined};
