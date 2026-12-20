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
 for(const x of e){const key=x?.person+'|'+x?.month;requireOk(obj(x)&&ids.has(x.person)&&month(x.month)&&eligible.has(key)&&!ex.has(key)&&str(x.reason,200));ex.add(key);}
 for(const x of t){
  requireOk(obj(x)&&id(x.id)&&!txIds.has(x.id)&&ids.has(x.person)&&date(x.date)&&typeof x.time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)&&x.date<=d.source_as_of.slice(0,10)&&Number.isSafeInteger(x.amount)&&x.amount>=RATE&&x.amount<=120*RATE&&x.amount%RATE===0&&month(x.start)&&Array.isArray(x.months)&&x.months.length===x.amount/RATE&&x.months[0]===x.start&&str(x.memo,500,true));
  txIds.add(x.id);
  let last='';
  for(const k of x.months){
   const key=x.person+'|'+k;
   requireOk(month(k)&&k>last&&(eligible.has(key)||provisional.has(key))&&!paid.has(key));
   paid.set(key,x);last=k;
  }
 }
 const moves=[],applied=new Map(t.map(x=>[x.id,[]]));
 const slots=[...eligible].sort();
 const shifted=[];
 for(const [slot,tx] of paid){
  const k=slot.split('|')[1];
  if(global.has(k)||ex.has(slot)){paid.delete(slot);shifted.push({tx,k});}
 }
 shifted.sort((a,b)=>a.k.localeCompare(b.k));
 for(const {tx,k} of shifted){
  const prefix=tx.person+'|';
  const dest=slots.find(slot=>slot.startsWith(prefix)&&slot>prefix+k&&!paid.has(slot)&&!global.has(slot.slice(prefix.length))&&!ex.has(slot));
  if(dest)paid.set(dest,tx);
  moves.push({tx,from:k,to:dest?dest.slice(prefix.length):''});
 }
 for(const [slot,tx] of paid)applied.get(tx.id).push(slot.split('|')[1]);
 for(const a of applied.values())a.sort();
 const waiting=moves.filter(x=>!x.to).length*RATE;
 requireOk(paid.size*RATE+waiting===t.reduce((sum,x)=>sum+x.amount,0));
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
  return {due,covered,overdue,scheduled,received:t.filter(x=>x.date.startsWith(String(year)+'-')).reduce((a,x)=>a+x.amount,0),provisionalPrepaid:t.reduce((a,x)=>a+applied.get(x.id).filter(k=>k.startsWith(String(year)+'-')&&provisional.has(x.person+'|'+k)).length*RATE,0)};
 }
 function arrears(person,year){
  const months=[];
  for(let y=2026;y<year;y++)for(let i=1;i<=12;i++){
   const k=y+'-'+String(i).padStart(2,'0');if(status(person,k)==='unpaid')months.push(k);
  }
  return months;
 }
 return {data:d,status,summary,arrears,waiting,moves,applied,transaction:(person,k)=>paid.get(person+'|'+k)||null};
}
// Copy confirmed December members only; keep all IDs and financial history.
function carryCandidates(d,y){
 if(!Number.isInteger(y)||y<2027||y>2035)return [];
 const dec=(y-1)+'-12',from=y+'-01',to=y+'-12';
 return d.members.filter(p=>d.membership_periods.some(r=>r.person===p.id&&!r.provisional&&r.from<=dec&&r.to>=dec)&&
  !d.membership_periods.some(r=>r.person===p.id&&!r.provisional&&r.from<=to&&r.to>=from));
}
function carryRoster(d,y,selected){
 const candidates=carryCandidates(d,y), allowed=new Set(candidates.map(p=>p.id)), ids=new Set(selected);
 if(!ids.size||ids.size!==selected.length||selected.some(id=>!allowed.has(id)))throw Error('등록할 전년도 직원을 선택하세요.');
 const next=JSON.parse(JSON.stringify(d)),from=y+'-01',to=y+'-12',periods=[];
 for(const r of next.membership_periods){
  if(!ids.has(r.person)||r.to<from||r.from>to){periods.push(r);continue;}
  // Existing confirmed periods cannot be overwritten; only replace the provisional portion.
  if(!r.provisional)throw Error('기존 소속 기간과 겹칩니다.');
  if(r.from<from)periods.push({...r,to:(y-1)+'-12'});
  if(r.to>to)periods.push({...r,from:(y+1)+'-01'});
 }
 for(const p of candidates)if(ids.has(p.id))periods.push({person:p.id,from,to});
 next.membership_periods=periods;
 return validate(next);
}
function makeUI(doc,api){
 const $=x=>doc.getElementById(x),body=$('teamFeeBody'),year=$('teamFeeYear'),notice=$('teamFeeStatus');
 const carryButton=$('feeCarryRoster'),read=$('teamFeeRead'),save=$('teamFeeSave'),edit=$('feeEdit'),person=$('feePerson'),when=$('feeWhen'),start=$('feeStart'),amount=$('feeAmount'),memo=$('feeMemo'),preview=$('feePreview'),remove=$('feeRemove'),mode=$('feeMode');
 const now=()=>new Date(Date.now()+32400000).toISOString().slice(0,19);
 const money=n=>n.toLocaleString('ko-KR')+'원';
 const key=(y,m)=>y+'-'+String(m).padStart(2,'0');
 const label={paid:'납부',prepaid:'선납',unpaid:'미납',exempt:'면제',outside:'—',future:'예정',unknown:'미확정'};
 let c=null,model=null,revision=null,seq=0,pending=false,editing=null,dirty=false,stale=false;
 const current=()=>!!c&&api.current(c)&&$('teamFeeBackdrop').classList.contains('open');
 function node(tag,t,parent){const e=doc.createElement(tag);if(t!==null)e.textContent=t;parent.append(e);return e;}
 const roster=$('feeRosterList'),sections=$('feeSections'),rosterModes=['join','leave','return','order','carry'];
 const section=value=>rosterModes.includes(value)?'join':value==='global'?'exempt':value;
 let order=[],activeMode='payment',carryYear=null,carrySelected=new Set();
 const inYear=(id,y)=>model.data.membership_periods.some(r=>r.person===id&&!r.provisional&&r.from<=y+'-12'&&r.to>=y+'-01');
 function configure(){
  activeMode=mode.value;
  const tab=section(activeMode);
  for(const b of sections.children)b.setAttribute('aria-pressed',String(b.dataset.feeSection===tab));
  for(const opt of mode.options)opt.disabled=opt.hidden=section(opt.value)!==tab;
  mode.parentElement.hidden=tab==='payment';
  roster.hidden=tab!=='join';
  roster.replaceChildren();
  if(tab!=='join')return;
  if(activeMode==='order'){
   node('strong','전체 연도 공통 순서 · 화살표로 옮긴 뒤 저장하세요.',roster);
   order.forEach((id,i)=>{
    const row=node('div',null,roster);row.className='fee-entry';
    const name=model.data.members.find(p=>p.id===id).name;
    node('span',(i+1)+'. '+name,row);
    for(const by of [-1,1]){
     const b=node('button',by===-1?'↑':'↓',row);b.type='button';
     b.disabled=!order[i+by];b.setAttribute('aria-label',name+(by===-1?' 위로':' 아래로'));
     b.onclick=()=>{
      if(!current()||pending||stale||!order[i+by])return;
      [order[i],order[i+by]]=[order[i+by],order[i]];dirty=true;refresh();
      const target=roster.querySelectorAll('.fee-entry')[i+by];target?.scrollIntoView({block:'nearest'});
     };
    }
   });
  }else if(activeMode==='carry'){
   const y=Number(year.value),candidates=carryCandidates(model.data,y);
   if(carryYear!==y){carryYear=y;carrySelected=new Set(candidates.map(p=>p.id));}
   if(y===2026){roster.textContent='2027년 이후의 조회 연도를 선택하세요.';return;}
   node('strong',(y-1)+'년 12월 소속 직원 · '+candidates.length+'명',roster);
   node('div','전출 예정자는 체크를 해제하세요. 해당 연도에 이미 소속이 등록된 직원은 제외됩니다. 면제 여부는 별도로 설정하세요.',roster);
   if(!candidates.length){node('div','불러올 직원이 없습니다.',roster);return;}
   for(const p of candidates){
    const row=node('label',null,roster);row.className='fee-entry';
    const check=node('input',null,row);check.type='checkbox';check.style.width='auto';
    check.checked=carrySelected.has(p.id);check.disabled=pending||stale;check.value=String(p.id);
    node('span',p.name,row);
    check.onchange=()=>{
     if(!current()||pending||stale)return;
     if(check.checked)carrySelected.add(p.id);else carrySelected.delete(p.id);
     dirty=true;refresh();
    };
   }
  }else if(activeMode==='join')roster.textContent='처음 등록하는 직원만 추가하세요. 기존 직원은 직원 복귀를 선택하세요.';
  else{
   const ranges=model.data.membership_periods.filter(r=>r.person===Number(person.value)).sort((a,b)=>a.from.localeCompare(b.from));
   roster.textContent='등록 기간 · '+ranges.map(r=>r.from+' ~ '+r.to+(r.provisional?' (미확정)':'')).join(' / ');
  }
 }
 function changeMode(next){
  if(!current()||pending||stale||!model)return;
  if(dirty&&!api.confirm('저장하지 않은 입력을 취소하고 작업을 바꿀까요?')){mode.value=activeMode;return;}
  if(!current())return;
  const k=next==='carry'?year.value+'-01':year.value+now().slice(4,7);
  carryYear=null;carrySelected.clear();
  editing=null;dirty=false;memo.value=$('feeName').value='';
  order=model.data.members.map(p=>p.id);mode.value=next;
  start.value=k;$('feeEnd').value=year.value+'-12';amount.value=RATE;when.value=now().slice(0,16);
  refresh();
 }
 for(const b of sections.children)b.onclick=()=>{if(section(activeMode)!==b.dataset.feeSection)changeMode(b.dataset.feeSection);};
 function reset(){roster.replaceChildren();order=[];carryYear=null;carrySelected.clear();
  seq++;c=model=revision=editing=null;pending=dirty=stale=false;
  memo.value=when.value=start.value=amount.value=$('feeName').value='';
  year.value='2026';body.replaceChildren();person.replaceChildren();notice.textContent=preview.textContent='';
  edit.hidden=true;save.hidden=remove.hidden=true;carryButton.disabled=read.disabled=year.disabled=true;
 }
 function sync(){
  if(c&&!current()){reset();api.close();return;}
  read.disabled=!current()||pending;
  edit.disabled=remove.disabled=read.disabled||stale||!model;save.disabled=edit.disabled||preview.dataset.bad==='yes';
  year.disabled=read.disabled||!model;
  carryButton.disabled=year.disabled||stale||Number(year.value)<2027;
 }
 function open(ctx){reset();c=ctx;sync();void transfer(false);}
 function render(){
  body.replaceChildren();if(!current()||!model)return;
  const y=Number(year.value),s=model.summary(y);
  node('p','기준일 '+model.data.source_as_of.slice(0,10)+' · 월 10,000원',body);
  node('strong','대상 '+money(s.due)+' · 납부 '+money(s.covered)+' · 미납 '+money(s.overdue)+' · 예정 '+money(s.scheduled),body);
  node('p','해당 연도 입금 '+money(s.received)+' · 소속 미확정 선납 '+money(s.provisionalPrepaid),body);
  root.WorkmoaTeamFeeOverview.showArrears(body,model.data.members.map(p=>({...p,arrears:model.arrears(p.id,y),months:Array.from({length:12},(_,i)=>model.status(p.id,key(y,i+1)))})),y,s.overdue,(id,k,value)=>{
   if(!choose(id,k,null))return;
   amount.value=value;dirty=true;refresh();
  });
  const info=node('div',null,body);info.className='fee-exempt-info';
  const annual=k=>k.startsWith(y+'-');
  function exemptionButton(line,k,id,text){
   const b=node('button',text,line);b.type='button';b.title='면제 설정 열기';
   b.onclick=()=>{
    if(!current()||pending||stale||(dirty&&!api.confirm('입력 중인 내용을 취소하고 면제 설정을 열까요?'))||!current())return;
    editing=null;dirty=false;memo.value='';mode.value=id?'exempt':'global';
    if(id)person.value=String(id);
    start.value=k;refresh();edit.scrollIntoView({block:'nearest'});
   };
  }
  const balance=node('div','이월 대기금 (전체 기간) '+money(model.waiting),info);
  for(const x of model.moves){
   if(x.to&&!annual(x.from)&&!annual(x.to))continue;
   const name=model.data.members.find(p=>p.id===x.tx.person).name;
   const b=node('button',name+' · '+x.from+' → '+(x.to||'대기')+' · '+money(RATE),balance);
   b.type='button';b.onclick=()=>choose(x.tx.person,x.from,x.tx);
  }
  const all=node('div','전체 면제  ',info),individual=node('div','개인 면제  ',info);
  for(const k of model.data.global_exempt_months.filter(annual).sort())exemptionButton(all,k,null,Number(k.slice(5))+'월');
  for(const x of model.data.individual_exemptions.filter(x=>annual(x.month))){
   const name=model.data.members.find(m=>m.id===x.person).name;
   exemptionButton(individual,x.month,x.person,Number(x.month.slice(5))+'월 · '+name);
  }
  for(const line of [all,individual])if(!line.childElementCount)line.append('없음');
  for(const p of model.data.members.filter(p=>!inYear(p.id,y))){
   const seen=new Set();
   for(let i=1;i<=12;i++){
    const tx=model.transaction(p.id,key(y,i));
    if(!tx||seen.has(tx.id))continue;seen.add(tx.id);
    const assigned=model.applied.get(tx.id).filter(annual);
    const b=node('button',p.name+' · 소속 미확정 선납 '+assigned.join(', ')+' · '+money(assigned.length*RATE),info);
    b.type='button';b.onclick=()=>choose(p.id,tx.start,tx);
   }
  }
  if(!model.data.members.some(p=>inYear(p.id,y))){node('p',y+'년 소속 명단이 없습니다.',body);return;}
  node('p','미납 칸에서 입금을 등록하고 노란 칸에서 수정할 수 있어요.',body);
  const sc=node('div',null,body);sc.style.overflowX='auto';
  const table=node('table',null,sc);table.className='team-fee-grid';
  const h=node('tr',null,node('thead',null,table));node('th','성명',h);
  for(let i=1;i<=12;i++)node('th',i+'월',h);
  const rows=node('tbody',null,table);
  const visible=model.data.members.filter(p=>inYear(p.id,y)),fullMonths=new Set(model.data.global_exempt_months);
  for(const [ri,p] of visible.entries()){
   const row=node('tr',null,rows);node('th',p.name,row);
   for(let i=1;i<=12;i++){
    const k=key(y,i);
    if(fullMonths.has(k)){
     if(ri===0)root.WorkmoaTeamFeeOverview.renderFullExempt(doc,node('td',null,row),i,visible.length);
     continue;
    }
    const st=model.status(p.id,k),tx=model.transaction(p.id,k),td=node('td',null,row);td.dataset.status=st;
    if(!tx&&!['unpaid','future'].includes(st)){td.textContent=label[st];continue;}
    let span=1;
    if(tx)while(i+span<=12&&model.transaction(p.id,key(y,i+span))===tx)span++;
    td.colSpan=span;i+=span-1;
    const used=tx?model.applied.get(tx.id):[];
    const b=node('button',tx?null:label[st]+' +',td);
    let accessible=b.textContent;
    if(tx){
     const date=tx.date.slice(5).replace('-','.'),amount=money(tx.amount);
     const details=(used.some(m=>model.status(p.id,m)==='prepaid')?' · 선납':'')+(used.at(-1)>key(y,12)?' (~'+used.at(-1)+')':'')+(used.length*RATE<tx.amount?' · 대기 '+money(tx.amount-used.length*RATE):'')+(span<used.length?' · 이 칸 '+money(span*RATE):'');
     const stamp=node('span',null,b);stamp.className='fee-payment-stamp';
     node('span',date,stamp);stamp.append(' ');node('span',tx.time,stamp);
     node('strong',amount,b).className='fee-payment-amount';
     if(details)node('small',details.replace(/^ · /,''),b).className='fee-payment-detail';
     accessible=date+' '+tx.time+' '+amount+details;
    }
    b.type='button';b.setAttribute('aria-label',p.name+' '+k+' '+accessible);
    b.onclick=()=>choose(p.id,k,tx);
   }
  }
 }
 function choose(id,k,tx,force=false){
  if(!force&&(!current()||pending||stale||(dirty&&!api.confirm('저장하지 않은 입력을 취소할까요?'))))return;
  if(!current())return;
  editing=tx||null;mode.value='payment';person.value=String(id);start.value=tx?.start||k;
  when.value=tx?tx.date+'T'+tx.time:now().slice(0,16);amount.value=tx?.amount||RATE;memo.value=tx?.memo||'';$('feeName').value='';
  dirty=false;refresh();if(!force)edit.scrollIntoView({block:'nearest'});return true;
 }
 function plan(deleting=false){
  const d=structuredClone(model.data),pid=Number(person.value),k=mode.value==='carry'?year.value+'-01':start.value,stamp=now();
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
    if(editing&&editing.person===pid&&editing.start===k&&editing.amount===n*RATE)months.push(...editing.months);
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
  }else if(mode.value==='carry'){
   const y=Number(year.value),selected=carryCandidates(d,y).filter(p=>carrySelected.has(p.id));
   if(!selected.length)fail(y===2026?'2027년 이후의 조회 연도를 선택하세요.':'등록할 전년도 직원을 선택하세요.');
   d.membership_periods=carryRoster(d,y,selected.map(p=>p.id)).data.membership_periods;
   desc=y+'년 1~12월 소속 일괄 등록 · '+selected.length+'명 · '+selected.map(p=>p.name).join(', ')+' · 기존 납부 기록 및 면제 설정 유지';
  }else if(mode.value==='order'){
   if(order.every((id,i)=>d.members[i].id===id))fail('변경할 직원을 위아래로 옮겨 주세요.');
   d.members=order.map(id=>d.members.find(p=>p.id===id));
   desc='전체 연도 명단 순서 변경 · '+d.members.map(p=>p.name).join(' → ');
  }else if(mode.value==='leave'){
   const r=d.membership_periods.find(r=>r.person===pid&&!r.provisional&&r.from<=k&&r.to>=k);
   if(!r)fail('등록된 소속 기간 안에서 마지막 소속월을 지정하세요.');
   if(k===r.to)fail('이미 '+k+'까지로 등록되어 있어요.');
   const later=a=>a>k&&a<=r.to;
   const conflict=d.transactions.filter(t=>t.person===pid).flatMap(t=>t.months.filter(later));
   if(conflict.length)fail('전출 후 입금 내역이 있어요. 해당 월을 먼저 확인하세요. '+conflict.join(', '));
   if(d.individual_exemptions.some(x=>x.person===pid&&later(x.month)))fail('전출 이후의 개인 면제를 먼저 해제하세요.');
   desc=name+' · 마지막 소속월 '+k+' · '+r.from+' ~ '+r.to+' 기간만 단축';
   r.to=k;
  }else if(mode.value==='join'||mode.value==='return'){
   const to=$('feeEnd').value;
   if(!month(to)||to<k)fail('소속 종료월을 확인하세요.');
   let id=pid;
   if(mode.value==='join'){
    name=$('feeName').value.trim();if(!name)fail('신규 직원 이름을 입력하세요.');
    if(d.members.some(p=>p.name===name))fail('이미 등록된 이름입니다. 직원 복귀를 선택하세요.');
    id=Math.max(0,...d.members.map(p=>p.id))+1;d.members.push({id,name});
   }
   if(!name)fail('직원을 선택하세요.');
   if(d.membership_periods.some(r=>r.person===id&&!r.provisional&&r.from<=to&&r.to>=k))fail('기존 소속 기간과 겹칩니다.');
   const periods=[];
   for(const r of d.membership_periods){
    if(r.person!==id||r.to<k||r.from>to){periods.push(r);continue;}
    if(r.from<k||r.to>to)fail('미확정 기간 전체를 포함해 주세요.');
   }
   d.membership_periods=[...periods,{person:id,from:k,to}];desc=name+' · '+k+' ~ '+to+(mode.value==='join'?' 직원 추가':' 복귀 등록');
  }else if(mode.value==='global'){
   const all=d.global_exempt_months,index=all.indexOf(k);
   const active=d.membership_periods.filter(r=>!r.provisional&&r.from<=k&&r.to>=k&&!d.individual_exemptions.some(x=>x.person===r.person&&x.month===k)).length;
   if(index>=0){
    all.splice(index,1);
    desc=k+' 전체 면제 해제 · '+(active?'납부 대상 '+active+'명 ('+money(active*RATE)+')':'등록된 소속이 없어 해제 후에도 납부 대상은 0명입니다. 필요하면 소속 기간을 추가하세요.');
   }else{
    all.push(k);all.sort();
    desc=k+' 전체 면제 등록 · 현재 소속 '+active+'명 · 나중에 이 달에 추가한 직원도 면제됩니다.';
   }
  }else{
   if(d.global_exempt_months.includes(k))fail('전원 면제월입니다.');

   if(!d.membership_periods.some(r=>r.person===pid&&!r.provisional&&r.from<=k&&r.to>=k))fail('소속이 확정된 달을 선택하세요.');
   const a=d.individual_exemptions,idx=a.findIndex(x=>x.person===pid&&x.month===k);
   if(idx<0)a.push({person:pid,month:k,reason:memo.value.trim()||'개인 면제'});else a.splice(idx,1);
   desc=name+' · '+k+(idx<0?' 면제 등록':' 면제 해제');
  }
  const next=validate(d);
  const route=x=>x.tx.person+'|'+x.from;
  const before=new Map(model.moves.map(x=>[route(x),x])),after=new Map(next.moves.map(x=>[route(x),x]));
  const details=[];
  for(const id of new Set([...before.keys(),...after.keys()])){
   const old=before.get(id),fresh=after.get(id);
   if(old?.to===fresh?.to)continue;
   const {tx,from}=fresh||old,who=d.members.find(p=>p.id===tx.person).name;
   details.push(who+' '+from+' → '+(fresh?(fresh.to||'대기'):(next.transaction(tx.person,from)?'원래 월 복원':'배정 해제')));
  }
  if(details.length)desc+=' · 1건당 10,000원 · '+details.join(' / ')+' · 변경 후 대기금 '+money(next.waiting);
  if(!deleting&&mode.value==='payment'&&editing){
   const used=next.applied.get(editing.id);
   desc+=' · 실제 적용 '+(used.join(', ')||'없음')+' · 대기 '+money(next.moves.filter(x=>x.tx.id===editing.id&&!x.to).length*RATE);
  }
  return {next,desc};
 }
 function refresh(){
  configure();
  const pay=mode.value==='payment',join=mode.value==='join',all=mode.value==='global',list=section(mode.value)==='join';
  const isExempt=all?model.data.global_exempt_months.includes(start.value):model.data.individual_exemptions.some(x=>x.person===Number(person.value)&&x.month===start.value);
  person.parentElement.hidden=all||join||['order','carry'].includes(mode.value);
  start.parentElement.hidden=['order','carry'].includes(mode.value);
  $('feeStartLabel').textContent=mode.value==='leave'?'마지막 소속월':pay||list?'시작월':'면제 대상월';
  $('feeNew').hidden=!pay;
  for(const e of [when,amount])e.parentElement.hidden=!pay;
  $('feeEnd').parentElement.hidden=!join&&mode.value!=='return';$('feeName').parentElement.hidden=!join;
  memo.parentElement.hidden=list||all||(!pay&&isExempt);remove.hidden=!pay||!editing;
  save.textContent=pay?(editing?'입금 수정':'입금 등록'):list?({join:'직원 추가',leave:'전출 등록',return:'복귀 등록',order:'순서 저장',carry:'선택 직원 일괄 등록'})[mode.value]:(all?'전체':'개인')+(isExempt?' 면제 해제':' 면제 등록');
  try{preview.textContent=plan().desc;preview.dataset.bad='no';}
  catch(e){preview.textContent=e.message==='TEAM_FEE_INVALID_DATA'?'입력값을 확인하세요.':e.message;preview.dataset.bad='yes';}
  save.disabled=pending||stale||preview.dataset.bad==='yes';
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
  if(write&&!api.confirm(change.desc+'\n'+(deleting?'이 입금 전체를 삭제할까요?':'저장할까요?')))return;
  if(!write&&dirty&&!api.confirm('입력 중인 내용을 지우고 다시 불러올까요?'))return;
  if(!current())return;
  if(write&&!api.writeReady()){notice.textContent='화면 동기화 후 다시 저장하세요.';return;}
  const priorMode=mode.value,previousYear=year.value;
  const n=++seq;pending=true;sync();notice.textContent=write?'저장 중…':'조회 중…';
  try{
   const res=write?await api.write(c,revision,change.next.data):await api.read(c);
   if(n!==seq||!current())return;
   if(!res||typeof res.revision!=='string'||!res.revision)throw Error();
   model=write?change.next:validate(res.payload);
   revision=res.revision;stale=false;
   const k=write?['order','carry'].includes(priorMode)?previousYear+'-01':start.value:now().slice(0,7);
   year.value=k.slice(0,4);show(write?Number(person.value):null,k);
   if(write&&priorMode!=='payment'){
    mode.value=priorMode;order=model.data.members.map(p=>p.id);
    if(priorMode==='carry'){carryYear=Number(previousYear);carrySelected.clear();}
    refresh();
   }
   notice.textContent=write?'저장 완료 · '+change.desc:'조회 완료 · 입금 내역을 선택하거나 새로 등록하세요.';
   if(write)api.changed();
  }catch(e){
   if(n!==seq||!current())return;
   const msg=String(e?.message||e);
   {
    roster.replaceChildren();order=[];stale=true;model=revision=editing=null;body.replaceChildren();edit.hidden=save.hidden=remove.hidden=true;
    person.replaceChildren();preview.textContent=memo.value=$('feeName').value='';dirty=false;
    notice.textContent=msg.includes('STALE_TEAM_FEE_LEDGER')?'다른 화면에서 변경됐어요. 최신 장부를 다시 불러오세요.':write?'저장 결과를 확인하지 못했어요. 장부를 다시 불러오세요.':'조회 실패 · 로그인 상태와 권한을 확인하세요.';
   }
  }finally{if(n===seq){pending=false;sync();}}
 }
 carryButton.onclick=()=>changeMode('carry');
 read.onclick=()=>void transfer(false);save.onclick=()=>void transfer(true);remove.onclick=()=>void transfer(true,true);
 year.onchange=()=>{
  if(!current()||!model)return;
  if(activeMode==='carry'){
   if(dirty&&!api.confirm('선택한 명단을 취소하고 조회 연도를 바꿀까요?')){year.value=String(carryYear);return;}
   if(!current())return;
   dirty=false;carryYear=null;carrySelected.clear();start.value=year.value+'-01';$('feeEnd').value=year.value+'-12';refresh();
  }else if(!dirty&&!editing){start.value=year.value+start.value.slice(4);$('feeEnd').value=year.value+'-12';refresh();}
  render();sync();
 };
 edit.oninput=e=>{if(e.target!==mode&&!roster.contains(e.target)&&current()&&model){dirty=true;refresh();}};
 mode.onchange=()=>changeMode(mode.value);
 $('feeNew').onclick=()=>choose(Number(person.value),year.value+now().slice(4,7),null);
 return Object.freeze({open,reset,sync,busy:()=>pending,dirty:()=>dirty});
}
const api=Object.freeze({validate,carryCandidates,carryRoster,makeUI});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.WorkmoaTeamFeeReview=api;
})(globalThis);
