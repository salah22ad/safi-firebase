const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
test("fixed asset approval, rounding, tenant and fiscal locks",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-assets";
  const {manageAssets,reverseJournalEntry}=require("../index");
  t.after(()=>admin.app().delete());
  const companyId=randomUUID();
  const c=admin.firestore().collection("companies").doc(companyId);
  const put=(path,value)=>c.firestore.doc(c.path+"/"+path).set(value);
  const run=(action,data={},uid="owner")=>manageAssets.run({auth:{uid,token:{companyId}},data:{companyId,action,...data}});
  await put("members/owner",{isActive:true,role:"owner"});
  await put("members/a",{role:"accountant",isActive:true,permissions:{canViewReports:true,canViewCostPrice:true}});
  for(const [code,type] of [["5206","EXPENSE"],["1202","ASSET"]])
    await put("accounts/"+code,{code,type,nature:type==="EXPENSE"?"DEBIT":"CREDIT",isActive:true,isLeaf:true});
  const asset={id:"pc",name:"PC",cost:60000000,residual:0,life:60,start:"2022-12",expense:"5206",contra:"1202"};
  await assert.rejects(run("list",{companyId:"other"}),/Company/);
  await assert.rejects(run("register",asset,"a"),/Manager/);
  await put("accounts/machine",{code:"120101",type:"ASSET",nature:"DEBIT",isLeaf:true,isActive:true});
  await assert.rejects(run("register",{...asset,contra:"120101"}),/Account/);
  await assert.rejects(run("register",{...asset,assetAccount:"1202"}),/Account/);
  await run("register",{...asset,assetAccount:"120101"});
  const record=(await c.collection("fixed_assets").doc(asset.id).get()).data();
  assert.equal(record.asset.accountId,"machine");
  await assert.rejects(run("updateAccounts",{...asset,contra:"120101"}),/Account/);
  await assert.rejects(run("register",asset),/Duplicate/);
  const first=async ()=>(await run("list",{},"a")).rows[0];
  assert.equal((await first()).amount,1000000);
  await run("register",{...asset,id:"a",cost:101,residual:1,life:3});
  const post=()=>run("post",{id:"a",month:"2022-12",amount:33});
  await put("fiscal_years/2022",{status:"CLOSED"});
  await assert.rejects(post(),/Closed period/);
  await put("fiscal_years/2022",{status:"OPEN"});
  const result=await Promise.allSettled([post(),post()]);
  assert.equal(result.filter(x=>x.status==="fulfilled").length,1);
  await run("post",{id:"a",month:"2023-01",amount:34});
  await run("post",{id:"a",month:"2023-02",amount:33});
  assert.equal((await first()).accumulated,100);
  assert.equal((await first()).next,null);
  const entries=await c.collection("journal_entries").get();
  assert.equal(entries.size,3);
  await assert.rejects(reverseJournalEntry.run({auth:{uid:"owner",token:{companyId}},
    data:{companyId,entryId:entries.docs[0].id,checkOnly:true}}),/Asset entry/);
  for(const [code,type,nature] of [["520799","EXPENSE","DEBIT"],["120199","ASSET","CREDIT"]])
    await put("accounts/"+code,{code,type,nature,isActive:true,isLeaf:true});
  const generator={...asset,id:"222",name:"مولد ١",assetAccount:"120101",expense:"520799",contra:"120199",
    cost:2700000,residual:1300000,life:48};
  await run("register",generator);
  const reopen=async ()=>(await run("list")).rows.find(a=>a.id==="222");
  const saved=await reopen();
  assert.deepEqual([saved.name,saved.asset.accountCode,saved.debit.accountCode,saved.credit.accountCode,saved.amount],
    ["مولد ١","120101","520799","120199",29167]);
  await assert.rejects(run("updateAccounts",{id:"222",expense:"",contra:"120199"}),/Account/);
  await run("updateAccounts",{id:"222",expense:"5206",contra:"1202"});
  assert.equal((await reopen()).debit.accountCode,"5206");
  await run("updateAccounts",generator);
  await run("post",{id:"222",month:saved.next,amount:saved.amount});
  const journal=(await c.collection("journal_entries").where("referenceId","==","222").get()).docs[0].data();
  assert.deepEqual(journal.lines.map(l=>l.accountCode),["520799","120199"]);
  await assert.rejects(run("updateAccounts",generator),/Posted/);
  await put("periods/current",{until:Date.UTC(2024,0,1)});
  await assert.rejects(run("register",{...asset,id:"locked"}),/Closed period/);
  await assert.rejects(run("post",{id:"pc",month:"2022-12",amount:1000000}),/Closed period/);
  for(const d of entries.docs) assert.equal(d.data().lines[0].debit,d.data().lines[1].credit);
});
