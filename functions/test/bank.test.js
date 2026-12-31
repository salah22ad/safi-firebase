const assert=require("node:assert/strict"),test=require("node:test");
const admin=require("firebase-admin");
test("matched bank statements require owner scope, exact signed ledger and stable source",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-bank";
  const {confirmBankStatement}=require("../index");
  t.after(()=>admin.app().delete());
  const shop=admin.firestore().doc("companies/shop");
  await shop.collection("members").doc("a").set({role:"owner",isActive:true});
  await shop.collection("accounts").doc("b").set({code:"110201",isActive:true,isLeaf:true});
  const entry=shop.collection("journal_entries").doc("e");
  await entry.set({entryNumber:"J1",status:"POSTED",entryDate:Date.parse("2026-01-01T21:00:00Z"),
    lines:[{accountId:"b",debit:0,credit:15},{accountId:"x",debit:15,credit:0}]});
  const line={date:"2026-01-02",number:"J1",reference:"R1",cents:-1500};
  const run=(lines=[line],uid="a",companyId="shop")=>confirmBankStatement.run({
    auth:{uid,token:{companyId}},data:{companyId:"shop",accountId:"b",lines}});
  await assert.rejects(run([line],"x"));
  await assert.rejects(run([line],"a","other"));
  await assert.rejects(run([line,line]));
  await assert.rejects(run([{...line,cents:1500}]));
  assert.equal((await run()).status,"CONFIRMED");
  assert.equal((await run()).status,"EXISTS");
  await assert.rejects(run([{...line,reference:"other"}]));
  await entry.update({isDeleted:true});
  await assert.rejects(run());
  assert.equal((await shop.collection("bank_confirmations").get()).size,1);
});
