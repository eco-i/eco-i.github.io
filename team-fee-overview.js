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
  seen.add(r.id);return {inYear:r.in_year!==false,arrears,waiting:r.waiting??0,name:r.name,months:[...r.months],groups};
 });
 let due=0,paid=0,unpaid=0,scheduled=0,prepaid=0;
 for(const r of rows)for(const s of r.months){
  if(['paid','unpaid','future'].includes(s))due+=10000;
  if(s==='paid')paid+=10000;else if(s==='unpaid')unpaid+=10000;else if(s==='future')scheduled+=10000;else if(s==='prepaid')prepaid+=10000;
 }
 const a=x.deposit;
 const account=a&&typeof a.bank==='string'&&typeof a.holder==='string'&&/^[0-9-]{8,24}$/.test(a.number)?a.bank+' '+a.number+' ('+a.holder+')':'';
 return {account,as_of:x.as_of,rows,due,paid,unpaid,scheduled,prepaid};
}
// Global exemption is explicit in admin data; the read-only RPC exposes per-person statuses.
function fullExemptMonths(rows){
 const visible=rows.filter(r=>r.inYear);
 return new Set(Array.from({length:12},(_,i)=>i).filter(i=>visible.length>0&&visible.every(r=>r.months[i]==='exempt')));
}
function renderFullExempt(doc,td,month,rowCount){
 td.rowSpan=rowCount;td.dataset.status='exempt';td.dataset.fullExempt='true';td.className='fee-full-exempt';
 const label=doc.createElement('div');label.className='fee-full-exempt-label';td.append(label);
 const title=doc.createElement('strong');title.textContent='전체 면제';label.append(title);
 if(month===1||month===7){const reason=doc.createElement('small');reason.textContent='정기 인사발령에 따른 면제';label.append(reason);}
}
function arrearsReport(rows,year){
 const people=[];let previous=0,current=0,months=0;
 for(const r of rows){
  const keys=[...new Set([...(r.arrears||[]),...(r.months||[]).flatMap((state,i)=>state==='unpaid'?[year+'-'+String(i+1).padStart(2,'0')]:[])])].sort();
  if(!keys.length)continue;
  const groups=[];
  for(const k of keys){
   const last=groups.at(-1);
   if(last&&last[0].slice(0,4)===k.slice(0,4)&&Number(last.at(-1).slice(5))+1===Number(k.slice(5)))last.push(k);
   else groups.push([k]);
   if(k<year+'-01')previous+=10000;else current+=10000;
  }
  months+=keys.length;
  people.push({id:r.id,name:r.name,months:keys.length,amount:keys.length*10000,first:keys[0],groups:groups.map(g=>({start:g[0],count:g.length,label:g[0].slice(0,4)+'년 '+Number(g[0].slice(5))+(g.length===1?'':'~'+Number(g.at(-1).slice(5)))+'월 · '+money(g.length*10000)}))});
 }
 people.sort((a,b)=>b.months-a.months||a.first.localeCompare(b.first));
 return {people,months,previous,current,total:previous+current};
}
function showArrears(body,rows,year,current,select){
 const report=arrearsReport(rows,year);
 if(!report.total)return;
 const doc=body.ownerDocument,box=doc.createElement('section');box.className='fee-arrears';body.append(box);
 function node(tag,cls,label,parent=box){const e=doc.createElement(tag);e.className=cls;e.textContent=label;parent.append(e);return e;}
 node('strong','fee-arrears-title','누적 미납 현황');
 node('strong','fee-arrears-total',money(report.total));
 node('p','fee-arrears-count','미납 직원 '+report.people.length+'명 · 미납 '+report.months+'개월');
 node('p','fee-arrears-summary','이전 연도 미납 '+money(report.previous)+' · '+year+'년 미납 '+money(report.current)+' · 누적 미납 '+money(report.total));
 for(const r of report.people){
  const item=node('div','fee-arrears-person','');
  node('strong','fee-arrears-person-title',r.name+' · '+r.months+'개월 · '+money(r.amount),item);
  for(const g of r.groups){
   const line=node('div','fee-arrears-period',g.label,item);
   if(select){
    const btn=node('button','', '납부 등록',line);btn.type='button';
    btn.onclick=()=>select(r.id,g.start,g.count*10000);
   }
  }
 }
}
// Render the complete annual grid locally, independent of viewport width and scroll.
function photoStamp(ms){
 const kst=new Date(ms+9*60*60*1000),iso=kst.toISOString();
 const date=iso.slice(0,10),time=iso.slice(11,16);
 return {label:date.replaceAll('-','. ')+'.('+'일월화수목금토'[kst.getUTCDay()]+') '+time,file:date+'_'+time.replace(':','')};
}
function makePhoto(doc,body,m,y,stamp){
 const canvas=doc.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('CANVAS');
 const width=2184,pad=48,nameWidth=192,monthWidth=158,ink='#153149',teal='#075f61';
 const font=(size,bold)=>{ctx.font=(typeof bold==='number'?bold:bold?700:500)+' '+size+'px "Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo",sans-serif';};
 function wrap(value,max,size,bold=false){
  font(size,bold);const out=[];let line='';
  for(const char of value){
   if(line&&ctx.measureText(line+char).width>max){out.push(line);line='';}
   line+=char;
  }
  if(line)out.push(line);return out;
 }
 // Keep actual month positions when a cell spans several people.
 const occupied=Array(12).fill(0);
 const rows=Array.from(body.querySelectorAll('tbody tr'),(tr,rowIndex)=>{
  let column=0,h=84;
  const cells=Array.from(tr.cells,(td,i)=>{
   if(i)while(occupied[column]>rowIndex)column++;
   const x=i?pad+nameWidth+column*monthWidth:pad,w=i?td.colSpan*monthWidth:nameWidth,st=td.dataset.status;
   const full=td.dataset.fullExempt==='true',rowSpan=td.rowSpan||1;
   if(i){for(let c=column;c<column+td.colSpan;c++)occupied[c]=rowIndex+rowSpan;column+=td.colSpan;}
   const group=td.classList.contains('fee-payment'),lines=[];
   const add=(t,size,bold=false,color=ink)=>wrap(t,w-16,size,bold).forEach(txt=>lines.push({txt,size,bold,color}));
   if(group){
    const [date,time,amount]=td.querySelectorAll('span,b');
    // Keep identical type sizes, weights and colors regardless of cell width.
    const dateStyle={size:20,bold:400,color:'#374151'},amountStyle={size:22,bold:true,color:'#563710'};
    const dateRun={txt:date.textContent,...dateStyle},timeRun={txt:time.textContent,...dateStyle},amountRun={txt:amount.textContent,...amountStyle};
    const single=r=>add(r.txt,r.size,r.bold,r.color);
    function inline(runs){
     const gap=12;
     const measured=runs.map(r=>{font(r.size,r.bold);return {...r,width:ctx.measureText(r.txt).width};});
     const width=measured.reduce((n,r)=>n+r.width,0)+gap*(runs.length-1);
     if(width>w-16)return false;
     lines.push({runs:measured,width,gap,size:Math.max(...runs.map(r=>r.size))});return true;
    }
    if(!(td.colSpan>=3&&inline([dateRun,timeRun,amountRun]))){
     if(!(td.colSpan>=2&&inline([dateRun,timeRun]))){single(dateRun);single(timeRun);}
     single(amountRun);
    }
    for(const e of td.querySelectorAll('small'))add(e.textContent,18,false,'#873f13');
   }else if(full){
    add('전체 면제',24,true,'#374151');
    const reason=td.querySelector('small');if(reason)add(reason.textContent,20,false,'#4b5563');
   }else add(st==='exempt'?'면제':td.textContent,i?21:24,true,st==='unpaid'?'#991b1b':st==='outside'||st==='unknown'?'#677a88':ink);
   const lh=lines.reduce((n,l)=>n+l.size+7,0);
   if(rowSpan===1)h=Math.max(h,lh+24);
   return {x,w,lines,lh,rowSpan,full,bg:full?'#eef2f5':!i?'#eaf2f7':group?'#ffedb8':st==='unpaid'?'#fecaca':st==='exempt'?'#e6f4f0':'#ffffff'};
  });
  return {cells,h};
 });
 const report=arrearsReport(m.rows,y),details=[];
 if(report.total){
  for(const p of report.people){
   for(const t of wrap(p.name+' · '+p.months+'개월 · '+money(p.amount),width-2*pad-60,30,true))details.push({t,size:30,bold:true,step:40});
   for(const g of p.groups)for(const t of wrap(g.label,width-2*pad-92,25))details.push({t,size:25,bold:false,step:35});
  }
 }
 const debtHeight=report.total?195+details.reduce((sum,x)=>sum+x.step,0):0;
 const notes=Array.from(body.querySelectorAll('.fee-balance')).flatMap(e=>wrap(e.textContent,width-2*pad-32,24));
 const top=302+debtHeight+notes.length*35, height=top+rows.reduce((n,r)=>n+r.h,0)+65;
 const scale=Math.min(1,Math.sqrt(14000000/(width*height)),15000/height);
 canvas.width=Math.floor(width*scale);canvas.height=Math.floor(height*scale);ctx.scale(scale,scale);ctx.textBaseline='middle';
 function box(x,y,w,h,c,border=false){
  ctx.fillStyle=c;ctx.fillRect(x,y,w,h);
  if(border){ctx.lineWidth=1.5;ctx.strokeStyle='#aabac3';ctx.strokeRect(x,y,w,h);}
 }
 function text(t,x,y,size,bold=false,color=ink,align='left',max=width-2*pad){
  font(size,bold);ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(t,x,y,max);
 }
 box(0,0,width,height,'#fff');box(0,0,width,100,'#10364a');
 text(y+'년  음식물팀 현장 팀비 현황',pad,51,42,true,'#fff');
 text(stamp.label,width-pad,52,26,false,'#e3f4f5','right');
 box(pad,119,width-2*pad,64,'#e3f4f1');
 text('입금 계좌     '+m.account+'     |     월 10,000원',pad+22,152,32,true,teal,'left',width-2*pad-44);
 text('납부  '+money(m.paid)+'      미납  '+money(m.unpaid)+'      예정  '+money(m.scheduled)+'      선납  '+money(m.prepaid),pad,215,26,true);
 if(report.total){
  box(pad,240,width-2*pad,debtHeight-10,'#fff1f0',true);
  box(pad,240,7,debtHeight-10,'#b91c1c');
  text('누적 미납 현황',pad+25,263,27,true,'#991b1b');
  text(money(report.total),pad+25,307,42,true,'#991b1b');
  text('미납 직원 '+report.people.length+'명 · 미납 '+report.months+'개월',pad+25,348,26,true,'#991b1b');
  text('이전 연도 미납 '+money(report.previous)+' · '+y+'년 미납 '+money(report.current)+' · 누적 미납 '+money(report.total),pad+25,383,24,false,'#991b1b');
  let dy=405;
  for(const d of details){text(d.t,pad+(d.bold?25:48),dy+d.step/2,d.size,d.bold,'#991b1b');dy+=d.step;}
 }
 notes.forEach((t,i)=>text(t,pad,254+debtHeight+i*35,24,false,'#893517'));
 box(pad,top-55,width-2*pad,55,teal);
 text('성명',pad+nameWidth/2,top-27,24,true,'white','center');
 for(let i=0;i<12;i++)text((i+1)+'월',pad+nameWidth+(i+.5)*monthWidth,top-27,24,true,'white','center');
 let pos=top;
 for(let ri=0;ri<rows.length;ri++){
  const {cells,h}=rows[ri];
  for(const c of cells){
   const ch=rows.slice(ri,ri+c.rowSpan).reduce((sum,r)=>sum+r.h,0);
   box(c.x,pos,c.w,ch,c.bg,true);
   if(c.full){
    ctx.beginPath();ctx.strokeStyle='#a5afba';ctx.lineWidth=1.5;
    ctx.moveTo(c.x,pos);ctx.lineTo(c.x+c.w,pos+ch);ctx.stroke();
    box(c.x+2,pos+(ch-c.lh)/2-4,c.w-4,c.lh+8,c.bg);
   }
   let lineY=pos+(ch-c.lh)/2;
   for(const l of c.lines){
    const midY=lineY+(l.size+7)/2;
    if(l.runs){
     let x=c.x+(c.w-l.width)/2;
     for(const r of l.runs){text(r.txt,x,midY,r.size,r.bold,r.color,'left',r.width+1);x+=r.width+l.gap;}
    }else text(l.txt,c.x+c.w/2,midY,l.size,l.bold,l.color,'center',c.w-12);
    lineY+=l.size+7;
   }
  }
  pos+=h;
 }
 return canvas;
}
function exportButtons(doc,bar,body,m,y,current){
 const msg=doc.createElement('span');msg.setAttribute('role','status');
 function download(file){
  const a=doc.createElement('a'),url=URL.createObjectURL(file);
  a.href=url;a.download=file.name;doc.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
 }
 async function run(share){
  if(!current())return;
  let file;
  try{
   const stamp=photoStamp(Date.now()),canvas=makePhoto(doc,body,m,y,stamp);
   const data=canvas.toDataURL('image/jpeg',0.94);
   canvas.width=canvas.height=0;
   if(!data.startsWith('data:image/jpeg;base64,'))throw Error('FORMAT');
   const raw=atob(data.split(',')[1]),bytes=new Uint8Array(raw.length);
   for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
   file=new File([bytes],'팀비현황_'+y+'년_'+stamp.file+'.jpg',{type:'image/jpeg'});
   if(!current())return;
   if(share&&navigator.share&&navigator.canShare?.({files:[file]})){
    await navigator.share({files:[file]});return;
   }
   download(file);msg.textContent=share?'파일 공유를 지원하지 않아 JPG로 저장합니다.':'JPG 다운로드를 시작했어요.';
  }catch(e){
   if(e.name==='AbortError'||!current())return;
   msg.textContent=share&&file?'공유할 수 없어요. JPG 저장을 이용하세요.':'사진을 만들지 못했어요. 다시 시도해 주세요.';
  }
 }
 for(const [id,label,share] of [['feeDownload','JPG 저장',false],['feeShare','사진 공유',true]]){
  const b=doc.createElement('button');b.id=id;b.type='button';b.textContent=label;b.onclick=()=>void run(share);bar.append(b);
 }
 bar.append(msg);
}
function makeUI(doc,api){
 const $=s=>doc.getElementById(s),year=$('teamFeeOverviewYear'),body=$('teamFeeOverviewBody'),status=$('teamFeeOverviewStatus');
 year.value=String(Math.min(2035,Math.max(2026,new Date(Date.now()+32400000).getUTCFullYear())));
 let seq=0,ctx=null,healthy=false;
 function reset(){seq++;ctx=null;healthy=false;$('feePhotoActions').replaceChildren();body.replaceChildren();status.textContent='';}
 function sync(){if(ctx&&!api.current(ctx))reset();}
 function node(tag,t,parent){const e=doc.createElement(tag);if(t!==undefined)e.textContent=t;if(parent)parent.append(e);return e;}
 function render(m){
  const bar=node('div',undefined,body);bar.className='fee-deposit';
  node('strong',m.account?'입금 계좌 · '+m.account:'입금 계좌를 확인할 수 없습니다.',bar);
  const token=seq,y=Number(year.value);
  if(m.account)exportButtons(doc,$('feePhotoActions'),body,m,y,()=>token===seq&&healthy&&!!ctx&&api.current(ctx)&&Number(year.value)===y);
  const rate=node('div','월 팀비 ',bar);rate.className='fee-rate';node('b','10,000원',rate);
  node('p','납부 '+money(m.paid)+' · 미납 '+money(m.unpaid)+' · 예정 '+money(m.scheduled)+' · 선납 '+money(m.prepaid),body);
  showArrears(body,m.rows,Number(year.value),m.unpaid);
  const balances=m.rows.filter(r=>r.waiting);
  if(balances.length)node('p','이월 대기금 (전체 기간) · '+balances.map(r=>r.name+' '+money(r.waiting)).join(' / '),body).className='fee-balance';
  for(const r of m.rows.filter(r=>!r.inYear)){
   const paid=r.groups.map((tx,i)=>tx?(i+1)+'월':null).filter(Boolean);
   if(paid.length)node('p',r.name+' · 소속 미확정 선납 '+paid.join(', ')+' · '+money(paid.length*10000),body).className='fee-balance';
  }
  if(!m.rows.some(r=>r.inYear))node('p',year.value+'년 소속 명단이 없습니다.',body).className='fee-balance';
  const sc=node('div',undefined,body);sc.className='team-fee-scroll';
  const table=node('table',undefined,sc);table.className='team-fee-grid';
  const h=node('tr',undefined,node('thead',undefined,table));node('th','성명',h);for(let i=1;i<=12;i++)node('th',i+'월',h);
  const tbody=node('tbody',undefined,table);
  const visible=m.rows.filter(r=>r.inYear),fullMonths=fullExemptMonths(m.rows);
  for(const [ri,r] of visible.entries()){const tr=node('tr',undefined,tbody);node('th',r.name,tr);for(let i=0;i<12;){
   if(fullMonths.has(i)){
    if(ri===0)renderFullExempt(doc,node('td',undefined,tr),i+1,visible.length);
    i++;continue;
   }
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
const api=Object.freeze({normalize,makeUI,showArrears,arrearsReport,fullExemptMonths,renderFullExempt});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.WorkmoaTeamFeeOverview=api;
})(globalThis);
