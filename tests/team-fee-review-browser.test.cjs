'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {validate}=require('../team-fee-review.js');
const {chromium}=require(path.resolve(process.argv[2]));
const root=path.resolve(__dirname,'..');
const fixture={source_as_of:'2026-12-04T19:44:00+09:00',monthly_fee_krw:10000,
 members:[{id:1,name:'가상 직원 A'},{id:2,name:'<img src=x onerror=alert(1)>'}],
 global_exempt_months:['2026-07'],individual_exemptions:[{person:2,month:'2026-01',reason:'신규'}],
 membership_periods:[{person:1,from:'2026-01',to:'2026-12'},{person:2,from:'2026-01',to:'2026-06'},{person:1,from:'2027-01',to:'2027-01',provisional:true}],
 transactions:[{id:1,person:1,date:'2026-09-11',time:'16:09',amount:60000,start:'2026-08',months:['2026-08','2026-09','2026-10','2026-11','2026-12','2027-01'],memo:'선납'}]};
const model=validate(fixture);
assert.deepEqual(model.summary(2026),{due:160000,covered:50000,overdue:110000,scheduled:0,received:60000,provisionalPrepaid:0});
assert.equal(model.summary(2027).provisionalPrepaid,10000);
assert.equal(model.status(1,'2026-07'),'exempt');assert.equal(model.status(2,'2026-01'),'exempt');
assert.equal(model.status(2,'2026-08'),'outside');assert.equal(model.status(1,'2027-01'),'prepaid');
assert.equal(model.status(2,'2027-01'),'unknown');assert.equal(model.status(1,'2026-01'),'unpaid');
for(const mutate of [
 d=>d.transactions[0].amount=50000,
 d=>d.transactions.push({...d.transactions[0],id:2}),
 d=>{d.transactions[0].months[0]='2026-07';d.transactions[0].start='2026-07';},
 d=>d.transactions[0].date='2026-02-30',
 d=>d.transactions[0].person=999,
 d=>d.membership_periods.push({...d.membership_periods[0]}),
 d=>d.members.push({...d.members[0]}),
 d=>d.monthly_fee_krw=1,
 d=>d.individual_exemptions.push({person:2,month:'2026-08',reason:'bad'}),
 d=>d.transactions[0].months[1]='2026-08'
]){const d=structuredClone(fixture);mutate(d);assert.throws(()=>validate(d),/TEAM_FEE_INVALID_DATA/);}
console.log('PASS team fee ledger validation: totals, allocation, provisional membership, 10 malformed cases');
const server=http.createServer((req,res)=>{
 const p=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(!p.startsWith(root+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':{'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'}[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
 try{for(const width of [360,412,1280]){
  const page=await browser.newPage({viewport:{width,height:850},timezoneId:'Asia/Seoul'});
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await page.goto(origin+'/index.html');await page.waitForFunction(()=>!!window.workmoaTeamFeeReview);
  await page.evaluate(()=>{
   state.me={employee_id:1,is_admin:true};state.sessionToken='synthetic-token';state.initialPinRequired=false;
   window.qaAdmin=false;window.qaOwner=true;activeAdminMode=()=>window.qaAdmin;
   sharedPersistentSessionMismatch=()=>!window.qaOwner;dataManagementSessionCurrent=()=>window.qaAdmin&&window.qaOwner;appHasPendingOperation=()=>false;
   document.getElementById('loginView').classList.add('hidden');document.getElementById('appView').classList.remove('hidden');
   setAdminToolsExpanded(true);
  });
  await page.locator('#teamFeeBtn').evaluate(el=>el.click());
  assert.equal(await page.locator('#teamFeeBackdrop').evaluate(el=>el.classList.contains('open')),false);
  await page.evaluate(()=>{window.qaAdmin=true;document.getElementById('teamFeeBtn').classList.remove('hidden');});
  await page.locator('#teamFeeBtn').evaluate(el=>el.click());
  await page.locator('#teamFeeFile').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.locator('#teamFeeBody table').waitFor();
  assert.match(await page.locator('#teamFeeBody').innerText(),/160,000원/);
  assert.match(await page.locator('#teamFeeBody').innerText(),/110,000원/);
  assert.equal(await page.locator('#teamFeeBody img').count(),0);
  assert.equal(await page.locator('#teamFeeBody tbody tr').count(),2);
  await page.locator('#teamFeeYear').selectOption('2027');
  assert.match(await page.locator('#teamFeeBody').innerText(),/선납/);
  assert.match(await page.locator('#teamFeeBody').innerText(),/미확정/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.evaluate(()=>{window.qaOwner=false;window.workmoaTeamFeeReview.sync();});
  assert.equal(await page.locator('#teamFeeBody').innerText(),'');
  assert.equal(await page.locator('#teamFeeBackdrop').evaluate(el=>el.classList.contains('open')),false);
  await page.evaluate(()=>{window.qaOwner=true;document.getElementById('teamFeeBtn').click();});
  await page.locator('#teamFeeFile').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.locator('#teamFeeBody table').waitFor();
  await page.evaluate(()=>{window.qaAdmin=false;window.workmoaTeamFeeReview.sync();});
  assert.equal(await page.locator('#teamFeeBody').innerText(),'');
  assert.equal(await page.locator('#teamFeeBackdrop').evaluate(el=>el.classList.contains('open')),false);
  console.log('PASS team fee browser '+width+'px: admin gate, import, totals, literal text, future, shared ownership, revoke');
  await page.close();
 }}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
