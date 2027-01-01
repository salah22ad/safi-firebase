const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const valid=x=>typeof x==="string" && /^[\w-]{1,180}$/.test(x);
const check=(ok,code="invalid-argument")=>{
  if(!ok) throw new HttpsError(code,"COST_CENTER");
};
const invoiceTypes=["SALES","COGS","SALES_RETURN","COGS_RETURN","PURCHASE","PURCHASE_RETURN"];
function distribution(input){
  check(Array.isArray(input) && input.length<=10);
  const names=new Set();
  let sum=0;
  const parts=input.map(p=>{
    check(typeof p?.name==="string" && Number.isInteger(p.weight) && p.weight>0 && p.weight<=10000);
    const name=p.name.normalize("NFC").trim().replace(/\s+/gu," ");
    check(name.length>0 && name.length<=48 && !names.has(name.toLowerCase()));
    names.add(name.toLowerCase());
    sum+=p.weight;
    return {name,weight:p.weight};
  });
  check(sum===10000 || parts.length===0);
  return parts;
}

// Analytical allocations only. Journal entries remain immutable.
exports.costCenters=onCall(async ({auth,data})=>{
  const {companyId,action,keys,entryId,version,parts}=data||{};
  check(auth && valid(companyId) && (!auth.token?.companyId || auth.token.companyId===companyId),"permission-denied");
  const db=admin.firestore();
  const company=db.collection("companies").doc(companyId);
  const allocations=company.collection("cost_allocations");
  return db.runTransaction(async tx=>{
    const actor=(await tx.get(company.collection("members").doc(auth.uid))).data();
    const manager=["owner","admin"].includes(actor?.role);
    check(actor?.isActive===true && !actor.isDeleted && (manager ||
      (actor.role==="accountant" && actor.permissions?.canViewReports===true &&
      actor.permissions?.canViewCostPrice===true)),"permission-denied");
    if(action==="history"){
      check(manager || actor.permissions?.canManageJournals===true,"permission-denied");
      const {key,before}=data;
      check(valid(key) && /^(je|inv)_/.test(key));
      let query=allocations.doc(key).collection("history").orderBy("version","desc");
      if(before!==undefined){
        check(Number.isSafeInteger(before) && before>0);
        query=query.startAfter(before);
      }
      const page=await tx.get(query.limit(31));
      return {more:page.size>30,rows:page.docs.slice(0,30).map(doc=>doc.data())};
    }
    if(action==="read"){
      check(Array.isArray(keys) && keys.length>0 && keys.length<=100 &&
        keys.every(k=>valid(k) && /^(je|inv)_/.test(k)));
      const docs=await tx.getAll(...[...new Set(keys)].map(k=>allocations.doc(k)));
      return {rows:docs.filter(d=>d.exists).map(d=>({key:d.id,version:d.get("version"),parts:d.get("parts")}))};
    }
    check(manager || actor.permissions?.canManageJournals===true,"permission-denied");
    check(action==="assign" && valid(entryId) && Number.isSafeInteger(version) && version>=0);
    const clean=distribution(parts);
    const journals=company.collection("journal_entries");
    const entry=(await tx.get(journals.doc(entryId))).data();
    check(entry?.status==="POSTED" && !entry.isDeleted && !entry.reversedByEntryId &&
      !["REVERSAL","YEAR_CLOSING"].includes(entry.referenceType),"failed-precondition");
    const invoice=invoiceTypes.includes(entry.referenceType);
    if(invoice) check(valid(entry.referenceId));
    const key=invoice?"inv_"+entry.referenceId:"je_"+entryId;
    check(data.key===key);
    const until=(await tx.get(company.collection("periods").doc("current"))).get("until")||0;
    const editable=e=>Number.isSafeInteger(e.entryDate) && e.entryDate>=until;
    check(editable(entry),"failed-precondition");
    if(invoice){
      const group=await tx.get(journals.where("referenceId","==",entry.referenceId));
      check(group.docs.every(d=>!invoiceTypes.includes(d.get("referenceType")) || editable(d.data())),"failed-precondition");
    }
    const ref=allocations.doc(key);
    const old=(await tx.get(ref)).data();
    check((old?.version||0)===version,"aborted");
    const reason=data.reason??"";
    check(typeof reason==="string" && reason.length<=180);
    const actorName=String(actor.fullName || actor.displayName || actor.name || auth.uid).slice(0,120);
    const next={version:version+1,parts:clean,actor:auth.uid,actorName,reason:reason.trim(),updatedAt:Date.now(),entryId};
    tx.set(company.collection("sync_beacons").doc("master"),{centersRevision:require("node:crypto").randomUUID()},{merge:true});
    tx.set(ref,next);
    tx.create(ref.collection("history").doc(String(next.version)),{...next,before:old?.parts||[]});
    return {key,version:next.version};
  });
});
