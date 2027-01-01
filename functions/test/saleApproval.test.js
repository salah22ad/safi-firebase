const test=require("node:test"), assert=require("node:assert/strict");
const admin=require("firebase-admin"), {randomUUID}=require("node:crypto");
test("owner only, concurrent decision, single use, changed draft and revoked permission",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-sale-approval";
  const {saleApproval}=require("../index");
  t.after(()=>admin.app().delete());
  const companyId=randomUUID(),c=admin.firestore().collection("companies").doc(companyId);
  await c.set({ownerUid:"owner"});
  for(const uid of ["owner","staff","admin"])await c.collection("members").doc(uid).set({
    role:uid,isActive:true,permissions:{canOpenPOS:true,canApplyDiscount:true}});
  const request={action:"request",id:"invoice",digest:"a".repeat(64),discount:30,remaining:50,
    balance:200,limit:210,total:80,partner:"customer"};
  const call=async(uid="staff",input=request)=>(await saleApproval.run({auth:{uid,token:{companyId}},
    data:{companyId,...input}})).status;
  assert.equal(await call(),"PENDING");
  assert.equal(await call(),"PENDING");
  const inbox=c.collection("notifications").doc("owner").collection("items");
  assert.equal((await inbox.get()).size,1);
  const vote={id:(await inbox.get()).docs[0].id,action:"approve"};
  await assert.rejects(call("admin",vote));
  assert.deepEqual((await Promise.all([call("owner",vote),call("owner",vote)])).sort(),["APPROVED","CLOSED"]);
  assert.equal((await inbox.get()).size,0);
  assert.deepEqual((await Promise.all([call(),call()])).sort(),["GRANTED","USED"]);
  request.balance++;
  assert.equal(await call(),"PENDING");
  vote.id=(await inbox.get()).docs[0].id;
  await c.collection("members").doc("staff").update({"permissions.canApplyDiscount":false});
  assert.equal(await call("owner",vote),"STALE");
  await assert.rejects(call());
  request.discount=0;
  assert.equal(await call(),"PENDING");
  vote.id=(await inbox.get()).docs[0].id;
  assert.equal(await call("owner",vote),"APPROVED");
  request.digest="b".repeat(64);
  assert.equal(await call(),"PENDING");
  assert.equal(await call("owner",vote),"CLOSED");
  vote.id=(await inbox.get()).docs[0].id;
  const pending=(await c.collection("sale_approvals").get()).docs[0];
  await pending.ref.update({expires:Date.now()-1});
  assert.equal(await call("owner",vote),"STALE");
  assert.equal(await call(),"PENDING");
  vote.id=(await inbox.get()).docs[0].id;
  assert.equal(await call("owner",{...vote,action:"reject"}),"REJECTED");
  assert.equal(await call(),"REJECTED");
  await assert.rejects(call("staff",{...request,companyId:"different"}));
  await assert.rejects(call("staff",{...request,remaining:0}));
});
