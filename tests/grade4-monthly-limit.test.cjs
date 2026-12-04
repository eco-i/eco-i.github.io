'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function overtimeCapacityForEmployee(');
const end=html.indexOf('function overtimeSummaryFor(',start);
assert.ok(start>=0&&end>start);
const source=html.slice(start,end);
let policy='grade4',nightCount=0,active=true,category='D조',ready=true,eligible=true,confirmed=true,holidays=[];
const context=vm.createContext({
  state:{year:2026,month:9,holidayWorkEligibilityReady:true,holidayWorkBackendReady:true,overtimeConfirmBackendReady:true,get holidayWorks(){return holidays}},
  overtimePolicyMonth:()=>policy,
  daysInMonth:(y,m)=>new Date(y,m+1,0).getDate(),
  dateKey:(y,m,d)=>[y,String(m+1).padStart(2,'0'),String(d).padStart(2,'0')].join('-'),
  employeeOperationalOn:()=>active,
  shiftForEmployee:(_e,_y,_m,d)=>d<=nightCount?'야':'주',
  employeeCategoryOn:()=>category,
  configured:()=>ready,
  overtimeMonthConfirmed:()=>confirmed,
});
vm.runInContext(source,context);
const emp={id:1,category:'D조',get holiday_work_enabled(){return eligible}};
const cap=(y,m,n)=>{nightCount=n;return context.overtimeCapacityForEmployee(emp,y,m)};
let checks=0;
for(const [y,m,expected] of [
  [2026,0,[15,14,11,8,5,2,0,0,0]],
  [2026,9,[15,14,11,8,5,2,0,0,0]],
  [2026,10,[15,14,11,8,5,2,0,0,0]],
  [2026,11,[15,14,11,9,6,3,0,0,0]],
  [2027,0,[15,14,11,9,6,3,0,0,0]],
  [2035,11,[15,14,11,9,6,3,0,0,0]],
]){
 for(let n=0;n<expected.length;n++){assert.equal(cap(y,m,n).minutes,expected[n]*60,`${y}-${m+1}, nights ${n}`);checks++;}
}
assert.equal(cap(2026,9,4).minutes,300);checks++;
assert.equal(cap(2026,10,7).minutes,0);checks++;
assert.equal(cap(2026,11,4).minutes,360);checks++;
assert.equal(cap(2026,11,9).minutes,0);checks++;
policy='standard';
for(const [n,h] of [23,20,17,15,12,10,8,6,3].entries()){assert.equal(cap(2026,11,n).minutes,h*60);checks++;}
category='일근(사무)';eligible=false;assert.equal(cap(2026,11,0).minutes,900);checks++;
eligible=true;confirmed=false;assert.equal(cap(2026,11,0).minutes,null);checks++;
confirmed=true;
for(const [count,minutes] of [[0,1380],[1,1380],[2,1860],[3,1920],[4,1920]]){
 holidays=Array.from({length:count},(_,i)=>({employee_id:1,work_date:'2026-12-0'+(i+1)}));assert.equal(cap(2026,11,0).minutes,minutes);checks++;
}
policy='excluded';assert.equal(cap(2026,11,4).excluded,true);checks++;
policy='mixed';assert.equal(cap(2026,11,4).minutes,null);checks++;
policy=null;assert.equal(cap(2026,11,4).minutes,null);checks++;
policy='grade4';active=false;assert.equal(cap(2026,11,4).minutes,900);checks++;
console.log('PASS '+checks+' grade4 monthly boundary and unaffected-policy regression assertions');
