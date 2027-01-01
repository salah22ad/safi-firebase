const test=require("node:test"),assert=require("node:assert/strict"),admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
test("expiry disposal segregates lots, prevents duplicate loss and protects open stock",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT="demo-expiry";
  const {expiredInventory,transferStock}=require("../index");
  t.after(()=>admin.app().delete());
  const companyId=randomUUID(),c=admin.firestore().collection("companies").doc(companyId);
  const put=(path,data)=>admin.firestore().doc(c.path+"/"+path).set(data);
  const auth={uid:"a",token:{companyId}};
  const run=(data={},uid="a")=>expiredInventory.run({auth:{...auth,uid},data:{action:"list",companyId,productId:"p",...data}});
  await put("members/a",{role:"owner",isActive:true});
  await put("members/k",{role:"cashier",isActive:true});
  await assert.rejects(run({},"k"));
  for(const id of ["s","t"])await put("warehouses/"+id,{name:id});
  await put("products/p",{name:"Tea",expiryDate:Date.UTC(2020,1,1),costPrice:2.5,stockByStore:{s:10}});
  for(const [id,qty,lot] of [["old",4,{lotCode:"A",lotExpiry:"2020-02-02"}],
      ["new",3,{lotCode:"B",lotExpiry:"2099-01-01"}],["base",3,{}]])
    await put("stock_movements/"+id,{productId:"p",storeId:"s",quantityIn:qty,quantityOut:0,...lot});
  const {rows}=await run();
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(r=>r.quantity),[3,4]);
  await assert.rejects(transferStock.run({auth,data:{companyId,from:"s",to:"t",productId:"p",expected:10,quantity:4,requestId:randomUUID()}}));
  const req={...rows[1],action:"dispose",quantity:2,available:4,reason:"Damaged",requestId:randomUUID()};
  await assert.rejects(run(req));
  for(const [code,type] of [["1104","ASSET"],["510201","EXPENSE"]])
    await put("accounts/"+code,{code,type,isActive:true,isLeaf:true,nature:"DEBIT",level:code.length===4?3:4});
  await assert.rejects(run({...req,lot:"B",expiry:"2099-01-01"}));
  await assert.rejects(run({...req,quantity:5}));
  await assert.rejects(run({...req,cost:1}));
  await assert.rejects(run({...req,reason:""}));
  await put("periods/current",{until:Date.now()+60000});
  await assert.rejects(run(req));
  await c.collection("periods").doc("current").delete();
  await run(req);
  await run(req);
  await assert.rejects(run({...req,requestId:randomUUID()}));
  assert.equal((await run()).rows[1].quantity,2);
  const journal=await c.collection("journal_entries").get();
  assert.equal(journal.size,1);
  assert.deepEqual(journal.docs[0].get("lines").map(l=>[l.accountCode,l.debit,l.credit]),[["510201",5,0],["1104",0,5]]);
  assert.equal((await c.collection("products").doc("p").get()).get("stockByStore.s"),8);
});
