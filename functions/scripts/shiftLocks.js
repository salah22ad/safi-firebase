// Run once per company with Admin credentials. Read-only unless --apply is explicit.
const {shortageKey}=require("../src/payrollSources");

async function backfill(company,apply=false){
  const counts={existing:0,needed:0,created:0,conflicts:[]};
  const journals=company.collection("journal_entries");
  for await(const claim of company.collection("payroll_sources").stream()){
    const result=await company.firestore.runTransaction(async tx=>{
      const source=(await tx.get(journals.doc(claim.id))).data();
      if(!source) return "conflict";
      if(source.referenceType==="PAYMENT" || source.referenceType?.startsWith("SHIFT_REALLOC_")) return "skip";
      if(source.status!=="POSTED" || source.isDeleted || source.reversedByEntryId) return "conflict";
      let key;
      try { key=shortageKey(source); } catch { return "conflict"; }
      const ref=company.collection("payroll_shift_locks").doc(key);
      const existing=await tx.get(ref);
      const related=await tx.get(journals.where("referenceId","==",source.referenceId));
      if(related.docs.some(d=>d.get("referenceType")==="SHIFT_REALLOC_"+source.referenceType &&
        d.get("status")==="POSTED" && !d.get("isDeleted"))) return "conflict";
      if(existing.exists) return existing.get("sourceId")===claim.id?"existing":"conflict";
      if(!apply) return "needed";
      tx.create(ref,{sourceId:claim.id});
      return "created";
    });
    if(result==="conflict") counts.conflicts.push(claim.id);
    else if(result!=="skip") counts[result]++;
  }
  return counts;
}

module.exports={backfill};
if(require.main===module){
  const [projectId,companyId,mode,...extra]=process.argv.slice(2);
  if(!projectId || !companyId || !/^[\w-]{1,128}$/.test(companyId) ||
      !["--check","--apply"].includes(mode) || extra.length)
    throw new Error("Usage: node functions/scripts/shiftLocks.js PROJECT COMPANY_ID --check|--apply");
  const admin=require("firebase-admin");
  const app=admin.initializeApp({projectId});
  backfill(app.firestore().collection("companies").doc(companyId),mode==="--apply")
    .then(result=>{console.log(result); if(result.conflicts.length) process.exitCode=2;})
    .catch(error=>{console.error(error);process.exitCode=1;})
    .finally(()=>app.delete());
}
