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
 const $=x=>doc.getElementById(x),body=$('teamFeeBody'),year=$('teamFeeYear'),notice=$('teamFeeStatus');
 const pin=$('teamFeePin'),read=$('teamFeeRead'),save=$('teamFeeSave'),edit=$('feeEdit'),person=$('feePerson'),when=$('feeWhen'),start=$('feeStart'),amount=$('feeAmount'),memo=$('feeMemo'),preview=$('feePreview'),remove=$('feeRemove'),mode=$('feeMode');
 const now=()=>new Date(Date.now()+32400000).toISOString().slice(0,19);
 const money=n=>n.toLocaleString('ko-KR')+'원';
 const key=(y,m)=>y+'-'+String(m).padStart(2,'0');
 const label={paid:'납부',prepaid:'선납',unpaid:'미납',exempt:'면제',outside:'—',future:'예정',unknown:'미확정'};
 let c=null,model=null,revision=null,seq=0,pending=false,editing=null,dirty=false,stale=false;
 const current=()=>!!c&&api.current(c)&&$('teamFeeBackdrop').classList.contains('open');
 function node(tag,t,parent){const e=doc.createElement(tag);if(t!==null)e.textContent=t;parent.append(e);return e;}
 function reset(){
  seq++;c=model=revision=editing=null;pending=dirty=stale=false;
  pin.value=memo.value=when.value=start.value=amount.value=$('feeName').value='';
  year.value='2026';body.replaceChildren();person.replaceChildren();notice.textContent=preview.textContent='';
  edit.hidden=true;save.hidden=remove.hidden=true;read.disabled=pin.disabled=year.disabled=true;
 }
 function sync(){
  if(c&&!current()){reset();api.close();return;}
  pin.disabled=read.disabled=!current()||pending;
  edit.disabled=save.disabled=remove.disabled=read.disabled||stale||!model;
  year.disabled=read.disabled||!model;
 }
 function open(ctx){reset();c=ctx;notice.textContent='관리자 2차 비밀번호를 입력하고 장부를 불러오세요.';sync();}
 function render(){
  body.replaceChildren();if(!current()||!model)return;
  const y=Number(year.value),s=model.summary(y);
  node('p','기준일 '+model.data.source_as_of.slice(0,10)+' · 월 10,000원',body);
  node('strong','대상 '+money(s.due)+' · 납부 '+money(s.covered)+' · 미납 '+money(s.overdue)+' · 예정 '+money(s.scheduled),body);
  node('p','해당 연도 입금 '+money(s.received)+' · 소속 미확정 선납 '+money(s.provisionalPrepaid),body);
  node('p','빈 납부 칸을 누르면 입금 등록, 노란 칸을 누르면 수정할 수 있어요.',body);
  const sc=node('div',null,body);sc.style.overflowX='auto';
  const table=node('table',null,sc);table.className='team-fee-grid';
  const h=node('tr',null,node('thead',null,table));node('th','성명',h);
  for(let i=1;i<=12;i++)node('th',i+'월',h);
  const rows=node('tbody',null,table);
  for(const p of model.data.members){
   const row=node('tr',null,rows);node('th',p.name,row);
   for(let i=1;i<=12;i++){
    const k=key(y,i),st=model.status(p.id,k),tx=model.transaction(p.id,k),td=node('td',null,row);td.dataset.status=st;
    if(!tx&&!['unpaid','future'].includes(st)){td.textContent=label[st];continue;}
    let span=1;
    if(tx)while(i+span<=12&&model.transaction(p.id,key(y,i+span))===tx)span++;
    td.colSpan=span;i+=span-1;
    const b=node('button',tx?tx.date.slice(5).replace('-','.')+' '+tx.time+'\n'+money(tx.amount)+(tx.months.some(m=>model.status(p.id,m)==='prepaid')?' · 선납':'')+(tx.months.at(-1)>key(y,12)?' (~'+tx.months.at(-1)+')':''):label[st]+' +',td);
    b.type='button';b.setAttribute('aria-label',p.name+' '+k+' '+b.textContent);
    b.onclick=()=>choose(p.id,k,tx);
   }
  }
 }
 function choose(id,k,tx,force=false){
  if(!force&&(!current()||pending||stale||(dirty&&!api.confirm('저장하지 않은 입력을 취소할까요?'))))return;
  if(!current())return;
  editing=tx||null;mode.value='payment';person.value=String(id);start.value=tx?.start||k;
  when.value=tx?tx.date+'T'+tx.time:now().slice(0,16);amount.value=tx?.amount||RATE;memo.value=tx?.memo||'';$('feeName').value='';
  dirty=false;refresh();if(!force)edit.scrollIntoView({block:'nearest'});
 }
 function plan(deleting=false){
  const d=structuredClone(model.data),pid=Number(person.value),k=start.value,stamp=now();
  d.source_as_of=stamp+'+09:00';
  const fail=t=>{throw Error(t);};
  if(!month(k))fail('2026년부터 2035년 사이의 월을 선택하세요.');
  let name=d.members.find(p=>p.id===pid)?.name,desc='';
  if(mode.value==='payment'){
   if(editing)d.transactions=d.transactions.filter(t=>t.id!==editing.id);
   if(deleting){
    if(!editing)fail('삭제할 입금을 선택하세요.');
    desc=d.members.find(p=>p.id===editing.person).name+' · '+editing.months.join(', ')+' · '+money(editing.amount)+' 입금 삭제';
   }else{
    const n=Number(amount.value)/RATE,months=[];
    if(!name||!Number.isInteger(n)||n<1||n>120)fail('입금액은 1만 원 단위로 입력하세요.');
    if(!when.value||when.value>stamp)fail('입금 일시를 현재 시각까지로 입력하세요.');
    let y=+k.slice(0,4),m=+k.slice(5);
    while(months.length<n){
     const a=key(y,m);
     if(y>2035)fail('2035년까지 등록할 수 있어요.');
     if(model.status(pid,a)==='exempt'){
      if(a===k)fail('시작월이 면제월입니다.');
     }else{
      if(!d.membership_periods.some(r=>r.person===pid&&r.from<=a&&r.to>=a))fail(a+' 소속 미등록 · 소속월을 먼저 등록하세요.');
      const other=model.transaction(pid,a);
      if(other&&other.id!==editing?.id)fail(a+' 이미 납부한 달입니다.');
      months.push(a);
     }
     if(++m>12){m=1;y++;}
    }
    const t={id:editing?.id||Math.max(0,...d.transactions.map(t=>t.id))+1,person:pid,date:when.value.slice(0,10),time:when.value.slice(11,16),amount:n*RATE,start:k,months,memo:memo.value.trim()};
    d.transactions.push(t);
    desc=name+' · '+months.join(', ')+' · '+money(t.amount)+' · '+t.date+' '+t.time;
   }
  }else if(mode.value==='join'){
   const to=$('feeEnd').value;
   if(!month(to)||to<k)fail('소속 종료월을 확인하세요.');
   let id=pid;
   if($('feeName').value.trim()){
    name=$('feeName').value.trim();
    if(d.members.some(p=>p.name===name))fail('이미 등록된 이름입니다. 직원 목록에서 선택하세요.');
    id=Math.max(0,...d.members.map(p=>p.id))+1;d.members.push({id,name});
   }
   if(!name)fail('직원을 선택하세요.');
   if(d.membership_periods.some(r=>r.person===id&&!r.provisional&&r.from<=to&&r.to>=k))fail('기존 소속 기간과 겹칩니다.');
   const periods=[];
   for(const r of d.membership_periods){
    if(r.person!==id||r.to<k||r.from>to){periods.push(r);continue;}
    if(r.from<k||r.to>to)fail('미확정 기간 전체를 포함해 주세요.');
   }
   d.membership_periods=[...periods,{person:id,from:k,to}];desc=name+' · '+k+' ~ '+to+' 소속 등록';
  }else{
   if(d.global_exempt_months.includes(k))fail('전원 면제월입니다.');
   if(model.transaction(pid,k))fail('이미 입금된 달입니다.');
   if(!d.membership_periods.some(r=>r.person===pid&&!r.provisional&&r.from<=k&&r.to>=k))fail('소속이 확정된 달을 선택하세요.');
   const a=d.individual_exemptions,idx=a.findIndex(x=>x.person===pid&&x.month===k);
   if(idx<0)a.push({person:pid,month:k,reason:memo.value.trim()||'개인 면제'});else a.splice(idx,1);
   desc=name+' · '+k+(idx<0?' 면제 등록':' 면제 해제');
  }
  return {next:validate(d),desc};
 }
 function refresh(){
  const pay=mode.value==='payment',join=mode.value==='join';
  for(const e of [when,amount])e.parentElement.hidden=!pay;
  for(const e of [$('feeEnd'),$('feeName')])e.parentElement.hidden=!join;
  memo.parentElement.hidden=join;remove.hidden=!pay||!editing;
  save.textContent=pay?(editing?'입금 수정':'입금 등록'):join?'소속 등록':'면제 변경';
  try{preview.textContent=plan().desc;preview.dataset.bad='no';}
  catch(e){preview.textContent=e.message==='TEAM_FEE_INVALID_DATA'?'입력값을 확인하세요.':e.message;preview.dataset.bad='yes';}
 }
 function show(id,k){
  person.replaceChildren();
  for(const p of model.data.members)node('option',p.name,person).value=p.id;
  edit.hidden=save.hidden=false;
  $('feeEnd').value=k.slice(0,4)+'-12';choose(id||model.data.members[0]?.id,k,null,true);render();
 }
 async function transfer(write,deleting=false){
  if(!current()||pending||!api.ready()||(write&&(!revision||stale||!model)))return;
  let change;
  if(write){
   try{change=plan(deleting);}catch(e){refresh();return;}
  }
  if(!pin.value){notice.textContent='관리자 2차 비밀번호를 입력하세요.';pin.focus();return;}
  if(write&&!api.confirm(change.desc+'\n'+(deleting?'이 입금 전체를 삭제할까요?':'저장할까요?')))return;
  if(!write&&dirty&&!api.confirm('입력 중인 내용을 지우고 다시 불러올까요?'))return;
  if(!current())return;
  if(write&&!api.writeReady()){notice.textContent='화면 동기화 후 다시 저장하세요.';return;}
  const secret=pin.value;pin.value='';const n=++seq;pending=true;sync();notice.textContent=write?'저장 중…':'조회 중…';
  try{
   const res=write?await api.write(c,secret,revision,change.next.data):await api.read(c,secret);
   if(n!==seq||!current())return;
   if(!res||typeof res.revision!=='string'||!res.revision)throw Error();
   model=write?change.next:validate(res.payload);
   revision=res.revision;stale=false;
   const k=write?start.value:model.data.source_as_of.slice(0,7);
   year.value=k.slice(0,4);show(write?Number(person.value):null,k);
   notice.textContent=write?'저장 완료 · '+change.desc:'조회 완료 · 입금 내역을 선택하거나 새로 등록하세요.';
   if(write)api.changed();
  }catch(e){
   if(n!==seq||!current())return;
   const msg=String(e?.message||e);
   if(msg.includes('ADMIN_PIN_INVALID'))notice.textContent='관리자 비밀번호를 다시 입력하세요.';
   else{
    stale=true;model=revision=editing=null;body.replaceChildren();edit.hidden=save.hidden=remove.hidden=true;
    person.replaceChildren();preview.textContent=memo.value=$('feeName').value='';dirty=false;
    notice.textContent=msg.includes('STALE_TEAM_FEE_LEDGER')?'다른 화면에서 변경됐어요. 최신 장부를 다시 불러오세요.':write?'저장 결과를 확인하지 못했어요. 장부를 다시 불러오세요.':'조회 실패 · 권한과 비밀번호를 확인하세요.';
   }
  }finally{if(n===seq){pending=false;sync();}}
 }
 read.onclick=()=>void transfer(false);save.onclick=()=>void transfer(true);remove.onclick=()=>void transfer(true,true);
 year.onchange=()=>{if(current()&&model)render();};
 edit.oninput=()=>{if(current()&&model){dirty=true;refresh();}};
 mode.onchange=()=>{editing=null;memo.value='';refresh();};
 $('feeNew').onclick=()=>choose(Number(person.value),year.value+now().slice(4,7),null);
 return Object.freeze({open,reset,sync,busy:()=>pending,dirty:()=>dirty});
}
const api=Object.freeze({validate,makeUI});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.WorkmoaTeamFeeReview=api;
})(globalThis);
