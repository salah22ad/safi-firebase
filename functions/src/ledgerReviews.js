const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");

const valid=x=>typeof x==="string" && /^[\w-]{1,180}$/.test(x);
const check=(ok,code="permission-denied")=>{
  if(!ok) throw new HttpsError(code,"LEDGER_REVIEW");
};
const manager=m=>m?.isActive===true && !m.isDeleted && ["owner","admin"].includes(m.role);
const allowed=m=>manager(m) || (m?.isActive===true && !m.isDeleted &&
  m.role==="accountant" && m.permissions?.canViewReports===true);
const stamp=()=>admin.firestore.FieldValue.serverTimestamp();

// A review is an audit decision only. It never authorizes a client write to the ledger.
exports.ledgerReview=onCall(async ({auth,data})=>{
  const {companyId,action,id,kind,reason,number}=data||{};
  check(auth && valid(companyId) && (!auth.token.companyId || auth.token.companyId===companyId));
  check(valid(id),"invalid-argument");
  const db=admin.firestore(), company=db.collection("companies").doc(companyId);
  const members=company.collection("members");
  const pending=company.collection("ledger_reviews");
  const inbox=(uid,key)=>company.collection("notifications").doc(uid).collection("items").doc(key);
  const entries=company.collection("journal_entries");
  return db.runTransaction(async tx=>{
    const actor=(await tx.get(members.doc(auth.uid))).data();
    check(allowed(actor));
    const now=Date.now();
    async function inspect(kind,id){
      const journal=kind==="journal_entries";
      const doc=await tx.get(company.collection(kind).doc(id));
      const item=doc.data();
      if(!item || item.isDeleted || !(item.status==="POSTED" || (journal && item.status==="REVERSED"))) return null;
      if(!journal){
        const linked=await tx.get(entries.where("referenceId","==",id));
        if(linked.docs.some(d=>!d.get("isDeleted") && d.get("status")==="POSTED" && d.get("referenceType")===item.type))return null;
      }
      const amount=journal?item.totalDebit:item.netAmount;
      if(!Number.isFinite(amount))return null;
      return {version:doc.updateTime,number:journal?item.entryNumber:item.invoiceNumber,amount};
    }
    if(action==="request"){
      check(["journal_entries","sales","purchases","returns"].includes(kind) &&
        typeof reason==="string" && reason.trim().length>=3 && reason.length<=180,"invalid-argument");
      const source=await inspect(kind,id);
      check(source && source.number===number && typeof number==="string" && number.length>0 &&
        source.amount===data.amount,"failed-precondition");
      const ref=pending.doc(kind+"_"+id);
      const old=(await tx.get(ref)).data();
      if(old && old.expires>now && source.version.isEqual(old.version))return {status:"PENDING"};
      const recipients=(await tx.get(members.where("isActive","==",true))).docs
        .filter(d=>d.id!==auth.uid && manager(d.data())).map(d=>d.id);
      check(recipients.length>0 && recipients.length<=200,"failed-precondition");
      if(old){
        for(const uid of old.recipients)tx.delete(inbox(uid,old.key));
        tx.create(company.collection("ledger_decisions").doc(old.key),{...old,status:"STALE",closedAt:stamp()});
      }
      const key="review_"+randomUUID(), expires=now+86400000;
      const name=actor.fullName||actor.name||auth.uid;
      tx.set(ref,{...source,key,kind,id,recipients,reason:reason.trim(),requester:auth.uid,name,expires,createdAt:stamp()});
      for(const uid of recipients)tx.create(inbox(uid,key),{
        category:"review",title:"مراجعة محاسبية",read:false,createdAt:stamp(),
        message:[name,number,source.amount,reason.trim()].join(" • ")
      });
      return {status:"SENT"};
    }
    check(manager(actor) && /^review_[a-f0-9-]{36}$/.test(id) && ["approve","reject"].includes(action));
    const result=await tx.get(pending.where("key","==",id).limit(1));
    if(result.empty)return {status:"CLOSED"};
    const doc=result.docs[0], item=doc.data();
    check(item.requester!==auth.uid && item.recipients.includes(auth.uid));
    const requester=(await tx.get(members.doc(item.requester))).data();
    const source=await inspect(item.kind,item.id);
    const stale=!allowed(requester) || now>=item.expires || !source || !source.version.isEqual(item.version);
    const status=stale?"STALE":action==="approve"?"APPROVED":"REJECTED";
    tx.create(company.collection("ledger_decisions").doc(id),{...item,status,actor:auth.uid,closedAt:stamp()});
    tx.create(company.collection("staff_history").doc(),{actor:auth.uid,memberId:item.requester,
      name:item.name+" • "+item.number,action:"REVIEW_"+status,createdAt:stamp()});
    for(const uid of item.recipients)tx.delete(inbox(uid,id));
    if(allowed(requester))tx.create(inbox(item.requester,"result_"+id),{category:"reviewResult",
      title:"نتيجة المراجعة",message:item.number+" • "+status,read:false,createdAt:stamp()});
    tx.delete(doc.ref);
    return {status};
  });
});
