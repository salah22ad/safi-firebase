const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("firebase-admin");
test("owner settlement, loss carry, exact split, duplicate request",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-settlement";
  const {closeFiscalYear,settleFiscalYear}=require("../index");
  t.after(()=>admin.app().delete());
  const {allocate}=require("../src/annualSettlement");
  const partners=["A","B","C"].map((name,i)=>({name,weight:[5000,3000,2000][i]}));
  assert.deepEqual(allocate(10000000,1000,7000,partners).rows.map(p=>p.amount),[3500000,2100000,1400000]);
  assert.deepEqual(allocate(5,0,10000,partners).rows.map(p=>p.amount),[3,1,1]);
  assert.throws(()=>allocate(10,0,9000,partners.slice(1)));
  const c=admin.firestore().collection("companies").doc();
  const put=(group,id,body)=>c.collection(group).doc(id).set(body);
  const timeZone="America/New_York",end=Date.UTC(2025,0,1,5);
  await c.set({ownerUid:"owner"});
  await put("members","owner",{role:"owner",isActive:true});
  await put("periods","current",{until:end});
  await put("periods","review",{timeZone});
  const snapshots=[];
  for(const [code,type,closingBalance] of [["3","EQUITY"],["21","LIABILITY"],["4","REVENUE",150],["5","EXPENSE",60],["1","ASSET",90]]){
    await put("accounts",code,{code,type,isLeaf:closingBalance!=null,nature:["1","5"].includes(code)?"DEBIT":"CREDIT"});
    if(closingBalance)snapshots.push({accountId:code,accountCode:code,closingBalance});
  }
  const line=(accountId,debit,credit)=>({accountId,debit,credit});
  await put("journal_entries","loss",{entryDate:Date.UTC(2023,1),status:"POSTED",lines:[line("5",10,0),line("1",0,10)]});
  await put("journal_entries","sale",{entryDate:end-2,status:"POSTED",lines:[line("4",0,150),line("5",50,0),line("1",100,0)]});
  const auth={uid:"owner",token:{}},data={year:2024,companyId:c.id,timeZone,snapshots};
  const call=(action,token)=>settleFiscalYear.run({auth,data:{...data,action,token,reserve:1000,pay:7000,partners}});
  await assert.rejects(call("preview"));
  await closeFiscalYear.run({auth,data});
  const preview=await call("preview");
  assert.equal(preview.available,9000);
  assert.equal(preview.profit,10000);
  await assert.rejects(call("post","stale"));
  const result=await call("post",preview.token);
  assert.deepEqual(await call("post",preview.token),result);
  assert.equal(result.remaining,1800);
  assert.equal(result.rows[2].code,"219803");
  const ledger=await c.collection("journal_entries").get();
  assert.equal(ledger.size,4);
  for(const code of ["4","5"]){
    assert.equal(ledger.docs.flatMap(d=>d.get("lines")).filter(l=>l.accountId===code).reduce((a,l)=>a+l.credit-l.debit,0),0);
  }
  const accounts=await c.collection("accounts").get();
  const nextRows=accounts.docs.filter(a=>a.get("isLeaf")).map(a=>{
    const net=ledger.docs.flatMap(d=>d.get("lines")).filter(l=>l.accountId===a.id)
      .reduce((n,l)=>n+l.credit-l.debit,0);
    if(a.id.startsWith("annual_"))assert.equal(a.get("level"),4);
    return {accountId:a.id,accountCode:a.get("code"),closingBalance:
      Math.round((a.get("nature")==="CREDIT"?net:-net)*100)/100};
  });
  await put("periods","current",{until:Date.UTC(2026,0,1,5)});
  await put("journal_entries","expense",{entryDate:end,status:"POSTED",lines:[line("5",30,0),line("1",0,30)]});
  nextRows.find(r=>r.accountId==="5").closingBalance+=30;
  nextRows.find(r=>r.accountId==="1").closingBalance-=30;
  await closeFiscalYear.run({auth,data:{...data,year:2025,snapshots:nextRows}});
  const next={companyId:c.id,year:2025,action:"preview",reserve:0,pay:0,partners:[]};
  await assert.rejects(settleFiscalYear.run({auth:{uid:"someone",token:{}},data:next}),{code:"permission-denied"});
  await assert.rejects(settleFiscalYear.run({auth,data:{...next,pay:10000,partners}}));
  const loss=await settleFiscalYear.run({auth,data:next});
  assert.equal(loss.available,0);
  assert.equal(loss.remaining,-1200);
  const done=await settleFiscalYear.run({auth,data:{...next,action:"post",token:loss.token}});
  assert.equal(done.allocationId,null);
  assert.equal(done.cumulative,-3000);
});
