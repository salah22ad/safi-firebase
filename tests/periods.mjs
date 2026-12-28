import {initializeTestEnvironment,assertFails,assertSucceeds} from "@firebase/rules-unit-testing";
import {doc,collection,setDoc,getDocs,updateDoc,query,orderBy,where,setLogLevel} from "firebase/firestore";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
setLogLevel("silent");
const env=await initializeTestEnvironment({projectId:"demo-locks",firestore:{rules:readFileSync(new URL("../firestore.rules",import.meta.url),"utf8")}});
try {
  await env.clearFirestore();
  const path="companies/shop/";
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    await setDoc(doc(db,path+"members/a"),{role:"admin",isActive:true});
    await setDoc(doc(db,path+"periods/current"),{until:100});
    await setDoc(doc(db,path+"sales/old"),{date:99});
  });
  const db=env.authenticatedContext("a").firestore();
  await assertFails(setDoc(doc(db,path+"periods/current"),{until:0}));
  await assertFails(updateDoc(doc(db,path+"sales/old"),{date:101}));
  for (const name of ["sales","purchases","returns","vouchers","stock_movements","journal_entries"]) {
    const field=name==="stock_movements"?"movementDate":name==="journal_entries"?"entryDate":"date";
    const ref=doc(db,path+name+"/test");
    await assertFails(setDoc(ref,{[field]:99}));
    await assertFails(setDoc(ref,{}));
    await assertSucceeds(setDoc(ref,{[field]:100}));
    await assertFails(updateDoc(ref,{[field]:99}));
  }
  console.log("Period rules OK");
} finally { await env.cleanup(); }
