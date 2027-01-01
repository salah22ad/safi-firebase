const test=require("node:test"),assert=require("node:assert/strict");
const admin=require("firebase-admin"),{randomUUID}=require("node:crypto");
test("two offline splits, retry, exact remainder, isolation and closed periods",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-settle";
  const {settleVoucher}=require("../index");
  t.after(()=>admin.app().delete());
  const companyId=randomUUID(), c=admin.firestore().collection("companies").doc(companyId);
  for(const uid of ["a","b"])await c.collection("members").doc(uid).set({isActive:true,permissions:{canCreateReceipt:true}});
  await c.collection("sales").doc("inv").set({partnerId:"p",status:"POSTED",remainingAmount:100});
  const call=async(uid,key,amount=70,extra={})=>(await settleVoucher.run({auth:{uid,token:{companyId}},
    data:{companyId,voucher:{id:key,partnerId:"p",date:42,isDeleted:false,amount,type:"RECEIPT",
      debtSplit:"inv="+Math.round(amount*100),...extra}}})).status;
  await assert.rejects(call("unknown","v"));
  const result=await Promise.all([call("a","a"),call("b","b")]);
  const winner=result[0]==="CREATED"?"a":"b";
  assert.deepEqual(result.sort(),["CONFLICT","CREATED"]);
  assert.equal(await call(winner,winner),"EXISTS");
  assert.equal(await call("a","c",30.01),"CONFLICT");
  assert.equal(await call("a","d",30),"CREATED");
  await assert.rejects(call("b","e",1,{debtSplit:"inv=20;inv=80"}));
  await c.collection("periods").doc("current").set({until:43});
  assert.equal(await call("b","f",1),"LOCKED");
  assert.equal((await c.collection("vouchers").get()).size,2);
});
