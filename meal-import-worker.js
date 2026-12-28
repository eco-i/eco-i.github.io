'use strict';
// Vendor file must be reviewed and installed locally before enabling this feature.
// This worker never receives employee data, session tokens or server credentials.
importScripts('vendor/xlsx-0.20.3.full.min.js','meal-import-core.js?v=ver20261228-2130','meal-file-adapter.js');
self.onmessage=e=>{
  try{
    const {buffer,name}=e.data||{};
    if(!(buffer instanceof ArrayBuffer))throw Error('MEAL_FILE_FORMAT');
    const rows=self.WorkmoaMealFile.readWeek(new Uint8Array(buffer),name);
    self.postMessage({ok:true,rows});
  }catch(err){
    const message=String(err?.message||'');
    self.postMessage({ok:false,code:/^MEAL_[A-Z_]+(?:: [A-Z0-9-]+)?$/.test(message)?message:'MEAL_FILE_READ_FAILED'});
  }
};
