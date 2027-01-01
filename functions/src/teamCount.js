const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
function check(ok,code="failed-precondition"){
  if(!ok)throw new HttpsError(code,"TEAM_COUNT");
}
const valid=x=>typeof x==="string" && /^[a-zA-Z0-9_-]{1,120}$/.test(x) && !["__proto__","constructor","prototype"].includes(x);
function units(n){
  const u=Math.round(n*10000);
  check(Number.isFinite(n) && Number.isSafeInteger(u) && Math.abs(n-u/10000)<1e-8);
  return u;
}
exports.teamCount=onCall(async ({auth,data})=>{
  const {companyId,store,action,version,id,rows}=data||{};
  check(auth && valid(companyId) && valid(store) && (!auth.token.companyId || auth.token.companyId===companyId),"permission-denied");
  const db=admin.firestore(),c=db.collection("companies").doc(companyId);
  const ref=c.collection("count_sessions").doc(store);
  return db.runTransaction(async tx=>{
    const now=Date.now(),stamp=admin.firestore.FieldValue.serverTimestamp();
    const [member,warehouse,state]=await tx.getAll(c.collection("members").doc(auth.uid),c.collection("warehouses").doc(store),ref);
    const user=member.data(),manager=["admin","owner"].includes(user?.role);
    check(user?.isActive===true && !user.isDeleted && (manager || (user.permissions?.canEditStock===true &&
      user.permissions?.canAccessInventory===true && user.defaultStoreId===store)),"permission-denied");
    check(warehouse.exists && !warehouse.get("isDeleted"));
    const session=state.data();
    const view=s=>s?{id:s.id,manager,version:s.version,expires:s.expires,
      rows:s.rows.map(({productId,name,actual,book,author,cost})=>({productId,name,actual,book,author,...(manager?{cost}:{})}))}:{manager};
    if(action==="read")return view(session);
    if(action==="start"){
      check(manager && !session);
      const created={id:randomUUID(),store,version:0,rows:[],owner:auth.uid,start:now,expires:now+86400000};
      tx.create(ref,created);
      return view(created);
    }
    check(session && session.id===id && session.version===version,"aborted");
    const archive=c.collection("count_history").doc(id);
    function finish(status){
      tx.create(archive,{...session,status,reviewer:auth.uid,closedAt:stamp});
      tx.delete(ref);
      return {manager,status};
    }
    if(action==="cancel"){check(manager,"permission-denied");return finish("CANCELLED");}
    check(now<session.expires,"deadline-exceeded");
    const submitting=action==="submit";
    check(submitting || (action==="approve" && manager),"permission-denied");
    const items=submitting?rows:session.rows;
    check(Array.isArray(items) && items.length>0 && items.length<=100 &&
        (!submitting || items.length+session.rows.length<=100),"invalid-argument");
    const seen=new Set(submitting?session.rows.map(r=>r.productId):[]);
    for(const r of items){
      check(valid(r?.productId) && !seen.has(r.productId) && units(r.actual)>=0 && units(r.actual)!==units(r.book),"invalid-argument");
      seen.add(r.productId);
    }
    const products=await tx.getAll(...items.map(r=>c.collection("products").doc(r.productId)));
    const checked=items.map((r,i)=>{
      const doc=products[i],p=doc.data();
      check(p && !p.isDeleted && p.isActive!==false && p.type!=="SERVICE" &&
        Number.isFinite(p.costPrice) && p.costPrice>=0 && units(p.stockByStore?.[store]??0)===units(r.book));
      if(!submitting){
        check(doc.updateTime.isEqual(r.snapshot) && p.costPrice===r.cost,"aborted");
        return r;
      }
      check(doc.updateTime.toMillis()<=session.start,"aborted");
      return {productId:r.productId,name:String(p.name||"").slice(0,160),actual:r.actual,book:r.book,
        cost:p.costPrice,snapshot:doc.updateTime,uid:auth.uid,author:user.fullName||user.name||"—"};
    });
    if(submitting){
      session.rows.push(...checked);
      session.version++;
      tx.set(ref,session);
      return view(session);
    }
    const year=new Date(now+10800000).getUTCFullYear();
    const [period,fiscal]=await tx.getAll(c.collection("periods").doc("current"),c.collection("fiscal_years").doc(String(year)));
    check(now>=(period.get("until")||0) && fiscal.get("status")!=="CLOSED");
    const net=checked.reduce((total,r)=>total+(units(r.actual)-units(r.book))*r.cost/10000,0);
    const cents=Math.round(Math.abs(net)*100+1e-8);
    check(Number.isSafeInteger(cents));
    const key="count_"+id;
    if(cents){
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
      const description="جرد مشترك • "+warehouse.get("name");
      const amount=cents/100;
      const lines=[leaf("1104","ASSET"),leaf("5102","EXPENSE")].map((a,i)=>({
        ...a,id:randomUUID(),description,lineOrder:i+1,currencyId:null,foreignAmount:0,exchangeRate:1,
        debit:(net>0)===(i===0)?amount:0,credit:(net>0)===(i===0)?0:amount}));
      tx.create(c.collection("journal_entries").doc(key),{id:key,entryNumber:key,entryDate:now,fiscalYear:year,
        description,referenceType:"STOCK_AUDIT",referenceId:id,status:"POSTED",totalDebit:amount,totalCredit:amount,
        userId:auth.uid,lines,isDeleted:false,clientUpdatedAt:now,serverUpdatedAt:stamp});
    }
    checked.forEach((r,i)=>{
      const delta=(units(r.actual)-units(r.book))/10000,move=key+"_"+i;
      tx.set(products[i].ref,{stockByStore:{[store]:r.actual},serverUpdatedAt:stamp},{merge:true});
      tx.create(c.collection("stock_movements").doc(move),{id:move,productId:r.productId,storeId:store,
        movementType:delta>0?"ADJUSTMENT_IN":"ADJUSTMENT_OUT",quantityIn:Math.max(delta,0),quantityOut:Math.max(-delta,0),
        balanceAfter:r.actual,unitCost:r.cost,referenceId:id,referenceType:"STOCK_AUDIT",movementDate:now,
        userId:auth.uid,notes:key,createdAt:now,clientUpdatedAt:now,serverUpdatedAt:stamp,isDeleted:false});
    });
    const inc=admin.firestore.FieldValue.increment(1);
    tx.set(c.collection("sync_beacons").doc("master"),{stockVer:inc,masterVer:inc,journalVer:inc,serverUpdatedAt:stamp},{merge:true});
    return finish("POSTED");
  });
});
