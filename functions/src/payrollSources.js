const {HttpsError}=require("firebase-functions/v2/https");

const kinds=new Set(["SHIFT_SHORTAGE","SHIFT_HANDOVER_SHORTAGE",
  "SHIFT_REALLOC_SHIFT_SHORTAGE","SHIFT_REALLOC_SHIFT_HANDOVER_SHORTAGE"]);
const requireSource=ok=>{
  if(!ok) throw new HttpsError("failed-precondition","PAYROLL_SOURCE");
};

exports.allocate=async (tx,company,record,selected,date)=>{
  const picks=selected??[];
  requireSource(Array.isArray(picks) && picks.length<=100);
  const ids=new Set();
  const totals={advance:0,shortage:0};
  const allocations=[];
  const claims=[];
  const locks=new Map();
  const journals=company.collection("journal_entries");
  const legacy={advance:0,shortage:0};
  if(picks.length){
    const history=await tx.get(company.collection("payroll").where("employeeId","==",record.employeeId));
    for(const doc of history.docs){
      const prior=doc.data();
      if(Array.isArray(prior.allocations)) continue;
      for(const key of Object.keys(legacy))
        if(prior[key]>0) legacy[key]=Math.max(legacy[key],prior.accruedAt||Number.MAX_SAFE_INTEGER);
    }
  }
  for(const pick of picks){
    const {id,amount}=pick||{};
    requireSource(typeof id==="string" && /^[\w-]{1,128}$/.test(id) && !ids.has(id) &&
      Number.isSafeInteger(amount) && amount>0);
    ids.add(id);
    const source=(await tx.get(journals.doc(id))).data();
    requireSource(source?.status==="POSTED" && !source.isDeleted && !source.reversedByEntryId &&
      Number.isSafeInteger(source.entryDate) && source.entryDate<=date &&
      Array.isArray(source.lines) && source.lines.length===2);
    const kind=source.referenceType==="PAYMENT"?"advance":"shortage";
    requireSource((kind==="advance" || kinds.has(source.referenceType)) &&
      source.entryDate>legacy[kind] && !!source.referenceId);
    const debit=source.lines.find(l=>l.accountId===record.accountId && l.debit>0 && !l.credit);
    const credit=source.lines.find(l=>l.accountId!==record.accountId && l.credit>0 && !l.debit);
    requireSource(debit && credit && debit.debit===credit.credit &&
      source.totalDebit===debit.debit && source.totalCredit===credit.credit);
    const reversals=await tx.get(journals.where("referenceId","==",id));
    requireSource(!reversals.docs.some(d=>d.get("referenceType")==="REVERSAL" && !d.get("isDeleted")));
    if(!source.referenceType.startsWith("SHIFT_REALLOC_") && kind==="shortage"){
      const key=shortageKey(source);
      const lock=company.collection("payroll_shift_locks").doc(key);
      const previous=(await tx.get(lock)).get("sourceId");
      requireSource((!previous || previous===id) && !locks.has(key));
      locks.set(key,id);
      const related=await tx.get(journals.where("referenceId","==",source.referenceId));
      requireSource(!related.docs.some(d=>d.get("referenceType")==="SHIFT_REALLOC_"+source.referenceType &&
        d.get("status")==="POSTED" && !d.get("isDeleted")));
    }
    const ref=company.collection("payroll_sources").doc(id);
    const used=(await tx.get(ref)).data()?.used??0;
    const limit=Math.round(debit.debit*100);
    requireSource(Number.isSafeInteger(limit) && Number.isSafeInteger(used) && used>=0 && used+amount<=limit);
    claims.push({ref,used:used+amount});
    totals[kind]+=amount;
    allocations.push({id,amount,kind,number:source.entryNumber||id});
  }
  requireSource(totals.advance===record.advance && totals.shortage===record.shortage);
  for(const [key,sourceId] of locks)
    tx.set(company.collection("payroll_shift_locks").doc(key),{sourceId});
  for(const claim of claims) tx.set(claim.ref,{employeeId:record.employeeId,used:claim.used});
  return allocations;
};

function shortageKey(source){
  requireSource(["SHIFT_SHORTAGE","SHIFT_HANDOVER_SHORTAGE"].includes(source.referenceType) &&
    typeof source.referenceId==="string" && /^[\w-]{1,128}$/.test(source.referenceId));
  return "SHIFT_REALLOC_"+source.referenceType+"_"+source.referenceId;
}
exports.shortageKey=shortageKey;
