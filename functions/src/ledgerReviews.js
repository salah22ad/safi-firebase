const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {randomUUID,createHash}=require("node:crypto");

const valid=x=>typeof x==="string" && /^[\w-]{1,180}$/.test(x);
const check=(ok,code="permission-denied")=>{
  if(!ok) throw new HttpsError(code,"LEDGER_REVIEW");
};
const manager=m=>m?.isActive===true && !m.isDeleted && ["owner","admin"].includes(m.role);
const allowed=m=>manager(m) || (m?.isActive===true && !m.isDeleted &&
  m.role==="accountant" && m.permissions?.canViewReports===true);
const stamp=()=>admin.firestore.FieldValue.serverTimestamp();

const stockKinds=["stock_sales","stock_purchases","stock_returns"];
const cents=x=>Math.sign(x)*Math.round(Math.abs(x)*100+1e-8);
const unchanged=(a,b)=>a.amount===b.amount && a.number===b.number && a.version.isEqual(b.version) && a.evidence===b.evidence;

async function stockEvidence(tx,company,id,entries){
  const moves=await tx.get(company.collection("stock_movements").where("referenceId","==",id));
  let cost=0,impact=0;
  const hash=createHash("sha256");
  for(const doc of [...moves.docs,...entries.docs]){
    hash.update(JSON.stringify([doc.ref.path,doc.updateTime.seconds,doc.updateTime.nanoseconds]));
    const row=doc.data();
    if(row.isDeleted)continue;
    if(doc.ref.parent.id==="stock_movements"){
      cost+=(row.quantityIn-row.quantityOut)*row.unitCost;
    }else if(row.status==="POSTED"){
      if(!Array.isArray(row.lines))return null;
      for(const line of row.lines){
        if(line.isDeleted)continue;
        if(!line.accountCode)return null;
        if(String(line.accountCode).startsWith("1104"))impact+=line.debit-line.credit;
      }
    }
  }
  const difference=cents(cost-impact);
  if(!difference || ![difference,cents(cost),cents(impact)].every(Number.isSafeInteger))return null;
  return {movementCost:cents(cost)/100,ledgerImpact:cents(impact)/100,difference:difference/100,evidence:hash.digest("hex")};
}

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
      const stock=stockKinds.includes(kind);
      const doc=await tx.get(company.collection(stock?kind.slice(6):kind).doc(id));
      const item=doc.data();
      if(!item || item.isDeleted || !(item.status==="POSTED" || (journal && item.status==="REVERSED"))) return null;
      let evidence={};
      if(!journal){
        const linked=await tx.get(entries.where("referenceId","==",id));
        if(stock){
          evidence=await stockEvidence(tx,company,id,linked);
          if(!evidence)return null;
        }else if(linked.docs.some(d=>!d.get("isDeleted") && d.get("status")==="POSTED" && d.get("referenceType")===item.type))return null;
      }
      const amount=journal?item.totalDebit:item.netAmount;
      if(!Number.isFinite(amount))return null;
      return {...evidence,version:doc.updateTime,number:journal?item.entryNumber:item.invoiceNumber,amount};
    }
    if(action==="request"){
      check(["journal_entries","sales","purchases","returns",...stockKinds].includes(kind) &&
        typeof reason==="string" && reason.trim().length>=3 && reason.length<=180,"invalid-argument");
      const source=await inspect(kind,id);
      check(source && source.number===number && typeof number==="string" && number.length>0 &&
        source.amount===data.amount,"failed-precondition");
      if(stockKinds.includes(kind)){
        check(Number.isFinite(data.movementCost) && Number.isFinite(data.ledgerImpact)
          && cents(source.movementCost)===cents(data.movementCost)
          && cents(source.ledgerImpact)===cents(data.ledgerImpact)
          && cents(source.difference)===cents(data.movementCost-data.ledgerImpact),"failed-precondition");
      }
      const ref=pending.doc(kind+"_"+id);
      const old=(await tx.get(ref)).data();
      if(old && old.expires>now && unchanged(source,old))return {status:"PENDING"};
      const recipients=(await tx.get(members.where("isActive","==",true))).docs
        .filter(d=>d.id!==auth.uid && manager(d.data())).map(d=>d.id);
      check(recipients.length>0 && recipients.length<=200,"failed-precondition");
      if(old){
        for(const uid of old.recipients)tx.delete(inbox(uid,old.key));
        tx.create(company.collection("ledger_decisions").doc(old.key),{...old,status:"STALE",closedAt:stamp()});
      }
      const key="review_"+randomUUID(), expires=now+86400000;
      const name=actor.fullName||actor.name||"—";
      tx.set(ref,{...source,key,kind,id,recipients,reason:reason.trim(),requester:auth.uid,name,expires,createdAt:stamp()});
      for(const uid of recipients)tx.create(inbox(uid,key),{
        category:"review",expires,title:"مراجعة محاسبية",read:false,createdAt:stamp(),
        message:[name,number,source.amount,reason.trim()].join(" • ")+
          (source.evidence?"\n1104 · "+source.movementCost+" − "+source.ledgerImpact+" = "+source.difference:"")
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
    const stale=!allowed(requester) || now>=item.expires || !source || !unchanged(source,item);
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
