import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync,copyFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import instrumentLib from 'istanbul-lib-instrument';
const {createInstrumenter}=instrumentLib;
import coverageLib from 'istanbul-lib-coverage';
const {createCoverageMap}=coverageLib;

const origin='http://127.0.0.1:55604';
const map=createCoverageMap({});
const served=new Map();
for(const name of ['engine','game']){
  const file=name+'.ts';
  const ins=createInstrumenter({esModules:false,parserPlugins:['typescript'],
    coverageGlobalScope:'globalThis',coverageGlobalScopeFunc:false});
  const source=readFileSync(new URL('../../'+file,import.meta.url),'utf8');
  const instrumented=ins.instrumentSync(source,file);
  map.addFileCoverage(ins.lastFileCoverage());
  served.set('/'+name+'.js',stripTypeScriptTypes(instrumented,{mode:'strip'}));
}

const temp=mkdtempSync(join(tmpdir(),'prism-coverage-'));
try {
  mkdirSync(join(temp,'tests'));
  copyFileSync(fileURLToPath(new URL('../../tests/engine.test.cjs',import.meta.url)),join(temp,'tests','engine.test.cjs'));
  writeFileSync(join(temp,'engine.js'),served.get('/engine.js'));
  writeFileSync(join(temp,'capture.cjs'),"process.on('exit',()=>require('node:fs').writeFileSync('node-coverage-'+process.pid+'.json',JSON.stringify(globalThis.__coverage__??{})));");
  const run=spawnSync(process.execPath,['--require','./capture.cjs','--test','tests/engine.test.cjs'],{cwd:temp,stdio:'inherit'});
  if(run.error)throw run.error;
  assert.equal(run.status,0,'Existing rules tests');
  let loaded=false;
  for(const name of readdirSync(temp).filter(x=>x.startsWith('node-coverage-')&&x.endsWith('.json'))){
    const snapshot=JSON.parse(readFileSync(join(temp,name),'utf8'));
    loaded ||= Boolean(snapshot['engine.ts']);
    map.merge(snapshot);
  }
  assert.ok(loaded,'No engine counters from Node tests');
} finally {rmSync(temp,{recursive:true,force:true});}
if(process.argv.includes('--rules-only')){
  const {lines,branches}=map.getCoverageSummary();
  console.log('Rules only:',lines.covered+'/'+lines.total, branches.covered+'/'+branches.total);
  process.exit(0);
}

(async () => {
  const {chromium}=await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1100 },
    });
    const errors = [];
    await page.route(url=>url.origin===origin && served.has(url.pathname),route=>
      route.fulfill({contentType:'application/javascript',body:served.get(new URL(route.request().url()).pathname)}));
    async function collect() {
      for (const frame of page.frames()) {
        const snapshot=await frame.evaluate(()=>globalThis.__coverage__??{});
        for(const file of Object.keys(snapshot)) assert.ok(map.files().includes(file),file);
        map.merge(snapshot);
      }
    }
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:55604/tests/browser.html?autorun=1");
    await page.waitForFunction(
      () => /^(PASS|FAIL)/.test(document.title),
      null,
      {
        timeout: 60000,
      },
    );
    const title = await page.title();
    console.log(title);
    console.log(await page.locator("#results").innerText());
    if (!title.startsWith("PASS") || errors.length)
      throw Error(errors.join("\n") || title);
    await collect();
    const base = origin;
    async function fixture(name) {
      await page.goto(base + "/tests/save-fixture.html");
      await page.locator(`[data-case="${name}"]`).click();
      await collect();
      await page.goto(base + "/index.html?test=1");
      await collect();
    }
    for (const seat of [1, 2, 3]) {
      await fixture("ai" + seat);
      await page.reload();
      await page.waitForFunction(
        () =>
          document.querySelector("#phase-label").textContent === "YOUR TURN",
      );
      const turns = await page.locator("#round").innerText();
      if (!turns.includes(`${4 - seat} TURNS COMPLETED`))
        throw Error("Reload duplicated/lost AI turn at seat " + seat);
      await collect();
    }
    await fixture("legacy");
    await page.reload();
    await page.waitForFunction(
      () => document.querySelector("#phase-label").textContent === "YOUR TURN",
    );
    if (
      (await page.locator(".player").count()) !== 2 ||
      !(await page
        .locator("#save-notice")
        .innerText()
        .then((x) => x.includes("2-player")))
    )
      throw Error("Legacy fresh-page resume failed");
    await collect();
    for (const [name, dialog] of [
      ["return", "#return-dialog"],
      ["noble", "#noble-dialog"],
    ]) {
      await fixture(name);
      await page.reload();
      if (!(await page.locator(dialog).isVisible()))
        throw Error("Pending " + name + " reload failed");
      await collect();
    }
    await fixture("done");
    await page.reload();
    if (
      !(await page
        .locator("#result-title")
        .innerText()
        .then((x) => x.includes("shared")))
    )
      throw Error("Shared result reload failed");
    await collect();
    await fixture("malformed");
    if (!(await page.locator("#welcome").isVisible()))
      throw Error("Malformed save did not recover");
    await page.locator("#start").click();
    if ((await page.locator(".player").count()) !== 4)
      throw Error("New match not four players");
    if (errors.length) throw Error(errors.join("\n"));
    await collect();
    // The production URL uses a separate save key. Broken JSON should recover
    // before engine validation, without touching an unrelated application's save.
    await page.evaluate(() => {
      localStorage.setItem("prism-atelier-v1", "{invalid json");
      localStorage.setItem("prism-coverage-unrelated", "keep");
    });
    await page.goto(base + "/index.html");
    assert.equal(await page.locator("#welcome").isVisible(), true);
    assert.match(await page.locator("#save-notice").innerText(), /could not be restored/);
    assert.equal(await page.evaluate(() => window.PrismTest), undefined);
    await page.locator("#start").click();
    await page.locator("#restart").click();
    await page.locator("#confirm-restart").click();
    assert.equal(await page.evaluate(() => localStorage.getItem("prism-coverage-unrelated")), "keep");
    assert.equal(await page.evaluate(() => localStorage.getItem("prism-atelier-v1")), null);
    assert.deepEqual(errors, []);
    await collect();
    for(const file of map.files()) {
      const {lines,branches}=map.fileCoverageFor(file).toSummary();
      assert.ok(lines.covered>0,'No browser counters from '+file);
      console.log(file,'measured',lines.covered+'/'+lines.total,branches.covered+'/'+branches.total);
    }
    const {lines,branches}=map.getCoverageSummary();
    console.log('TOTAL measured',lines.covered+'/'+lines.total,branches.covered+'/'+branches.total);
    console.log(
      "PASS · 8 top-level save fixtures plus real page reloads, all AI seats and legacy migration",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
