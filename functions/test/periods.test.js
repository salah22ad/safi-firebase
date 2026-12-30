const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");

test("company period decision, expiry, isolation and reversal",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-periods";
  const api=require("../index");
  t.after(()=>admin.app().delete());
  const companyId=randomUUID();
  const shop=admin.firestore().collection("companies").doc(companyId);
  for(const role of ["owner","admin","accountant","cashier"])
    await shop.collection("members").doc(role).set({role,isActive:true});
  const run=(uid,action,id,month="2024-02",cid=companyId)=>api.managePeriod.run({
    auth:{uid,token:{companyId:cid}},data:{companyId,action,id,month,reason:"test"}
  });
  await assert.rejects(run("cashier","close"),{code:"permission-denied"});
  await assert.rejects(run("owner","close",null,"2024-02","other"),{code:"permission-denied"});
  await assert.rejects(run("owner","close",null,"2099-12"),{code:"failed-precondition"});
  const asset=shop.collection("fixed_assets").doc("computer");
  await asset.set({name:"Computer",start:"2024-01",life:12,posted:1});
  const blocked=e=>e.code==="failed-precondition" && e.details.month==="2024-02";
  await assert.rejects(run("admin","close"),blocked);
  await asset.update({posted:2});
  const {id}=await run("admin","close");
  const other=shop.collection("fixed_assets").doc("other");
  await other.set({name:"Other",start:"2024-02",life:1,posted:0});
  await assert.rejects(run("owner","approve",id),blocked);
  await other.update({posted:1});
  await assert.rejects(run("admin","approve",id),{code:"permission-denied"});
  await assert.rejects(run("owner","close"),{code:"already-exists"});
  const result=await run("owner","approve",id);
  assert.equal(result.until,Date.parse("2024-03-01T00:00:00+03:00"));
  await assert.rejects(run("owner","approve",id),{code:"failed-precondition"});
  await shop.collection("journal_entries").doc("old").set({entryDate:1});
  await assert.rejects(api.reverseJournalEntry.run({auth:{uid:"owner"},data:{companyId,entryId:"old",
    reversalEntry:{id:"reverse",entryDate:Date.now()}}}),{code:"failed-precondition"});
  const p=await run("accountant","reopen");
  await assert.rejects(run("admin","approve",p.id),{code:"permission-denied"});
  await assert.rejects(run("accountant","approve",p.id),{code:"permission-denied"});
  assert.equal((await run("admin","reject",p.id)).until,result.until);
  const q=await run("owner","reopen");
  await shop.collection("periods").doc("review").update({"pending.expires":1});
  await assert.rejects(run("owner","approve",q.id),{code:"failed-precondition"});
  assert.equal((await run("owner","approve",(await run("owner","reopen")).id)).until,0);
});
