/* SheetJS adapter for meal import; never evaluates formulas or uploads files. */
(function(root){
  'use strict';
  const MAX_BYTES=10*1024*1024, MAX_INFLATED=64*1024*1024, MAX_BATCH=160*1024*1024;
  const fail=code=>{throw new Error(code);};
  function format(bytes,name){
    if(!(bytes instanceof Uint8Array)||bytes.byteLength<8||bytes.byteLength>MAX_BYTES)fail('MEAL_FILE_SIZE');
    const ext=String(name||'').toLowerCase().match(/\.(xls|xlsx)$/)?.[1];
    const ole=[208,207,17,224,161,177,26,225].every((v,i)=>bytes[i]===v);
    const zip=bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;
    if(ext==='xls'&&ole)return 'xls';
    if(ext==='xlsx'&&zip)return 'xlsx';
    fail('MEAL_FILE_FORMAT');
  }
  // Bound ZIP expansion before the library can decompress it. No ZIP64, multi-disk,
  // encrypted archives, unexpected compression methods or duplicate entry names.
  function checkZip(b){
    const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
    const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
    let end=-1;
    for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--){
      if(u32(i)===0x06054b50&&i+22+u16(i+20)===b.length){end=i;break;}
    }
    if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))fail('MEAL_ZIP_LAYOUT');
    const count=u16(end+10),start=u32(end+16),size=u32(end+12);
    if(!count||count>2048||start+size!==end)fail('MEAL_ZIP_LAYOUT');
    let pos=start,total=0;const names=new Set();
    for(let i=0;i<count;i++){
      if(pos+46>end||u32(pos)!==0x02014b50)fail('MEAL_ZIP_LAYOUT');
      const flags=u16(pos+8),method=u16(pos+10),packed=u32(pos+20),plain=u32(pos+24),n=u16(pos+28),extra=u16(pos+30),comment=u16(pos+32),offset=u32(pos+42);
      if(!n||pos+46+n+extra+comment>end||(flags&1)||![0,8].includes(method)||u16(pos+34)||packed===0xffffffff||plain===0xffffffff||offset+30>start||u32(offset)!==0x04034b50)fail('MEAL_ZIP_LAYOUT');
      const localName=u16(offset+26),localExtra=u16(offset+28),dataStart=offset+30+localName+localExtra;
      if(dataStart+packed>start||localName!==n||u16(offset+8)!==method||u16(offset+6)!==flags)fail('MEAL_ZIP_LAYOUT');
      for(let j=0;j<n;j++)if(b[offset+30+j]!==b[pos+46+j])fail('MEAL_ZIP_LAYOUT');
      if(!(flags&8)&&(u32(offset+18)!==packed||u32(offset+22)!==plain))fail('MEAL_ZIP_LAYOUT');
      if(method===0&&packed!==plain)fail('MEAL_ZIP_LAYOUT');
      total+=plain;if(total>MAX_INFLATED)fail('MEAL_ZIP_EXPANSION');
      const name=new TextDecoder().decode(b.subarray(pos+46,pos+46+n));
      if(names.has(name)||name.includes('\\')||name.split('/').includes('..')||name.startsWith('/'))fail('MEAL_ZIP_LAYOUT');
      names.add(name);pos+=46+n+extra+comment;
    }
    if(pos!==end||!names.has('[Content_Types].xml')||!names.has('xl/workbook.xml'))fail('MEAL_ZIP_LAYOUT');
    if([...names].some(n=>/vbaProject\.bin$|^xl\/externalLinks\//i.test(n)))fail('MEAL_WORKBOOK_UNSUPPORTED');
  }
  function readWeek(bytes,name,xlsx=root.XLSX){
    const kind=format(bytes,name);
    if(kind==='xlsx')checkZip(bytes);
    if(!xlsx||xlsx.version!=='0.20.3'||typeof xlsx.read!=='function')fail('MEAL_READER_UNAVAILABLE');
    const wb=xlsx.read(bytes,{type:'array',cellDates:false,cellFormula:true,cellHTML:false,cellStyles:false,cellNF:false,cellText:false,bookVBA:false,sheetRows:12,WTF:true});
    if(!Array.isArray(wb.SheetNames)||wb.SheetNames.length!==1)fail('MEAL_WORKBOOK_LAYOUT');
    const date1904=wb.Workbook?.WBProps?.date1904;
    if(date1904!==undefined&&date1904!==false&&date1904!==0)fail('MEAL_DATE_SYSTEM');
    const ws=wb.Sheets?.[wb.SheetNames[0]];
    if(!ws)fail('MEAL_WORKBOOK_LAYOUT');
    const rows=Array.from({length:10},(_,r)=>Array.from({length:8},(_,c)=>{
      const address=String.fromCharCode(65+c)+(r+1),cell=ws[address];
      if(!cell)return null;
      if(cell.t==='e'||cell.t==='b'||cell.t==='d')fail('MEAL_CELL_TYPE');
      // Cached date results are allowed only in B2:H2. Formula text is never executed.
      if(cell.f&&!(r===1&&c>=1&&c<=7))fail('MEAL_FORMULA_UNEXPECTED');
      return cell.v??null;
    }));
    return root.WorkmoaMealImportCore.parseWeek({sheetCount:1,date1904:false,rows});
  }
  root.WorkmoaMealFile=Object.freeze({readWeek,format,MAX_BYTES,MAX_BATCH});
})(globalThis);
