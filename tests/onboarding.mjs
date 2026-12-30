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
  await assertSucceeds(setDoc(doc(db,"guests/alice"),{guestUid:"alice"}));
  await assertFails(setDoc(doc(other,"guests/alice"),{guestUid:"alice"}));
  await assertFails(getDocFromServer(doc(other,"guests/alice")));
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
  await assertFails(setDoc(doc(db,path),{ownerUid:"bob"},{merge:true}));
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
  await assertSucceeds(setDoc(doc(db,path+"/members/bob"),{defaultBoxId:"cashier_bob"},{merge:true}));
  await assertSucceeds(setDoc(doc(db,path+"/boxes/cashier_bob"),{name:"Bob"}));
  await assertSucceeds(getDocFromServer(doc(other,path+"/boxes/cashier_bob")));
  await assertFails(getDocFromServer(doc(other,path+"/boxes/main")));
  await assertFails(setDoc(doc(other,path+"/currencies/cur_usd"),{exchangeRate:4}));
  const ownShift = doc(other,path+"/shifts/one"), managerShift = doc(db,path+"/shifts/one");
  const open = {userId:"bob",boxId:"cashier_bob",approvedBy:null,status:"OPEN",transitAmount:0};
  await assertFails(setDoc(ownShift,{...open,boxId:"main"}));
  await assertSucceeds(setDoc(ownShift,open));
  await assertSucceeds(setDoc(ownShift,{...open,status:"PENDING_HANDOVER",actualClosingBalance:50,transitAmount:50}));
  await assertFails(setDoc(ownShift,open));
  await assertFails(setDoc(ownShift,{claimDevice:"device"},{merge:true}));
  await assertSucceeds(setDoc(managerShift,{claimDevice:"manager"},{merge:true}));
  await assertFails(setDoc(managerShift,{claimDevice:"second"},{merge:true}));
  await assertSucceeds(setDoc(managerShift,{approvedBy:"alice",status:"CLOSED"},{merge:true}));
  await assertFails(setDoc(ownShift,open));
  for (const role of ["sales_rep","purchase_rep"]) {
    await assertSucceeds(setDoc(doc(db,path+"/members/bob"),{role,permissions:{requireShiftOpening:true}},{merge:true}));
    await assertSucceeds(getDocFromServer(doc(other,path+"/boxes/cashier_bob")));
    await assertFails(getDocFromServer(doc(other,path+"/boxes/main")));
    await assertFails(setDoc(doc(other,path+"/shifts/"+role),{...open,boxId:"main"}));
  }
  console.log("PASS onboarding, owner sync, isolation, drawers, currency, shift claim and approval");
} finally {
  await env.cleanup();
}
