/* Standalone synthetic regression suite. Run: node tests/meal-import-core.test.cjs */
'use strict';
const assert=require('node:assert/strict');
require('../meal-import-core.js');
const {parseWeek,mergeWeeks}=globalThis.WorkmoaMealImportCore;
const serial=(y,m,d)=>(Date.UTC(y,m-1,d)-Date.UTC(1899,11,30))/86400000;
function week(start){
  return {sheetCount:1,date1904:false,rows:[
    ['송도사업소 주간 식단표 12월 '],
    [' 날 \n 짜 \n 요 \n 일',...Array.from({length:7},(_,i)=>start+i)],
    ['', '월요일','화요일','수요일','목요일','금요일','토요일','일요일'],
    ...Array.from({length:6},(_,i)=>[i===0?'점\n심':'',...Array.from({length:i===5?5:7},(_,j)=>'시험메뉴 '+(i+1)+'-'+(j+1))]),
    ['원산지','제외할 원산지'],['안내문'],['','잔여 데이터']
  ]};
}
const tests=[];
function test(name,fn){fn();tests.push(name);}
const a=week(serial(2026,11,30)), b=week(serial(2026,12,7));
const change=fn=>{const v=JSON.parse(JSON.stringify(a));fn(v);return v;};
test('month boundary',()=>{const v=parseWeek(a);assert.equal(v[0].meal_date,'2026-11-30');assert.equal(v[6].meal_date,'2026-12-06');});
test('14 days and 80 menu cells',()=>{const v=mergeWeeks([parseWeek(b),parseWeek(a)]);assert.equal(v.length,14);assert.equal(v.reduce((n,r)=>n+r.menus.length,0),80);assert.equal(v[0].meal_date,'2026-11-30');});
test('source and notes ignored',()=>{const v=JSON.stringify(parseWeek(a));assert.ok(!v.includes('제외할 원산지')&&!v.includes('잔여 데이터'));});
test('compound menu preserved',()=>assert.equal(parseWeek(change(z=>z.rows[4][1]='반찬&양념 / 음료'))[0].menus[1],'반찬&양념 / 음료'));
test('year boundary',()=>assert.equal(parseWeek(week(serial(2026,12,28)))[6].meal_date,'2027-01-03'));
test('duplicate identical weeks',()=>assert.equal(mergeWeeks([parseWeek(a),parseWeek(a)]).length,7));
test('duplicate conflict',()=>assert.throws(()=>mergeWeeks([parseWeek(a),parseWeek(change(z=>z.rows[4][1]='변경'))]),/MEAL_BATCH_CONFLICT/));
test('date duplicate',()=>assert.throws(()=>parseWeek(change(z=>z.rows[1][2]=z.rows[1][1])),/MEAL_WEEK_SEQUENCE/));
test('date missing',()=>assert.throws(()=>parseWeek(change(z=>z.rows[1][2]=null)),/MEAL_DATE_INVALID/));
test('date fraction',()=>assert.throws(()=>parseWeek(change(z=>z.rows[1][2]+=.5)),/MEAL_DATE_INVALID/));
test('wrong weekday',()=>assert.throws(()=>parseWeek(change(z=>z.rows[2][2]='월요일')),/MEAL_WEEK_SEQUENCE/));
test('different date system',()=>assert.throws(()=>parseWeek(change(z=>z.date1904=true)),/MEAL_WORKBOOK_LAYOUT/));
test('extra sheet',()=>assert.throws(()=>parseWeek(change(z=>z.sheetCount=2)),/MEAL_WORKBOOK_LAYOUT/));
test('template changed',()=>assert.throws(()=>parseWeek(change(z=>z.rows[9][0]='석식')),/MEAL_TEMPLATE_CHANGED/));
test('menu gap',()=>assert.throws(()=>parseWeek(change(z=>z.rows[4][2]='')),/MEAL_MENU_GAP/));
test('menu number',()=>assert.throws(()=>parseWeek(change(z=>z.rows[4][2]=123)),/MEAL_MENU_INVALID/));
test('long menu',()=>assert.throws(()=>parseWeek(change(z=>z.rows[4][2]='가'.repeat(161))),/MEAL_MENU_LENGTH/));
test('empty meal day',()=>assert.throws(()=>parseWeek(change(z=>{for(let i=3;i<=8;i++)z.rows[i][1]='';})),/MEAL_MENU_COUNT/));
test('date outside supported calendar',()=>assert.throws(()=>parseWeek(week(serial(2025,12,29))),/MEAL_DATE_INVALID|MEAL_DATE_OUT_OF_RANGE/));
console.log(tests.length+' synthetic meal import checks passed');
