import {initializeTestEnvironment, assertFails, assertSucceeds} from "@firebase/rules-unit-testing";
import {doc, serverTimestamp, writeBatch, setDoc, getDocFromServer, setLogLevel} from "firebase/firestore";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";

setLogLevel("silent");
const env = await initializeTestEnvironment({
  projectId: "demo-safi",
  firestore: {rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8")}
});
try {
  await env.clearFirestore();
  const db = env.authenticatedContext("alice").firestore();
  const other = env.authenticatedContext("bob").firestore();
  const path = "companies/shop";
  const batch = writeBatch(db);
  const owner = {uid:"alice", role:"owner", isActive:true};
  batch.set(doc(db,path), {ownerUid:"alice"});
  batch.set(doc(db,path+"/members/alice"),owner);
  batch.set(doc(db,path+"/employee_codes/MAN"),{uid:"alice"});
  for (const child of ["branches/main","warehouses/main","currencies/cur_base","currencies/cur_usd","sync_beacons/master"])
    batch.set(doc(db,path+"/"+child),{id:child.split("/")[1]});
  batch.set(doc(db,"users/alice"),{activeCompanyId:"shop",onboardingCompleted:true},{merge:true});
  await assertSucceeds(batch.commit());
  assert.deepEqual((await getDocFromServer(doc(db,path+"/members/alice"))).data(),owner);
  await assertSucceeds(setDoc(doc(db,path+"/accounts/one"),{id:"one"}));
  await assertFails(setDoc(doc(other,path+"/accounts/two"),{id:"two"}));
  await assertFails(setDoc(doc(other,path+"/members/bob"),{...owner,uid:"bob"}));
  await assertFails(setDoc(doc(other,"companies/empty/branches/main"),{id:"main"}));
  for (const col of ["contacts","employees"]) {
    const record = {serverUpdatedAt:serverTimestamp()};
    await assertSucceeds(setDoc(doc(db,path+"/"+col+"/one"),record));
    await assertFails(setDoc(doc(other,path+"/"+col+"/two"),record));
  }
  await assertSucceeds(setDoc(doc(db,path+"/members/bob"),{uid:"bob",role:"cashier",permissions:{canManageUsers:false},isActive:true}));
  await assertFails(setDoc(doc(other,path+"/members/bob"),{role:"owner"},{merge:true}));
  await assertFails(getDocFromServer(doc(other,path+"/employees/one")));
  console.log("PASS onboarding, owner sync, isolation");
} finally {
  await env.cleanup();
}
