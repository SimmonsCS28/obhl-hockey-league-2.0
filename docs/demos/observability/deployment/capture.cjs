// Run from the repository root after demo.py app-up, on an idle disposable demo.
// This executes the rehearsal, including disposal of its temporary monitoring volume.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const cwd = path.resolve('deploy/observability');
const output = path.resolve(process.argv[2] || '');
assert(process.argv[2] && !fs.existsSync(output), 'Choose a new output directory');
fs.mkdirSync(output, {recursive: true});
const run = (cmd, ...args) => execFileSync(cmd, args, {cwd, encoding:'utf8', stdio:['ignore','pipe','inherit']}).trim();
const stages = [
  ['attach','Attach monitoring to the running app','A separate Compose project joins the private scrape bridge. Only the dashboard is published, on loopback.'],
  ['recreate','Replace all three monitoring containers','The monitoring project keeps its metrics volume. The test asks Prometheus for the exact sample recorded before replacement.'],
  ['rollback','Detach monitoring and check the league','Only the disposable monitoring project and its temporary data are removed. A hosted rollback would preserve data according to the approved policy.'],
];
async function capture() {
  const browser = await chromium.launch({channel:'chrome'});
  const viewport = {width:1440,height:930};
  const page = await browser.newPage({viewport});
  const transcript = [];
  try {
    for (const [step,title,description] of stages) {
      const cmd = 'python3 rehearsal.py ' + step;
      const log = run('python3','rehearsal.py',step);
      assert(log.split('\n').every(line => /^\[\s*\d+\.\ds\] /.test(line)), 'Unexpected output. Review before sharing.');
      const probe = log.match(/All (\d+) gateway-to-league probes returned HTTP 200/);
      assert(probe);
      const app = run('docker','compose','-p','obhl-observe-demo','-f','compose.yaml','ps','--services','--status','running').split('\n').sort();
      assert.deepEqual(app,['db','gateway','league']);
      const result = run('curl','--noproxy','*','--fail','--silent','--output','/dev/null','--write-out','%{http_code}','http://127.0.0.1:18200/api/v1/seasons');
      assert.equal(result,'200');
      transcript.push('$ '+cmd,log,'Running app services: '+app.join(', '),'GET /api/v1/seasons -> '+result,'');
      await page.setContent(`<!doctype html><html lang="en"><style>
        *{box-sizing:border-box}body{margin:0;padding:55px 72px;background:#f3f6f7;color:#142f42;font:24px/1.45 system-ui}
        header{letter-spacing:.13em;font-size:18px;font-weight:750;padding-left:14px;border-left:6px solid #bc3b32}
        h1{font-size:48px;margin:28px 0 6px;letter-spacing:-.03em}p{margin:0 0 24px;color:#405768}
        pre{margin:0;background:#142f42;color:white;padding:28px 30px;border-radius:12px;white-space:pre-wrap;font:20px/1.65 monospace;min-height:350px}
        strong{color:#97ead1}footer{display:flex;gap:18px;margin-top:26px}section{background:white;border:1px solid #bacbd2;border-top:5px solid #07826e;border-radius:8px;padding:18px 23px;flex:1}
        small{display:block;color:#405768;font-size:18px}b{font-size:28px}</style>
        <header>OBHL &nbsp; / &nbsp; LOCAL DOCKER REHEARSAL &nbsp; / &nbsp; ${step.toUpperCase()}</header>
        <h1>${title}</h1><p>${description}</p><pre><strong></strong><span></span></pre>
        <footer><section><small>App containers still running</small><b>${app.join(', ')}</b></section>
        <section><small>Sampled reads during this step</small><b>${probe[1]} of ${probe[1]} succeeded</b></section>
        <section><small>Seasons API after this step</small><b>HTTP ${result}</b></section></footer></html>`);
      await page.locator('strong').evaluate((e,v)=>e.textContent=v,'$ '+cmd+'\n\n');
      await page.locator('span').evaluate((e,v)=>e.textContent=v,log);
      await page.screenshot({path:path.join(output,step+'.png'),fullPage:true});
      if(step==='attach'){
        const origin='http://127.0.0.1:18230';
        const password=fs.readFileSync(path.join(cwd,'.rehearsal/dashboard'),'utf8').trim();
        const auth=await browser.newContext({viewport,serviceWorkers:'block'});
        await auth.route('**/*', route => new URL(route.request().url()).origin === origin
          ? route.continue({headers:{...route.request().headers(),authorization:'Basic '+Buffer.from('reviewer:'+password).toString('base64')}}) : route.abort());
        const dash=await auth.newPage();
        await dash.goto(origin+'/d/interactions?from=now-5m&to=now&kiosk');
        await dash.waitForTimeout(3500);
        assert(!dash.url().includes('/login'));
        await dash.screenshot({path:path.join(output,'dashboard.png')});
        await auth.close();
      }
    }
    fs.writeFileSync(path.join(output,'results.txt'),transcript.join('\n'));
  } finally { await browser.close(); }
}
capture().catch(() => {console.error('Capture failed. Check local state and follow the documented rehearsal rollback before retrying.');process.exitCode=1;});
