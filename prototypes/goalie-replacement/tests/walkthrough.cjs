// First run the installed distribution locally in a fresh fixture data directory.
// Supply PLAYWRIGHT_MODULE if Playwright is installed outside this project.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs/promises'), path=require('node:path'), assert=require('node:assert/strict');
const base=process.env.OBHL_GOALIE_URL || 'http://127.0.0.1:8768';
if (new URL(base).hostname!=='127.0.0.1') throw Error('Use a loopback rehearsal server');
const evidence=path.resolve(__dirname,'../evidence'), outputs=process.env.OBHL_VIDEO_DIR || evidence;
(async()=>{
  await fs.mkdir(outputs,{recursive:true});
  const b=await chromium.launch({channel:'chrome'});
  const ctx=await b.newContext({viewport:{width:1280,height:900},recordVideo:{dir:outputs,size:{width:1280,height:900}}});
  let p=await ctx.newPage();const issues=[];
  p.on('response',r=>{if(r.status()>=400 && !r.url().endsWith('/api/state') && !r.url().endsWith('/favicon.ico'))issues.push(r.status()+' '+r.url())});
  p.on('pageerror',e=>issues.push(e.message));
  await p.route(/^https?:/, route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  const pause=ms=>p.waitForTimeout(ms);
  const persona=async id=>{await p.locator('#persona').selectOption(id);await p.waitForFunction(()=>!document.querySelector('#persona').disabled);await pause(500)};
  const click=async label=>{await p.getByRole('button',{name:label,exact:true}).click();await pause(600)};
  const snap=async name=>p.screenshot({path:path.join(evidence,name+'.png'),fullPage:name==='goalie-phone'});
  try {
    await p.goto(base);
    await persona('sick');
    await p.evaluate(()=>document.fonts.ready);
    assert(await p.evaluate(()=>document.fonts.check('900 32px "Saira Condensed"') && document.fonts.check('400 15px "Saira"')));
    assert(await p.locator('.cc-header-logo').evaluate(img=>img.complete&&img.naturalWidth>0));
    await p.getByRole('button',{name:'I can’t play this game'}).waitFor();await pause(2000);
    await click('I can’t play this game');await persona('coord');
    await p.getByText(/Offer to Taylor Reed/).waitFor();
    const rules=await p.evaluate(()=>Object.fromEntries(['.cc-header','.cc-header-logo','.cc-wordmark-top','.cc-banner-title','.cc-role-tab'].map(selector=>{
      const element=document.querySelector(selector),style=getComputedStyle(element);return [selector,{height:Math.round(element.getBoundingClientRect().height),font:style.fontFamily,size:style.fontSize,weight:style.fontWeight,color:style.color}];
    })));
    assert.deepEqual(Object.values(rules).map(r=>r.height),[75,42,20,48,36]);
    await fs.writeFile(path.join(evidence,'shell-styles.json'),JSON.stringify(rules,null,2)+'\n');
    await snap('goalie-ranked');await pause(2600);
    await persona('taylor');await p.getByRole('button',{name:'Pass on this game'}).waitFor();await snap('goalie-invitation');await pause(2300);
    await click('Pass on this game');await persona('blake');
    await p.getByRole('button',{name:'I can play'}).waitFor();await pause(1900);await click('I can play');
    await persona('coord');await p.getByText('Replacement confirmed',{exact:true}).waitFor();
    await snap('goalie-confirmed');await pause(2600);
    await p.setViewportSize({width:390,height:844});await p.reload();await p.getByText('Blake Chen will play for the Herons.').waitFor();
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await snap('goalie-phone');
    assert.deepEqual(issues,[]);
    const vid=p.video();await ctx.close();console.log('Recorded',await vid.path());
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
