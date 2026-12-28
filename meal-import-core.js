/* Workmoa meal import core, isolated QA candidate. No DOM, network or persistence.
 * Input contract: one worksheet, raw cell values (including cached formula dates),
 * zero-based row arrays, Excel 1900 date system. Binary reader is intentionally separate.
 * Menu text is untrusted; render via textContent, never HTML.
 */
(function(root){
  'use strict';
  const DAY=86400000, EPOCH=Date.UTC(1899,11,30), DAYS=['월요일','화요일','수요일','목요일','금요일','토요일','일요일'];
  const fail=(code,at='')=>{throw new Error(code+(at?': '+at:''));};
  const label=v=>typeof v==='string'?v.replace(/\s+/gu,''):'';
  const blank=v=>v==null||(typeof v==='string'&&v.trim()==='');
  const CLOSED='식당 휴무';
  function closureMarker(v,iso){
    const text=label(v).replace(/^[*※★]+|[*※★]+$/gu,'');
    const match=text.match(/^(?:(\d{1,2})월(\d{1,2})일)?(?:(?:구내)?식당(?:휴무|미운영|운영안함)|(?:점심)?급식(?:휴무|미제공))$/u);
    return !!match&&(!match[1]||(+match[1]===+iso.slice(5,7)&&+match[2]===+iso.slice(8,10)));
  }
  function dayFromSerial(v,at){
    if(typeof v!=='number'||!Number.isSafeInteger(v)||v<46023||v>49674)fail('MEAL_DATE_INVALID',at);
    const d=new Date(EPOCH+v*DAY),iso=d.toISOString().slice(0,10);
    if(iso<'2026-01-01'||iso>'2035-12-31')fail('MEAL_DATE_OUT_OF_RANGE',at);
    return {iso,weekday:d.getUTCDay()};
  }
  function parseWeek(input){
    if(!input||input.sheetCount!==1||input.date1904!==false||!Array.isArray(input.rows))fail('MEAL_WORKBOOK_LAYOUT');
    const r=input.rows, get=(i,j)=>r[i]?.[j];
    if(!/^송도사업소주간식단표(?:[0-9]{1,2}월)?$/.test(label(get(0,0)))||label(get(1,0))!=='날짜요일'||label(get(3,0))!=='점심'||label(get(9,0))!=='원산지')fail('MEAL_TEMPLATE_CHANGED');
    const out=[];
    let prev=null;
    for(let c=1;c<=7;c++){
      const at=String.fromCharCode(65+c)+'2', serial=get(1,c),d=dayFromSerial(serial,at);
      if(d.weekday!==((c)%7)||label(get(2,c))!==DAYS[c-1]||(prev!==null&&serial!==prev+1))fail('MEAL_WEEK_SEQUENCE',at);
      prev=serial;
      const raw=Array.from({length:6},(_,i)=>get(i+3,c));
      const explicit=closureMarker(get(9,c),d.iso)||raw.some(v=>closureMarker(v,d.iso));
      if(explicit){
        if(raw.some(v=>!blank(v)&&!closureMarker(v,d.iso)))fail('MEAL_CLOSED_CONFLICT',d.iso);
        out.push({meal_date:d.iso,menus:[CLOSED]});
        continue;
      }
      if(raw.every(blank))fail('MEAL_CLOSURE_UNCONFIRMED',d.iso);
      const menu=[];let gap=false;
      for(let row=3;row<=8;row++){
        const value=get(row,c),pos=String.fromCharCode(65+c)+(row+1);
        if(blank(value)){gap=true;continue;}
        if(gap)fail('MEAL_MENU_GAP',pos);
        if(typeof value!=='string'||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))fail('MEAL_MENU_INVALID',pos);
        const name=value.trim().replace(/\s+/gu,' ');
        if(!name||[...name].length>160)fail('MEAL_MENU_LENGTH',pos);
        menu.push(name);
      }
      if(menu.length<5||menu.length>6)fail('MEAL_MENU_COUNT',d.iso);
      out.push({meal_date:d.iso,menus:menu});
    }
    return out;
  }
  function mergeWeeks(weeks){
    if(!Array.isArray(weeks)||weeks.length<1||weeks.length>52)fail('MEAL_FILE_COUNT');
    const byDate=new Map();
    for(const week of weeks){
      if(!Array.isArray(week)||week.length!==7)fail('MEAL_WEEK_INVALID');
      for(const row of week){
        const old=byDate.get(row.meal_date);
        if(old&&JSON.stringify(old.menus)!==JSON.stringify(row.menus))fail('MEAL_BATCH_CONFLICT',row.meal_date);
        if(!old)byDate.set(row.meal_date,{meal_date:row.meal_date,menus:[...row.menus]});
      }
    }
    return [...byDate.values()].sort((a,b)=>a.meal_date.localeCompare(b.meal_date));
  }
  root.WorkmoaMealImportCore=Object.freeze({parseWeek,mergeWeeks});
})(typeof globalThis!=='undefined'?globalThis:this);
