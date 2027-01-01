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

  const daily=(action,day,id)=>api.managePeriod.run({auth:{uid:"owner",token:{companyId}},
    data:{companyId,action,id,month:day,reason:"test",version:2}});
  await assert.rejects(daily("close","2024-02-30"),{code:"invalid-argument"});
  await asset.update({posted:1});
  await assert.rejects(run("admin","close",null,"2024-02-28"),{code:"invalid-argument"});
  const one=await daily("close","2024-02-28");
  await assert.rejects(run("owner","approve",one.id),{code:"failed-precondition"});
  const firstDay=(await daily("approve","2024-02-28",one.id)).until;
  assert.equal(firstDay,Date.parse("2024-02-29T00:00:00+03:00"));
  await assert.rejects(daily("close","2024-03-01"),{code:"failed-precondition"});
  await assert.rejects(daily("close","2024-02-29"),blocked);
  await asset.update({posted:2});
  const second=await daily("close","2024-02-29");
  await daily("approve","2024-02-29",second.id);
  await assert.rejects(run("owner","reopen"),{code:"failed-precondition"});
  const back=await daily("reopen","2024-02-29");
  assert.equal((await daily("approve","2024-02-29",back.id)).until,firstDay);
  const monthly=await run("owner","close");
  await run("owner","approve",monthly.id);
  assert.equal((await run("owner","approve",(await run("owner","reopen")).id)).until,firstDay);
  const last=await daily("reopen","2024-02-28");
  assert.equal((await daily("approve","2024-02-28",last.id)).until,0);
});

test("owner zone preserves an older lock and continues across local DST",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-periods";
  const api=require("../index");
  if(!admin.apps.length)admin.initializeApp();
  t.after(()=>admin.app().delete());
  const shop=admin.firestore().collection("companies").doc();
  await shop.set({ownerUid:"owner"});
  await shop.collection("members").doc("owner").set({role:"owner",isActive:true});
  const current=shop.collection("periods").doc("current");
  const original=Date.parse("2024-03-10T00:00:00+03:00");
  await current.set({until:original});
  const run=(action,month,id)=>api.managePeriod.run({auth:{uid:"owner",token:{}},
    data:{companyId:shop.id,action,timeZone:"America/New_York",reason:"check",version:2,month,id}});
  await run("zone");
  assert.equal((await current.get()).get("until"),original);
  const first=await run("close","2024-03-09");
  const begin=(await run("approve",null,first.id)).until;
  assert.equal(begin,Date.parse("2024-03-10T05:00:00Z"));
  const second=await run("close","2024-03-10");
  const end=(await run("approve",null,second.id)).until;
  assert.equal(end-begin,23*3600000);
  assert.equal((await current.get()).get("timeZone"),"America/New_York");
});
