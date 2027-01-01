const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
test("device removal verifies scope and version, closes the matching inbox and retains siblings",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-revoke";
  const {revokeEmployeeDevice}=require("../index");
  t.after(()=>admin.app().delete());
  const companyId=randomUUID(),c=admin.firestore().collection("companies").doc(companyId);
  const members=c.collection("members");
  const device={binding:"new",lastSeenMs:20};
  for(const [uid,role] of Object.entries({owner:"owner",manager:"admin",cash:"cashier",other:"cashier"}))
    await members.doc(uid).set({role,isActive:true,devices:{mobile:device,other:device}});
  const call=(uid,params={})=>revokeEmployeeDevice.run({auth:{uid,token:{companyId}},
    data:{companyId,memberId:"cash",deviceId:"mobile",binding:"new",seen:20,...params}});
  await assert.rejects(call("other"));
  await assert.rejects(call("manager",{memberId:"owner"}));
  await assert.rejects(call("manager",{companyId:"other"}));
  await assert.rejects(call("manager",{memberId:"manager"}));
  assert.equal((await call("manager",{binding:"old"})).status,"STALE");
  assert.equal((await call("manager",{seen:10})).status,"STALE");
  const ref=c.collection("device_requests").doc("cash");
  const item=c.collection("notifications").doc("owner").collection("items").doc("device_1");
  await ref.set({id:item.id,previousDevice:"mobile",recipients:["owner"]});
  await item.set({read:false});
  const race=await Promise.all([call("manager"),call("manager")]);
  assert.deepEqual(race.map(x=>x.status).sort(),["REMOVED","STALE"]);
  assert.equal((await call("manager")).status,"STALE");
  assert.deepEqual((await members.doc("cash").get()).get("devices"),{other:device});
  assert.equal((await ref.get()).exists,false);
  assert.equal((await item.get()).exists,false);
  assert.equal((await c.collection("staff_history").get()).size,1);
});

test("two distinct reviewers settle one request and clear both inboxes",async t=>{
  const {request,decide}=require("../src/deviceRequests");
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  admin.initializeApp({projectId:"demo-revoke"});
  t.after(()=>admin.app().delete());
  const db=admin.firestore(), companyId=randomUUID(), c=db.collection("companies").doc(companyId);
  const members=c.collection("members"), cash=members.doc("cash");
  for(const role of ["owner","admin","cash"])await members.doc(role).set({role,isActive:true,devices:{old:{binding:"v1"}}});
  const submit=()=>db.runTransaction(async tx=>request(tx,cash,(await tx.get(cash)).data(),"old"));
  await Promise.all([submit(),submit()]);
  const ref=c.collection("device_requests").doc("cash");
  const id=(await ref.get()).get("id");
  const reviewers=["owner","admin"];
  const inbox=uid=>c.collection("notifications").doc(uid).collection("items");
  for(const uid of reviewers)assert.equal((await inbox(uid).get()).size,1);
  const results=await Promise.all(reviewers.map(uid=>decide.run({auth:{uid,token:{companyId}},data:{companyId,id,approve:true}})));
  assert.deepEqual(results.map(x=>x.status).sort(),["CLOSED","REMOVED"]);
  for(const uid of reviewers)assert.equal((await inbox(uid).get()).size,0);
  assert.equal((await ref.get()).exists,false);
  assert.equal((await cash.get()).get("devices.old"),undefined);
  assert.equal((await c.collection("staff_history").get()).size,1);
});
