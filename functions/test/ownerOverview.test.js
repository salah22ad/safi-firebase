const test=require("node:test"),assert=require("node:assert/strict");
const admin=require("firebase-admin");
test("owner aggregates are isolated, balanced, time bounded and exclude deleted entries",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-owner";
  const {ownerOverview}=require("../index");
  t.after(()=>admin.app().delete());
  const db=admin.firestore(),c=db.doc("companies/main");
  const call=(uid,data={})=>ownerOverview.run({auth:uid?{uid,token:{}}:null,data:{days:7,...data}});
  await c.set({ownerUid:"owner",name:"Example"});
  for(const uid of ["owner","other"]){
    await db.doc("users/"+uid).set({activeCompanyId:"main"});
    await c.collection("members").doc(uid).set({role:"owner",name:"Name",isActive:true});
  }
  for(const uid of [null,"other"])await assert.rejects(call(uid));
  await assert.rejects(call("owner",{companyId:"outside"}));
  await assert.rejects(call("owner",{days:365}));
  const line=(accountCode,debit,credit)=>({accountCode,debit,credit});
  const entry={userId:"owner",branchId:"b",entryDate:Date.now(),status:"POSTED",
    lines:[line("410101",0,100),line("1101",90,0),line("410301",10,0),line("510101",30,0),line("110401",0,30),line("5201",5,0),line("1101",0,5)]};
  const je=c.collection("journal_entries");
  await je.add(entry);
  await je.add({...entry,isDeleted:true});
  await je.add({...entry,entryDate:100});
  await db.collection("companies/other/journal_entries").add(entry);
  const data=await call("owner");
  assert.deepEqual(data.totals,{sales:90,profit:55,cost:30,inventory:-30,expenses:5});
  assert.equal(data.branches[0].profit,55);
  assert.equal(data.staff[0].name,"Name");
  assert.equal(data.daily.length,7);
  await je.add({...entry,lines:[line("4101",0,20)]});
  await assert.rejects(call("owner"),{code:"failed-precondition"});
  await c.collection("members").doc("owner").update({isActive:false});
  await assert.rejects(call("owner"),{code:"permission-denied"});
});
