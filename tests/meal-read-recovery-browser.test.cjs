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
   let mealReads=0,weatherReads=0,mode='ok',releaseHeld=null;
   let liveSnapshot=structuredClone(snapshot);
   await page.route('**/*',async route=>{
     const url=route.request().url();
     if(url.startsWith(origin+'/'))return route.continue();
     const headers={'access-control-allow-origin':'*','access-control-allow-headers':'apikey,content-type','access-control-allow-methods':'POST,OPTIONS'};
     if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
     if(url.endsWith('/rpc/get_meal_calendar_v1')){
       mealReads++;
       if(mode==='hold')await new Promise(resolve=>{releaseHeld=resolve;});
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
     attendanceCalendarLabel=()=> '연차';memoForDate=()=>null;fingerprintCalendarMarkup=()=>'';overtimeRowsForDate=()=>[];
     overtimeCalendarMarkup=()=>'';renderOvertimeSummary=()=>{};canAccessHolidayWorkList=()=>false;
     activeAdminMode=()=>false;
     document.getElementById('loginView').classList.add('hidden');
     document.getElementById('appView').classList.remove('hidden');
     state.view='mine';renderTabs();renderCalendar();
   });
   assert.deepEqual(await page.locator('.tab').evaluateAll(a=>a.map(b=>b.dataset.view)),['meal','mine','all','leave','longservice','teamfee']);
   assert.equal(await page.locator('.tab[aria-current=page]').getAttribute('data-view'),'mine');
   const baseline=await page.locator('[data-date="2026-12-07"] .shift-wrap').innerText();
   await page.evaluate(()=>{state.view='meal';renderTabs();renderCalendar();});
   const day=page.locator('[data-date="2026-12-07"]');
   await day.locator('.meal-menu-list li').first().waitFor();
   assert.deepEqual(await day.locator('.meal-menu-list li').allTextContents(),menus);
   assert.equal(await day.locator('.shift-wrap').innerText(),baseline);
   assert.equal(await day.locator('.att-dot').innerText(),'연차');
   assert.equal(await day.locator('.meal-menu-list img').count(),0);
   assert.equal(await page.locator('[data-date="2026-12-08"] .meal-menu-list li').count(),0);
   await day.locator('.temperature-low').waitFor();
   assert.equal((await day.locator('.day-temperature').innerText()).replace(/\s+/g,''),'-1°~8°');
   assert.ok(mealReads>=1&&weatherReads>=1);
   const layout=await page.evaluate(()=>{
     const grid=document.getElementById('calendarGrid'),c=grid.querySelector('[data-date="2026-12-07"]'),list=c.querySelector('.meal-menu-list'),items=[...list.children],rect=c.getBoundingClientRect();
     const att=c.querySelector('.att-dot').getBoundingClientRect(),menu=list.getBoundingClientRect();
     return {gridFits:grid.scrollWidth<=grid.clientWidth+1,bodyFits:document.documentElement.scrollWidth<=innerWidth+1,allTextFits:items.every(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().bottom<=rect.bottom+1),attAbove:att.bottom<=menu.top+1,weights:[...new Set(items.map(el=>getComputedStyle(el).fontWeight))].length};
   });
   assert.ok(layout.gridFits&&layout.bodyFits&&layout.allTextFits&&layout.attAbove&&layout.weights===1,JSON.stringify(layout));
   await day.click();assert.equal(await page.locator('#mealDayDialog').evaluate(d=>d.open),true);assert.deepEqual(await page.locator('#mealDayMenus li').allTextContents(),menus);
   await page.locator('#mealDayClose').click();assert.equal(await page.locator('#mealDayDialog').evaluate(d=>d.open),false);
   await page.evaluate(()=>{document.documentElement.dataset.theme='dark';});
   assert.equal(await day.locator('.meal-menu-list li').count(),6);
   mode='fail';await page.evaluate(()=>renderCalendar());
   await page.locator('#mealCalendarRetry').waitFor();assert.equal(await day.locator('.shift-wrap').innerText(),baseline);
   mode='ok';await page.locator('#mealCalendarRetry').click();await day.locator('.meal-menu-list li').first().waitFor();
   // A normal meal response must not be discarded simply because core month loading started.
   mode='hold';await page.evaluate(()=>{window.workmoaMealCalendar.unmount();renderCalendar();});
   await (async()=>{for(let i=0;i<100&&!releaseHeld;i++)await new Promise(r=>setTimeout(r,20));assert.ok(releaseHeld,'meal request did not start');})();
   await page.evaluate(()=>{state.refreshing=true;});
   mode='ok';releaseHeld();releaseHeld=null;
   assert.equal(await page.evaluate(()=>window.workmoaMealCalendar.whenSettled()),true,'meal response discarded during core refresh');
   assert.deepEqual(await day.locator('.meal-menu-list li').allTextContents(),menus);
   await page.evaluate(()=>{state.refreshing=false;});
   // Realtime catch-up must work even if the general calendar refresh is not performed.
   liveSnapshot={...snapshot,rows:[{meal_date:'2026-12-07',menus:['독립 재조회','국','반찬1','반찬2','김치']}]};
   await page.evaluate(()=>markRealtimeFreshnessGap());
   await page.waitForFunction(()=>document.querySelector('[data-date="2026-12-07"] .meal-menu-list li')?.textContent==='독립 재조회');
   // Foreground recovery can remount a cleared layer without rebuilding core calendar.
   liveSnapshot=snapshot;
   await page.evaluate(()=>{window.workmoaMealCalendar.unmount();pageReadLifecycleEpoch++;state.refreshing=true;});
   assert.equal(await page.evaluate(()=>mountMealCalendarForCurrentView()),true);
   assert.deepEqual(await day.locator('.meal-menu-list li').allTextContents(),menus);
   await page.evaluate(()=>{state.refreshing=false;});
   mode='fail';await page.evaluate(()=>renderCalendar());
   await page.locator('#mealCalendarRetry').waitFor();
   mode='ok';await page.locator('.tab[data-view="meal"]').click();
   await day.locator('.meal-menu-list li').first().waitFor();
   // Ownership check remains mandatory, even when a core refresh is in progress.
   const beforeDenied=mealReads;
   await page.evaluate(()=>{window.workmoaMealCalendar.unmount();ordinaryReadSharedSessionOwnershipCurrent=()=>false;});
   assert.equal(await page.evaluate(()=>mountMealCalendarForCurrentView()),false);
   assert.equal(mealReads,beforeDenied);
   await page.evaluate(()=>{ordinaryReadSharedSessionOwnershipCurrent=()=>true;});
   assert.equal(await page.evaluate(()=>mountMealCalendarForCurrentView()),true);
   console.log('PASS meal recovery race, realtime independent read, foreground remount, same-tab retry, ownership '+width+'px');
   // The actual post-restore refresh orchestrator must wait for the meal read.
   // Stub unrelated domain RPCs, keeping real render and meal-fetch paths.
   await page.evaluate(()=>{
     dataManagementSessionCurrent=()=>true;
     loadEmployeesBestEffortForAccountSync=async()=>true;
     loadAccountStatus=async()=>true;
     applyAccountModeUI=()=>{};
     loadPersonnelSnapshotsAfterAccountRefresh=async()=>true;
     loadMonthData=async()=>true;
     loadCompanyEvents=async()=>true;
     currentViewSyncHealthy=()=>true;
     visibleServerScreenSignature=()=>[];
     markSuccessfulSync=()=>{};
   });
   mode='fail';
   assert.equal(await page.evaluate(()=>refreshAfterDataAction()),false);
   assert.equal(await page.locator('#mealCalendarRetry').isVisible(),true);
   mode='ok';
   liveSnapshot={...snapshot,rows:[{meal_date:'2026-12-07',menus:['복원된 밥','국','반찬1','반찬2','김치']}]};
   assert.equal(await page.evaluate(()=>refreshAfterDataAction()),true);
   assert.equal(await day.locator('.meal-menu-list li').first().innerText(),'복원된 밥');
   liveSnapshot=snapshot;
   assert.equal(await page.evaluate(()=>refreshAfterDataAction()),true);
   assert.deepEqual(await day.locator('.meal-menu-list li').allTextContents(),menus);
   console.log('PASS restoration meal refresh '+width+'px: failed read not success, successful read settled');
   // Run the actual app's existing subscription callback with a synthetic channel.
   // No real Supabase websocket; core refresh is replaced by calendar rendering.
   await page.evaluate(()=>{
     sharedPersistentSessionMismatch=()=>false;
     realtimeClient=null;realtimeChannel=null;
     window.supabase={createClient:()=>({channel:()=>({on(_type,filter,cb){window.qaSignal=cb;window.qaFilter=filter;return this;},subscribe(cb){window.qaSubscription=cb;return this;}})})};
     scheduleRealtimeRefresh=()=>renderCalendar();
     requestRealtimeCatchup=()=>renderCalendar();
     startRealtime();
   });
   assert.equal(await page.evaluate(()=>window.qaFilter.table),'realtime_signals');
   await day.click();
   liveSnapshot={...snapshot,revision:'00000000-0000-0000-0000-000000000002',rows:[{meal_date:'2026-12-07',menus:['새 밥','국','반찬1','반찬2','김치']}]};
   await page.evaluate(()=>window.qaSignal({new:{topic:'meal_revision'}}));
   await page.waitForFunction(()=>document.querySelector('[data-date="2026-12-07"] .meal-menu-list li')?.textContent==='새 밥');
   assert.equal(await page.locator('#mealDayMenus li').first().innerText(),'새 밥');
   liveSnapshot={...liveSnapshot,rows:[]};
   await page.evaluate(()=>window.qaSignal({new:{topic:'meal_revision'}}));
   await page.waitForFunction(()=>document.getElementById('mealCalendarStatus').textContent===''&&document.querySelectorAll('[data-date="2026-12-07"] .meal-menu-list li').length===0);
   assert.equal(await page.locator('#mealDayMenus li').count(),0);
   await page.locator('#mealDayClose').click();
   liveSnapshot=snapshot;
   await page.evaluate(()=>window.qaSubscription('SUBSCRIBED'));
   await day.locator('.meal-menu-list li').first().waitFor();
   assert.deepEqual(await day.locator('.meal-menu-list li').allTextContents(),menus);
   await page.evaluate(()=>{state.view='mine';renderTabs();renderCalendar();});
   assert.equal(await page.locator('.meal-menu-list').count(),0);
   assert.equal(await page.locator('[data-date="2026-12-07"] .shift-wrap').innerText(),baseline);
   console.log('PASS browser '+width+'px: navigation, same shift/attendance, weather, menu, empty date, literal text, layout, dialog, dark mode, retry, existing tab');
   await page.close();
  }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
