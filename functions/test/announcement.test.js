const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const admin = require("firebase-admin");

test("atomic company delivery without Eventarc, replay protection and quota",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || "",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-announcements";
  const api=require("../index");
  t.after(()=>admin.app().delete());
  const companyId=randomUUID();
  const shop=admin.firestore().collection("companies").doc(companyId);
  await shop.set({name:"Demo"});
  const members=shop.collection("members");
  await members.doc("owner").set({role:"owner",isActive:true});
  const send=(requestId=randomUUID(),uid="owner")=>api.sendCompanyAnnouncement.run({
    auth:{uid,token:{companyId}},data:{companyId,requestId,message:"test"}
  });
  await assert.rejects(send(),{code:"failed-precondition"});
  await members.doc("active").set({role:"cashier",isActive:true});
  await members.doc("disabled").set({role:"cashier",isActive:false});
  await assert.rejects(send(randomUUID(),"active"),{code:"permission-denied"});
  const id=randomUUID();
  assert.deepEqual(await send(id),{remaining:2,inboxes:1,accepted:0});
  assert.equal((await send(id)).remaining,2);
  const devices=admin.firestore().collection("announcementDevices");
  for(const [key,uid,company] of [["phone","active",companyId],["former","disabled",companyId],["other","active",randomUUID()]]) {
    await devices.doc(randomUUID()).set({uid,companyId:company,token:key,session:"session"});
  }
  const calls=[];
  t.mock.method(admin.messaging(),"sendEach",async messages=>{
    calls.push(messages);
    return {responses:[{success:true}]};
  });
  assert.equal((await send()).accepted,1);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].map(m=>m.token),["phone"]);
  assert.equal(calls[0][0].data.companyId,companyId);
  assert.equal(calls[0][0].data.message,undefined);
  await send();
  await assert.rejects(send(),{code:"resource-exhausted"});
  const inbox=(action,uid="active",id=null,claim=companyId)=>api.companyInbox.run({
    auth:{uid,token:{companyId:claim}},data:{companyId,action,id,uid:"owner"}
  });
  await assert.rejects(inbox("list","disabled"),{code:"permission-denied"});
  await assert.rejects(inbox("list","active",null,"wrong"),{code:"permission-denied"});
  const item=(await inbox("list")).items[0].id;
  assert.equal((await inbox("announcement","active",item)).message,"test");
  await assert.rejects(inbox("read","owner",item),{code:"not-found"});
  await inbox("read","active",item);
  assert.equal((await inbox("unread")).count,2);
  for(const uid of ["owner","active","disabled"]){
    const docs=await shop.collection("notifications").doc(uid).collection("items").get();
    assert.equal(docs.size,uid==="active"?3:0);
  }
});
