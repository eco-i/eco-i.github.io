'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {validate,carryCandidates,carryRoster}=require('../team-fee-review.js');
const {arrearsReport}=require('../team-fee-overview.js');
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
 d=>{d.transactions[0].months[0]='2025-12';d.transactions[0].start='2025-12';},
 d=>d.transactions[0].date='2026-02-30',
 d=>d.transactions[0].person=999,
 d=>d.membership_periods.push({...d.membership_periods[0]}),
 d=>d.members.push({...d.members[0]}),
 d=>d.monthly_fee_krw=1,
 d=>d.individual_exemptions.push({person:2,month:'2026-08',reason:'bad'}),
 d=>d.transactions[0].months[1]='2026-08'
]){const d=structuredClone(fixture);mutate(d);assert.throws(()=>validate(d),/TEAM_FEE_INVALID_DATA/);}
console.log('PASS team fee ledger validation: totals, allocation, provisional membership, 10 malformed cases');
{
 const d=structuredClone(fixture);
 d.global_exempt_months.push('2026-08','2026-09');
 assert.equal(validate(d).waiting,20000);
 d.membership_periods.push({person:1,from:'2027-02',to:'2027-04'});
 d.individual_exemptions.push({person:1,month:'2027-02',reason:'new'});
 const after=validate(d);
 assert.equal(after.waiting,0);
 assert.deepEqual(after.moves.map(m=>m.to),['2027-03','2027-04']);
 assert.deepEqual(after.data.transactions,fixture.transactions);
 d.global_exempt_months=['2026-07'];
 assert.equal(validate(d).moves.length,0);
}
{
 const d=structuredClone(fixture);
 d.members.push({id:3,name:'가상 직원 C'});
 d.membership_periods.push({person:3,from:'2026-11',to:'2026-12'});
 assert.deepEqual(carryCandidates(d,2027).map(p=>p.id),[1,3]);
 assert.deepEqual(carryCandidates(d,2026),[]);
 const before=validate(d),after=carryRoster(d,2027,[1]);
 for(const field of ['members','transactions','global_exempt_months','individual_exemptions'])assert.deepEqual(after.data[field],d[field]);
 assert.deepEqual(after.arrears(1,2027),before.arrears(1,2027));
 assert.equal(after.status(1,'2027-01'),'prepaid');
 assert.equal(after.status(1,'2027-02'),'future');
 assert.equal(after.status(3,'2027-01'),'unknown');
 assert.deepEqual(carryCandidates(after.data,2027).map(p=>p.id),[3]);
 for(const bad of [[],[2],[1,1],[999]])assert.throws(()=>carryRoster(d,2027,bad));
 assert.throws(()=>carryRoster(after.data,2027,[1]));
 const partial=structuredClone(d);
 partial.membership_periods.push({person:3,from:'2027-03',to:'2027-04'});
 assert.deepEqual(carryCandidates(partial,2027).map(p=>p.id),[1]);
 const long=structuredClone(d);long.membership_periods[2].to='2028-03';
 const extended=carryRoster(long,2027,[1]);
 assert.ok(extended.data.membership_periods.some(p=>p.person===1&&p.from==='2028-01'&&p.to==='2028-03'&&p.provisional));
 const waiting=structuredClone(d);waiting.global_exempt_months.push('2026-12','2027-01');
 assert.equal(validate(waiting).waiting,20000);
 assert.equal(carryRoster(waiting,2027,[1]).waiting,0);
 assert.deepEqual(carryRoster(waiting,2027,[1]).data.transactions,waiting.transactions);
 console.log('PASS prior-year roster: order, eligibility, selective import, no duplicate, debt, prepayment, waiting, exemptions and original transaction preservation');
}
{
 const rows=[
  {id:1,name:'현재 직원',arrears:['2026-08','2026-09','2026-10','2026-11','2026-12'],months:['unpaid','unpaid','unpaid',...Array(9).fill('future')]},
  {id:2,name:'전출 직원',arrears:['2026-01'],months:Array(12).fill('outside')},
  {id:3,name:'완납 직원',arrears:[],months:['paid','prepaid','exempt',...Array(9).fill('future')]}
 ];
 const r=arrearsReport(rows,2027);
 assert.equal(r.total,90000);assert.equal(r.previous,60000);assert.equal(r.current,30000);
 assert.equal(r.months,9);assert.deepEqual(r.people.map(p=>p.id),[1,2]);
 assert.deepEqual(r.people[0].groups.map(g=>g.label),['2026년 8~12월 · 50,000원','2027년 1~3월 · 30,000원']);
 assert.equal(arrearsReport([rows[2]],2027).total,0);
 assert.equal(arrearsReport([{...rows[2],months:Array(12).fill('unpaid')}],2027).total,120000);
 console.log('PASS arrears aggregation, ordering, transferred employee, exemptions and zero balance');
}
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
  await page.evaluate(fixture=>{
   window.qaSaved=null;confirmMutationWithSessionGuard=()=>true;pageLifecycleWriteFreshnessReady=()=>true;
   rpc=async(name,p)=>{
    if(p.p_token!=='synthetic-token'||'p_admin_pin' in p)throw Error('invalid');
    if(name==='admin_read_team_fee_v2')return {revision:'rev1',payload:structuredClone(fixture)};
    if(name==='admin_apply_team_fee_v2'&&['rev1','rev2'].includes(p.p_expected_revision)){
     if(window.qaStale)throw Error('STALE_TEAM_FEE_LEDGER');
     window.qaSaved=p.p_payload;return {revision:'rev2',changed:true};
    }
    throw Error('unknown');
   };
  },fixture);
  const authorize=async id=>page.click('#'+id);
  await page.locator('#teamFeeBtn').evaluate(el=>el.click());
  assert.equal(await page.locator('#teamFeePin').count(),0);
  assert.equal(await page.locator('#teamFeeFile').count(),0);
  await page.locator('#teamFeeBody table').waitFor();
  assert.match(await page.locator('#teamFeeBody').innerText(),/160,000원/);
  assert.match(await page.locator('#teamFeeBody').innerText(),/110,000원/);
  assert.equal(await page.locator('#teamFeeBody img').count(),0);
  assert.equal(await page.locator('#teamFeeBody tbody tr').count(),2);
  const full=page.locator('#teamFeeBody td.fee-full-exempt');
  assert.equal(await full.count(),1);
  assert.equal(await full.getAttribute('rowspan'),'2');
  assert.match(await full.innerText(),/정기 인사발령에 따른 면제/);
  const first=page.locator('#teamFeeBody tbody tr').first();
  assert.equal(await first.locator('td[colspan="5"]').count(),1);
  const adminPaid=first.locator('td[colspan="5"]');
  const styleOf=loc=>loc.evaluate(e=>({color:getComputedStyle(e).color,weight:getComputedStyle(e).fontWeight}));
  assert.deepEqual(await styleOf(adminPaid.locator('.fee-payment-stamp')), {color:'rgb(55, 65, 81)',weight:'400'});
  assert.deepEqual(await styleOf(adminPaid.locator('.fee-payment-amount')), {color:'rgb(86, 55, 16)',weight:'700'});
  await first.locator('button').first().click();
  await page.fill('#feeWhen','2026-01-20T09:12');
  await page.fill('#feeAmount','60000');
  await authorize('teamFeeSave');
  assert.equal(await page.evaluate(()=>window.qaSaved.transactions.length),2);
  assert.equal(await first.locator('td[colspan="6"]').count(),1);
  await first.locator('button').first().click();
  await page.fill('#feeAmount','50000');
  await authorize('teamFeeSave');
  assert.equal(await page.evaluate(()=>window.qaSaved.transactions[1].amount),50000);
  await first.locator('button').first().click();
  await authorize('feeRemove');
  assert.deepEqual(await page.evaluate(()=>window.qaSaved.transactions),fixture.transactions);
  await first.locator('button').first().click();
  await page.fill('#feeAmount','70000');
  assert.match(await page.innerText('#feePreview'),/이미 납부/);
  await page.click('#feeNew');
  await page.click('[data-fee-section=exempt]');
  await page.fill('#feeStart','2026-01');
  await authorize('teamFeeSave');
  assert.equal(await page.evaluate(()=>window.qaSaved.individual_exemptions.length),2);
  await page.selectOption('#feeMode','global');
  assert.equal(await page.isVisible('#feePerson'),false);
  await page.fill('#feeStart','2026-08');
  assert.match(await page.innerText('#feePreview'),/대기/);
  await authorize('teamFeeSave');
  assert.match(await page.innerText('#teamFeeBody'),/이월 대기금 .*10,000원/);
  await page.locator('.fee-exempt-info button').filter({hasText:/^8월$/}).click();
  await authorize('teamFeeSave');
  assert.deepEqual(await page.evaluate(()=>window.qaSaved.transactions),fixture.transactions);
  await page.selectOption('#feeMode','global');
  await page.fill('#feeStart','2026-01');
  await authorize('teamFeeSave');
  await page.locator('.fee-exempt-info button').filter({hasText:/^1월$/}).click();
  await authorize('teamFeeSave');
  assert.equal(await page.evaluate(()=>window.qaSaved.individual_exemptions.length),2);
  await page.selectOption('#feeMode','global');
  await page.fill('#feeStart','2026-03');
  await authorize('teamFeeSave');
  assert.deepEqual(await page.evaluate(()=>window.qaSaved.global_exempt_months),['2026-03','2026-07']);
  assert.match(await page.innerText('#teamFeeBody'),/130,000원/);
  await page.locator('.fee-exempt-info button').filter({hasText:'3월'}).click();
  assert.equal(await page.innerText('#teamFeeSave'),'전체 면제 해제');
  await authorize('teamFeeSave');
  assert.deepEqual(await page.evaluate(()=>window.qaSaved.global_exempt_months),['2026-07']);
  assert.equal(await page.evaluate(()=>window.qaSaved.individual_exemptions.length),2);
  assert.deepEqual(await page.evaluate(()=>window.qaSaved.transactions),fixture.transactions);
  console.log('PASS manual exemption, payment conflict, preservation and undo',width);
  await page.click('[data-fee-section=join]');
  assert.equal(await page.isVisible('#feePerson'),false);
  assert.equal(await page.isVisible('#feeName'),true);
  await page.fill('#feeStart','2027-01');
  await page.fill('#feeEnd','2027-12');
  await page.fill('#feeName','가상 직원 C');
  await authorize('teamFeeSave');
  assert.equal(await page.evaluate(()=>window.qaSaved.members.length),3);
  assert.equal(await page.locator('#teamFeeBody tbody tr').count(),1);
  assert.match(await page.innerText('#teamFeeBody tbody'),/가상 직원 C/);
  await page.selectOption('#feeMode','leave');
  assert.equal(await page.isVisible('#feeName'),false);
  await page.selectOption('#feePerson','3');
  await page.fill('#feeStart','2027-06');
  await authorize('teamFeeSave');
  assert.equal(await page.evaluate(()=>window.qaSaved.membership_periods.at(-1).to),'2027-06');
  await page.selectOption('#feeMode','return');
  await page.selectOption('#feePerson','3');
  await page.fill('#feeStart','2027-10');
  await page.fill('#feeEnd','2027-12');
  await authorize('teamFeeSave');
  assert.equal(await page.evaluate(()=>window.qaSaved.membership_periods.at(-1).person),3);
  await page.selectOption('#feeMode','order');
  await page.getByRole('button',{name:'가상 직원 C 위로'}).click();
  await authorize('teamFeeSave');
  assert.deepEqual(await page.evaluate(()=>window.qaSaved.members.map(x=>x.id)),[1,3,2]);
  assert.deepEqual(await page.evaluate(()=>window.qaSaved.transactions),fixture.transactions);
  console.log('PASS roster add, leave, return, move, distinct annual rows',width);
  console.log('PASS payment create, edit, delete, overlap, exemptions, membership',width);
  await page.locator('#teamFeeYear').selectOption('2027');
  const debt=page.locator('#teamFeeBody .fee-arrears');
  assert.match(await debt.innerText(),/이전 연도 미납 100,000원/);
  await debt.locator('button').first().click();
  assert.equal(await page.inputValue('#feeStart'),'2026-02');
  assert.equal(await page.inputValue('#feeAmount'),'50000');
  await page.fill('#feeAmount','10000');
  await authorize('teamFeeSave');
  await page.locator('#teamFeeYear').selectOption('2027');
  assert.match(await debt.innerText(),/이전 연도 미납 90,000원/);
  assert.match(await page.locator('#teamFeeBody').innerText(),/선납/);
  assert.match(await page.locator('#teamFeeBody').innerText(),/미확정/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(await page.isDisabled('#feeCarryRoster'),false);
  await page.click('#feeCarryRoster');
  assert.equal(await page.inputValue('#feeMode'),'carry');
  const candidates=page.locator('#feeRosterList input[type=checkbox]');
  assert.equal(await candidates.count(),1);
  assert.equal(await candidates.first().isChecked(),true);
  await candidates.first().uncheck();
  assert.equal(await page.isDisabled('#teamFeeSave'),true);
  await candidates.first().check();
  assert.match(await page.innerText('#feePreview'),/2027년 1~12월/);
  const prior=await page.evaluate(()=>structuredClone(window.qaSaved));
  await authorize('teamFeeSave');
  const imported=await page.evaluate(()=>window.qaSaved);
  assert.deepEqual(imported.members,prior.members);
  assert.deepEqual(imported.transactions,prior.transactions);
  assert.deepEqual(imported.individual_exemptions,prior.individual_exemptions);
  assert.ok(imported.membership_periods.some(p=>p.person===1&&p.from==='2027-01'&&p.to==='2027-12'&&!p.provisional));
  assert.equal(await page.locator('#feeRosterList input[type=checkbox]').count(),0);
  assert.equal(await page.isDisabled('#teamFeeSave'),true);
  assert.equal(await page.locator('#teamFeeBody tbody tr').count(),2);
  console.log('PASS select prior-year roster and prevent duplicate import',width);
  await page.evaluate(()=>{window.qaOwner=false;window.workmoaTeamFeeReview.sync();});
  assert.equal(await page.locator('#teamFeeBody').innerText(),'');
  assert.equal(await page.locator('#teamFeeBackdrop').evaluate(el=>el.classList.contains('open')),false);
  await page.evaluate(()=>{window.qaOwner=true;document.getElementById('teamFeeBtn').click();});

  await page.locator('#teamFeeBody table').waitFor();
  await page.evaluate(()=>{window.qaAdmin=false;window.workmoaTeamFeeReview.sync();});
  assert.equal(await page.locator('#teamFeeBody').innerText(),'');
  assert.equal(await page.locator('#teamFeeBackdrop').evaluate(el=>el.classList.contains('open')),false);
  assert.deepEqual(await page.locator('#adminActionGroup button').evaluateAll(a=>a.map(b=>b.textContent)),['최근 변경','직원 관리','팀비 관리','식단표 관리','정비기간 관리','용량 관리','데이터 관리']);
  assert.deepEqual(await page.locator('.tab').evaluateAll(a=>a.map(b=>b.dataset.view)),['meal','mine','all','leave','longservice','teamfee']);
  await page.evaluate(()=>{
    state.me={employee_id:1,is_admin:false};state.view='mine';window.qaAdmin=false;window.qaOwner=true;
    fingerprintCurrentSharedSessionMismatch=()=>!window.qaOwner;dataManagementSessionCurrent=()=>window.qaOwner;
    sharedSessionContextCurrent=()=>window.qaOwner;canAccessHolidayWorkList=()=>false;
    window.qaOverviewCalls=0;
    rpc=async(name,p)=>{if(name!=='get_team_fee_overview_v1')throw Error('unexpected RPC');window.qaOverviewCalls++;
      if(window.qaHold)await new Promise(r=>window.qaRelease=r);
      if(window.qaFail)throw Error('TEAM_FEE_NO_PERMISSION');
      if(p.p_year>2026)return {year:p.p_year,deposit:{bank:'Test Bank',number:'0000-00-0000000',holder:'Test Owner'},as_of:'2027-01-02',rows:[{id:1,name:'가상 직원',in_year:false,arrears:['2026-08','2026-09','2026-10','2026-11','2026-12'],payments:[],months:Array(12).fill('unknown')}]};
      return {year:p.p_year,deposit:{bank:'Test Bank',number:'0000-00-0000000',holder:'Test Owner'},as_of:'2026-12-04',rows:[{id:1,name:'<img src=x onerror=alert(1)>',payments:[{date:'2026-03-02',time:'15:42',amount:60000,months:['2026-01','2026-02','2026-03','2026-04','2026-05','2026-06']}],months:['paid','paid','paid','paid','paid','paid','exempt','unpaid','unpaid','unpaid','unpaid','unpaid']}]};
    };
    renderTabs();
  });
  await page.locator('.tab[data-view=teamfee]').click();
  await page.locator('#teamFeeOverviewBody table').waitFor();
  assert.match(await page.innerText('.fee-deposit'),/Test Bank 0000-00-0000000/);
  await page.evaluate(()=>{
   const draw=CanvasRenderingContext2D.prototype.fillText;
   window.drawn=[];
   CanvasRenderingContext2D.prototype.fillText=function(...args){window.drawn.push(args[0]);return draw.apply(this,args);};
   window.clock=Date.now;Date.now=()=>Date.parse('2026-12-14T06:03:45Z');
  });
  for(const y of ['2026','2027']){
   if(y==='2027')await page.selectOption('#teamFeeOverviewYear',y);
   await page.locator('.fee-rate').waitFor();
   assert.doesNotMatch(await page.innerText('#teamFeeOverviewCard'),/기준일/);
   assert.match(await page.textContent('.fee-rate'),/월 팀비 10,000원/);
   const rect=async selector=>page.locator(selector).boundingBox();
   const account=await rect('.fee-deposit strong'),rate=await rect('.fee-rate'),yearBox=await rect('#teamFeeOverviewYear');
   assert.ok(account.x+account.width<=rate.x);
   for(const id of ['#feeDownload','#feeShare']){
    const btn=await rect(id);assert.ok(btn.y+btn.height<=yearBox.y+1);
   }
  }
  await page.selectOption('#teamFeeOverviewYear','2026');
  await page.locator('#feeDownload').waitFor();
  const dl=page.waitForEvent('download');await page.click('#feeDownload');
  const jpg=await dl;
  assert.match(jpg.suggestedFilename(),/2026.*\.jpg$/);
  assert.equal(jpg.suggestedFilename(),'팀비현황_2026년_2026-12-14_1503.jpg');
  assert.ok(await page.evaluate(()=>window.drawn.includes('2026. 12. 14.(월) 15:03')&&!window.drawn.some(s=>/기준일|근무모아|팀 내부 공유용/.test(String(s)))));
  assert.ok(await page.evaluate(()=>window.drawn.includes('누적 미납 현황')&&window.drawn.includes('미납 직원 1명 · 미납 5개월')&&window.drawn.includes('2026년 8~12월 · 50,000원')));
  await page.evaluate(()=>{window.drawn=[];Date.now=()=>Date.parse('2026-12-14T15:01:00Z');});
  const buf=fs.readFileSync(await jpg.path());
  assert.equal(buf.slice(0,3).toString('hex'),'ffd8ff');
  assert.ok(buf.length>10000);
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'canShare',{configurable:true,value:o=>o.files[0].type==='image/jpeg'});
    Object.defineProperty(navigator,'share',{configurable:true,value:async o=>{const f=o.files[0],img=await createImageBitmap(f);window.photoInfo=[img.width,img.height,f.name];}});
  });
  await page.click('#feeShare');await page.waitForFunction(()=>window.photoInfo);
  const info=await page.evaluate(()=>window.photoInfo);
  assert.equal(info[2],'팀비현황_2026년_2026-12-15_0001.jpg');
  assert.ok(await page.evaluate(()=>window.drawn.includes('2026. 12. 15.(화) 00:01')&&!window.drawn.some(s=>/근무모아|팀 내부 공유용/.test(String(s)))));
  await page.evaluate(()=>{Date.now=window.clock;});
  assert.equal(info[0],2184);assert.ok(info[1]>400);
  console.log('PASS JPEG download, file share, full grid',width,info);
  const group=page.locator('#teamFeeOverviewBody td[colspan="6"]');
  assert.equal(await group.count(),1);
  assert.deepEqual(await group.locator('span').evaluateAll(els=>els.map(e=>({color:getComputedStyle(e).color,weight:getComputedStyle(e).fontWeight}))),Array(2).fill({color:'rgb(55, 65, 81)',weight:'400'}));
  assert.deepEqual(await group.locator('b').evaluate(e=>({color:getComputedStyle(e).color,weight:getComputedStyle(e).fontWeight})),{color:'rgb(86, 55, 16)',weight:'700'});
  for(const part of ['3. 2.(월)','15:42','60,000원'])assert.ok((await group.innerText()).includes(part));
  assert.equal(await page.locator('#teamFeeOverviewBody img').count(),0);
  assert.match(await page.locator('#teamFeeOverviewBody').innerText(),/50,000원/);
  assert.equal(await page.locator('#calendarCard').isVisible(),false);
  assert.equal(await page.locator('#teamFeeBtn').isVisible(),false);
  assert.equal(await page.locator('#teamFeeOverviewCard input[type=file]').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const currentBanner=page.locator('#teamFeeOverviewBody .fee-arrears');
  assert.equal(await currentBanner.count(),1);
  assert.equal(await currentBanner.locator('.fee-arrears-total').innerText(),'50,000원');
  assert.match(await currentBanner.innerText(),/미납 직원 1명 · 미납 5개월/);
  assert.match(await currentBanner.innerText(),/2026년 8~12월 · 50,000원/);
  assert.equal(await page.locator('#teamFeeOverviewBody td[data-status=unpaid]').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(254, 202, 202)');
  await page.selectOption('#teamFeeOverviewYear','2027');
  const banner=page.locator('#teamFeeOverviewBody .fee-arrears');
  assert.match(await banner.innerText(),/가상 직원 · 5개월 · 50,000원/);
  assert.match(await banner.innerText(),/2026년 8~12월 · 50,000원/);
  assert.match(await banner.innerText(),/누적 미납 50,000원/);
  assert.equal(await banner.locator('button').count(),0);
  assert.equal(await page.locator('#teamFeeOverviewBody tbody tr').count(),0);
  await page.click('#feeShare');await page.waitForFunction(()=>window.photoInfo[2].includes('2027'));
  assert.ok((await page.evaluate(()=>window.photoInfo[1]))>400);
  assert.ok(await page.evaluate(()=>window.drawn.includes('누적 미납 현황')&&window.drawn.includes('가상 직원 · 5개월 · 50,000원')));
  await page.selectOption('#teamFeeOverviewYear','2026');
  await page.locator('#teamFeeOverviewBody table').waitFor();
  await page.evaluate(()=>{window.qaHold=true;void window.workmoaTeamFeeOverview.load();});
  await page.waitForFunction(()=>!!window.qaRelease);
  await page.evaluate(()=>{window.qaOwner=false;window.workmoaTeamFeeOverview.sync();window.qaRelease();window.qaHold=false;});
  assert.equal(await page.locator('#teamFeeOverviewBody').innerText(),'');
  assert.equal(await page.locator('#feePhotoActions button').count(),0);
  await page.evaluate(()=>{window.qaOwner=true;window.qaFail=true;});
  await page.locator('#teamFeeOverviewRetry').click();
  await page.waitForFunction(()=>document.getElementById('teamFeeOverviewStatus').textContent.includes('불러오지 못했습니다'));
  assert.equal(await page.locator('#teamFeeOverviewBody').innerText(),'');
  await page.evaluate(()=>{window.qaFail=false;});
  await page.locator('#teamFeeOverviewRetry').click();
  await page.locator('#teamFeeOverviewBody table').waitFor();
  await page.evaluate(()=>{state.view='mine';renderTabs();});
  assert.equal(await page.locator('#teamFeeOverviewCard').isVisible(),false);
  assert.equal(await page.locator('#teamFeeOverviewBody').innerText(),'');
  console.log('PASS team fee overview '+width+'px: menu order, sixth tab, normal viewer, scope change, denied read, retry, exit');
  console.log('PASS team fee browser '+width+'px: admin gate, entry, totals, literal text, future, shared ownership, revoke');
  await page.close();
 }}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
