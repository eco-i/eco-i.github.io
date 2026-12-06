/* Runs actual candidate index.html and its assets in headless Chromium.
 * All non-local HTTP requests blocked or fulfilled by synthetic fixtures.
 * No production credentials, sessions, writes or real employee records.
 */
'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const {chromium}=require(path.resolve(process.argv[2]));
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{
 const p=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(!p.startsWith(root+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile()){res.writeHead(404);return res.end();}
 const type={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'}[path.extname(p)]||'application/octet-stream';
 res.writeHead(200,{'Content-Type':type});fs.createReadStream(p).pipe(res);
});
const menus=['쌀밥','맑은떡국','간장시래기찜닭','<img src=x onerror=alert(1)>','무말랭이무침','포기김치'];
const snapshot={revision:'00000000-0000-0000-0000-000000000001',rows:[{meal_date:'2026-12-07',menus}]};
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
 try{
  for(const width of [360,412,1280]){
   const page=await browser.newPage({viewport:{width,height:850},timezoneId:'Asia/Seoul'});
   let mealReads=0,weatherReads=0,mode='ok';
   let liveSnapshot=structuredClone(snapshot);
   await page.route('**/*',async route=>{
     const url=route.request().url();
     if(url.startsWith(origin+'/'))return route.continue();
     const headers={'access-control-allow-origin':'*','access-control-allow-headers':'apikey,content-type','access-control-allow-methods':'POST,OPTIONS'};
     if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
     if(url.endsWith('/rpc/get_meal_calendar_v1')){
       mealReads++;
       if(mode==='fail')return route.fulfill({status:503,headers,body:'{}'});
       return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(liveSnapshot)});
     }
     if(url.endsWith('/rpc/get_calendar_temperature_kma_v1')){
       weatherReads++;
       return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify([{weather_date:'2026-12-07',min_c:-1,max_c:8,kind:'forecast',source:'kma_short_54_122',fetched_at:new Date().toISOString()}])});
     }
     return route.abort();
   });
   await page.goto(origin+'/index.html');
   await page.waitForFunction(()=>typeof renderCalendar==='function'&&!!window.workmoaMealCalendar);
   await page.evaluate(()=>{
     // Stub domain inputs only; exercise the actual calendar render, meal/temperature code and CSS.
     state.me={employee_id:1,is_admin:false};state.employees=[{id:1}];state.sessionToken='synthetic-token';
     state.initialPinRequired=false;state.refreshing=false;state.year=2026;state.month=11;state.companyEvents=[];
     sessionContextCurrent=()=>true;ordinaryReadSharedSessionOwnershipCurrent=()=>true;
     todayKey=()=> '2026-12-04';
     employeeOperationalOn=()=>true;shiftForEmployee=(_e,_y,_m,d)=>d===7?'주':d===8?'야':'휴';
     holidayWorkForMe=()=>null;myRecordsForDate=k=>k==='2026-12-07'?[{}]:[];
     attendanceCalendarLabel=()=> '연차';memoForDate=k=>({'2026-12-07':{id:1,memo_text:'가나\n다라'},'2026-12-08':{id:2,memo_text:'가나\n다라'},'2026-12-09':{id:3,memo_text:'가\n나\n다\n라'},'2026-12-10':{id:4,memo_text:'<img src=x onerror=alert(1)>\n안전'},'2026-12-11':{id:5,memo_text:'가나다라'}}[k]||null);state.memoDisplay=true;fingerprintCalendarMarkup=()=>'';overtimeRowsForDate=()=>[];
     overtimeCalendarMarkup=()=>'';renderOvertimeSummary=()=>{};canAccessHolidayWorkList=()=>false;
     activeAdminMode=()=>false;
     document.getElementById('loginView').classList.add('hidden');
     document.getElementById('appView').classList.remove('hidden');
     state.view='mine';renderTabs();renderCalendar();
   });
   assert.deepEqual(await page.locator('.tab').evaluateAll(a=>a.map(b=>b.dataset.view)),['meal','mine','all','leave','longservice']);
   assert.equal(await page.locator('.tab[aria-current=page]').getAttribute('data-view'),'mine');

   const memo=page.locator('[data-date="2026-12-08"] .memo-preview');
   assert.equal(await memo.textContent(),'가나\n다라');
   assert.equal(await memo.innerText(),'가나\n다라');
   const layout=await memo.evaluate(el=>{
     const cs=getComputedStyle(el),t=el.firstChild;
     const rectAt=i=>{const r=document.createRange();r.setStart(t,i);r.setEnd(t,i+1);return r.getBoundingClientRect();};
     return {whiteSpace:cs.whiteSpace,clamp:cs.webkitLineClamp,first:rectAt(0).top,second:rectAt(3).top,firstX:rectAt(0).left,secondX:rectAt(3).left,overflow:el.scrollWidth>el.clientWidth+1};
   });
   assert.equal(layout.whiteSpace,'pre-wrap');
   assert.equal(layout.clamp,'2');
   assert.ok(layout.second>layout.first);
   assert.ok(Math.abs(layout.firstX-layout.secondX)<1);
   assert.equal(layout.overflow,false);
   const attendance=page.locator('[data-date="2026-12-07"]');
   assert.equal(await attendance.locator('.memo-preview').innerText(),'가나\n다라');
   assert.equal(await attendance.locator('.att-dot').innerText(),'연차');
   const longMemo=page.locator('[data-date="2026-12-09"] .memo-preview');
   assert.ok(await longMemo.evaluate(el=>el.scrollHeight>el.clientHeight));
   const safe=page.locator('[data-date="2026-12-10"] .memo-preview');
   assert.equal(await safe.locator('img').count(),0);
   assert.equal(await safe.textContent(),'<img src=x onerror=alert(1)>\n안전');
   assert.equal(await page.locator('[data-date="2026-12-11"] .memo-preview').innerText(),'가나다라');
   assert.equal(await page.locator('[data-date="2026-12-12"] .memo-preview').count(),0);
   await page.evaluate(()=>document.documentElement.dataset.theme='dark');
   assert.equal(await memo.evaluate(el=>getComputedStyle(el).whiteSpace),'pre-wrap');
   assert.equal(await memo.innerText(),'가나\n다라');
   await page.evaluate(()=>{state.memoDisplay=false;renderCalendar();});
   assert.equal(await page.locator('.memo-preview').count(),0);
   await page.evaluate(()=>{state.memoDisplay=true;renderCalendar();});
   assert.equal(await memo.innerText(),'가나\n다라');
   console.log('PASS memo newline, two-line clamp, escaping, attendance, theme, toggle at '+width+'px');
   await page.close();
  }
 } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
