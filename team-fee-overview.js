/* Read-only team fee overview. No write actions, no persistent cache. */
(function(root){
'use strict';
const labels={paid:'납부',unpaid:'미납',exempt:'X',outside:'—',prepaid:'선납',future:'예정',unknown:'미확정'};
const states=new Set(Object.keys(labels)),money=n=>n.toLocaleString('ko-KR')+'원';
function normalize(x,y){
 if(!x||x.year!==y||!Array.isArray(x.rows)||x.rows.length>100||typeof x.as_of!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.as_of)||!Number.isFinite(Date.parse(x.as_of+'T00:00:00Z'))||new Date(x.as_of+'T00:00:00Z').toISOString().slice(0,10)!==x.as_of)throw Error('TEAM_FEE_INVALID_OVERVIEW');
 const seen=new Set(),rows=x.rows.map(r=>{
  if(!r||!Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.length>80||/[\u0000-\u001f\u007f]/.test(r.name)||!Array.isArray(r.months)||r.months.length!==12||r.months.some(s=>!states.has(s)))throw Error('TEAM_FEE_INVALID_OVERVIEW');
  const groups=Array(12).fill(null);
  if(!Array.isArray(r.payments)||r.payments.length>12)throw Error('BAD_PAYMENTS');
  for(const t of r.payments){
   if(!t||!/^\d{4}-\d\d-\d\d$/.test(t.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.time)||!Array.isArray(t.months)||!t.months.length||t.months.length>120||!Number.isSafeInteger(t.waiting??0)||(t.waiting??0)<0||(t.waiting??0)%10000!==0||t.amount!==10000*t.months.length+(t.waiting??0))throw Error('BAD_PAYMENT');
   const group={waiting:t.waiting??0,moves:Object.entries(t.moves||{}).filter(([a,b])=>/^\d{4}-\d{2}$/.test(a)&&t.months.includes(b)),date:t.date,time:t.time,amount:t.amount,months:t.months};
   let prev='';
   for(const k of t.months){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(k)||k<=prev)throw Error('BAD_MONTH');prev=k;
    if(+k.slice(0,4)!==y)continue;
    const i=+k.slice(5)-1;
    if(groups[i]||!['paid','prepaid'].includes(r.months[i]))throw Error('BAD_GROUP');
    groups[i]=group;
   }
  }
  if(r.months.some((s,i)=>['paid','prepaid'].includes(s)&&!groups[i]))throw Error('MISSING_PAYMENT');
  if(!Number.isSafeInteger(r.waiting??0)||(r.waiting??0)<0||(r.waiting??0)%10000!==0)throw Error('BAD_CREDIT');const arrears=r.arrears??[];
  if(!Array.isArray(arrears)||arrears.length>108||arrears.some((k,i)=>typeof k!=='string'||!/^20[23]\d-(0[1-9]|1[0-2])$/.test(k)||k<'2026-01'||k>=y+'-01'||k>x.as_of.slice(0,7)||(i&&k<=arrears[i-1])))throw Error('BAD_ARREARS');
  seen.add(r.id);return {arrears,waiting:r.waiting??0,name:r.name,months:[...r.months],groups};
 });
 let due=0,paid=0,unpaid=0,scheduled=0,prepaid=0;
 for(const r of rows)for(const s of r.months){
  if(['paid','unpaid','future'].includes(s))due+=10000;
  if(s==='paid')paid+=10000;else if(s==='unpaid')unpaid+=10000;else if(s==='future')scheduled+=10000;else if(s==='prepaid')prepaid+=10000;
 }
 return {as_of:x.as_of,rows,due,paid,unpaid,scheduled,prepaid};
}
function showArrears(body,rows,year,current,select){
 const total=rows.reduce((sum,r)=>sum+r.arrears.length*10000,0);
 if(!total)return;
 const doc=body.ownerDocument,box=doc.createElement('section');box.className='fee-arrears';body.append(box);
 const title=doc.createElement('strong');title.textContent='이전 연도 미납 '+money(total);box.append(title);
 const summary=doc.createElement('div');summary.textContent=year+'년 미납 '+money(current)+' · 누적 미납 '+money(total+current);box.append(summary);
 for(const r of rows){
  const groups=[];
  for(const k of r.arrears){
   const last=groups.at(-1);
   if(last&&last[0].slice(0,4)===k.slice(0,4)&&Number(last.at(-1).slice(5))+1===Number(k.slice(5)))last.push(k);
   else groups.push([k]);
  }
  for(const g of groups){
   const line=doc.createElement('div'),start=g[0],end=g.at(-1);
   line.textContent=r.name+' · '+start.slice(0,4)+'년 '+Number(start.slice(5))+(start===end?'':'~'+Number(end.slice(5)))+'월 · '+money(g.length*10000);
   if(select){
    const btn=doc.createElement('button');btn.type='button';btn.textContent='납부 등록';
    btn.onclick=()=>select(r.id,start,g.length*10000);line.append(btn);
   }
   box.append(line);
  }
 }
}
function makeUI(doc,api){
 const $=s=>doc.getElementById(s),year=$('teamFeeOverviewYear'),body=$('teamFeeOverviewBody'),status=$('teamFeeOverviewStatus');
 year.value=String(Math.min(2035,Math.max(2026,new Date(Date.now()+32400000).getUTCFullYear())));
 let seq=0,ctx=null,healthy=false;
 function reset(){seq++;ctx=null;healthy=false;body.replaceChildren();status.textContent='';}
 function sync(){if(ctx&&!api.current(ctx))reset();}
 function node(tag,t,parent){const e=doc.createElement(tag);if(t!==undefined)e.textContent=t;if(parent)parent.append(e);return e;}
 function render(m){
  node('p','기준일 '+m.as_of+' · 월 팀비 10,000원',body);
  node('p','납부 '+money(m.paid)+' · 미납 '+money(m.unpaid)+' · 예정 '+money(m.scheduled)+' · 선납 '+money(m.prepaid),body);
  showArrears(body,m.rows,Number(year.value),m.unpaid);
  const balances=m.rows.filter(r=>r.waiting);
  if(balances.length)node('p','이월 대기금 (전체 기간) · '+balances.map(r=>r.name+' '+money(r.waiting)).join(' / '),body);
  const sc=node('div',undefined,body);sc.className='team-fee-scroll';
  const table=node('table',undefined,sc);table.className='team-fee-grid';
  const h=node('tr',undefined,node('thead',undefined,table));node('th','성명',h);for(let i=1;i<=12;i++)node('th',i+'월',h);
  const tbody=node('tbody',undefined,table);
  for(const r of m.rows){const tr=node('tr',undefined,tbody);node('th',r.name,tr);for(let i=0;i<12;){
   const g=r.groups[i],s=r.months[i],td=node('td',undefined,tr);td.dataset.status=s;
   if(!g){td.textContent=labels[s];i++;continue;}
   let end=i+1;while(end<12&&r.groups[end]===g)end++;
   td.colSpan=end-i;td.className='fee-payment';
   const d=new Date(g.date+'T00:00:00Z'),weekday='일월화수목금토'[d.getUTCDay()];
   const prefix=g.date.slice(0,4)===year.value?'':g.date.slice(0,4)+'.';
   node('span',prefix+(d.getUTCMonth()+1)+'. '+d.getUTCDate()+'.('+weekday+')',td);
   node('span',g.time,td);node('b',money(g.amount),td);
   if(g.waiting||g.months.length!==end-i)node('small','이 칸 '+money(10000*(end-i))+(g.waiting?' · 대기 '+money(g.waiting):''),td);
   for(const [from,to] of g.moves)if(+to.slice(0,4)===Number(year.value)&&+to.slice(5)>i&&+to.slice(5)<=end)node('small',from+'분 이월',td);
   if(g.months.length!==end-i){
    const ranges=[];let last;
    for(const k of g.months){
     const n=+k.slice(0,4)*12+Number(k.slice(5));
     if(n===last+1)ranges.at(-1)[1]=k;else ranges.push([k,k]);last=n;
    }
    node('small','전체 '+ranges.map(([a,b])=>a===b?a:a+'~'+b).join(', ')+(g.months.at(-1)>m.as_of.slice(0,7)?' · 선납 포함':''),td);
   }else if(r.months.slice(i,end).includes('prepaid'))node('small','선납',td);
   i=end;
  }}
 }
 async function load(){
  reset();if(!api.ready())return false;
  const c=api.context(),n=seq,y=Number(year.value);ctx=c;
  status.textContent='팀비 현황 조회 중…';
  try{
   const raw=await api.read(c,y);if(n!==seq||!api.current(c)||Number(year.value)!==y)return false;
   if(raw===null){status.textContent='등록된 팀비 현황이 없습니다.';healthy=true;return true;}
   const m=normalize(raw,y);render(m);status.textContent='';healthy=true;return true;
  }catch(_){if(n===seq&&api.current(c))status.textContent='팀비 현황을 불러오지 못했습니다. 조회 권한 또는 서버 연결을 확인해 주세요.';return false;}
 }
 year.addEventListener('change',()=>void load());$('teamFeeOverviewRetry').addEventListener('click',()=>void load());
 return Object.freeze({load,reset,sync,healthy:()=>healthy&&!!ctx&&api.current(ctx)});
}
const api=Object.freeze({normalize,makeUI,showArrears});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.WorkmoaTeamFeeOverview=api;
})(globalThis);
