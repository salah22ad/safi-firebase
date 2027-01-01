const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {randomUUID,createHash}=require("node:crypto");
const valid=x=>typeof x==="string" && /^[\w-]{1,180}$/.test(x);
function check(ok,code="permission-denied"){if(!ok)throw new HttpsError(code,"SALE_APPROVAL");}
const active=m=>m?.isActive===true&&!m.isDeleted;
const allowed=(m,d)=>active(m)&&m.permissions?.canOpenPOS===true&&
  (!d.discount||m.permissions?.canApplyDiscount===true);
const stamp=()=>admin.firestore.FieldValue.serverTimestamp();

exports.saleApproval=onCall(async ({auth,data})=>{
  const {companyId,action,id}=data||{};
  check(auth&&valid(companyId)&&valid(id)&&(!auth.token.companyId||auth.token.companyId===companyId));
  const db=admin.firestore(), company=db.collection("companies").doc(companyId);
  const requests=company.collection("sale_approvals"), members=company.collection("members");
  const inbox=(uid,key)=>company.collection("notifications").doc(uid).collection("items").doc(key);
  return db.runTransaction(async tx=>{
    const owner=(await tx.get(company)).get("ownerUid");
    check(valid(owner));
    const actor=(await tx.get(members.doc(auth.uid))).data();
    check(active(actor));
    const now=Date.now();
    if(action==="request"){
      check(owner!==auth.uid&&allowed(actor,data));
      const {digest,discount,remaining,limit,balance,total,partner}=data;
      check(typeof digest==="string"&&/^[0-9a-f]{64}$/.test(digest)&&
        [discount,remaining,limit,balance,total].every(Number.isSafeInteger)&&
        total>=0&&discount>=0&&limit>=0&&remaining>=0&&remaining<=total&&
        (discount>0||(limit>0&&remaining>0&&remaining+balance>limit))&&
        typeof partner==="string"&&partner.length<=180,"invalid-argument");
      const boss=(await tx.get(members.doc(owner))).data();
      check(active(boss)&&boss.role==="owner");
      const ref=requests.doc(createHash("sha256").update(JSON.stringify([auth.uid,id])).digest("hex"));
      const old=(await tx.get(ref)).data();
      const summary={digest,discount,remaining,limit,balance,total,partner};
      if(old&&old.owner===owner&&old.expires>now&&Object.keys(summary).every(k=>old[k]===summary[k])){
        if(old.status==="APPROVED"){
          tx.update(ref,{status:"USED",usedAt:stamp()});
          return {status:"GRANTED",digest};
        }
        return {status:old.status};
      }
      if(old){
        tx.delete(inbox(old.owner,old.key));
        tx.set(company.collection("sale_approval_history").doc(old.key),old);
      }
      const key="review_sale_"+randomUUID(),expires=now+86400000;
      const name=actor.fullName||actor.name||"—";
      const amt=x=>(x/100).toFixed(2);
      const message=[name,partner,"صافي البيع / Net "+amt(total),"الخصم / Discount "+amt(discount),
        "المتبقي / Due "+amt(remaining),"الرصيد السابق / Balance "+amt(balance),
        "حد الائتمان / Limit "+amt(limit)].join("\n");
      tx.set(ref,{...summary,key,id,owner,expires,requester:auth.uid,status:"PENDING",createdAt:stamp()});
      tx.create(inbox(owner,key),{category:"review",expires,title:"اعتماد بيع / Sale approval",message,
        read:false,createdAt:stamp()});
      return {status:"PENDING"};
    }
    check(auth.uid===owner&&actor.role==="owner"&&["approve","reject"].includes(action)
      &&/^review_sale_[a-f0-9-]{36}$/.test(id));
    const found=await tx.get(requests.where("key","==",id).limit(1));
    if(found.empty)return {status:"CLOSED"};
    const doc=found.docs[0], item=doc.data();
    if(item.status!=="PENDING"||item.owner!==owner)return {status:"CLOSED"};
    const staff=(await tx.get(members.doc(item.requester))).data();
    const status=item.expires<=now||!allowed(staff,item)?"STALE":action==="approve"?"APPROVED":"REJECTED";
    tx.update(doc.ref,{status,decidedBy:auth.uid,decidedAt:stamp()});
    tx.delete(inbox(owner,id));
    return {status};
  });
});
