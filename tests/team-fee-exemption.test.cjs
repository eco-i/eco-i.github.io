'use strict';
const assert=require('node:assert/strict');
const {normalize,makeUI,fullExemptMonths}=require('../team-fee-overview.js');
class Element {
 constructor(doc,tag){this.ownerDocument=doc;this.tag=tag;this.children=[];this.dataset={};this.rowSpan=1;this.colSpan=1;this.className='';this.value='';this._text='';}
 append(...children){this.children.push(...children);}
 replaceChildren(){this.children=[];this._text='';}
 set textContent(value){this._text=String(value);this.children=[];}
 get textContent(){return this._text+this.children.map(x=>typeof x==='string'?x:x.textContent).join('');}
 get cells(){return this.children.filter(x=>x.tag==='td'||x.tag==='th');}
 get classList(){return {contains:x=>this.className.split(' ').includes(x)};}
 setAttribute(){}
 addEventListener(){}
 querySelectorAll(query){
  const descendants=e=>e.children.flatMap(x=>typeof x==='string'?[]:[x,...descendants(x)]);
  const matches=(e,q)=>q.startsWith('.')?e.classList.contains(q.slice(1)):e.tag===q;
  return query.split(',').flatMap(q=>{const parts=q.trim().split(' ');return parts.reduce((base,p)=>base.flatMap(e=>descendants(e).filter(x=>matches(x,p))),[this]);});
 }
 querySelector(q){return this.querySelectorAll(q)[0]||null;}
}
const ids=new Map(),drawn=[],rects=[],lines=[],styles=[];
const ctx={measureText:s=>({width:[...s].length*12}),scale(){},fillRect(...a){rects.push(a);},strokeRect(){},fillText(...a){drawn.push(a);styles.push({text:a[0],x:a[1],y:a[2],font:this.font,color:this.fillStyle});},beginPath(){},moveTo(...a){lines.push(a);},lineTo(...a){lines.push(a);},stroke(){}};
const doc={createElement(tag){const e=new Element(this,tag);if(tag==='canvas'){e.getContext=()=>ctx;e.toDataURL=()=>'data:image/jpeg;base64,/9j/';}return e;},getElementById(id){if(!ids.has(id))ids.set(id,this.createElement('div'));return ids.get(id);}};
const months=['exempt','paid','paid','paid','paid','paid','exempt','future','future','future','future','future'];
const raw={year:2026,as_of:'2026-07-01',deposit:{bank:'Test',holder:'Test',number:'0000-00-0000000'},rows:[
 {id:1,name:'A',months,payments:[{date:'2026-02-01',time:'12:00',amount:50000,months:['2026-02','2026-03','2026-04','2026-05','2026-06']}]},
 {id:2,name:'B',months:['exempt','paid','unpaid','unpaid','unpaid','exempt','exempt','future','future','future','future','future'],payments:[{date:'2026-02-02',time:'12:01',amount:10000,months:['2026-02']}]},
 {id:3,name:'C',months:['exempt','paid','paid','unpaid','unpaid','unpaid','exempt','future','future','future','future','future'],payments:[{date:'2026-02-03',time:'12:02',amount:20000,months:['2026-02','2026-03']}]}
]};
(async()=>{
 const m=normalize(raw,2026);assert.deepEqual([...fullExemptMonths(m.rows)],[0,6]);assert.equal(m.paid,80000);assert.equal(m.unpaid,60000);
 const ui=makeUI(doc,{ready:()=>true,context:()=>1,current:()=>true,read:()=>raw});doc.getElementById('teamFeeOverviewYear').value='2026';assert.equal(await ui.load(),true);
 const tbody=doc.getElementById('teamFeeOverviewBody').querySelector('tbody'),rows=tbody.querySelectorAll('tr');
 assert.equal(rows.length,3);
 const merged=rows[0].cells.filter(c=>c.dataset.fullExempt==='true');
 assert.equal(merged.length,2);for(const c of merged){assert.equal(c.rowSpan,3);assert.match(c.textContent,/전체 면제정기 인사발령에 따른 면제/);}
 assert.equal(rows[0].cells[2].colSpan,5);
 assert.equal(rows[1].cells.length,11);assert.equal(rows[2].cells.length,10);
 assert.equal(rows[1].cells.filter(c=>c.dataset.status==='exempt').length,1);
 assert.equal(rows[2].cells.filter(c=>c.dataset.status==='exempt').length,0);
 let shareCount=0;navigator.canShare=()=>true;navigator.share=async()=>{shareCount++;};
 const share=doc.getElementById('feePhotoActions').children.find(x=>x.id==='feeShare');share.onclick();
 await new Promise(r=>setImmediate(r));
 assert.equal(shareCount,1);
 assert.equal(drawn.filter(a=>a[0]==='전체 면제').length,2);
 // Every payment uses the same date/time and amount styles, independent of colspan.
 const get=t=>{const hits=styles.filter(x=>x.text===t);assert.equal(hits.length,1,t);return hits[0];};
 for(const t of ['2. 1.(일)','12:00','2. 2.(월)','12:01','2. 3.(화)','12:02']){
  const r=get(t);assert.match(r.font,/^400 20px /);assert.equal(r.color,'#374151');
 }
 for(const t of ['50,000원','10,000원','20,000원']){
  const r=get(t);assert.match(r.font,/^700 22px /);assert.equal(r.color,'#563710');
 }
 assert.equal(get('2. 1.(일)').y,get('12:00').y);assert.equal(get('12:00').y,get('50,000원').y);
 assert.ok(get('2. 2.(월)').y<get('12:01').y);assert.ok(get('12:01').y<get('10,000원').y);
 assert.equal(get('2. 3.(화)').y,get('12:02').y);assert.ok(get('12:02').y<get('20,000원').y);

 assert.equal(lines.length,4);
 // The two merged month columns start at their fixed x positions.
 assert.deepEqual(lines.filter((_,i)=>i%2===0).map(a=>a[0]),[240,1188]);
 // The same height is reserved across all three members.
 assert.equal(lines[1][1]-lines[0][1],lines[3][1]-lines[2][1]);
 assert.ok(lines[1][1]-lines[0][1]>=3*84);
 console.log('PASS all-exempt month rowspan, individual exemption, horizontal payment colspan, totals, JPEG grid placement and shared photo');
})().catch(e=>{console.error(e);process.exitCode=1;});
