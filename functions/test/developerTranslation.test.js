const test=require("node:test");
const assert=require("node:assert/strict");
const {languages,translateDeveloperMessage:translate}=require("../src/developerTranslation");
const input={title:"عنوان",message:"خبر"};
test("Arabic stays local and all topics are unique",async()=>{
  assert.equal(new Set(languages).size,37);
  assert.equal((await translate(input,"ar")).title,input.title);
});
test("cloud failure uses optional keyless provider",async()=>{
  const result=await translate(input,"iw",{cloud:{translate:async()=>{throw Error();}},
    allowGtx:true,request:async url=>({ok:url.includes("tl=he"),json:async()=>[[["a"],["b"]]]})});
  assert.equal(result.message,"ab");
  assert.equal(result.topic,"global_iw");
});
test("unavailable provider preserves source",async()=>{
  assert.equal((await translate(input,"en",{allowGtx:true,request:async()=>({ok:false})})).message,input.message);
});
