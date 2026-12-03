/* Local-only review server. Scores are held in memory and never sent remotely. */
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {ScoreStore}=require('../backend/store.cjs');
const {createServer}=require('../backend/server.cjs');
const {verifyApprovedScore}=require('../backend/approved-score.cjs');
const root=path.resolve(__dirname,'../.pages-dist');
if(!fs.existsSync(path.join(root,'express.js')))throw Error('Run node tools/build-pages.cjs first');
const store=new ScoreStore(),packs=new Map();
const manifest=JSON.parse(fs.readFileSync(path.join(root,'data/vggfax-manifest.json'),'utf8'));
for(const entry of manifest.packs){
 const id=typeof entry==='string'?entry:entry.packNumber;
 const pack=JSON.parse(fs.readFileSync(path.join(root,'data/vggfax'+id+'.json'),'utf8'));
 if(!pack.formation)continue;
 packs.set(id,pack);store.addPack({id,formation:pack.formation,revision:'local-preview',opensAt:'2020-01-01T00:00:00Z',closesAt:'2100-01-01T00:00:00Z'});
 store.db.prepare('INSERT INTO release_schedule VALUES(?,?,?,?)').run(id,JSON.stringify(pack),'local-preview',new Date().toISOString());
}
// Explicit future fixture: no calendar calculation and no production schedules.
store.addPack({id:'999',formation:'4-4-2',revision:'local-next-match',opensAt:'2100-01-01T00:00:00Z',closesAt:'2100-01-02T00:00:00Z'});
store.db.prepare('INSERT INTO release_schedule VALUES(?,?,?,?)').run('999','{}','local-next-match',new Date().toISOString());
const submit=store.submit.bind(store);store.submit=input=>{verifyApprovedScore(store.normalize(input),input,packs.get(input.packId));return submit(input);};
const port=Number(process.env.PORT||8765);
const api=createServer(store,{allowedOrigins:['http://localhost:'+port,'http://127.0.0.1:'+port]});
http.createServer((req,res)=>{
 if(req.url.startsWith('/api/')){api.emit('request',req,res);return;}
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(root+path.sep)||!fs.statSync(file).isFile())throw Error('Not found');
  let body=fs.readFileSync(file);
  if(file.endsWith('index.html'))body=body.toString().replace('<script src="site-config.js"></script>',
   '<script>window.PAGE302_RELEASES_ENABLED=false;window.PAGE302_SCORES_API=location.origin;</script><script src="site-config.js"></script>')
   .replace('<body>','<body><p style="color:#ffff00;text-align:center">LOCAL VS PREVIEW · SCORES STAY ON THIS COMPUTER · TEST SCHEDULE</p>');
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ttf':'font/ttf','.webmanifest':'application/manifest+json'})[path.extname(file)]||'application/octet-stream');
  res.setHeader('Cache-Control','no-store');res.end(body);
 }catch{res.writeHead(404);res.end('Not found');}
}).listen(port,'127.0.0.1',()=>console.log('Quick VI review: http://127.0.0.1:'+port));
