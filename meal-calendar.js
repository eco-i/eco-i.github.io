/* Read-only personal meal calendar layer. No persistence, no user identity in meal rows. */
(function(root){
  'use strict';
  const DATE=/^\d{4}-\d{2}-\d{2}$/;
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function validDate(v){
    if(typeof v!=='string'||!DATE.test(v)||v<'2026-01-01'||v>'2035-12-31')return false;
    const n=Date.parse(v+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;
  }
  const isClosed=menus=>Array.isArray(menus)&&menus.length===1&&menus[0]==='식당 휴무';
  const validMenuCount=menus=>Array.isArray(menus)&&(isClosed(menus)||menus.length>=5&&menus.length<=6);
  function normalize(raw,from,to){
    if(!validDate(from)||!validDate(to)||from>to||!raw||typeof raw!=='object'||Array.isArray(raw)||typeof raw.revision!=='string'||!UUID.test(raw.revision)||!Array.isArray(raw.rows)||raw.rows.length>3660)throw Error('MEAL_READ_INVALID');
    const rows=new Map();
    for(const r of raw.rows){
      if(!r||typeof r!=='object'||Array.isArray(r)||!validDate(r.meal_date)||r.meal_date<from||r.meal_date>to||rows.has(r.meal_date)||!validMenuCount(r.menus))throw Error('MEAL_READ_INVALID');
      const menus=r.menus.map(v=>{
        if(typeof v!=='string'||!v.trim()||v.trim()!==v||[...v].length>160||/[\u0000-\u001f\u007f]/u.test(v))throw Error('MEAL_READ_INVALID');
        return v;
      });
      rows.set(r.meal_date,Object.freeze(menus));
    }
    return {revision:raw.revision,rows};
  }
  function makeLayer(doc){
    let active=null,seq=0,controller=null,pending=false,rows=null,displayKey='',detailDate='',status='',readPromise=null,readSucceeded=false,reloadTimer=null,retryCount=0;
    const node=id=>doc.getElementById(id);
    function clearCells(){
      const grid=node('calendarGrid');
      grid?.querySelectorAll('.meal-menu-list').forEach(el=>el.replaceChildren());
    }
    function closeDetail(){
      const dialog=node('mealDayDialog');detailDate='';
      if(dialog?.open)dialog.close();
      node('mealDayTitle')?.replaceChildren();node('mealDayMenus')?.replaceChildren();node('mealDayStatus')?.replaceChildren();
    }
    function setStatus(message,canRetry=false){
      status=message;
      const el=node('mealCalendarStatus'),retry=node('mealCalendarRetry');
      if(el)el.textContent=message;if(retry)retry.hidden=!canRetry;
    }
    function current(ctx=active){return !!ctx&&ctx===active&&ctx.current();}
    function paintList(el,menus){
      if(!el)return;
      el.replaceChildren();
      for(const v of menus||[]){const item=doc.createElement('li');item.textContent=v;if(isClosed(menus))item.classList.add('meal-closed-label');el.appendChild(item);}
    }
    function paint(){
      if(!current())return;
      node('calendarGrid')?.querySelectorAll('.meal-menu-list').forEach(el=>paintList(el,rows?.get(el.dataset.mealDate)));
      if(detailDate&&node('mealDayDialog')?.open){
        paintList(node('mealDayMenus'),rows?.get(detailDate));
        const msg=node('mealDayStatus');if(msg)msg.textContent=status||(rows?.has(detailDate)?'':pending?'불러오는 중…':'등록된 식단이 없습니다.');
      }
    }
    function cancelReload(){if(reloadTimer!==null){clearTimeout(reloadTimer);reloadTimer=null;}}
    function invalidate({reload=false}={}){
      cancelReload();
      if(!active)return;
      seq++;controller?.abort();controller=null;pending=false;readPromise=null;readSucceeded=false;
      retryCount=0;setStatus(rows?'식단 갱신 중… 이전 조회 결과를 표시합니다.':'식단 갱신 대기 중…',true);paint();
      // Independent, coalesced catch-up even if the full attendance refresh is delayed.
      const ctx=active;
      if(reload&&current(ctx))reloadTimer=setTimeout(()=>{reloadTimer=null;if(current(ctx)&&!pending)void mount(ctx);},300);
    }
    function unmount(){
      cancelReload();
      seq++;controller?.abort();controller=null;active=null;pending=false;rows=null;displayKey='';readPromise=null;readSucceeded=false;
      retryCount=0;closeDetail();clearCells();setStatus('');
    }
    function mount(ctx,{force=false}={}){
      if(!ctx?.current()||!validDate(ctx.from)||!validDate(ctx.to)||ctx.from>ctx.to){unmount();return Promise.resolve(false);}
      const key=String(ctx.owner)+':'+ctx.from+':'+ctx.to;
      if(key!==displayKey||(active&&!active.current())){unmount();displayKey=key;}
      if(pending&&active?.current()){paint();return readPromise||Promise.resolve(false);}
      if(pending){controller?.abort();pending=false;seq++;}
      if(force){cancelReload();retryCount=0;}
      else if(reloadTimer!==null&&active?.current()){paint();return Promise.resolve(false);}
      // Repainting the same grid must never blank its last authenticated data.
      active=ctx;const request=++seq,abort=new AbortController();controller=abort;pending=true;readSucceeded=false;
      setStatus(rows?.size?'식단 갱신 중… 이전 조회 결과를 표시합니다.':'식단 불러오는 중…');paint();
      let timer;
      const timeout=new Promise((_,reject)=>{
        abort.signal.addEventListener('abort',()=>reject(Error('MEAL_READ_ABORTED')),{once:true});
        timer=setTimeout(()=>abort.abort(),12000);
      });
      const task=Promise.race([Promise.resolve().then(()=>ctx.read(ctx.from,ctx.to,abort.signal)),timeout]).then(raw=>{
        if(request!==seq||!current(ctx)||abort.signal.aborted)return false;
        rows=normalize(raw,ctx.from,ctx.to).rows;
        pending=false;readSucceeded=true;retryCount=0;setStatus(rows.size?'':'등록된 식단이 없습니다.');paint();return true;
      }).catch(()=>{
        if(request!==seq||!current(ctx))return false;
        pending=false;readSucceeded=false;
        // Two bounded automatic retries, with the manual retry button always available.
        const auto=retryCount<2;
        setStatus((rows?.size?'최신 식단 조회 실패 · 이전 조회 결과 표시':'식단을 불러오지 못했습니다.')+(auto?' · 자동 재시도 중…':''),true);paint();
        if(auto){const delay=[600,1800][retryCount++];reloadTimer=setTimeout(()=>{reloadTimer=null;if(current(ctx)&&!pending)void mount(ctx);},delay);}
        return false;
      }).finally(()=>{
        clearTimeout(timer);
        if(request===seq){
          if(pending&&current(ctx)){pending=false;setStatus(rows?.size?'최신 식단 조회 실패 · 이전 조회 결과 표시':'식단을 불러오지 못했습니다.',true);paint();}
          pending=false;controller=null;readPromise=null;
        }
      });
      readPromise=task;return task;
    }
    async function whenSettled(){
      const n=seq,c=active,task=readPromise;
      if(task)await task;
      return n===seq&&current(c)&&readSucceeded;
    }
    function openDay(key){
      if(!current()||!validDate(key)||key<active.from||key>active.to)return false;
      const dialog=node('mealDayDialog'),title=node('mealDayTitle');
      if(!dialog||!title)return false;
      detailDate=key;title.textContent=key+' 점심 식단';
      if(!dialog.open)dialog.showModal();paint();return true;
    }
    function retry(){if(current()&&!pending)return mount(active,{force:true});return Promise.resolve(false);}
    return Object.freeze({mount,unmount,invalidate,openDay,retry,closeDetail,whenSettled});
  }
  root.WorkmoaMealCalendarCore=Object.freeze({normalize,makeLayer,isClosed,validMenuCount});
  if(root.document)root.workmoaMealCalendar=makeLayer(root.document);
})(globalThis);
