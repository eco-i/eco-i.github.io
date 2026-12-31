'use strict';
const assert=require('node:assert/strict');
const {chromium}=require(process.argv[2]||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
  const url='http://localhost:8765/';
  const context=await browser.newContext({viewport:{width:393,height:852},userAgent:'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',isMobile:true,hasTouch:true});
  const page=await context.newPage(),errors=[];let rpcCalls=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const u=route.request().url();
    if(u.startsWith(url))return route.continue();
    if(u.includes('/rest/v1/rpc/')){rpcCalls++;return route.fulfill({status:200,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'*'},contentType:'application/json',body:'[]'});}
    return route.abort();
  });
  const cdp=await context.newCDPSession(page);await cdp.send('WebAuthn.enable');
  const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.locator('#workmoaDeviceRegister:not([disabled])').waitFor();
  assert.equal(await page.locator('#loginView').isVisible(),false);
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.isLocked()),true);
  assert.equal(rpcCalls,0);
  await page.evaluate(()=>{window.queuedTest=rpc('qa_device_lock_probe',{}).then(()=>true);});
  await page.waitForTimeout(100);assert.equal(rpcCalls,0);
  await page.locator('#workmoaDeviceRegister').click();
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked(),{},{timeout:10000}).catch(async e=>{console.error('device lock feedback:',await page.locator('#workmoaDeviceMessage').textContent(),'page errors:',errors);throw e;});
  await page.waitForFunction(()=>window.queuedTest);
  assert.equal(await page.locator('#loginView').isVisible(),true);
  assert.ok(await page.evaluate(()=>localStorage.getItem('workmoa_platform_credential_v1')));
  assert.ok(rpcCalls>0);
  console.log('PASS mobile first paint, no API before verification, actual WebAuthn virtual enrollment, queued request after unlock');
  await page.evaluate(()=>openViewSettings());
  await page.locator('#deviceReauthSetting').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-device-reauth="60"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('[data-device-reauth]').count(),6);
  await page.locator('[data-device-reauth="10"]').click();
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.getGraceSeconds()),10);
  assert.equal(await page.evaluate(()=>localStorage.getItem('workmoa_device_reauth_seconds_v1')),'10');
  assert.equal(await page.locator('[data-device-reauth="10"]').getAttribute('aria-pressed'),'true');
  await page.locator('#viewSettingsBackdrop [data-close="viewSettings"]').click();
  // Disallow virtual authenticator presence: short returns must not need proof.
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation',{authenticatorId,enabled:false});
  await page.evaluate(()=>{window.dispatchEvent(new Event('blur'));Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await page.locator('#loginView').isVisible(),false);
  assert.equal(await page.locator('#workmoaDeviceLock').isVisible(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('workmoa-device-grace')),true);
  const graceCalls=rpcCalls;
  await page.evaluate(()=>{window.graceRpc=rpc('qa_device_grace_probe',{}).then(()=>true)});
  await page.waitForTimeout(150);assert.equal(rpcCalls,graceCalls);
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));});
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked());
  await page.waitForFunction(()=>window.graceRpc);
  assert.equal(await page.locator('#loginView').isVisible(),true);
  // Enable presence before starting a new assertion; Chromium does not reliably
  // resolve a request already pending with automatic presence disabled.
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation',{authenticatorId,enabled:true});
  // Wall time alone must expire the grace period even when background clocks stall.
  const expired=await page.evaluate(()=>{window.dispatchEvent(new Event('blur'));const realNow=Date.now,start=Date.now();Date.now=()=>start+10001;window.dispatchEvent(new Event('focus'));Date.now=realNow;return {locked:WorkmoaDeviceLock.isLocked(),hard:document.documentElement.classList.contains('workmoa-device-locked')};});
  assert.deepEqual(expired,{locked:true,hard:true});
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked(),{},{timeout:10000});
  // Saved preference survives reload, but a new context still demands a signed assertion.
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation',{authenticatorId,enabled:false});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#workmoaDeviceLock').waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.getGraceSeconds()),10);
  assert.equal(await page.locator('#loginView').isVisible(),false);
  // Abort the deliberately held prompt through a real lifecycle path, then
  // re-enable presence for a fresh automatic proof.
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));});
  await page.waitForFunction(()=>!document.getElementById('workmoaDeviceUnlock').disabled);
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation',{authenticatorId,enabled:true});
  await page.evaluate(()=>{delete document.hidden;window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked(),{},{timeout:10000});
  console.log('PASS real settings, persistent 10-second preference, immediate concealment and deferred requests, short return without WebAuthn, expired grace and restart require WebAuthn');
  await page.evaluate(()=>openViewSettings());
  const none=page.locator('[data-device-reauth="-1"]');
  assert.equal(await none.textContent(),'없음');assert.equal(await page.locator('[data-device-reauth="0"]').count(),0);
  await none.click();assert.equal(await none.getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>localStorage.getItem('workmoa_device_reauth_seconds_v1')),'-1');
  await page.locator('#viewSettingsBackdrop [data-close="viewSettings"]').click();
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation',{authenticatorId,enabled:false});
  await page.evaluate(()=>{window.dispatchEvent(new Event('blur'));Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await page.locator('#loginView').isVisible(),false);
  assert.equal(await page.locator('#workmoaDeviceLock').isVisible(),false);
  const noneCalls=rpcCalls;
  await page.evaluate(()=>{window.noneRpc=rpc('qa_none_probe',{}).then(()=>true);const realNow=Date.now,start=Date.now();Date.now=()=>start+86400000;document.dispatchEvent(new Event('freeze'));Date.now=realNow;});
  await page.waitForTimeout(150);assert.equal(rpcCalls,noneCalls);
  await page.evaluate(()=>{const realNow=Date.now,start=Date.now();Date.now=()=>start+86400000;delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));Date.now=realNow;});
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked());
  await page.waitForFunction(()=>window.noneRpc);assert.equal(await page.locator('#loginView').isVisible(),true);
  // None is a saved preference, not a persistent authentication session.
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#workmoaDeviceLock').waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.getGraceSeconds()),-1);
  assert.equal(await page.locator('#loginView').isVisible(),false);
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));});
  await page.waitForFunction(()=>!document.getElementById('workmoaDeviceUnlock').disabled);
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation',{authenticatorId,enabled:true});
  await page.evaluate(()=>{delete document.hidden;window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked(),{},{timeout:10000});
  console.log('PASS none setting, long hidden/frozen return without proof, privacy cover, blocked requests, restart requires proof');
  // Legacy immediate remains secure until explicitly changed; preserve its regression tests.
  await page.evaluate(()=>localStorage.setItem('workmoa_device_reauth_seconds_v1','0'));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked(),{},{timeout:10000});
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.getGraceSeconds()),0);

  // Switching inputs must not lock. Native modal and input contents are not reset on ordinary foreground.
  await page.locator('#loginName').fill('QA-only');await page.locator('#loginPin').focus();
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.isLocked()),false);
  // Exercise the same actual app hooks used by the fingerprint photo upload button.
  // The OS activity chooser itself is not available in headless Chromium;
  // emulate its visible blur, then its focus return, without altering other actions.
  assert.equal(await page.evaluate(()=>selectFingerprintPhoto.toString().includes('beginFingerprintPhotoPicker')&&clearFingerprintPickerContext.toString().includes('endFingerprintPhotoPicker')),true);
  await page.evaluate(()=>{WorkmoaDeviceLock.beginFingerprintPhotoPicker();window.dispatchEvent(new Event('blur'));});
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.isLocked()),false);
  assert.equal(await page.locator('#workmoaDeviceLock').isVisible(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('workmoa-photo-picker-obscured')),true);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body,'::after').position),'fixed');
  await page.evaluate(()=>{WorkmoaDeviceLock.endFingerprintPhotoPicker();window.dispatchEvent(new Event('focus'));});
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.isLocked()),false);
  assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('workmoa-photo-picker-obscured')),false);
  console.log('PASS visible fingerprint photo chooser blur does not request device authentication; privacy cover removed on focus');
  // A true background/visibility transition during the picker invalidates the exception.
  await page.evaluate(()=>{WorkmoaDeviceLock.beginFingerprintPhotoPicker();window.dispatchEvent(new Event('blur'));Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.isLocked()),true);
  assert.equal(await page.locator('#loginView').isVisible(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('workmoa-photo-picker-obscured')),false);
  await page.evaluate(()=>{WorkmoaDeviceLock.endFingerprintPhotoPicker();delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked(),{},{timeout:10000});
  console.log('PASS actual background while picker is active still requires a signed WebAuthn assertion');
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  assert.equal(await page.locator('#loginView').isVisible(),false);
  assert.equal(await page.locator('#workmoaDeviceLock').isVisible(),true);
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.isLocked()),true);
  const before=rpcCalls;
  await page.evaluate(()=>{window.resumeTest=rpc('qa_device_lock_probe',{}).then(()=>true);});
  await page.waitForTimeout(250);assert.equal(rpcCalls,before);assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.isLocked()),true);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked(),{},{timeout:10000}).catch(async e=>{console.error('device lock feedback:',await page.locator('#workmoaDeviceMessage').textContent(),'page errors:',errors);throw e;});
  await page.waitForFunction(()=>window.resumeTest);
  assert.equal(await page.locator('#loginName').inputValue(),'QA-only');
  console.log('PASS background immediately hides private UI, waits RPC, automatic reauthentication, resumes prior input');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked(),{},{timeout:10000}).catch(async e=>{console.error('device lock feedback:',await page.locator('#workmoaDeviceMessage').textContent(),'page errors:',errors);throw e;});
  assert.equal(await page.locator('#loginView').isVisible(),true);
  console.log('PASS registered launch automatically verifies an actual signed WebAuthn assertion');
  // Test fail-closed when credential prompt is not completed; abort hard lifecycle event.
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation',{authenticatorId,enabled:false});
  await page.evaluate(()=>{window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'));});
  await page.waitForTimeout(150);
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));});
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>WorkmoaDeviceLock.isLocked()),true);
  assert.equal(await page.locator('#loginView').isVisible(),false);
  await page.waitForFunction(()=>!document.getElementById('workmoaDeviceUnlock').disabled);
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation',{authenticatorId,enabled:true});
  await page.evaluate(()=>{delete document.hidden;window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  await page.waitForFunction(()=>!WorkmoaDeviceLock.isLocked(),{},{timeout:10000}).catch(async e=>{console.error('device lock feedback:',await page.locator('#workmoaDeviceMessage').textContent());throw e;});
  console.log('PASS pending authentication / lifecycle abort remains locked; fresh authentication resumes');
  await context.close();
  const desktop=await browser.newContext();
  const pc=await desktop.newPage();await pc.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
  await pc.goto(url,{waitUntil:'domcontentloaded'});
  await pc.locator('#loginView').waitFor({state:'visible'});
  assert.equal(await pc.evaluate(()=>WorkmoaDeviceLock.isLocked()),false);
  await pc.evaluate(()=>openViewSettings());assert.equal(await pc.locator('#deviceReauthSetting').isVisible(),false);await pc.locator('#viewSettingsBackdrop [data-close="viewSettings"]').click();
  await pc.evaluate(()=>window.dispatchEvent(new Event('blur')));
  assert.equal(await pc.locator('#loginView').isVisible(),true);
  console.log('PASS PC unchanged, no additional lock');
  assert.deepEqual(errors,[]);
  await desktop.close();
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
