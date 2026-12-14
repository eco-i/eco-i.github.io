/* Read-only team fee overview. No write actions, no persistent cache. */
(function(root){
'use strict';
const labels={paid:'납부',unpaid:'미납',exempt:'X',outside:'—',prepaid:'선납',future:'예정',unknown:'미확정'};
const states=new Set(Object.keys(labels)),money=n=>n.toLocaleString('ko-KR')+'원';
function normalize(x,y){
 if(!x||x.year!==y||!Array.isArray(x.rows)||x.rows.length>100||typeof x.as_of!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.as_of)||!Number.isFinite(Date.parse(x.as_of+'T00:00:00Z'))||new Date(x.as_of+'T00:00:00Z').toISOString().slice(0,10)!==x.as_of)throw Error('TEAM_FEE_INVALID_OVERVIEW');
 const seen=new Set(),rows=x.rows.map(r=>{
  if(!r||!Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.length>80||/[\u0000-\u001f\u007f]/.test(r.name)||!Array.isArray(r.months)||r.months.length!==12||r.months.some(s=>!states.has(s)))throw Error('TEAM_FEE_INVALID_OVERVIEW');
  seen.add(r.id);return {name:r.name,months:[...r.months]};
 });
 let due=0,paid=0,unpaid=0,scheduled=0,prepaid=0;
 for(const r of rows)for(const s of r.months){
  if(['paid','unpaid','future'].includes(s))due+=10000;
  if(s==='paid')paid+=10000;else if(s==='unpaid')unpaid+=10000;else if(s==='future')scheduled+=10000;else if(s==='prepaid')prepaid+=10000;
 }
 return {as_of:x.as_of,rows,due,paid,unpaid,scheduled,prepaid};
}
function makeUI(doc,api){
 const $=s=>doc.getElementById(s),year=$('teamFeeOverviewYear'),body=$('teamFeeOverviewBody'),status=$('teamFeeOverviewStatus');
 let seq=0,ctx=null,healthy=false;
 function reset(){seq++;ctx=null;healthy=false;body.replaceChildren();status.textContent='';}
 function sync(){if(ctx&&!api.current(ctx))reset();}
 function node(tag,t,parent){const e=doc.createElement(tag);if(t!==undefined)e.textContent=t;if(parent)parent.append(e);return e;}
 function render(m){
  node('p','기준일 '+m.as_of+' · 월 팀비 10,000원',body);
  node('p','납부 '+money(m.paid)+' · 미납 '+money(m.unpaid)+' · 예정 '+money(m.scheduled)+' · 선납 '+money(m.prepaid),body);
  const sc=node('div',undefined,body);sc.className='team-fee-scroll';
  const table=node('table',undefined,sc);table.className='team-fee-grid';
  const h=node('tr',undefined,node('thead',undefined,table));node('th','성명',h);for(let i=1;i<=12;i++)node('th',i+'월',h);
  const tbody=node('tbody',undefined,table);
  for(const r of m.rows){const tr=node('tr',undefined,tbody);node('th',r.name,tr);for(const s of r.months){const td=node('td',labels[s],tr);td.dataset.status=s;}}
  node('p','납부 · 미납 · X 면제 · — 소속 외 · 예정 · 선납 · 미확정',body);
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
const api=Object.freeze({normalize,makeUI});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.WorkmoaTeamFeeOverview=api;
})(globalThis);
