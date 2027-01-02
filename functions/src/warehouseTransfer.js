const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
function requireThat(ok,code="failed-precondition"){
  if(!ok) throw new HttpsError(code,"WAREHOUSE_TRANSFER");
}
const valid=id=>typeof id==="string" && /^[\w-]{1,120}$/.test(id) && !["__proto__","constructor","prototype"].includes(id);
function units(n){
  const value=Math.round(n*10000);
  requireThat(Number.isFinite(n) && Number.isSafeInteger(value) && Math.abs(n-value/10000)<1e-8);
  return value;
}
exports.transferStock=onCall(async ({auth,data})=>{
  const {companyId,productId,from,to,quantity,requestId,expected}=data||{};
  requireThat(auth && valid(companyId) && (!auth.token.companyId || auth.token.companyId===companyId),"permission-denied");
  requireThat([productId,from,to,requestId].every(valid) && from!==to && units(quantity)>0,"invalid-argument");
  const db=admin.firestore(),c=db.collection("companies").doc(companyId);
  return db.runTransaction(async tx=>{
    const actor=(await tx.get(c.collection("members").doc(auth.uid))).data();
    requireThat(actor?.isActive===true && !actor.isDeleted && (["owner","admin"].includes(actor.role) ||
      (actor.permissions?.canEditStock===true && actor.permissions?.canAccessInventory===true &&
        !actor.defaultStoreId && actor.role!=="store_keeper")),"permission-denied");
    const ref=c.collection("warehouse_transfers").doc(requestId);
    const prior=(await tx.get(ref)).data();
    if(prior){
      requireThat(prior.actor===auth.uid && prior.from===from && prior.to===to &&
        prior.productId===productId && prior.quantity===quantity && JSON.stringify(prior.serials||[])===JSON.stringify(require("./branches").codes(data.serials||"")),"already-exists");
      return {id:requestId};
    }
    const now=Date.now(),year=new Date(now+10800000).getUTCFullYear();
    const product=c.collection("products").doc(productId);
    const [p,src,dst,period,fiscal]=await tx.getAll(product,c.collection("warehouses").doc(from),
      c.collection("warehouses").doc(to),c.collection("periods").doc("current"),c.collection("fiscal_years").doc(String(year)));
    requireThat(now>=(period.data()?.until||0) && fiscal.data()?.status!=="CLOSED");
    requireThat([p,src,dst].every(d=>d.exists && !d.get("isDeleted") && d.get("isActive")!==false));
    if((src.get("branchId")||"")!==(dst.get("branchId")||""))
      requireThat((await tx.get(c.collection("branch_config").doc("current"))).exists);
    const {type,costPrice,stockByStore}=p.data();
    requireThat(type!=="SERVICE" && Number.isFinite(costPrice) && costPrice>=0 && stockByStore);
    let out=units(stockByStore[from]),into=units(stockByStore[to]??0),remaining=units(quantity);
    requireThat(out===units(expected) && remaining<=out && Number.isSafeInteger(into+remaining));
    const moves=c.collection("stock_movements");
    const history=await tx.get(moves.where("productId","==",productId));
    const lots=new Map();
    let net=0;
    for(const doc of history.docs){
      const row=doc.data();
      if(row.isDeleted || row.storeId!==from)continue;
      const delta=units(row.quantityIn)-units(row.quantityOut);
      net+=delta;
      if(!row.lotCode || !row.lotExpiry)continue;
      const key=JSON.stringify([row.lotExpiry,row.lotCode]);
      lots.set(key,(lots.get(key)||0)+delta);
    }
    requireThat(net===out);
    const assignment=await require("./branches").transfer(tx,c,auth,data);
    const stamp=admin.firestore.FieldValue.serverTimestamp();
    let index=0;
    function pair(q,lot){
      requireThat(index<240,"resource-exhausted");
      out-=q; into+=q; remaining-=q;
      for(const incoming of [false,true]){
        const id="tr_"+requestId+"_"+index+(incoming?"_in":"_out");
        tx.create(moves.doc(id),{id,productId,assignedBranch:incoming?assignment.toBranch:assignment.fromBranch,branchId:incoming?assignment.toBranch:assignment.fromBranch,referenceId:requestId,referenceType:"STOCK_TRANSFER",
          storeId:incoming?to:from,movementType:incoming?"TRANSFER_IN":"TRANSFER_OUT",
          quantityIn:incoming?q/10000:0,quantityOut:incoming?0:q/10000,unitCost:costPrice,
          balanceAfter:(incoming?into:out)/10000,movementDate:now,userId:auth.uid,
          createdAt:now,clientUpdatedAt:now,serverUpdatedAt:stamp,isDeleted:false,...lot});
      }
      index++;
    }
    let tracked=0;
    for(const key of [...lots.keys()].sort()){
      const [lotExpiry,lotCode]=JSON.parse(key),available=lots.get(key);
      if(available<=0)continue;
      tracked+=available;
      if(remaining && lotExpiry>=new Date(now+10800000).toISOString().slice(0,10))
        pair(Math.min(remaining,available),{lotCode,lotExpiry});
    }
    if(remaining){
      const expiry=p.get("expiryDate");
      if(expiry>0)requireThat(new Date(expiry+10800000).toISOString().slice(0,10)>=new Date(now+10800000).toISOString().slice(0,10));
      requireThat(remaining<=units(expected)-tracked);
      pair(remaining,{});
    }
    tx.set(product,{stockByStore:{[from]:out/10000,[to]:into/10000},serverUpdatedAt:stamp},{merge:true});
    tx.create(ref,{...assignment,productId,from,to,quantity,actor:auth.uid,createdAt:stamp});
    tx.set(c.collection("sync_beacons").doc("master"),{stockVer:admin.firestore.FieldValue.increment(1),serverUpdatedAt:stamp},{merge:true});
    return {id:requestId};
  });
});
