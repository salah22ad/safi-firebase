const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
test("payroll authorization, concurrent posting and independent settlement",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-payroll";
  const {postPayroll,reverseJournalEntry}=require("../index");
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
  const source=(type,value,accountId="emp")=>({status:"POSTED",referenceType:type,referenceId:"ref"+type,
    entryDate:1000,totalDebit:value,totalCredit:value,lines:[{accountId,debit:value},{accountId:"cash",credit:value}]});
  await put("journal_entries/advance",source("PAYMENT",250));
  await put("journal_entries/short",source("SHIFT_SHORTAGE",75));
  await put("journal_entries/another",source("PAYMENT",250,"other"));
  const allocations=[{id:"advance",amount:20000},{id:"short",amount:5000}];
  const data={allocations,companyId,employeeId:"e",month:"2024-01",salary:100000,allowance:5000,commission:500,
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
  await assert.rejects(call({allocations:[]}),/PAYROLL_SOURCE/);
  await assert.rejects(call({allocations:[{id:"another",amount:20000},allocations[1]]}),/PAYROLL_SOURCE/);
  await assert.rejects(call({allocations:[allocations[0],allocations[0]]}),/PAYROLL_SOURCE/);
  await put("journal_entries/rev",{referenceId:"advance",referenceType:"REVERSAL"});
  await assert.rejects(call(),/PAYROLL_SOURCE/);
  await put("journal_entries/rev",{isDeleted:true});
  await put("journal_entries/transferred",{referenceId:"refSHIFT_SHORTAGE",referenceType:"SHIFT_REALLOC_SHIFT_SHORTAGE",status:"POSTED"});
  await assert.rejects(call(),/PAYROLL_SOURCE/);
  const lock=c.collection("payroll_shift_locks").doc("SHIFT_REALLOC_SHIFT_SHORTAGE_refSHIFT_SHORTAGE");
  assert.equal((await lock.get()).exists,false);
  await put("journal_entries/transferred",{isDeleted:true});
  await race({});
  assert.equal((await lock.get()).get("sourceId"),"short");
  const {backfill}=require("../scripts/shiftLocks");
  await lock.delete();
  assert.equal((await backfill(c)).needed,1);
  assert.equal((await lock.get()).exists,false);
  assert.equal((await backfill(c,true)).created,1);
  assert.equal((await backfill(c,true)).existing,1);
  await put("journal_entries/late",{referenceId:"refSHIFT_SHORTAGE",referenceType:"SHIFT_REALLOC_SHIFT_SHORTAGE",status:"POSTED"});
  assert.deepEqual((await backfill(c,true)).conflicts,["short"]);
  await put("journal_entries/late",{isDeleted:true});
  await assert.rejects(call({month:"2024-02"}),/PAYROLL_SOURCE/);
  await assert.rejects(call({action:"pay",boxId:"b"}),/Base currency/);
  await put("currencies/r",{isBaseCurrency:true});
  await race({action:"pay",boxId:"b"});
  const docs=(await c.collection("journal_entries").get()).docs.filter(d=>d.id.startsWith("payroll_")).map(d=>d.data());
  assert.equal(docs.length,2);
  for(const d of docs){
    assert.equal(d.lines[0].debit,d.lines[1].credit);
    assert.equal(d.totalDebit,d.totalCredit);
  }
  assert.deepEqual(docs.map(d=>[d.lines[0].accountId,d.lines[1].accountId,d.totalDebit]),
    [["salary","emp",1050],["emp","cash",800]]);
  const reverse=(entryId,checkOnly=false)=>reverseJournalEntry.run({auth:{uid:"boss",token:{companyId}},
    data:{companyId,entryId,checkOnly,...(checkOnly?{}:{reversalEntry:{id:"rev92",entryDate:2000,totalDebit:1}})}});
  assert.deepEqual(await reverse("advance",true),{available:false});
  await assert.rejects(reverse("advance"),/Payroll settlement/);
  await put("journal_entries/offline",{referenceId:"another",referenceType:"REVERSAL",status:"POSTED"});
  await assert.rejects(reverse("another",true),/Unavailable entry/);
  await assert.rejects(reverse("another"),/already reversed/);
  await put("journal_entries/offline",{isDeleted:true});
  assert.deepEqual(await reverse("another",true),{available:true});
  await reverse("another");
  const rev=(await c.collection("journal_entries").doc("rev92").get()).data();
  assert.equal(rev.totalDebit,250);
  assert.deepEqual(rev.lines.map(l=>[l.accountId,l.debit,l.credit]),[["other",0,250],["cash",250,0]]);
  await assert.rejects(reverse("another",true),/Unavailable entry/);
  await call({month:"2024-02",advance:5000,shortage:0,net:100000,allocations:[{id:"advance",amount:5000}]});
  assert.equal((await c.collection("payroll_sources").doc("advance").get()).get("used"),25000);
  await assert.rejects(call({month:"2024-03",advance:1,shortage:0,net:104999,allocations:[{id:"advance",amount:1}]}),/PAYROLL_SOURCE/);
  assert.equal((await c.collection("payroll").doc("2024-01_e").get()).data().state,"PAID");
});
