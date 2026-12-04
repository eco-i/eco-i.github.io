/* Independent read-only temperature calendar. Authenticated month reader; no attendance writes. */
(function(){
  'use strict';
  const FIRST='2026-01-01', MAX_AGE=15*60*1000, RETRY=60*1000, FORECAST_STALE=6*60*60*1000;
  const months=new Map(), pending=new Map(), preferences=new Map();
  let context=null, timer=null, owner=null;
  function enabled(actor){
    if(preferences.has(actor))return preferences.get(actor);
    try{return localStorage.getItem('workmoa_temperature_display_v1:'+actor)!=='0';}catch(_){return true;}
  }
  function dateValid(s){
    if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
    const d=new Date(s+'T00:00:00Z');
    return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;
  }
  function normalize(rows,from,to){
    if(!Array.isArray(rows)||rows.length>31)throw Error('weather response');
    const map=new Map();
    for(const r of rows){
      if(!r||!dateValid(r.weather_date)||r.weather_date<from||r.weather_date>to||map.has(r.weather_date)
        ||typeof r.min_c!=='number'||typeof r.max_c!=='number'||!Number.isFinite(r.min_c)||!Number.isFinite(r.max_c)
        ||r.min_c< -60||r.max_c>60||r.min_c>r.max_c||!['observed','forecast'].includes(r.kind)
        ||!(r.kind==='observed'?r.source==='kma_asos_112':['kma_short_54_122','kma_mid_11B20201'].includes(r.source))||typeof r.fetched_at!=='string'||!Number.isFinite(Date.parse(r.fetched_at)))throw Error('weather row');
      map.set(r.weather_date,r);
    }
    return map;
  }
  function visibleRow(r,date,today,last){
    return r&&date>=FIRST&&date<=last&&(date<today?['observed','forecast'].includes(r.kind):r.kind==='forecast');
  }
  function rounded(n){return String(Math.round(n))+'°';}
  function valid(c){return c===context&&c.current()&&!!document.getElementById('calendarGrid');}
  function paint(c){
    if(!valid(c))return;
    const show=enabled(c.actor),cached=months.get(c.from),today=c.todayNow(),last=c.lastNow();
    const toggle=document.getElementById('temperatureDisplayToggle');
    if(toggle)toggle.checked=show;
    const attribution=document.getElementById('temperatureSource'),status=document.getElementById('temperatureStatus');
    if(attribution)attribution.hidden=!show;
    const forecasts=[...(cached?.rows.values()||[])].filter(r=>r.kind==='forecast'&&r.weather_date>=today&&r.weather_date<=last);
    const stale=forecasts.some(r=>Date.now()-Date.parse(r.fetched_at)>FORECAST_STALE);
    const provisional=[...(cached?.rows.values()||[])].some(r=>r.weather_date<today&&r.kind==='forecast'&&visibleRow(r,r.weather_date,today,last));
    if(status)status.textContent=!show?'':!cached?'· 조회 중':[provisional?'· * 과거 예보 임시 표시':'',stale?'· 예보 갱신 지연':'',cached.failed?'· 조회 지연':''].filter(Boolean).join(' ');
    document.getElementById('calendarGrid').querySelectorAll('.day-cell[data-date]').forEach(cell=>{
      const head=cell.querySelector('.day-head'),slot=cell.querySelector('.day-temperature');
      if(!head||!slot)return;
      const date=cell.dataset.date,r=cached?.rows.get(date),isVisible=show&&visibleRow(r,date,today,last);
      slot.replaceChildren();
      slot.hidden=!isVisible;
      head.classList.toggle('has-temperature',!!isVisible);
      if(!isVisible){slot.removeAttribute('title');return;}
      const low=document.createElement('span'),high=document.createElement('span');
      low.className='temperature-low';high.className='temperature-high';
      low.textContent=rounded(r.min_c);high.textContent=rounded(r.max_c);
      const separator=document.createElement('span');separator.className='temperature-separator';separator.textContent='~';
      separator.style.color='var(--muted,#64748b)';
      slot.append(low,separator,high);
      const provisional=date<today&&r.kind==='forecast';
      if(provisional){const mark=document.createElement('span');mark.textContent='*';mark.setAttribute('aria-label','관측값 수집 전 임시 예보');slot.append(mark);}
      slot.title='기상청 · '+(r.source==='kma_asos_112'?'인천 ASOS 112 관측':r.source==='kma_short_54_122'?'송도사업소 격자 단기예보':'인천 중기예보')+(provisional?' · 관측값 수집 전 임시 예보':'')+' · 수집 '+r.fetched_at+(r.kind==='forecast'&&Date.now()-Date.parse(r.fetched_at)>FORECAST_STALE?' · 갱신 지연':'');
    });
  }
  function schedule(c,delay=MAX_AGE){
    clearTimeout(timer);
    if(!valid(c)||!enabled(c.actor))return;
    timer=setTimeout(()=>{if(valid(c)&&!document.hidden)void refresh(c);else if(valid(c))schedule(c);},delay);
  }
  async function refresh(c){
    if(!valid(c)||!enabled(c.actor))return;
    const last=c.lastNow();
    if(c.to<FIRST||c.from>last){schedule(c);return;}
    const old=months.get(c.from),elapsed=Date.now()-(old?.at||0);
    if(old&&elapsed<MAX_AGE){schedule(c,MAX_AGE-elapsed);return;}
    if(pending.has(c.from))return;
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
    pending.set(c.from,controller);
    let failed=false;
    try{
      const data=await c.read(c.from<FIRST?FIRST:c.from,c.to>last?last:c.to,controller.signal);
      if(!valid(c)||controller.signal.aborted)return;
      const rows=normalize(data,c.from<FIRST?FIRST:c.from,c.to>last?last:c.to);
      // A successful empty/missing response does not erase last-good readings; rendering still enforces date and kind.
      const merged=new Map(old?.rows||[]);
      for(const [date,row] of rows){
        const prev=merged.get(date);
        if(prev?.kind==='observed'&&row.kind!=='observed')continue;
        if(!prev||Date.parse(row.fetched_at)>=Date.parse(prev.fetched_at)||row.kind==='observed'&&prev.kind==='forecast')merged.set(date,row);
      }
      months.set(c.from,{rows:merged,at:Date.now()});
      if(months.size>24)months.delete(months.keys().next().value);
    }catch(_){
      // Weather must never block the calendar or use the app's error/loading/session machinery.
      failed=true;
      if(valid(c)&&!controller.signal.aborted||valid(c)&&pending.get(c.from)===controller){
        const prior=months.get(c.from);months.set(c.from,{rows:prior?.rows||new Map(),at:0,failed:true});
      }
    }finally{
      clearTimeout(timeout);if(pending.get(c.from)===controller)pending.delete(c.from);
      const now=context;
      if(now?.from===c.from&&valid(now)&&now.owner===c.owner){paint(now);schedule(now,failed?RETRY:MAX_AGE);}
    }
  }
  function unmount(){
    clearTimeout(timer);timer=null;context=null;owner=null;months.clear();
    for(const controller of pending.values())controller.abort();pending.clear();
    const grid=document.getElementById('calendarGrid');
    grid?.querySelectorAll('.day-cell[data-date]').forEach(cell=>{
      const slot=cell.querySelector('.day-temperature');if(slot){slot.replaceChildren();slot.hidden=true;slot.removeAttribute('title');}
      cell.querySelector('.day-head')?.classList.toggle('has-temperature',false);
    });
    const toggle=document.getElementById('temperatureDisplayToggle');if(toggle)toggle.onchange=null;
    const attribution=document.getElementById('temperatureSource');if(attribution)attribution.hidden=true;
    const status=document.getElementById('temperatureStatus');if(status)status.textContent='';
  }
  function mount(c){
    try{
      if(owner!==c.owner){unmount();owner=c.owner;}
      if(context&&context.from===c.from&&context.owner===c.owner){Object.assign(context,c);c=context;}
      else if(context){for(const controller of pending.values())controller.abort();pending.clear();}
      context=c;
      clearTimeout(timer);
      const toggle=document.getElementById('temperatureDisplayToggle');
      if(toggle){
        toggle.checked=enabled(c.actor);
        toggle.onchange=()=>{
          if(!valid(c))return;
          preferences.set(c.actor,toggle.checked);
          try{localStorage.setItem('workmoa_temperature_display_v1:'+c.actor,toggle.checked?'1':'0');}catch(_){}
          paint(c);if(enabled(c.actor))void refresh(c);else clearTimeout(timer);
        };
      }
      paint(c);
      if(enabled(c.actor))void refresh(c);
    }catch(_){}
  }
  window.workmoaTemperature={mount,unmount};
})();
