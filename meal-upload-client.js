/* Candidate browser file ingestion. No persistence and no external requests.
 * Run only after the calling UI has verified active administrator permission.
 */
(function(root){
  'use strict';
  const MAX_FILE=10*1024*1024,MAX_BATCH=160*1024*1024,MAX_FILES=52,WAIT=15000;
  function readOne(file,signal){
    return new Promise((resolve,reject)=>{
      let worker,timer,finished=false;
      const finish=(error,value)=>{
        if(finished)return;finished=true;clearTimeout(timer);
        signal?.removeEventListener('abort',abort);worker?.terminate();
        error?reject(error):resolve(value);
      };
      const abort=()=>finish(Error('MEAL_IMPORT_CANCELLED'));
      if(signal?.aborted){abort();return;}
      signal?.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>finish(Error('MEAL_FILE_TIMEOUT')),WAIT);
      Promise.resolve().then(async()=>{
        const buffer=await file.arrayBuffer();
        if(finished)return;
        if(buffer.byteLength!==file.size||buffer.byteLength>MAX_FILE)throw Error('MEAL_FILE_SIZE');
        worker=new Worker('meal-import-worker.js?v=ver20261228-2130');
        worker.onmessage=e=>{
          const m=e.data;
          if(m?.ok===true&&Array.isArray(m.rows)&&m.rows.length===7)finish(null,m.rows);
          else finish(Error(typeof m?.code==='string'?m.code:'MEAL_FILE_READ_FAILED'));
        };
        worker.onerror=()=>finish(Error('MEAL_READER_UNAVAILABLE'));
        worker.onmessageerror=()=>finish(Error('MEAL_FILE_READ_FAILED'));
        worker.postMessage({buffer,name:file.name},[buffer]);
      }).catch(e=>finish(e));
    });
  }
  async function readFiles(files,{signal}={}){
    const list=Array.from(files||[]);
    if(list.length<1||list.length>MAX_FILES)throw Error('MEAL_FILE_COUNT');
    let size=0;
    for(const f of list){
      if(!f||typeof f.arrayBuffer!=='function'||!Number.isSafeInteger(f.size)||f.size<8||f.size>MAX_FILE)throw Error('MEAL_FILE_SIZE');
      if(!/\.(xls|xlsx)$/i.test(f.name))throw Error('MEAL_FILE_FORMAT');
      size+=f.size;
    }
    if(size>MAX_BATCH)throw Error('MEAL_BATCH_SIZE');
    const weeks=[];
    for(const f of list){
      if(signal?.aborted)throw Error('MEAL_IMPORT_CANCELLED');
      weeks.push(await readOne(f,signal));
    }
    if(signal?.aborted)throw Error('MEAL_IMPORT_CANCELLED');
    return root.WorkmoaMealImportCore.mergeWeeks(weeks);
  }
  root.WorkmoaMealUpload=Object.freeze({readFiles});
})(globalThis);
