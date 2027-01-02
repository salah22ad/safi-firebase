import {initializeTestEnvironment,assertFails,assertSucceeds} from "@firebase/rules-unit-testing";
import {doc,collection,setDoc,getDoc,getDocs,updateDoc,query,where,setLogLevel} from "firebase/firestore";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
setLogLevel("silent");
const env=await initializeTestEnvironment({projectId:"demo-branch-access",firestore:{rules:readFileSync(new URL("../firestore.rules",import.meta.url),"utf8")}});
const root="companies/shop/";
const groups=["sales","purchases","returns","vouchers","stock_movements","journal_entries"];
try{
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    const put=(key,row)=>setDoc(doc(db,root+key),row);
    await setDoc(doc(db,"companies/shop"),{ownerUid:"boss"});
    for(const id of ["boss","e"])await put("members/"+id,{isActive:true,role:id==="boss"?"owner":"admin"});
    await put("branch_config/current",{members:{e:"east"},warehouses:{w:"east"},boxes:{cash:"east"}});
    for(const group of groups){
      await put(group+"/1",{branchId:"main"});
      await put(group+"/2",{branchId:"east"});
    }
    await put("cancelled_serial_sales/lost",{actor:"boss"});
    await put("products/p",{stockByStore:{w:5,x:4}});
    await put("warehouses/w",{name:"East"});
    await put("warehouses/x",{name:"West"});
  });
  const employee=env.authenticatedContext("e").firestore();
  const owner=env.authenticatedContext("boss").firestore();
  for(const group of groups){
    await assertFails(getDoc(doc(employee,root+group+"/1")));
    await assertFails(getDocs(collection(employee,root+group)));
    await assertSucceeds(getDoc(doc(employee,root+group+"/2")));
    await assertSucceeds(getDocs(query(collection(employee,root+group),where("branchId","==","east"))));
    await assertSucceeds(getDocs(collection(owner,root+group)));
    await assertFails(updateDoc(doc(employee,root+group+"/1"),{branchId:"east"}));
  }
  await assertFails(getDoc(doc(employee,root+"products/p")));
  await assertSucceeds(getDoc(doc(owner,root+"products/p")));
  await assertFails(getDoc(doc(employee,root+"warehouses/x")));
  await assertSucceeds(getDoc(doc(employee,root+"warehouses/w")));
  await assertFails(setDoc(doc(employee,root+"stock_movements/3"),{branchId:"east",storeId:"x"}));
  await assertFails(setDoc(doc(owner,root+"sales/lost"),{branchId:"main",date:1}));
  await assertFails(setDoc(doc(employee,root+"cancelled_serial_sales/other"),{}));
  await assertSucceeds(setDoc(doc(employee,root+"sales/new"),{branchId:"east",date:1}));
  console.log("PASS branch access");
}finally{await env.cleanup();}
