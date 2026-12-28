const assert=require('node:assert/strict');
const fs=require('node:fs');
const XLSX=require('../vendor/xlsx-0.20.3.full.min.js');
for(const f of ['meal-import-core','meal-file-adapter','meal-calendar','meal-admin'])require('../'+f+'.js');
const {parseWeek,mergeWeeks}=WorkmoaMealImportCore,{normalize}=WorkmoaMealCalendarCore,{buildPlan,validateRows}=WorkmoaMealAdminCore;
const date0=Date.UTC(2026,11,28),epoch=Date.UTC(1899,11,30),serial0=(date0-epoch)/86400000;
function week(){
 const rows=Array.from({length:10},()=>Array(8).fill(null));
 rows[0][0]='송도사업소 주간 식단표 12월';rows[1][0]='날짜요일';rows[3][0]='점심';rows[9][0]='원산지';
 for(let c=1;c<=7;c++){rows[1][c]=serial0+c-1;rows[2][c]=['월요일','화요일','수요일','목요일','금요일','토요일','일요일'][c-1];for(let r=3;r<=7;r++)rows[r][c]='메뉴 '+r;}
 return {sheetCount:1,date1904:false,rows};
}
function empty(w,c=5){for(let r=3;r<=8;r++)w.rows[r][c]=null;}
function fromRows(w,ext='xls'){
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(w.rows),'메뉴');
 return WorkmoaMealFile.readWeek(new Uint8Array(XLSX.write(wb,{bookType:ext,type:'array'})),'meal.'+ext,XLSX);
}
let w=week();assert.equal(parseWeek(w)[4].menus.length,5); // Jan 1 can be open.
empty(w);w.rows[9][5]='*1월 1일 식당 휴무*';
for(const ext of ['xls','xlsx']){
 const rows=fromRows(w,ext);assert.deepEqual(rows[4],{meal_date:'2027-01-01',menus:['식당 휴무']});assert.equal(rows.length,7);
 assert.equal(mergeWeeks([rows,rows]).length,7);
 const snapshot={revision:'00000000-0000-0000-0000-000000000000',rows};
 assert.deepEqual(normalize(snapshot,'2026-12-28','2027-01-03').rows.get('2027-01-01'),['식당 휴무']);
 assert.equal(buildPlan(rows,[],snapshot).upserts.length,0);
 assert.equal(buildPlan(rows,[],{...snapshot,rows:[]}).upserts.length,7);
}
w=week();empty(w,2);w.rows[8][2]='식당 휴무';assert.deepEqual(parseWeek(w)[1].menus,['식당 휴무']); // weekday and marker in menu area.
w=week();empty(w);assert.throws(()=>parseWeek(w),/MEAL_CLOSURE_UNCONFIRMED: 2027-01-01/);
w.rows[9][5]='*1월 2일 식당 휴무*';assert.throws(()=>parseWeek(w),/MEAL_CLOSURE_UNCONFIRMED/);
w=week();w.rows[9][5]='식당 휴무';assert.throws(()=>parseWeek(w),/MEAL_CLOSED_CONFLICT/);
w=week();w.rows[6][5]=null;w.rows[7][5]=null;assert.throws(()=>parseWeek(w),/MEAL_MENU_COUNT/);
assert.throws(()=>validateRows([{meal_date:'2027-01-01',menus:['쌀밥']}],[]),/MEAL_INVALID_MENUS/);
if(process.argv[2]){
 const f=process.argv[2];const rows=WorkmoaMealFile.readWeek(new Uint8Array(fs.readFileSync(f)),f,XLSX);
 assert.deepEqual(rows.map(r=>r.menus.length),[6,6,6,6,1,5,5]);assert.deepEqual(rows[4],{meal_date:'2027-01-01',menus:['식당 휴무']});
}
console.log('Meal closure tests passed.');
