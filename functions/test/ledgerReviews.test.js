const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");

test("ledger review enforces document version, scope, expiry and one decision",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-review";
  const {ledgerReview}=require("../index");
  t.after(()=>admin.app().delete());
  const companyId=randomUUID(), c=admin.firestore().collection("companies").doc(companyId);
  for(const [uid,role] of Object.entries({a:"owner",b:"admin",staff:"accountant",other:"cashier"}))
    await c.collection("members").doc(uid).set({role,isActive:true,permissions:{canViewReports:true}});
  const sale=c.collection("sales").doc("s");
  await sale.set({status:"POSTED",netAmount:20,invoiceNumber:"S1",type:"SALES"});
  const request={action:"request",id:"s",kind:"sales",reason:"Missing journal",amount:20,number:"S1"};
  const call=(uid,params=request)=>ledgerReview.run({auth:{uid,token:{companyId}},data:{companyId,...params}});
  await assert.rejects(call("other"));
  await assert.rejects(call("staff",{...request,companyId:"wrong"}));
  await assert.rejects(call("staff",{...request,amount:30}));
  const pending=c.collection("ledger_reviews").doc("sales_s");
  const decide=async()=>{
    const id=(await pending.get()).get("key");
    await assert.rejects(call("staff",{action:"approve",id}));
    const results=await Promise.all(["a","b"].map(uid=>call(uid,{action:"approve",id})));
    for(const uid of ["a","b"])assert.equal((await c.collection("notifications").doc(uid).collection("items").get()).size,0);
    return results.map(r=>r.status).sort();
  };
  assert.equal((await call("staff")).status,"SENT");
  assert.equal((await call("staff")).status,"PENDING");
  await sale.update({notes:"changed"});
  assert.deepEqual(await decide(),["CLOSED","STALE"]);
  await call("staff");
  await pending.update({expires:1});
  assert.deepEqual(await decide(),["CLOSED","STALE"]);
  await call("staff");
  assert.deepEqual(await decide(),["APPROVED","CLOSED"]);
  assert.equal((await c.collection("ledger_decisions").get()).size,3);
  assert.equal((await sale.get()).get("netAmount"),20);
  await c.collection("journal_entries").doc("e").set({referenceId:"s",referenceType:"SALES",status:"POSTED"});
  await assert.rejects(call("staff"));
});
