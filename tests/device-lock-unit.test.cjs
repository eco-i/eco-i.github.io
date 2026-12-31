'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),{webcrypto,generateKeyPairSync,sign}=require('node:crypto');
const script=fs.readFileSync(__dirname+'/../device-lock.js','utf8');
const b64=b=>Buffer.from(b).toString('base64url');
const keyPair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const id=Buffer.from('qa-synthetic-credential');
const rp='workmoa-qa.invalid',origin='https://'+rp;
const publicKey=keyPair.publicKey.export({type:'spki',format:'der'});
const enc=new TextEncoder(),ab=b=>Uint8Array.from(b).buffer;
async function data(type,ch,flags=5){
 const a=new Uint8Array(37);a.set(new Uint8Array(await webcrypto.subtle.digest('SHA-256',enc.encode(rp))));a[32]=flags;
 const client=enc.encode(JSON.stringify({type,challenge:b64(ch),origin,crossOrigin:false}));
 return {auth:a,client};
}
function makeHarness(isMobile=true,stored=new Map()){
 const events=new Map(),docEvents=new Map(),classes=new Set(isMobile?['workmoa-device-locked']:[]);
 function target(map){
  return {addEventListener(n,f){if(!map.has(n))map.set(n,[]);map.get(n).push(f)},dispatchEvent(ev){Object.defineProperty(ev,'target',{value:this,configurable:true});for(const f of map.get(ev.type)||[])f(ev);return true;}};
 }
 const button=()=>({hidden:false,disabled:false,textContent:'',...target(new Map())});
 const gate={open:false,showModal(){this.open=true},close(){this.open=false;this.dispatchEvent(new Event('close'))},setAttribute(){this.open=true},removeAttribute(){this.open=false},...target(new Map())};
 const feedback={textContent:''},unlock=button(),register=button();
 let mode='valid',gets=0,creates=0,wall=100000,mono=0;
 class ClockDate extends Date {static now(){return wall;}}
 const doc={documentElement:{dataset:{workmoaMobileLock:isMobile?'1':'0'},classList:{add:n=>classes.add(n),remove:n=>classes.delete(n)}},hidden:false,focused:true,hasFocus(){return this.focused},getElementById:n=>({workmoaDeviceLock:gate,workmoaDeviceMessage:feedback,workmoaDeviceUnlock:unlock,workmoaDeviceRegister:register})[n],...target(docEvents)};
 const storage={getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)};
 const cred={
  async create({publicKey:o}){creates++;assert.equal(o.authenticatorSelection.userVerification,'required');const {auth,client}=await data('webauthn.create',o.challenge,mode==='badUV'?1:5);return {rawId:ab(id),response:{clientDataJSON:ab(client),getPublicKey:()=>ab(publicKey),getPublicKeyAlgorithm:()=>-7,getAuthenticatorData:()=>ab(auth)}}},
  async get({signal,publicKey:o}){gets++;assert.equal(o.userVerification,'required');assert.equal(b64(o.allowCredentials[0].id),b64(id));
   if(mode==='hold')return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(Error('cancelled'),{name:'AbortError'}))));
   if(mode==='reject')throw Object.assign(Error('cancelled'),{name:'NotAllowedError'});
   const {auth,client}=await data('webauthn.get',o.challenge,mode==='badUV'?1:5);
   const digest=new Uint8Array(await webcrypto.subtle.digest('SHA-256',client));
   const sig=sign('sha256',Buffer.concat([auth,digest]),keyPair.privateKey);
   if(mode==='badSignature')sig[sig.length-1]^=1;
   return {rawId:ab(id),response:{clientDataJSON:ab(client),authenticatorData:ab(auth),signature:ab(sig)}};
  }
 };
 const win={PublicKeyCredential:function(){},isSecureContext:true,...target(events)};
 const sandbox={window:win,document:doc,navigator:{credentials:cred},location:{origin,hostname:rp},localStorage:storage,Date:ClockDate,performance:{now:()=>mono},crypto:webcrypto,TextEncoder,TextDecoder,AbortController,Event,Uint8Array,btoa,atob,Promise,Object,Error,JSON};
 vm.runInNewContext(script,sandbox);
 return {api:win.WorkmoaDeviceLock,win,doc,gate,feedback,unlock,register,classes,stored,advance:(ms,wallMs=ms)=>{mono+=ms;wall+=wallMs;},get calls(){return {gets,creates}},setMode:m=>{mode=m}};
}
const tick=()=>new Promise(r=>setTimeout(r,20));
async function wait(check,msg){for(let i=0;i<100;i++){if(check())return;await tick()}throw Error(msg);}
(async()=>{
 let h=makeHarness();
 let ready=false;h.api.init().then(()=>ready=true);
 assert.equal(h.api.isLocked(),true);assert.equal(h.classes.has('workmoa-device-locked'),true);assert.equal(h.gate.open,true);assert.equal(ready,false);
 h.register.dispatchEvent(new Event('click'));await wait(()=>ready,'initial registration failed '+h.feedback.textContent);
 assert.equal(h.api.isLocked(),false);assert.equal(h.calls.creates,1);assert.equal(h.classes.has('workmoa-device-locked'),false);
 assert.equal(h.api.getGraceSeconds(),60);
 // Default grace, duplicate blur and hidden events cannot reset the clock.
 h.doc.focused=false;h.win.dispatchEvent(new Event('blur'));h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));
 assert.equal(h.api.isLocked(),true);assert.ok(h.classes.has('workmoa-device-grace'));assert.equal(h.gate.open,false);
 let graceReleased=false;h.api.wait().then(()=>graceReleased=true);await tick();assert.equal(graceReleased,false);
 assert.equal(h.api.setGraceSeconds(300),false);
 h.advance(59000);h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.api.isLocked(),true);
 h.doc.focused=true;h.win.dispatchEvent(new Event('focus'));await wait(()=>graceReleased,'grace did not release');assert.equal(h.calls.gets,0);assert.equal(h.api.isLocked(),false);
 assert.equal(h.classes.has('workmoa-device-grace'),false);
 // Exactly at the boundary requires proof, even after a duplicate event.
 h.doc.hidden=true;h.win.dispatchEvent(new Event('blur'));h.doc.dispatchEvent(new Event('visibilitychange'));
 h.advance(30000);h.doc.dispatchEvent(new Event('visibilitychange'));h.advance(30000);h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));
 await wait(()=>!h.api.isLocked(),'expired grace did not authenticate');assert.equal(h.calls.gets,1);
 assert.equal(h.api.setGraceSeconds(999),false);
 for(const seconds of [10,30,60,180,300]){
   assert.equal(h.api.setGraceSeconds(seconds),true);
   assert.equal(h.stored.get('workmoa_device_reauth_seconds_v1'),String(seconds));
   const before=h.calls.gets;
   h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));h.advance(seconds*1000-1);
   h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.api.isLocked(),false);assert.equal(h.calls.gets,before);
   h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));h.advance(seconds*1000);
   h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));await wait(()=>!h.api.isLocked(),'deadline auth failed');assert.equal(h.calls.gets,before+1);
 }
 // Freezing a suspended page does not restart the deadline; rollback fails closed.
 h.api.setGraceSeconds(60);let before=h.calls.gets;
 h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));h.advance(10000);h.doc.dispatchEvent(new Event('freeze'));h.advance(10000);h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.api.isLocked(),false);assert.equal(h.calls.gets,before);
 h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));h.advance(1000,-1000);h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));await wait(()=>!h.api.isLocked(),'clock rollback auth failed');assert.equal(h.calls.gets,before+1);
 // Navigation/pagehide/BFCache is always a hard lock.
 before=h.calls.gets;h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));h.win.dispatchEvent(new Event('pagehide'));assert.ok(h.classes.has('workmoa-device-locked'));assert.equal(h.classes.has('workmoa-device-grace'),false);
 h.doc.hidden=false;h.win.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));await wait(()=>!h.api.isLocked(),'hard navigation auth failed');assert.equal(h.calls.gets,before+1);
 h.api.setGraceSeconds(180);const fresh=makeHarness(true,h.stored);assert.equal(fresh.api.getGraceSeconds(),180);assert.equal(fresh.api.isLocked(),true);void fresh.api.init();await wait(()=>!fresh.api.isLocked(),'fresh instance needs proof');assert.equal(fresh.calls.gets,1);
 console.log('PASS default 60 seconds, all duration choices and limits, blocked RPC, duplicate events, focus, freeze, clock rollback and reload');
 // 'None' must be explicitly selected, persisted on this device, and cover private
 // content until genuine foreground focus even after a long background or freeze.
 assert.equal(h.api.setGraceSeconds(0),false);
 assert.equal(h.api.setGraceSeconds(-1),true);
 assert.equal(h.stored.get('workmoa_device_reauth_seconds_v1'),'-1');
 before=h.calls.gets;h.doc.focused=false;h.win.dispatchEvent(new Event('blur'));
 h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));
 assert.equal(h.api.isLocked(),true);assert.ok(h.classes.has('workmoa-device-grace'));
 assert.equal(h.gate.open,false);
 let noneReleased=false;h.api.wait().then(()=>noneReleased=true);await tick();assert.equal(noneReleased,false);
 h.advance(7*24*60*60*1000);h.doc.dispatchEvent(new Event('freeze'));
 assert.ok(h.classes.has('workmoa-device-grace'));assert.equal(h.api.setGraceSeconds(10),false);
 h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(h.api.isLocked(),true);
 h.doc.focused=true;h.win.dispatchEvent(new Event('focus'));await wait(()=>noneReleased,'none did not release');
 assert.equal(h.api.isLocked(),false);assert.equal(h.calls.gets,before);
 // A navigation/reload remains a hard lock even in 'none' mode.
 h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));h.win.dispatchEvent(new Event('pagehide'));
 assert.ok(h.classes.has('workmoa-device-locked'));h.doc.hidden=false;
 h.win.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));await wait(()=>!h.api.isLocked(),'none BFCache proof failed');
 assert.equal(h.calls.gets,before+1);
 const noneFresh=makeHarness(true,h.stored);assert.equal(noneFresh.api.getGraceSeconds(),-1);assert.equal(noneFresh.api.isLocked(),true);
 void noneFresh.api.init();await wait(()=>!noneFresh.api.isLocked(),'none new launch proof failed');assert.equal(noneFresh.calls.gets,1);
 assert.equal(noneFresh.api.setGraceSeconds(10),true);noneFresh.doc.hidden=true;noneFresh.doc.dispatchEvent(new Event('visibilitychange'));noneFresh.advance(10000);noneFresh.doc.hidden=false;noneFresh.doc.dispatchEvent(new Event('visibilitychange'));await wait(()=>!noneFresh.api.isLocked(),'return to timed proof failed');assert.equal(noneFresh.calls.gets,2);
 console.log('PASS explicit none, long background, cover/RPC wait, focus, freeze, BFCache, new launch and return to timed mode');
 // Existing immediate preferences and invalid stored values do not silently disable proof.
 h.stored.set('workmoa_device_reauth_seconds_v1','0');h=makeHarness(true,h.stored);
 assert.equal(h.api.getGraceSeconds(),0);void h.api.init();await wait(()=>!h.api.isLocked(),'legacy immediate instance auth failed');
 const invalid=makeHarness(true,new Map([['workmoa_device_reauth_seconds_v1','invalid']]));assert.equal(invalid.api.getGraceSeconds(),0);
 // The original immediate-mode regression below remains unchanged except its baseline.
 const immediateBaseline=h.calls.gets;
 h.win.dispatchEvent(new Event('blur'));assert.equal(h.api.isLocked(),true);assert.ok(h.classes.has('workmoa-device-locked'));
 let unblocked=false;h.api.wait().then(()=>unblocked=true);await tick();assert.equal(unblocked,false);
 h.win.dispatchEvent(new Event('focus'));await wait(()=>unblocked,'signed automatic reauthentication failed '+h.feedback.textContent);
 assert.equal(h.calls.gets,immediateBaseline+1);assert.equal(h.api.isLocked(),false);
 console.log('PASS initial registration + background relock + valid ES256 assertion + deferred startup/request');
 // Only the immediate, visible image chooser blur gets a one-time exemption.
 h.api.beginFingerprintPhotoPicker();h.doc.focused=false;h.win.dispatchEvent(new Event('blur'));
 assert.equal(h.api.isLocked(),false);assert.ok(h.classes.has('workmoa-photo-picker-obscured'));
 h.api.endFingerprintPhotoPicker();assert.ok(h.classes.has('workmoa-photo-picker-obscured'));
 h.doc.focused=true;h.win.dispatchEvent(new Event('focus'));await tick();
 assert.equal(h.calls.gets,immediateBaseline+1);assert.equal(h.api.isLocked(),false);assert.equal(h.classes.has('workmoa-photo-picker-obscured'),false);
 console.log('PASS image chooser only: no repeated authentication, privacy cover until focus');
 // Even while the picker is active, real hidden transition must require proof.
 h.api.beginFingerprintPhotoPicker();h.win.dispatchEvent(new Event('blur'));h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));
 assert.equal(h.api.isLocked(),true);assert.equal(h.classes.has('workmoa-photo-picker-obscured'),false);assert.ok(h.classes.has('workmoa-device-locked'));
 h.api.endFingerprintPhotoPicker();h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));
 await wait(()=>!h.api.isLocked(),'real hidden resume failed');assert.equal(h.calls.gets,immediateBaseline+2);
 console.log('PASS real background transition during photo chooser still locks');
 h.api.beginFingerprintPhotoPicker();h.api.endFingerprintPhotoPicker();h.win.dispatchEvent(new Event('blur'));
 assert.equal(h.api.isLocked(),true);h.win.dispatchEvent(new Event('focus'));await wait(()=>!h.api.isLocked(),'post-cancel blur resume failed');assert.equal(h.calls.gets,immediateBaseline+3);
 console.log('PASS cancel/cleanup consumes exemption; later ordinary blur still locks');
 h.api.beginFingerprintPhotoPicker();h.win.dispatchEvent(new Event('blur'));h.win.dispatchEvent(new Event('focus'));h.win.dispatchEvent(new Event('blur'));
 assert.equal(h.api.isLocked(),true);h.win.dispatchEvent(new Event('focus'));await wait(()=>!h.api.isLocked(),'post-focus blur resume failed');
 console.log('PASS exemption does not survive chooser focus return');
 for(const bad of ['reject','badUV','badSignature']){
  const x=makeHarness(true,h.stored);x.setMode(bad);void x.api.init();
  await wait(()=>!x.unlock.disabled&&x.calls.gets===1,'bad auth did not complete');
  assert.equal(x.api.isLocked(),true);assert.ok(x.classes.has('workmoa-device-locked'));
  x.setMode('valid');x.unlock.dispatchEvent(new Event('click'));
  await wait(()=>!x.api.isLocked(),'manual retry failed');
  console.log('PASS lock persists after '+bad+' and valid retry succeeds');
 }
 const x=makeHarness(true,h.stored);x.setMode('hold');void x.api.init();
 await wait(()=>x.calls.gets===1,'pending auth did not start');
 x.doc.hidden=true;x.win.dispatchEvent(new Event('pagehide'));await tick();assert.equal(x.api.isLocked(),true);
 x.setMode('valid');x.doc.hidden=false;x.doc.dispatchEvent(new Event('visibilitychange'));
 await wait(()=>!x.api.isLocked(),'hard resume retry failed');
 console.log('PASS pending auth cancelled on hard lifecycle event; fresh proof on resume');
 const y=makeHarness(false);await y.api.init();assert.equal(y.api.isLocked(),false);y.win.dispatchEvent(new Event('blur'));assert.equal(y.api.isLocked(),false);assert.deepEqual(y.calls,{gets:0,creates:0});assert.equal(y.api.getGraceSeconds(),null);assert.equal(y.api.setGraceSeconds(60),false);
 console.log('PASS PC behavior unchanged');
})().catch(e=>{console.error(e);process.exit(1)});
