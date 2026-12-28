import {initializeTestEnvironment,assertFails,assertSucceeds} from "@firebase/rules-unit-testing";
import {doc,collection,setDoc,getDocs,updateDoc,query,orderBy,where,setLogLevel} from "firebase/firestore";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
setLogLevel("silent");
const env=await initializeTestEnvironment({projectId:"demo-inbox",firestore:{rules:readFileSync(new URL("../firestore.rules",import.meta.url),"utf8")}});
try {
  const path="companies/shop/notifications/bob/items";
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    await setDoc(doc(db,"companies/shop/members/bob"),{role:"cashier",isActive:true});
    await setDoc(doc(db,path+"/one"),{read:false,createdAt:new Date()});
  });
  const inbox=(id,companyId)=>collection(env.authenticatedContext(id,{companyId}).firestore(),path);
  const own=inbox("bob","shop");
  await assertSucceeds(getDocs(query(own,orderBy("createdAt","desc"))));
  await assertSucceeds(getDocs(query(own,where("read","==",false))));
  await assertSucceeds(updateDoc(doc(own,"one"),{read:true}));
  await assertFails(updateDoc(doc(own,"one"),{message:"edited"}));
  await assertFails(getDocs(inbox("alice","shop")));
  await assertFails(getDocs(inbox("bob","other")));
  console.log("Inbox rules OK");
} finally { await env.cleanup(); }
