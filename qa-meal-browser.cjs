const assert=require('node:assert/strict');
const XLSX=require('./vendor/xlsx-0.20.3.full.min.js');
const {chromium}=require(process.argv[2]||'playwright');
(async()=>{
 const b=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
  const page=await b.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const origin='http://127.0.0.1:8765/';
  await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.goto(origin+'qa-harness.html');
  const rows=Array.from({length:10},()=>Array(8).fill(null));
  rows[0][0]='송도사업소 주간 식단표 12월';rows[1][0]='날짜요일';rows[3][0]='점심';rows[9][0]='원산지';
  const serial=(Date.UTC(2026,11,28)-Date.UTC(1899,11,30))/86400000;
  for(let c=1;c<=7;c++){rows[1][c]=serial+c-1;rows[2][c]=['월요일','화요일','수요일','목요일','금요일','토요일','일요일'][c-1];if(c!==5)for(let r=3;r<=7;r++)rows[r][c]='테스트 메뉴 '+r;}
  rows[9][5]='*1월 1일 식당 휴무*';
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'메뉴');
  const file={name:'QA.xls',mimeType:'application/vnd.ms-excel',buffer:Buffer.from(new Uint8Array(XLSX.write(wb,{bookType:'xls',type:'array'})))};
  await page.locator('#mealManageFiles').setInputFiles(file);
  await page.waitForFunction(()=>document.querySelectorAll('.meal-preview-row').length===7);
  assert.match(await page.locator('#mealManagePreview').innerText(),/2027-01-01[\s\S]*식당 휴무/);
  assert.match(await page.locator('#mealManageFileInfo').innerText(),/QA.xls/);
  await page.locator('#mealManagePin').fill('1234');await page.locator('#mealManageApply').click();
  await page.waitForFunction(()=>document.getElementById('mealManageStatus').textContent.includes('저장 완료'));
  assert.equal(await page.evaluate('writes'),1);
  await page.evaluate('mountMeal()');
  assert.equal(await page.locator('[data-meal-date="2027-01-01"]').innerText(),'식당 휴무');
  await page.evaluate("workmoaMealCalendar.openDay('2027-01-01')");
  assert.equal(await page.locator('#mealDayMenus').innerText(),'식당 휴무');
  assert.deepEqual(errors,[]);
  console.log('PASS Chromium XLS → native file selection → real worker → 7-day preview → mocked write → calendar + day detail');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
