// Workmoa mobile privacy lock: WebAuthn platform verification, scoped to this browser/origin.
// No biometric template is read or stored. This is an additional client-side gate, not a
// replacement for Cloudflare Access or the existing Supabase session authorization.
(function () {
  'use strict';
  const root=document.documentElement, storageKey='workmoa_platform_credential_v1';
  const mobile=root.dataset.workmoaMobileLock==='1';
  if(!mobile){
    window.WorkmoaDeviceLock=Object.freeze({init:()=>Promise.resolve(),wait:()=>Promise.resolve(),isLocked:()=>false,getGraceSeconds:()=>null,setGraceSeconds:()=>false,beginFingerprintPhotoPicker:()=>{},endFingerprintPhotoPicker:()=>{}});
    return;
  }
  const enc=new TextEncoder(), decoder=new TextDecoder();
  let locked=true, mounted=false, busy=false, autoTried=false, epoch=0, controller=null;
  let release, pending=new Promise(r=>{release=r;});
  let gate, feedback, unlockButton, registerButton;
  // Only the preference persists. An authenticated grace period never survives a
  // reload, navigation, process restart or BFCache restoration.
  const graceKey='workmoa_device_reauth_seconds_v1', NO_REAUTH=-1, graceOptions=[NO_REAUTH,10,30,60,180,300];
  function readGraceSeconds(){
    try{
      const raw=localStorage.getItem(graceKey);
      if(raw===null)return 60;
      // Preserve an existing immediate (0) setting until the user explicitly
      // selects 'none'; malformed/unreadable storage still fails closed.
      return graceOptions.map(String).includes(raw)?Number(raw):0;
    }catch(_){return 0;}
  }
  let graceSeconds=readGraceSeconds(), suspension=null;
  function setGraceSeconds(seconds){
    if(!mounted||locked||suspension||document.hidden||!graceOptions.includes(seconds))return false;
    try{
      const raw=String(seconds);
      localStorage.setItem(graceKey,raw);
      if(localStorage.getItem(graceKey)!==raw)return false;
      graceSeconds=seconds;
      return true;
    }catch(_){return false;}
  }
  function beginSuspension(){
    if(locked||suspension)return;
    if(!graceSeconds){lock();return;}
    // Store both clocks; a stopped monotonic clock during sleep or a reversed
    // wall clock must not incorrectly extend the authenticated interval.
    suspension={wall:Date.now(),mono:performance.now(),limit:graceSeconds===NO_REAUTH?Infinity:graceSeconds*1000};
    pending=new Promise(r=>{release=r;});
    root.classList.add('workmoa-device-grace');
    clearPickerObscuring();
    window.dispatchEvent(new Event('workmoa:device-locked'));
  }
  function withinGrace(){
    if(!suspension)return false;
    if(suspension.limit===Infinity)return true;
    const wall=Date.now()-suspension.wall,mono=performance.now()-suspension.mono;
    return Number.isFinite(wall)&&Number.isFinite(mono)&&wall>=0&&mono>=0&&Math.max(wall,mono)<suspension.limit;
  }
  function endSuspension(){
    suspension=null;
    root.classList.remove('workmoa-device-grace');
    const done=release;pending=null;release=null;done?.();
    window.dispatchEvent(new Event('workmoa:device-unlocked'));
  }
  // Android can blur the visible web page when its native photo chooser opens.
  // Only honor the first blur directly following this specific file input's launch.
  // A real hidden/pagehide/freeze transition always invalidates the exemption.
  const PICKER_LAUNCH_MS=2500;
  let pickerLaunchUntil=0;
  function clearPickerObscuring(){
    pickerLaunchUntil=0;
    root.classList.remove('workmoa-photo-picker-obscured');
  }
  function beginFingerprintPhotoPicker(){
    if(locked||suspension||document.hidden)return;
    clearPickerObscuring();
    pickerLaunchUntil=Date.now()+PICKER_LAUNCH_MS;
  }
  function endFingerprintPhotoPicker(){
    pickerLaunchUntil=0;
    // change/cancel may precede native window focus. Keep the privacy cover
    // until the document is actually back in the foreground.
    if(!document.hidden&&document.hasFocus())clearPickerObscuring();
  }
  function handleWindowBlur(e){
    if(e.target!==window)return;
    if(!locked&&!suspension&&!document.hidden&&pickerLaunchUntil>0&&Date.now()<=pickerLaunchUntil){
      pickerLaunchUntil=0;
      root.classList.add('workmoa-photo-picker-obscured');
      return;
    }
    beginSuspension();
  }
  function handleWindowFocus(e){
    if(e.target!==window)return;
    if(!document.hidden)clearPickerObscuring();
    resume();
  }
  const b64=buffer=>{let str='';for(const n of new Uint8Array(buffer))str+=String.fromCharCode(n);return btoa(str).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
  function bytes(value){
    if(typeof value!=='string'||!value.length||value.length>16000||!/^[A-Za-z0-9_-]+$/.test(value))throw Error('잘못된 기기 인증 정보입니다.');
    const str=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));
    return Uint8Array.from(str,c=>c.charCodeAt(0));
  }
  const random=()=>crypto.getRandomValues(new Uint8Array(32));
  function credential(){
    try{
      const saved=JSON.parse(localStorage.getItem(storageKey)||'null');
      if(!saved||saved.v!==1||!saved.id||!saved.key)return null;
      bytes(saved.id);bytes(saved.key);
      return saved;
    }catch(_){return null;}
  }
  function save(value){
    const raw=JSON.stringify(value);
    localStorage.setItem(storageKey,raw);
    if(localStorage.getItem(storageKey)!==raw)throw Error('기기 인증 정보를 저장하지 못했습니다. 브라우저 저장공간 설정을 확인해 주세요.');
  }
  function equal(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i]);}
  async function checkData(data,expectedChallenge,type){
    const obj=JSON.parse(decoder.decode(data));
    if(obj.type!==type||obj.origin!==location.origin||obj.challenge!==b64(expectedChallenge)||obj.crossOrigin===true)
      throw Error('기기 인증 응답을 확인하지 못했습니다.');
  }
  async function checkAuthenticator(data){
    const a=new Uint8Array(data);
    const rp=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(location.hostname)));
    if(a.length<37||!equal(a.slice(0,32),rp)||(a[32]&5)!==5)
      throw Error('기기 사용자 확인이 완료되지 않았습니다.');
    return a;
  }
  // WebAuthn ES256 uses ASN.1 DER; Web Crypto expects the fixed-width R||S form.
  function derToRaw(input){
    const d=new Uint8Array(input);
    if(d.length<8||d.length>72||d[0]!==48||d[1]!==d.length-2)throw Error('기기 서명을 확인하지 못했습니다.');
    let p=2;const out=new Uint8Array(64);
    for(let i=0;i<2;i++){
      if(d[p++]!==2)throw Error('기기 서명을 확인하지 못했습니다.');
      const n=d[p++];if(n<1||n>33||p+n>d.length||(d[p]&128))throw Error('기기 서명을 확인하지 못했습니다.');
      let v=d.slice(p,p+n);p+=n;
      if(v.length>1&&v[0]===0){if(!(v[1]&128))throw Error('기기 서명을 확인하지 못했습니다.');v=v.slice(1);}
      if(v.length>32)throw Error('기기 서명을 확인하지 못했습니다.');
      out.set(v,32*i+32-v.length);
    }
    if(p!==d.length)throw Error('기기 서명을 확인하지 못했습니다.');
    return out;
  }
  function checkSupport(){
    if(!window.isSecureContext||!window.PublicKeyCredential||!navigator.credentials||!crypto.subtle)
      throw Error('이 브라우저에서는 기기 인증을 사용할 수 없습니다. 휴대폰의 화면 잠금을 설정하고 최신 Chrome 또는 Safari에서 HTTPS로 접속해 주세요.');
  }
  async function enroll(signal,attempt){
    checkSupport();
    const ch=random();
    const c=await navigator.credentials.create({signal,publicKey:{
      challenge:ch,rp:{name:'근무모아',id:location.hostname},
      user:{id:random(),name:'workmoa-device',displayName:'근무모아 기기 인증'},
      pubKeyCredParams:[{type:'public-key',alg:-7}],
      authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'discouraged',userVerification:'required'},
      attestation:'none',timeout:90000
    }});
    if(!c||!c.response||typeof c.response.getPublicKey!=='function'||typeof c.response.getAuthenticatorData!=='function')
      throw Error('이 브라우저에서는 기기 등록 정보를 확인할 수 없습니다. 최신 Chrome 또는 Safari에서 다시 시도해 주세요.');
    const r=c.response;
    await checkData(r.clientDataJSON,ch,'webauthn.create');
    await checkAuthenticator(r.getAuthenticatorData());
    const pk=r.getPublicKey();
    if(!pk||r.getPublicKeyAlgorithm()!==-7)throw Error('지원하지 않는 기기 인증 방식입니다.');
    await crypto.subtle.importKey('spki',pk,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    if(attempt!==epoch||document.hidden)throw Error('화면으로 돌아온 뒤 다시 인증해 주세요.');
    save({v:1,id:b64(c.rawId),key:b64(pk)});
  }
  async function authenticate(saved,signal){
    checkSupport();
    if(!saved)throw Error('먼저 이 휴대폰의 기기 인증을 등록해 주세요.');
    const ch=random(),key=await crypto.subtle.importKey('spki',bytes(saved.key),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    const c=await navigator.credentials.get({signal,publicKey:{
      challenge:ch,rpId:location.hostname,
      allowCredentials:[{type:'public-key',id:bytes(saved.id),transports:['internal']}],
      userVerification:'required',timeout:90000
    }});
    if(!c||!c.response||!equal(new Uint8Array(c.rawId),bytes(saved.id)))throw Error('등록된 기기 인증 정보와 일치하지 않습니다.');
    const r=c.response;
    await checkData(r.clientDataJSON,ch,'webauthn.get');
    const auth=await checkAuthenticator(r.authenticatorData);
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',r.clientDataJSON));
    const message=new Uint8Array(auth.length+digest.length);message.set(auth);message.set(digest,auth.length);
    if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,derToRaw(r.signature),message))throw Error('기기 인증 서명이 일치하지 않습니다.');
  }
  function setMessage(message){if(feedback)feedback.textContent=message;}
  function showModal(){
    if(!mounted||!locked||document.hidden)return;
    if(!gate.open){
      try{gate.showModal();}catch(_){gate.setAttribute('open','');}
    }
  }
  function updateButtons(){
    if(!mounted)return;
    const registered=!!credential();
    unlockButton.hidden=!registered;
    registerButton.hidden=false;
    registerButton.textContent=registered?'기기 인증 다시 등록':'이 휴대폰 인증 등록';
    unlockButton.disabled=registerButton.disabled=busy;
    if(!busy)setMessage(registered?'지문 또는 휴대폰 화면 잠금 방식으로 인증해 주세요.':'최초 한 번 기기 인증을 등록해 주세요. 지문 또는 휴대폰 화면 잠금이 필요합니다.');
  }
  function complete(attempt){
    if(!locked||attempt!==epoch||document.hidden)throw Error('화면으로 돌아온 뒤 다시 인증해 주세요.');
    locked=false;
    if(gate.open)try{gate.close();}catch(_){gate.removeAttribute('open');}
    root.classList.remove('workmoa-device-locked');
    const done=release;pending=null;release=null;done?.();
    window.dispatchEvent(new Event('workmoa:device-unlocked'));
  }
  async function run(register){
    if(!locked||busy||document.hidden)return;
    busy=true;autoTried=true;
    const attempt=++epoch;
    const active=new AbortController();controller=active;
    updateButtons();
    setMessage('휴대폰의 기기 인증을 기다리는 중입니다…');
    try{
      if(register)await enroll(active.signal,attempt);else await authenticate(credential(),active.signal);
      complete(attempt);
    }catch(e){
      if(locked){
        const message=e?.name==='NotAllowedError'||e?.name==='AbortError'?'인증이 취소되었거나 요청을 표시할 수 없습니다. 버튼을 눌러 다시 시도해 주세요.':(e?.message||'인증에 실패했습니다. 다시 시도해 주세요.');
        setMessage(message);
      }
    }finally{
      if(controller===active)controller=null;
      busy=false;
      if(locked){
        unlockButton.hidden=!credential();
        registerButton.textContent=credential()?'기기 인증 다시 등록':'이 휴대폰 인증 등록';
        unlockButton.disabled=registerButton.disabled=false;
        if(attempt!==epoch&&!document.hidden)resume();
      }
    }
  }
  function lock(hard=false){
    if(hard&&busy){++epoch;controller?.abort();autoTried=false;}
    if(!locked){
      const wasSuspended=!!suspension;
      locked=true;epoch++;autoTried=false;
      if(!wasSuspended)pending=new Promise(r=>{release=r;});
      // Add the actual lock before removing the grace cover: no private frame leaks.
      root.classList.add('workmoa-device-locked');
      suspension=null;root.classList.remove('workmoa-device-grace');
      updateButtons();if(!wasSuspended)window.dispatchEvent(new Event('workmoa:device-locked'));
    }
    if(locked)root.classList.add('workmoa-device-locked');
    clearPickerObscuring();
  }
  function resume(){
    if(!mounted||document.hidden)return;
    if(suspension){
      if(!withinGrace())lock();
      else if(document.hasFocus()){endSuspension();return;}
      else return; // Wait for real focus before exposing the private page.
    }
    if(!locked)return;
    showModal();
    if(!busy&&!autoTried&&credential()){
      autoTried=true;
      // Automatic prompts are best-effort. Some browsers demand a user gesture.
      void run(false);
    }
  }
  function mount(){
    if(mounted)return;
    gate=document.getElementById('workmoaDeviceLock');feedback=document.getElementById('workmoaDeviceMessage');
    unlockButton=document.getElementById('workmoaDeviceUnlock');registerButton=document.getElementById('workmoaDeviceRegister');
    if(!gate||!feedback||!unlockButton||!registerButton)return;
    mounted=true;
    gate.addEventListener('cancel',e=>e.preventDefault());
    gate.addEventListener('close',()=>{if(locked)showModal();});
    unlockButton.addEventListener('click',()=>void run(false));
    registerButton.addEventListener('click',()=>void run(true));
    updateButtons();resume();
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)beginSuspension();else resume();},true);
  window.addEventListener('pagehide',()=>lock(true),true);
  window.addEventListener('pageshow',e=>{if(e.persisted)lock(true);resume();},true);
  window.addEventListener('blur',handleWindowBlur);
  window.addEventListener('focus',handleWindowFocus);
  document.addEventListener('freeze',()=>{if(suspension||document.hidden&&!locked){beginSuspension();if(suspension&&!withinGrace())lock(true);}else lock(true);},true);
  document.addEventListener('resume',resume,true);
  window.WorkmoaDeviceLock=Object.freeze({
    init(){mount();return pending||Promise.resolve();},
    wait(){return pending||Promise.resolve();},
    isLocked(){return locked||!!suspension;},
    getGraceSeconds(){return graceSeconds;},setGraceSeconds,
    beginFingerprintPhotoPicker,endFingerprintPhotoPicker
  });
})();
