/* Real binary format regression; no production files or network requests in test.
 * Usage: node tests/meal-file-reader.test.cjs /absolute/path/to/xlsx.full.min.js
 */
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const XLSX=require(path.resolve(process.argv[2]));
require('../meal-import-core.js');
require('../meal-file-adapter.js');
const {readWeek,format,MAX_BYTES}=globalThis.WorkmoaMealFile;
const {mergeWeeks}=globalThis.WorkmoaMealImportCore;
assert.equal(XLSX.version,'0.20.3');
const serial=(y,m,d)=>(Date.UTC(y,m-1,d)-Date.UTC(1899,11,30))/86400000;
function wbFor(start){
  const rows=[
    ['송도사업소 주간 식단표 12월 '],
    [' 날 \n 짜 \n 요 \n 일',...Array.from({length:7},(_,i)=>start+i)],
    ['', '월요일','화요일','수요일','목요일','금요일','토요일','일요일'],
    ...Array.from({length:6},(_,i)=>[i===0?'점\n심':'',...Array.from({length:i===5?5:7},(_,j)=>'시험메뉴 '+(i+1)+'-'+(j+1))]),
    ['원산지','제외'],['안내문'],['','잔여 데이터']
  ];
  const ws=XLSX.utils.aoa_to_sheet(rows);
  ws['!merges']=[XLSX.utils.decode_range('A1:H1'),XLSX.utils.decode_range('A2:A3'),XLSX.utils.decode_range('A4:A9')];
  for(let i=1;i<7;i++){const key=String.fromCharCode(66+i)+'2';ws[key].f=String.fromCharCode(65+i)+'2+1';}
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'식단');return wb;
}
function write(wb,bookType){return new Uint8Array(XLSX.write(wb,{bookType,type:'buffer'}));}
let count=0;function test(n,fn){fn();count++;console.log('PASS '+n);}
for(const kind of ['xls','xlsx']){
  const bookType=kind==='xls'?'biff8':'xlsx',name='week.'+kind;
  const read=wb=>readWeek(write(wb,bookType),name,XLSX);
  test(kind+' 7 days and 40 menus',()=>{const rows=read(wbFor(serial(2026,11,30)));assert.equal(rows[0].meal_date,'2026-11-30');assert.equal(rows[6].meal_date,'2026-12-06');assert.equal(rows.reduce((a,r)=>a+r.menus.length,0),40);assert.ok(!JSON.stringify(rows).includes('잔여'));});
  test(kind+' year boundary',()=>assert.equal(read(wbFor(serial(2026,12,28)))[6].meal_date,'2027-01-03'));
  test(kind+' multiple weeks',()=>{const a=read(wbFor(serial(2026,11,30))),b=read(wbFor(serial(2026,12,7)));assert.equal(mergeWeeks([b,a,a]).length,14);});
  test(kind+' multiple sheets blocked',()=>{const w=wbFor(serial(2026,11,30));XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['extra']]),'extra');assert.throws(()=>read(w),/MEAL_WORKBOOK_LAYOUT/);});
  test(kind+' date gap blocked',()=>{const w=wbFor(serial(2026,11,30));w.Sheets['식단'].D2={t:'n',v:serial(2026,12,7)};assert.throws(()=>read(w),/MEAL_WEEK_SEQUENCE/);});
  test(kind+' wrong template blocked',()=>{const w=wbFor(serial(2026,11,30));w.Sheets['식단'].A10.v='석식';assert.throws(()=>read(w),/MEAL_TEMPLATE_CHANGED/);});
  test(kind+' mismatched extension',()=>assert.throws(()=>readWeek(write(wbFor(serial(2026,11,30)),bookType),'wrong.'+(kind==='xls'?'xlsx':'xls'),XLSX),/MEAL_FILE_FORMAT/));
}
test('truncated ZIP blocked',()=>assert.throws(()=>readWeek(Uint8Array.from([80,75,3,4,0,0,0,0]),'bad.xlsx',XLSX),/MEAL_ZIP_LAYOUT/));
test('oversize blocked',()=>assert.throws(()=>format(new Uint8Array(MAX_BYTES+1),'bad.xls'),/MEAL_FILE_SIZE/));
console.log(count+' binary reader checks passed');
