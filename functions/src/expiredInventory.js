const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
function check(ok,code="failed-precondition"){
  if(!ok)throw new HttpsError(code,"EXPIRED_INVENTORY");
}
const valid=x=>typeof x==="string" && /^[a-zA-Z0-9_-]{1,120}$/.test(x) && !["__proto__","constructor","prototype"].includes(x);
const day=ms=>new Date(ms+10800000).toISOString().slice(0,10);
function units(n){
  const q=Math.round(n*10000);
  check(Number.isFinite(n) && Number.isSafeInteger(q) && Math.abs(n-q/10000)<1e-8);
  return q;
}
exports.expiredInventory=onCall(async ({auth,data})=>{
  const {companyId,productId,action,store,lot,expiry,quantity,reason,requestId}=data||{};
  check(auth && valid(companyId) && valid(productId) && (!auth.token.companyId || auth.token.companyId===companyId),"permission-denied");
  const db=admin.firestore(),c=db.collection("companies").doc(companyId);
  return db.runTransaction(async tx=>{
    const member=(await tx.get(c.collection("members").doc(auth.uid))).data();
    check(member?.isActive===true && !member.isDeleted && ["owner","admin"].includes(member.role),"permission-denied");
    const now=Date.now(),today=day(now),stamp=admin.firestore.FieldValue.serverTimestamp();
    const write=action==="dispose";
    check(write || action==="list","invalid-argument");
    if(write){
      check(valid(store) && valid(requestId) && typeof reason==="string" && reason.trim().length>=3 &&
        reason.length<=250 && units(quantity)>0 && typeof lot==="string","invalid-argument");
      const prior=(await tx.get(c.collection("expiry_disposals").doc(requestId))).data();
      if(prior){
        check(prior.actor===auth.uid && prior.productId===productId && prior.store===store &&
          prior.quantity===quantity && prior.lot===lot && prior.expiry===expiry,"already-exists");
        return {posted:true};
      }
    }
    const product=c.collection("products").doc(productId);
    const p=(await tx.get(product)).data();
    check(p && !p.isDeleted && p.type!=="SERVICE" && Number.isFinite(p.costPrice) && p.costPrice>=0);
    const stock=c.collection("stock_movements");
    const history=await tx.get(stock.where("productId","==",productId));
    const balances=new Map(),lots=new Map();
    for(const doc of history.docs){
      const r=doc.data();
      if(r.isDeleted || !valid(r.storeId))continue;
      const delta=units(r.quantityIn)-units(r.quantityOut);
      balances.set(r.storeId,(balances.get(r.storeId)||0)+delta);
      const key=JSON.stringify([r.storeId,r.lotCode||"",r.lotExpiry||""]);
      lots.set(key,(lots.get(key)||0)+delta);
    }
    const rows=[];
    for(const [key,qty] of lots){
      if(qty<=0)continue;
      const [s,code,printed]=JSON.parse(key);
      const date=printed || (p.expiryDate>0?day(p.expiryDate):null);
      if(!date || date>=today || (write && s!==store))continue;
      const onHand=balances.get(s);
      check(onHand===units(p.stockByStore?.[s]??0));
      if(onHand<=0)continue;
      const warehouse=(await tx.get(c.collection("warehouses").doc(s))).data();
      check(warehouse && !warehouse.isDeleted);
      rows.push({store:s,name:warehouse.name,lot:code,expiry:date,quantity:Math.min(qty,onHand)/10000,
        cost:p.costPrice,book:onHand/10000,branchId:warehouse.branchId||null});
    }
    if(!write)return {rows:rows.sort((a,b)=>a.expiry.localeCompare(b.expiry))};
    const chosen=rows.find(r=>r.store===store && r.lot===lot && r.expiry===expiry);
    check(chosen && chosen.quantity===data.available && quantity<=chosen.quantity &&
      chosen.cost===data.cost && chosen.book===data.book,"aborted");
    const year=Number(today.slice(0,4));
    const [lock,fiscal]=await tx.getAll(c.collection("periods").doc("current"),c.collection("fiscal_years").doc(String(year)));
    check(now>=(lock.get("until")||0) && fiscal.get("status")!=="CLOSED");
    const amount=Math.round(quantity*chosen.cost*100+1e-8)/100;
    check(Number.isSafeInteger(Math.round(amount*100)));
    const key="expiry_"+requestId;
    const description="إتلاف منتهي الصلاحية • "+p.name+" • "+expiry+" • "+reason.trim();
    if(amount>0){
      const accounts=await tx.get(c.collection("accounts").where("code","in",["1104","110401","5102","510201"]));
      function leaf(code,type){
        for(const candidate of [code,code+"01"]){
          const found=accounts.docs.filter(doc=>doc.get("code")===candidate && !doc.get("isDeleted"));
          check(found.length<=1);
          const a=found[0];
          if(!a || !a.get("isLeaf"))continue;
          check(a.get("isActive")===true && a.get("type")===type && a.get("nature")==="DEBIT" && [3,4].includes(a.get("level")));
          return {accountId:a.id,accountCode:candidate};
        }
        check(false);
      }
      const lines=[leaf("5102","EXPENSE"),leaf("1104","ASSET")].map((a,i)=>({
        ...a,id:randomUUID(),lineOrder:i+1,description,debit:i===0?amount:0,credit:i===1?amount:0,
        currencyId:null,foreignAmount:0,exchangeRate:1}));
      tx.create(c.collection("journal_entries").doc(key),{id:key,entryNumber:key,entryDate:now,fiscalYear:year,
        referenceType:"STOCK_AUDIT",referenceId:key,description,status:"POSTED",userId:auth.uid,
        totalDebit:amount,totalCredit:amount,lines,isDeleted:false,clientUpdatedAt:now,serverUpdatedAt:stamp});
    }
    const balanceAfter=(units(chosen.book)-units(quantity))/10000;
    tx.create(stock.doc(key),{id:key,productId,storeId:store,movementType:"ADJUSTMENT_OUT",quantityOut:quantity,
      quantityIn:0,balanceAfter,unitCost:p.costPrice,referenceType:"STOCK_AUDIT",referenceId:key,
      movementDate:now,notes:description,branchId:chosen.branchId,userId:auth.uid,clientUpdatedAt:now,serverUpdatedAt:stamp,
      createdAt:now,isDeleted:false,...(lot?{lotCode:lot,lotExpiry:expiry}:{})});
    tx.set(product,{stockByStore:{[store]:balanceAfter},serverUpdatedAt:stamp},{merge:true});
    tx.create(c.collection("expiry_disposals").doc(requestId),{productId,store,lot,expiry,quantity,reason:reason.trim(),
      actor:auth.uid,createdAt:stamp,amount,unitCost:p.costPrice,movement:key,entry:amount?key:null});
    const inc=admin.firestore.FieldValue.increment(1);
    tx.set(c.collection("sync_beacons").doc("master"),{stockVer:inc,masterVer:inc,journalVer:inc,serverUpdatedAt:stamp},{merge:true});
    return {posted:true};
  });
});
