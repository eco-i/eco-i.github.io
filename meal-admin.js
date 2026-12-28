/* Meal administrator candidate. No persistent drafts, files or PINs. */
(function(root){
 'use strict';
 const dateOk=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s>='2026-01-01'&&s<='2035-12-31'&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
 const uuidOk=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function validateRows(rows,deleted=[]){
   if(!Array.isArray(rows)||!Array.isArray(deleted)||rows.length+deleted.length<1||rows.length+deleted.length>364)throw Error('MEAL_BATCH_LIMIT');
   const dates=new Set();
   const add=d=>{if(!dateOk(d)||dates.has(d))throw Error('MEAL_INVALID_DATE');dates.add(d);};
   for(const r of rows){
     if(!r||!root.WorkmoaMealCalendarCore.validMenuCount(r.menus)||r.menus.some(v=>typeof v!=='string'||!v.trim()||v.trim()!==v||[...v].length>160||/[\u0000-\u001f\u007f]/u.test(v)))throw Error('MEAL_INVALID_MENUS');
     add(r.meal_date);
   }
   deleted.forEach(add);
   const sorted=[...dates].sort();
   return {from:sorted[0],to:sorted.at(-1)};
 }
 function buildPlan(rows,deleted,snapshot){
   const {from,to}=validateRows(rows,deleted);
   const base=root.WorkmoaMealCalendarCore.normalize(snapshot,from,to);
   const changes=[],upserts=[],deletes=[];
   for(const r of rows){
     const before=base.rows.get(r.meal_date)||null,after=[...r.menus];
     const kind=!before?'new':same(before,after)?'same':'edit';
     changes.push({date:r.meal_date,before,after,kind});
     if(kind!=='same')upserts.push({meal_date:r.meal_date,menus:after});
   }
   for(const date of deleted){
     const before=base.rows.get(date);
     if(!before)throw Error('MEAL_DELETE_MISSING');
     deletes.push(date);changes.push({date,before,after:null,kind:'delete'});
   }
   changes.sort((a,b)=>a.date.localeCompare(b.date));
   return {revision:base.revision,changes,upserts,deletes};
 }
 function validResult(r,p){
   return !!r&&uuidOk(r.revision)&&r.revision!==p.revision&&Number.isInteger(r.upserted)&&r.upserted===p.upserts.length&&Number.isInteger(r.deleted)&&r.deleted===p.deletes.length;
 }
 function makeUI(doc,api){
   const $=id=>doc.getElementById(id);
   let ctx=null,seq=0,pending=false,controller=null,plan=null,uncertain=false,editBaseline=null,selectedDate='',stalePlan=false;
   const opened=()=>$('mealManageBackdrop')?.classList.contains('open');
   const current=(c=ctx)=>!!c&&c===ctx&&opened()&&api.current(c);
   const ready=()=>current()&&api.ready();
   const message=(s)=>{$('mealManageStatus').textContent=s;};
   const clearPlan=()=>{plan=null;stalePlan=false;$('mealManagePreview').replaceChildren();$('mealManagePin').value='';};
   const busy=()=>pending;
   const dirty=()=>!!(opened()&&(plan||uncertain||$('mealManagePin').value||editBaseline!==null&&$('mealManageMenus').value!==editBaseline));
   function sync(){
     const ok=ready(),locked=!ok||pending;
     for(const id of ['mealManageFiles','mealManageDate','mealManageLoad','mealManageMenus','mealManageEdit','mealManageDelete'])$(id).disabled=locked||!!plan;
     $('mealManagePin').disabled=locked||stalePlan||!api.writeReady()||!plan||!plan.upserts.length&&!plan.deletes.length;
     $('mealManageApply').disabled=$('mealManagePin').disabled;
     $('mealManageCancelPreview').disabled=pending||!plan;
     $('mealManageBackdrop').querySelector('.modal')?.setAttribute('aria-busy',String(pending));
   }
   function reset(){
     seq++;controller?.abort();controller=null;ctx=null;pending=false;uncertain=false;editBaseline=null;selectedDate='';
     clearPlan();$('mealManageFiles').value='';if($('mealManageFileInfo'))$('mealManageFileInfo').textContent='';$('mealManageDate').value='';$('mealManageMenus').value='';message('');sync();
   }
   function open(c,date){reset();ctx=c;selectedDate=date;$('mealManageDate').value=date;editBaseline='';sync();}
   function error(e,fallback){
     const s=String(e?.message||'');
     if(s.includes('STALE_MEAL_CALENDAR'))return '다른 관리자가 식단을 변경했습니다. 최신 식단을 다시 확인하고 미리보기를 새로 만드세요.';
     if(s.includes('ADMIN_PIN_INVALID'))return '관리자 2차 비밀번호가 올바르지 않습니다.';
     if(s.includes('MEAL_DELETE_MISSING'))return '삭제할 식단이 없습니다.';
     if(s.includes('MEAL_READER_UNAVAILABLE'))return '엑셀 읽기 모듈을 불러오지 못했습니다.';
     if(s.includes('MEAL_FILE_TIMEOUT'))return '파일 분석 시간이 초과되었습니다.';
     const date=s.match(/: (\d{4}-\d{2}-\d{2})$/)?.[1]||'해당 날짜';
     if(s.includes('MEAL_CLOSURE_UNCONFIRMED'))return date+'에 메뉴가 없고 휴무 문구도 확인되지 않습니다. 그림만 있는 경우 원본 엑셀에 식당 휴무 문구를 추가하고 다시 선택하거나 해당 날짜를 직접 등록해 주세요.';
     if(s.includes('MEAL_CLOSED_CONFLICT'))return date+'에 식당 휴무 문구와 음식명이 함께 있습니다. 원본을 확인해 주세요.';
     if(s.includes('MEAL_MENU_COUNT'))return date+'의 음식명은 5~6개 또는 식당 휴무여야 합니다.';
     if(/MEAL_(?:FILE|BATCH|WORKBOOK|DATE|WEEK|MENU|TEMPLATE|ZIP|FORMULA|CELL|INVALID|DUPLICATE)/.test(s))return '엑셀 형식 또는 식단 데이터가 올바르지 않습니다. 날짜와 메뉴를 확인해 주세요.';
     return fallback;
   }
   function preview(p){
     const box=$('mealManagePreview');box.replaceChildren();
     const count=k=>p.changes.filter(r=>r.kind===k).length;
     const summary=doc.createElement('p');summary.textContent='신규 '+count('new')+'일 · 변경 '+count('edit')+'일 · 동일 '+count('same')+'일 · 삭제 '+count('delete')+'일';box.append(summary);
     const kinds={new:'신규',edit:'변경',same:'동일',delete:'삭제'};
     for(const row of p.changes){
       const card=doc.createElement('div');card.className='meal-preview-row';
       const title=doc.createElement('strong');title.textContent=row.date+' · '+kinds[row.kind];card.append(title);
       for(const [label,menus] of [['기존',row.before],['등록 예정',row.after]]){
         const line=doc.createElement('div');line.textContent=label+': '+(menus?menus.join(' / '):'없음');card.append(line);
       }
       box.append(card);
     }
   }
   async function inspect(getRows){
     if(pending||!ready())return false;
     if(dirty()&&!api.confirm('현재 입력 또는 미리보기를 취소하고 새로 확인할까요?'))return false;
     clearPlan();uncertain=false;
     const c=ctx,n=++seq;pending=true;controller=new AbortController();sync();message('식단 확인 중…');
     const valid=()=>n===seq&&current(c)&&!controller?.signal.aborted;
     try{
       const data=await getRows(controller.signal);
       if(!valid()||!api.ready())return false;
       const range=validateRows(data.rows,data.deleted);
       const snap=await api.read(c,range.from,range.to);
       if(!valid()||!api.ready())return false;
       plan=buildPlan(data.rows,data.deleted,snap);preview(plan);
       message(plan.upserts.length||plan.deletes.length?'변경 내용을 확인하고 관리자 2차 비밀번호를 입력하세요.':'이미 등록된 식단과 동일합니다.');
       return true;
     }catch(e){if(valid())message(error(e,'식단을 확인하지 못했습니다. 다시 시도해 주세요.'));return false;}
     finally{if(n===seq){pending=false;controller=null;$('mealManageFiles').value='';sync();}}
   }
   async function upload(files){
     const captured=Array.from(files||[]);
     if(!captured.length||pending||!current())return false;
     if($('mealManageFileInfo'))$('mealManageFileInfo').textContent='선택한 파일: '+captured.map(f=>f.name).join(', ');
     // Native Android file selectors may deliver change before the page is visible.
     // Capture files locally and wait for the same admin/modal context; never send a
     // read while hidden, and never reuse a selection in a newly opened session.
     if(doc.hidden){
       const c=ctx,n=++seq;pending=true;const abort=new AbortController();controller=abort;sync();
       message('파일 선택 후 화면 복귀를 확인 중…');
       const resumed=await new Promise(resolve=>{
         let done=false,timer;
         const finish=ok=>{if(done)return;done=true;clearTimeout(timer);doc.removeEventListener('visibilitychange',check);root.removeEventListener('pageshow',check);abort.signal.removeEventListener('abort',cancel);resolve(ok);};
         const check=()=>{if(!doc.hidden)finish(true);};
         const cancel=()=>finish(false);
         doc.addEventListener('visibilitychange',check);root.addEventListener('pageshow',check);abort.signal.addEventListener('abort',cancel,{once:true});
         timer=setTimeout(cancel,15000);check();
       });
       if(n!==seq)return false;
       pending=false;controller=null;sync();
       if(!resumed||!current(c)||!ready()){if(current(c))message('파일을 다시 선택해 주세요.');return false;}
     }
     return inspect(async signal=>({rows:await root.WorkmoaMealUpload.readFiles(captured,{signal}),deleted:[]}));
   }
   async function load(){
     if(pending||!ready())return false;
     if(dirty()&&!api.confirm('현재 입력 또는 미리보기를 취소하고 다시 조회할까요?'))return false;
     const d=$('mealManageDate').value;if(!dateOk(d)){message('날짜를 선택해 주세요.');return false;}
     clearPlan();uncertain=false;$('mealManageMenus').value='';editBaseline='';
     const c=ctx,n=++seq;pending=true;sync();message('식단 조회 중…');
     try{
       const snap=await api.read(c,d,d);
       if(n!==seq||!current(c))return false;
       const menus=root.WorkmoaMealCalendarCore.normalize(snap,d,d).rows.get(d)||[];
       $('mealManageMenus').value=menus.join('\n');editBaseline=$('mealManageMenus').value;message(menus.length?'기존 식단을 불러왔습니다.':'등록된 식단이 없습니다.');return true;
     }catch(e){if(n===seq&&current(c))message(error(e,'조회하지 못했습니다.'));return false;}
     finally{if(n===seq){pending=false;sync();}}
   }
   function edit(){
     const date=$('mealManageDate').value,menus=$('mealManageMenus').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
     return inspect(async()=>({rows:[{meal_date:date,menus}],deleted:[]}));
   }
   function remove(){const date=$('mealManageDate').value;return inspect(async()=>({rows:[],deleted:[date]}));}
   function notifyChanged(){
     if(!current()||pending||!plan)return;
     stalePlan=true;$('mealManagePin').value='';
     message('다른 식단 변경이 감지되었습니다. 현재 미리보기를 취소하고 최신 식단으로 다시 확인해 주세요.');sync();
   }
   function cancelPreview(){if(pending||!current())return;clearPlan();message('미리보기를 취소했습니다.');sync();}
   function dateChanged(){
     const el=$('mealManageDate'),next=el.value;
     if(pending||!ready()||plan){el.value=selectedDate;return;}
     if(dirty()&&!api.confirm('현재 입력을 취소하고 날짜를 변경할까요?')){el.value=selectedDate;return;}
     if(!current())return;
     selectedDate=next;editBaseline='';$('mealManageMenus').value='';message('');sync();
   }
   async function apply(){
     if(pending||!ready()||stalePlan||!api.writeReady()||!plan||!plan.upserts.length&&!plan.deletes.length)return false;
     const pin=$('mealManagePin').value.trim();if(!/^\d{4}$/.test(pin)){message('관리자 2차 비밀번호 4자리를 입력해 주세요.');return false;}
     const c=ctx,p=plan;
     if(!api.confirm('확인한 식단 변경 사항을 실제로 저장할까요?')||!ready()||stalePlan||!api.writeReady()||c!==ctx||p!==plan)return false;
     const n=++seq;pending=true;$('mealManagePin').value='';sync();message('저장 중…');
     try{
       const result=await api.write(c,p,pin);
       if(n!==seq||!current(c))return false;
       if(!validResult(result,p))throw Error('MEAL_RESULT_UNCERTAIN');
       clearPlan();uncertain=false;editBaseline='';$('mealManageMenus').value='';
       message('저장 완료 · 등록/변경 '+result.upserted+'일 · 삭제 '+result.deleted+'일');
       api.changed(c);return true;
     }catch(e){
       if(n!==seq||!current(c))return false;
       const s=String(e?.message||'');
       if(s.includes('ADMIN_PIN_INVALID'))message(error(e,'인증 실패'));
       else{clearPlan();uncertain=true;message(error(e,'저장 결과를 확정하지 못했습니다. 다시 저장하기 전에 최신 식단을 조회해 주세요.'));}
       return false;
     }finally{if(n===seq){pending=false;sync();}}
   }
   return Object.freeze({open,reset,sync,busy,dirty,upload,load,edit,remove,dateChanged,notifyChanged,cancelPreview,apply});
 }
 root.WorkmoaMealAdminCore=Object.freeze({validateRows,buildPlan,validResult,makeUI});
})(globalThis);
