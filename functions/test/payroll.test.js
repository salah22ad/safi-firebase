const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
test("payroll authorization, concurrent posting and independent settlement",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-payroll";
  const {postPayroll}=require("../index");
  t.after(()=>admin.app().delete());
  const companyId=randomUUID();
  const c=admin.firestore().collection("companies").doc(companyId);
  const put=(path,value)=>c.firestore.doc(c.path+"/"+path).set(value);
  await put("members/boss",{isActive:true,role:"owner"});
  await put("members/staff",{isActive:true,role:"cashier"});
  await put("employees/e",{isActive:true,baseSalary:1000,accountId:"emp"});
  for(const [id,code] of [["emp","2103001"],["cash","110101"],["salary","5201"]])
    await put("accounts/"+id,{code,isActive:true,isLeaf:true});
  await put("boxes/b",{currencyId:"r",accountId:"cash"});
  const data={companyId,employeeId:"e",month:"2024-01",salary:100000,allowance:5000,commission:500,
    bonus:1000,deduction:1500,advance:20000,shortage:5000,net:80000,action:"accrue"};
  const call=(args={},uid="boss")=>postPayroll.run({auth:{uid},data:{...data,...args}});
  await assert.rejects(call({},"staff"),{code:"permission-denied"});
  await assert.rejects(call({net:1}));
  await assert.rejects(call({action:"pay",boxId:"b"}));
  await put("periods/current",{until:Date.now()});
  await assert.rejects(call(),/Closed/);
  await put("periods/current",{until:0});
  const race=async args=>{
    const results=await Promise.allSettled([call(args),call(args)]);
    assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
    assert.equal(results.find(r=>r.status==="rejected").reason.code,"already-exists");
  };
  await race({});
  await assert.rejects(call({action:"pay",boxId:"b"}),/Base currency/);
  await put("currencies/r",{isBaseCurrency:true});
  await race({action:"pay",boxId:"b"});
  const docs=(await c.collection("journal_entries").get()).docs.map(d=>d.data());
  assert.equal(docs.length,2);
  for(const d of docs){
    assert.equal(d.lines[0].debit,d.lines[1].credit);
    assert.equal(d.totalDebit,d.totalCredit);
  }
  assert.deepEqual(docs.map(d=>[d.lines[0].accountId,d.lines[1].accountId,d.totalDebit]),
    [["salary","emp",1050],["emp","cash",800]]);
  assert.equal((await c.collection("payroll").doc("2024-01_e").get()).data().state,"PAID");
});
