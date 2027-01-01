const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("firebase-admin");
test("year-end cutoff, atomic retry and snapshot isolation",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-year";
  const {closeFiscalYear}=require("../index");
  t.after(()=>admin.app().delete());
  const c=admin.firestore().collection("companies").doc();
  const member=c.collection("members").doc("owner");
  const period=c.collection("periods").doc("current");
  const rows=[{accountId:"a",closingBalance:25},{accountId:"b",closingBalance:25}];
  const call=(snapshots=rows)=>closeFiscalYear.run({auth:{uid:"owner",token:{}},
    data:{companyId:c.id,year:2024,timeZone:"America/New_York",snapshots}});
  await assert.rejects(call(),{code:"permission-denied"});
  await member.set({role:"owner",isActive:true});
  await assert.rejects(call([rows[0],rows[0]]),{code:"invalid-argument"});
  await assert.rejects(call([{...rows[0],id:"2023_a"}]),{code:"invalid-argument"});
  await c.set({ownerUid:"owner"});
  const setup=(uid,timeZone)=>require("../index").managePeriod.run({auth:{uid,token:{}},data:{action:"zone",companyId:c.id,timeZone}});
  await c.collection("members").doc("other").set({role:"admin",isActive:true});
  await assert.rejects(setup("other","UTC"),{code:"permission-denied"});
  await assert.rejects(setup("owner","Invalid/City"),{code:"invalid-argument"});
  await setup("owner","America/New_York");
  assert.equal((await setup("owner","Europe/London")).timeZone,"America/New_York");
  const end=Date.UTC(2025,0,1,5);
  await period.set({until:end-1});
  await assert.rejects(call(),{code:"failed-precondition"});
  assert.equal((await c.collection("fiscal_years").get()).size,0);
  await period.set({until:end});
  await assert.rejects(call(),{code:"failed-precondition"});
  await c.collection("accounts").doc("a").set({nature:"DEBIT",isLeaf:true});
  await c.collection("accounts").doc("b").set({nature:"CREDIT",isLeaf:true});
  const journal={entryDate:end-1,status:"POSTED",lines:[
    {accountId:"a",debit:25,credit:0},{accountId:"b",debit:0,credit:25}]};
  await c.collection("journal_entries").doc("1").set(journal);
  await c.collection("journal_entries").doc("2").set({...journal,entryDate:end});
  await assert.rejects(call(rows.map(r=>({...r,closingBalance:50}))),{code:"failed-precondition"});
  const review=c.collection("periods").doc("review");
  await review.set({pending:{expires:Date.now()+60000}},{merge:true});
  await assert.rejects(call(),/pending period request/);
  await review.update({pending:null});
  const [first,second]=await Promise.all([call(),call([...rows].reverse())]);
  assert.deepEqual(first,second);
  assert.equal((await c.collection("balance_snapshots").get()).size,2);
  assert.equal((await c.collection("sync_beacons").doc("master").get()).get("journalVer"),1);
  await assert.rejects(call([rows[0]]),{code:"failed-precondition"});
  await c.collection("periods").doc("review").set({until:end,pending:{
    id:"unlock",requester:"owner",expires:Date.now()+60000,action:"reopen",until:0}});
  await assert.rejects(require("../index").managePeriod.run({auth:{uid:"owner",token:{}},
    data:{action:"approve",id:"unlock",companyId:c.id}}),/snapshot is locked/);
  await member.update({isActive:false});
  await assert.rejects(call(),{code:"permission-denied"});
});
