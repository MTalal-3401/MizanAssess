// Real disposable browser smoke. No hosted backend or external network.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
const errors=[];
try {
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const page=await browser.newPage({viewport});
    page.on('pageerror',error=>errors.push(error.message));
    // The unconfigured preview requires no SDK/network call. Stub CDN scripts.
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      return url.hostname==='127.0.0.1'?route.continue():route.fulfill({status:200,contentType:'application/javascript',body:''});
    });
    await page.goto('http://127.0.0.1:8080/',{waitUntil:'load'});
    await page.locator('#loginId').waitFor();
    assert.match(await page.title(),/MizanAssess/);
    assert.equal(await page.evaluate(()=>window.MAM_SUPABASE_CONFIGURED),false);
    assert.equal(await page.evaluate(()=>window.supabaseClient),null);
    await page.locator('#loginId').fill('candidate-test');
    await page.locator('#loginPassword').fill('synthetic-password');
    await page.locator('#loginForm button[type=submit]').click();
    // Confirm no session is created by the fail-closed login flow.
    assert.equal(await page.locator('#loginId').count(),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Unexpected horizontal page overflow');
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Desktop and mobile fail-closed browser smoke passed.');
} finally {await browser.close();}
