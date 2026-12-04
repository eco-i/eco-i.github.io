/* Actual browser file input and worker tests, using only synthetic workbooks/RPCs. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require(path.resolve(process.argv[2]));
const XLSX=require(path.resolve(process.argv[3]));
const root=path.resolve(__dirname,'..'),serial=(y,m,d)=>(Date.UTC(y,m-1,d)-Date.UTC(1899,11,30))/86400000;
function makeFile(day,kind){
 const rows=[['송도사업소 주간 식단표 12월'],['날짜요일',...Array.from({length:7},(_,i)=>serial(2026,12,day)+i)],['','월요일','화요일','수요일','목요일','금요일','토요일','일요일'],...Array.from({length:6},(_,i)=>[i===0?'점심':'',...Array.from({length:i===5?5:7},(_,j)=>'시험메뉴 '+(i+1)+'-'+(j+1))]),['원산지','제외']];
 const ws=XLSX.utils.aoa_to_sheet(rows),wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'식단');
 return {name:'week-'+day+'.'+kind,mimeType:'application/octet-stream',buffer:Buffer.from(XLSX.write(wb,{bookType:kind==='xls'?'biff8':'xlsx',type:'buffer'}))};
}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost').pathname;
 const p=url==='/vendor/xlsx-0.20.3.full.min.js'?path.resolve(process.argv[3]):path.resolve(root,'.'+url);
 if((url!=='/vendor/xlsx-0.20.3.full.min.js'&&!p.startsWith(root+path.sep))||!fs.existsSync(p)||!fs.statSync(p).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':{'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'}[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
 try{
  for(const width of [360,1280]){
   const page=await browser.newPage({viewport:{width,height:850},timezoneId:'Asia/Seoul'});
   await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   await page.goto(origin+'/index.html');await page.waitForFunction(()=>!!window.workmoaMealAdmin);
   await page.evaluate(()=>{
     window.qaAdmin=true;window.qaFresh=true;window.qaMode='ok';window.qaWrites=0;window.qaRows=new Map();window.qaRevision=1;
     const revision=()=> '00000000-0000-0000-0000-'+String(window.qaRevision).padStart(12,'0');
     state.me={employee_id:1,is_admin:true};state.sessionToken='synthetic-token';state.initialPinRequired=false;state.refreshing=false;
     activeAdminMode=()=>window.qaAdmin;dataManagementSessionCurrent=()=>window.qaAdmin;
     pageLifecycleWriteFreshnessReady=()=>window.qaFresh;appHasPendingOperation=()=>!!window.workmoaMealAdmin?.busy();sharedPersistentSessionMismatch=()=>false;confirmMutationWithSessionGuard=()=>true;
     todayKey=()=> '2026-12-07';canAccessHolidayWorkList=()=>false;
     rpc=async(name,p)=>{
       if(name==='get_meal_calendar_v1')return {revision:revision(),rows:[...window.qaRows].filter(([d])=>d>=p.p_from&&d<=p.p_to).map(([meal_date,menus])=>({meal_date,menus}))};
       if(name==='admin_apply_meal_calendar_v1'){
         window.qaWrites++;
         if(p.p_admin_pin!=='1234')throw Error('ADMIN_PIN_INVALID');
         if(window.qaMode==='stale'||p.p_expected_revision!==revision())throw Error('STALE_MEAL_CALENDAR');
         for(const r of p.p_rows)window.qaRows.set(r.meal_date,r.menus);
         for(const d of p.p_delete_dates)window.qaRows.delete(d);
         window.qaRevision++;
         return {revision:revision(),upserted:p.p_rows.length,deleted:p.p_delete_dates.length};
       }
       throw Error('unexpected RPC');
     };
     document.getElementById('loginView').classList.add('hidden');document.getElementById('appView').classList.remove('hidden');document.getElementById('adminActionGroup').classList.remove('collapsed');renderTabs();
   });
   await page.locator('#mealManageBtn').click();
   const file=page.locator('#mealManageFiles'),status=page.locator('#mealManageStatus'),preview=page.locator('#mealManagePreview'),apply=page.locator('#mealManageApply'),pin=page.locator('#mealManagePin');
   const files=[makeFile(7,'xls'),makeFile(14,'xlsx')];
   await file.setInputFiles(files);await page.waitForFunction(()=>document.getElementById('mealManagePreview').textContent.includes('신규 14일'));
   assert.equal(await preview.locator('.meal-preview-row').count(),14);
   assert.equal(await page.evaluate(()=>window.qaWrites),0);assert.equal(await file.isDisabled(),true);
   await pin.fill('9999');await apply.click();await page.waitForFunction(()=>document.getElementById('mealManageStatus').textContent.includes('올바르지'));
   assert.equal(await pin.inputValue(),'');assert.equal(await preview.locator('.meal-preview-row').count(),14);
   await pin.fill('1234');await apply.click();await page.waitForFunction(()=>document.getElementById('mealManageStatus').textContent.includes('저장 완료'));
   assert.equal(await page.evaluate(()=>window.qaRows.size),14);assert.equal(await pin.inputValue(),'');
   await file.setInputFiles(files);await page.waitForFunction(()=>document.getElementById('mealManagePreview').textContent.includes('동일 14일'));assert.equal(await apply.isDisabled(),true);
   await page.locator('#mealManageCancelPreview').click();await page.locator('#mealManageLoad').click();await page.waitForFunction(()=>document.getElementById('mealManageMenus').value.includes('시험메뉴'));
   await page.locator('#mealManageMenus').fill('쌀밥\n국\n<svg onload=alert(1)>\n반찬\n김치');await page.locator('#mealManageEdit').click();
   await page.waitForFunction(()=>document.getElementById('mealManagePreview').textContent.includes('변경 1일'));assert.equal(await preview.locator('svg').count(),0);
   await page.evaluate(()=>window.qaMode='stale');await pin.fill('1234');await apply.click();await page.waitForFunction(()=>document.getElementById('mealManageStatus').textContent.includes('다른 관리자'));
   assert.equal(await apply.isDisabled(),true);assert.equal(await preview.locator('.meal-preview-row').count(),0);
   await page.evaluate(()=>window.qaMode='ok');await page.locator('#mealManageEdit').click();await page.waitForFunction(()=>document.getElementById('mealManagePreview').textContent.includes('변경 1일'));await pin.fill('1234');await apply.click();await page.waitForFunction(()=>document.getElementById('mealManageStatus').textContent.includes('저장 완료'));
   assert.equal(await page.evaluate(()=>window.qaRows.get('2026-12-07')[2]),'<svg onload=alert(1)>');
   await page.locator('#mealManageDelete').click();await page.waitForFunction(()=>document.getElementById('mealManagePreview').textContent.includes('삭제 1일'));await pin.fill('1234');await apply.click();await page.waitForFunction(()=>document.getElementById('mealManageStatus').textContent.includes('저장 완료'));assert.equal(await page.evaluate(()=>window.qaRows.size),13);
   await file.setInputFiles({name:'wrong.xls',mimeType:'application/octet-stream',buffer:Buffer.from('not excel')});await page.waitForFunction(()=>document.getElementById('mealManageStatus').textContent.includes('올바르지'));assert.equal(await apply.isDisabled(),true);
   await file.setInputFiles(files);await page.waitForFunction(()=>document.getElementById('mealManagePreview').textContent.includes('신규 1일'));
   await pin.fill('1234');
   await page.evaluate(()=>window.workmoaMealAdmin.notifyChanged());
   assert.equal(await apply.isDisabled(),true);assert.equal(await pin.inputValue(),'');
   assert.equal(await preview.locator('.meal-preview-row').count(),14);
   assert.ok((await status.innerText()).includes('다른 식단 변경'));
   await page.locator('#mealManageCancelPreview').click();
   await file.setInputFiles(files);await page.waitForFunction(()=>document.getElementById('mealManagePreview').textContent.includes('신규 1일'));
   assert.equal(await apply.isDisabled(),false);
   await page.evaluate(()=>{window.qaFresh=false;window.workmoaMealAdmin.sync();});assert.equal(await apply.isDisabled(),true);
   await page.evaluate(()=>{window.qaFresh=true;window.workmoaMealAdmin.sync();});await pin.fill('1234');
   const layout=await page.locator('#mealManageBackdrop .modal').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().width<=innerWidth);
   assert.ok(layout,'modal overflow');
   await page.evaluate(()=>{window.qaAdmin=false;clearAdminSensitiveRenderedState();renderTabs();});
   assert.equal(await pin.inputValue(),'');assert.equal(await preview.locator('.meal-preview-row').count(),0);assert.equal(await page.locator('#mealManageBtn').isVisible(),false);assert.equal(await page.locator('#mealManageBackdrop').evaluate(el=>el.classList.contains('open')),false);
   console.log('PASS meal administrator browser '+width+'px: binary worker, multi-file, preview, PIN, no-op, edit, stale, delete, malformed, freshness, role revocation, layout');
   await page.close();
  }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
