const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true,channel:'msedge'});
try{
 const page=await browser.newPage({viewport:{width:1100,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8765');await page.waitForFunction(()=>progressReady);
 assert.equal(await page.locator('#buildLabel').textContent(),'v4.1.40_002');
 await page.click('#playExpress');await page.evaluate(()=>page302Express.settled());
 await page.screenshot({path:'outputs/express/preview-desktop.png',fullPage:true});
 for(const [width,height] of [[320,740],[390,844],[844,390]]){
  await page.setViewportSize({width,height});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await page.locator('.positionPick:visible').count(),6);
 }
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'outputs/express/preview-mobile.png',fullPage:true});
 const baseline=await browser.newPage({viewport:{width:1100,height:1000}});
 await baseline.addInitScript(()=>window.PAGE302_EXPRESS_ENABLED=false);
 await baseline.goto('http://127.0.0.1:8765');await baseline.waitForFunction(()=>progressReady);
 assert.equal(await baseline.locator('.positionPick').count(),12);
 await baseline.screenshot({path:'outputs/express/baseline-desktop.png',fullPage:true});
 await baseline.setViewportSize({width:390,height:844});await baseline.screenshot({path:'outputs/express/baseline-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('Built preview, rollback flag, 320px/390px/landscape layouts and screenshots verified.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
