import {initializeTestEnvironment,assertFails,assertSucceeds} from "@firebase/rules-unit-testing";
import {runTransaction,serverTimestamp,getDoc,doc,collection,setDoc,getDocs,updateDoc,query,orderBy,where,setLogLevel} from "firebase/firestore";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
setLogLevel("silent");
const env=await initializeTestEnvironment({projectId:"demo-staff",firestore:{rules:readFileSync(new URL("../firestore.rules",import.meta.url),"utf8")}});
try {
  await env.clearFirestore();
  const base="companies/shop/";
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    for(const role of ["admin","cashier","owner"])
      await setDoc(doc(db,base+"members/"+role),{role,isActive:true});
    await updateDoc(doc(db,base+"members/cashier"),{employeeId:"hr",devices:{one:{},two:{}}});
    await setDoc(doc(db,base+"payroll_shift_locks/SHIFT_REALLOC_SHIFT_SHORTAGE_s1"),{sourceId:"used"});
    await setDoc(doc(db,base+"payroll_shift_locks/SHIFT_REALLOC_SHIFT_HANDOVER_SHORTAGE_s2"),{sourceId:"used2"});
    await setDoc(doc(db,base+"payroll_sources/used"),{used:100});
    await setDoc(doc(db,base+"staff_history/event"),{action:"LOGIN"});
  });
  for(const [role,companyId,allowed] of [["admin","shop",true],["owner","shop",true],
    ["cashier","shop",false],["admin","other",false],["stranger","shop",false]]) {
    const db=env.authenticatedContext(role,{companyId}).firestore();
    await (allowed?assertSucceeds:assertFails)(getDocs(collection(db,base+"staff_history")));
    await (allowed?assertSucceeds:assertFails)(getDocs(collection(db,base+"payroll")));
    const price=doc(db,base+"selling_prices/contract_test");
    const data={author:role,updatedAt:serverTimestamp(),value:12000};
    await (allowed?assertSucceeds:assertFails)(setDoc(price,data));
    await assertFails(setDoc(price,{...data,value:-1}));
    await (allowed?assertSucceeds:assertFails)(getDoc(price));
    const plan={basis:"COLLECTED",seller:"cashier",month:"2026-12",author:role,updatedAt:serverTimestamp(),rate:5000000,product:""};
    await (allowed?assertSucceeds:assertFails)(setDoc(doc(db,base+"commission_plans/hr"),plan));
    await assertFails(setDoc(doc(db,base+"commission_plans/hr"),{...plan,rate:100000001}));
    await assertFails(setDoc(doc(db,base+"commission_plans/another"),plan));
    await assertFails(setDoc(doc(db,base+"payroll/new"),{state:"PAID"}));
    await assertFails(setDoc(doc(db,base+"journal_entries/payroll_fake"),{entryDate:1000}));
    await assertFails(setDoc(doc(db,base+"journal_entries/asset_fake"),{entryDate:1000}));
    await assertFails(setDoc(doc(db,base+"journal_entries/fake_dep"),{entryDate:1000,referenceType:"ASSET_DEPRECIATION"}));
    await assertFails(setDoc(doc(db,base+"fixed_assets/fake"),{cost:100}));
    await assertFails(setDoc(doc(db,base+"staff_history/new"),{action:"LOGIN"}));
    await assertFails(updateDoc(doc(db,base+"staff_history/event"),{action:"UPDATE"}));
  }
  const sellerAdmin=env.authenticatedContext("admin",{companyId:"shop"}).firestore();
  const prices=Array.from({length:50},(_,i)=>doc(sellerAdmin,base+"selling_prices/list_"+i));
  const savePrices=invalid=>runTransaction(sellerAdmin,async tx=>{
    for(const ref of prices)await tx.get(ref);
    for(const [index,ref] of prices.entries())tx.set(ref,{
      author:"admin",updatedAt:serverTimestamp(),value:invalid?(index===49?0:200):100
    });
  });
  await assertSucceeds(savePrices(false));
  await assertFails(savePrices(true));
  assert.equal((await getDoc(prices[0])).data().value,100);
  const self=env.authenticatedContext("cashier",{companyId:"shop",deviceId:"one"}).firestore();
  await env.withSecurityRulesDisabled(async ctx=>updateDoc(doc(ctx.firestore(),base+"members/cashier"),{permissions:{canOpenPOS:true}}));
  await assertSucceeds(getDocs(collection(self,base+"selling_prices")));
  await assertFails(setDoc(doc(self,base+"selling_prices/list_test"),{author:"cashier",updatedAt:serverTimestamp(),value:100}));
  await assertFails(setDoc(doc(self,base+"payroll_sources/used"),{used:0}));
  await assertFails(setDoc(doc(self,base+"journal_entries/rev"),{entryDate:1000,referenceType:"REVERSAL",referenceId:"used"}));
  await assertSucceeds(setDoc(doc(self,base+"journal_entries/rev"),{entryDate:1000,referenceType:"REVERSAL",referenceId:"unused"}));
  const transfer=(referenceType,referenceId)=>setDoc(doc(self,base+"journal_entries/"+referenceType+referenceId),
    {entryDate:1000,referenceType,referenceId});
  await assertFails(transfer("SHIFT_REALLOC_SHIFT_SHORTAGE","s1"));
  await assertFails(transfer("SHIFT_REALLOC_SHIFT_HANDOVER_SHORTAGE","s2"));
  await assertSucceeds(transfer("SHIFT_REALLOC_SHIFT_HANDOVER_SHORTAGE","s1"));
  await assertSucceeds(transfer("SHIFT_REALLOC_SHIFT_SHORTAGE","s2"));
  await assertFails(setDoc(doc(self,base+"payroll_shift_locks/new"),{sourceId:"fake"}));
  const owner=env.authenticatedContext("owner",{companyId:"shop"}).firestore();
  const quote=doc(owner,base+"quotations/q1");
  const offer={author:"owner",state:"SENT",issued:serverTimestamp(),expires:new Date(Date.now()+86400000),payload:"{}",terms:"cash"};
  await assertSucceeds(getDoc(quote));
  await assertFails(setDoc(quote,{...offer,expires:new Date(0)}));
  await assertSucceeds(setDoc(quote,offer));
  await assertFails(getDoc(doc(self,base+"quotations/q1")));
  await assertFails(updateDoc(quote,{state:"ACCEPTED",payload:"new",decided:serverTimestamp()}));
  await assertFails(updateDoc(quote,{state:"REJECTED",decided:serverTimestamp()}));
  await assertSucceeds(updateDoc(quote,{state:"ACCEPTED",decided:serverTimestamp()}));
  await assertFails(updateDoc(quote,{state:"REJECTED",reason:"changed",decided:serverTimestamp()}));
  await assertSucceeds(getDocs(query(collection(owner,base+"quotations"),where("author","==","owner"))));
  await assertFails(getDocs(collection(owner,base+"quotations")));
  const profile=doc(self,base+"members/cashier");
  await assertFails(updateDoc(profile,{devices:{one:{}}}));
  await assertSucceeds(updateDoc(profile,{devices:{two:{}}}));
  console.log("PASS staff audit access and isolation");
} finally { await env.cleanup(); }
