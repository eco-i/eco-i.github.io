/* Team fee ledger. No persistent drafts or credentials. */
(function(root){
'use strict';
const RATE=10000, month=s=>typeof s==='string'&&/^20[2-3]\d-(0[1-9]|1[0-2])$/.test(s)&&s>='2026-01'&&s<='2035-12';
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&month(s.slice(0,7))&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const id=n=>Number.isSafeInteger(n)&&n>0&&n<=1000000;
const str=(s,max,empty=false)=>typeof s==='string'&&(empty||s.trim().length>0)&&s.length<=max&&!/[\u0000-\u001f\u007f]/.test(s);
const obj=o=>o&&typeof o==='object'&&!Array.isArray(o);
function requireOk(ok){if(!ok)throw Error('TEAM_FEE_INVALID_DATA');}
function validate(input){
 requireOk(obj(input)&&input.monthly_fee_krw===RATE);
 const d=JSON.parse(JSON.stringify(input));
 const {members,global_exempt_months:g,individual_exemptions:e,membership_periods:p,transactions:t}=d;
 for(const [x,max] of [[members,100],[g,120],[e,12000],[p,12000],[t,12000]])requireOk(Array.isArray(x)&&x.length<=max);
 requireOk(str(d.source_as_of,40)&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+09:00$/.test(d.source_as_of)&&date(d.source_as_of.slice(0,10))&&Number.isFinite(Date.parse(d.source_as_of)));
 const ids=new Set(),global=new Set(),ex=new Set(),eligible=new Set(),provisional=new Set(),paid=new Map(),txIds=new Set();
 for(const x of members){requireOk(obj(x)&&id(x.id)&&!ids.has(x.id)&&str(x.name,80));ids.add(x.id);}
 for(const k of g){requireOk(month(k)&&!global.has(k));global.add(k);}
 for(const x of p){
  requireOk(obj(x)&&ids.has(x.person)&&month(x.from)&&month(x.to)&&x.from<=x.to&&(x.provisional===undefined||typeof x.provisional==='boolean'));
  for(let y=Number(x.from.slice(0,4));y<=Number(x.to.slice(0,4));y++)for(let m=1;m<=12;m++){
   const k=y+'-'+String(m).padStart(2,'0');if(k<x.from||k>x.to)continue;
   const key=x.person+'|'+k;requireOk(!eligible.has(key)&&!provisional.has(key));(x.provisional?provisional:eligible).add(key);
  }
 }
 for(const x of e){const key=x?.person+'|'+x?.month;requireOk(obj(x)&&ids.has(x.person)&&month(x.month)&&eligible.has(key)&&!global.has(x.month)&&!ex.has(key)&&str(x.reason,200));ex.add(key);}
 for(const x of t){
  requireOk(obj(x)&&id(x.id)&&!txIds.has(x.id)&&ids.has(x.person)&&date(x.date)&&typeof x.time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)&&x.date<=d.source_as_of.slice(0,10)&&Number.isSafeInteger(x.amount)&&x.amount>=RATE&&x.amount<=120*RATE&&x.amount%RATE===0&&month(x.start)&&Array.isArray(x.months)&&x.months.length===x.amount/RATE&&x.months[0]===x.start&&str(x.memo,500,true));
  txIds.add(x.id);
  let last='';
  for(const k of x.months){
   const key=x.person+'|'+k;
   requireOk(month(k)&&k>last&&!global.has(k)&&!ex.has(key)&&(eligible.has(key)||provisional.has(key))&&!paid.has(key));
   paid.set(key,x);last=k;
  }
 }
 function status(person,k){
  const key=person+'|'+k;
  if(global.has(k))return 'exempt';
  if(ex.has(key))return 'exempt';
  if(paid.has(key))return provisional.has(key)||k>d.source_as_of.slice(0,7)?'prepaid':'paid';
  if(provisional.has(key))return 'unknown';
  if(eligible.has(key))return k>d.source_as_of.slice(0,7)?'future':'unpaid';
  return k>d.source_as_of.slice(0,7)?'unknown':'outside';
 }
 function summary(year){
  let due=0,covered=0,overdue=0,scheduled=0;
  for(const p of members)for(let m=1;m<=12;m++){
   const k=year+'-'+String(m).padStart(2,'0'),key=p.id+'|'+k;
   if(!eligible.has(key)||global.has(k)||ex.has(key))continue;
   due+=RATE;
   if(paid.has(key))covered+=RATE;else if(k<=d.source_as_of.slice(0,7))overdue+=RATE;else scheduled+=RATE;
  }
  return {due,covered,overdue,scheduled,received:t.filter(x=>x.date.startsWith(String(year)+'-')).reduce((a,x)=>a+x.amount,0),provisionalPrepaid:t.reduce((a,x)=>a+x.months.filter(k=>k.startsWith(String(year)+'-')&&provisional.has(x.person+'|'+k)).length*RATE,0)};
 }
 return {data:d,status,summary,transaction:(person,k)=>paid.get(person+'|'+k)||null};
}
function makeUI(doc,api){
 const $=x=>doc.getElementById(x);
 const body=$('teamFeeBody'),file=$('teamFeeFile'),year=$('teamFeeYear'),notice=$('teamFeeStatus');
 const pin=$('teamFeePin'),read=$('teamFeeRead'),save=$('teamFeeSave');
 let revision=null,draft=false,baseline='';
 let c=null,model=null,seq=0,pending=false;
 const current=()=>!!c&&api.current(c)&&$('teamFeeBackdrop').classList.contains('open');
 function reset(){seq++;revision=null;baseline='';draft=false;pin.value='';save.disabled=read.disabled=pin.disabled=true;c=null;model=null;pending=false;file.value='';year.value='2026';body.replaceChildren();notice.textContent='';file.disabled=true;}
 function sync(){if(c&&!current()){reset();api.close();return;}pin.disabled=read.disabled=!current()||pending;
 save.disabled=read.disabled||!revision||!draft||!model;
 file.disabled=!current()||!api.ready()||pending;year.disabled=!current()||!model;}
 function open(ctx){reset();c=ctx;notice.textContent='관리자 비밀번호로 장부를 불러오세요. 파일만 선택하면 미리보기로 열립니다.';sync();}
 function node(tag,txt,parent){const el=doc.createElement(tag);if(txt!==undefined)el.textContent=txt;if(parent)parent.append(el);return el;}
 const labels={paid:'납부',prepaid:'선납',unpaid:'미납',exempt:'X',outside:'—',future:'예정',unknown:'미확정'};
 const money=n=>n.toLocaleString('ko-KR')+'원';
 function render(){
  body.replaceChildren();if(!current()||!model)return;
  const y=Number(year.value),s=model.summary(y);
  node('p','기준일 '+model.data.source_as_of.slice(0,10),body);
  node('p','대상 '+money(s.due)+' · 납부 '+money(s.covered)+' · 미납 '+money(s.overdue)+' · 예정 '+money(s.scheduled),body);
  node('p','해당 연도 입금 '+money(s.received)+' · 소속 미확정 선납 '+money(s.provisionalPrepaid),body);
  const scroll=node('div',undefined,body);scroll.style.overflowX='auto';
  const table=node('table',undefined,scroll);table.className='team-fee-grid';
  const head=node('tr',undefined,node('thead',undefined,table));node('th','성명',head);for(let m=1;m<=12;m++)node('th',m+'월',head);
  const rows=node('tbody',undefined,table);
  for(const p of model.data.members){const row=node('tr',undefined,rows);node('th',p.name,row);for(let m=1;m<=12;m++){
   const k=y+'-'+String(m).padStart(2,'0'),st=model.status(p.id,k),td=node('td',undefined,row);td.dataset.status=st;
   const tx=model.transaction(p.id,k);
   if(tx){const b=node('button',labels[st],td);b.type='button';b.addEventListener('click',()=>{if(!current()||!model)return;notice.textContent=p.name+' · '+k+' · '+tx.date+' '+tx.time+' · '+money(tx.amount)+' · '+tx.months.join(', ')+(tx.memo?' · '+tx.memo:'');});}
   else td.textContent=labels[st];
  }}
 }
 async function load(f){
  if(!current()||!api.ready()||pending||!f)return false;
  const owner=c,n=++seq;draft=false;model=null;body.replaceChildren();pending=true;sync();
  try{requireOk(f.size<=2000000);const text=await f.text();if(n!==seq||owner!==c||!current()||!api.ready())return false;
   model=validate(JSON.parse(text));draft=true;notice.textContent='검증 완료 · '+model.data.members.length+'명 · '+model.data.transactions.length+'건 · 미리보기 · '+(revision?'저장 전':'저장하려면 장부를 먼저 불러오세요');render();return true;
  }catch(_){if(n===seq&&current())notice.textContent='데이터 검증 실패. 파일 형식, 소속 기간, 면제월, 중복 배정을 확인하세요.';return false;}
  finally{if(n===seq){pending=false;file.value='';sync();}}
 }
 function summary(d){return d?d.source_as_of.slice(0,10)+' / '+d.members.length+'명 / '+d.transactions.length+'건 / '+money(d.transactions.reduce((n,t)=>n+t.amount,0)):'등록 전';}
 async function transfer(write){
  if(!current()||pending||!api.ready()||(write&&(!revision||!draft||!model)))return;
  const secret=pin.value;pin.value='';
  if(!secret){notice.textContent='관리자 2차 비밀번호를 입력하세요.';return;}
  if(write&&!api.confirm('전체 장부를 교체할까요? 기존 내역이 새 파일에 없으면 현황에서 빠집니다.\\n기존 '+baseline+'\\n변경 '+summary(model.data)))return;
  if(!current()||(write&&!api.writeReady()))return;
  const n=++seq;pending=true;sync();notice.textContent=write?'저장 중…':'조회 중…';
  try{
   const res=write?await api.write(c,secret,revision,model.data):await api.read(c,secret);
   if(n!==seq||!current())return;
   if(!res||typeof res.revision!=='string'||!res.revision)throw Error();
   if(!write)model=res.payload===null?null:validate(res.payload);
   revision=res.revision;draft=false;baseline=summary(model?.data);
   render();notice.textContent=write?'저장 완료 · '+baseline:model?'조회 완료 · '+baseline:'등록된 장부가 없습니다. 파일을 선택하세요.';
   if(write)api.changed();
  }catch(e){
   if(n!==seq||!current())return;
   revision=null;draft=false;model=null;body.replaceChildren();
   notice.textContent=String(e?.message||e).includes('STALE_TEAM_FEE_LEDGER')?'다른 관리자가 변경했습니다. 최신 장부를 다시 불러오세요.':write?'저장 결과를 확인하지 못했습니다. 장부를 다시 불러와 확인하세요.':'조회 실패 · 관리자 권한과 비밀번호를 확인하세요.';
  }finally{if(n===seq){pending=false;sync();}}
 }
 read.addEventListener('click',()=>void transfer(false));
 save.addEventListener('click',()=>void transfer(true));
 file.addEventListener('change',()=>{const f=file.files?.[0];file.value='';if(f)void load(f);});
 year.addEventListener('change',render);
 return Object.freeze({open,reset,sync,busy:()=>pending,load});
}
const api=Object.freeze({validate,makeUI});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.WorkmoaTeamFeeReview=api;
})(globalThis);
