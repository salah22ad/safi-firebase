const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const id=x=>typeof x==="string" && /^[a-zA-Z0-9_-]{1,180}$/.test(x);
function check(ok,code="invalid-argument"){if(!ok)throw new HttpsError(code,"SETTLEMENT");}
const cents=n=>Math.round(n*100);
function split(v){
  check(typeof v.debtSplit==="string" && v.debtSplit.length<=50000);
  const amounts=new Map();
  let left=cents(v.amount);
  for(const part of v.debtSplit.split(";")){
    const [key,value,...extra]=part.split("="), n=Number(value);
    check(!extra.length && id(key) && !amounts.has(key) && /^[0-9]+$/.test(value)
      && Number.isSafeInteger(n) && n>0 && n<=left);
    amounts.set(key,n);
    left-=n;
  }
  check(left===0);
  return amounts;
}
const fields=new Set(("id createdBy deviceId createdAt clientUpdatedAt isDeleted branchId shiftId voucherNumber "+
  "type amount boxId partnerId accountId accountCode userId description date invoiceId debtSplit "+
  "currencyAmount currencySymbol exchangeRate").split(" "));

exports.settleVoucher=onCall(async ({auth,data})=>{
  const {companyId,voucher:v}=data||{};
  check(auth&&id(companyId)&&(!auth.token.companyId||auth.token.companyId===companyId),"permission-denied");
  check(v&&Object.keys(v).every(k=>fields.has(k))&&id(v.id)&&id(v.partnerId)&&!v.invoiceId&&
    ["RECEIPT","PAYMENT"].includes(v.type)&&v.isDeleted===false&&Number.isSafeInteger(v.date)&&v.date>0&&
    Number.isFinite(v.amount)&&Number.isSafeInteger(cents(v.amount))&&v.amount>0);
  const amounts=split(v), sale=v.type==="RECEIPT";
  const db=admin.firestore(),c=db.collection("companies").doc(companyId);
  const vouchers=c.collection("vouchers"), ref=vouchers.doc(v.id);
  // A shared partner lock serializes even two transactions whose voucher queries are empty.
  const lock=c.collection("settlement_versions").doc(v.partnerId);
  return db.runTransaction(async tx=>{
    const member=(await tx.get(c.collection("members").doc(auth.uid))).data();
    check(member?.isActive===true&&!member.isDeleted&&(["owner","admin"].includes(member.role)||
      member.permissions?.[sale?"canCreateReceipt":"canCreatePayment"]===true),"permission-denied");
    await tx.get(lock);
    if((await tx.get(ref)).exists)return {status:"EXISTS"};
    const until=(await tx.get(c.collection("periods").doc("current"))).get("until")||0;
    if(v.date<until)return {status:"LOCKED"};
    const balances=new Map();
    for(const key of amounts.keys()){
      const h=(await tx.get(c.collection(sale?"sales":"purchases").doc(key))).data();
      if(!h||h.isDeleted||h.status!=="POSTED"||h.partnerId!==v.partnerId||!Number.isFinite(h.remainingAmount))
        return {status:"CONFLICT"};
      balances.set(key,cents(h.remainingAmount));
    }
    const previous=await tx.get(vouchers.where("partnerId","==",v.partnerId));
    for(const doc of previous.docs){
      const old=doc.data();
      if(old.isDeleted||old.type!==v.type||!old.debtSplit)continue;
      for(const [key,n] of split(old))if(balances.has(key))balances.set(key,balances.get(key)-n);
    }
    const returns=await tx.get(c.collection("returns").where("partnerId","==",v.partnerId));
    for(const doc of returns.docs){
      const r=doc.data(),key=r.referenceInvoiceId;
      if(!r.isDeleted&&r.status==="POSTED"&&balances.has(key)){
        if(!Number.isFinite(r.remainingAmount))return {status:"CONFLICT"};
        balances.set(key,balances.get(key)-Math.abs(cents(r.remainingAmount)));
      }
    }
    for(const [key,n] of amounts)if(n>balances.get(key))return {status:"CONFLICT"};
    tx.create(ref,{...v,serverUpdatedAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.set(lock,{version:admin.firestore.FieldValue.increment(1)});
    return {status:"CREATED"};
  });
});
