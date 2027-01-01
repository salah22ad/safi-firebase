const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");

const db = admin.firestore();

/**
 * إقفال السنة المالية ذرّياً:
 * - يتحقق من صلاحية المالك/المدير
 * - يحفظ لقطات الأرصدة balance_snapshots
 * - يسجل حالة CLOSED في fiscal_years/{year}
 * - يرفع إصدار منارة المزامنة sync_beacons/master
 */
exports.closeFiscalYear = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required");
  }
  const companyId = String(request.data?.companyId || "").trim();
  const year = Number(request.data?.year);
  const closingEntryId = String(request.data?.closingEntryId || "").trim() || null;
  const snapshots = Array.isArray(request.data?.snapshots) ? request.data.snapshots : [];

  if (!companyId || !Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new HttpsError("invalid-argument", "Valid companyId and year are required");
  }


  if (companyId.includes("/") || (request.auth.token?.companyId && request.auth.token.companyId!==companyId))
    throw new HttpsError("permission-denied","Company mismatch");
  if (!snapshots.length)
    throw new HttpsError("failed-precondition","Completed year and balances required");
  const seen=new Set();
  const rows=snapshots.map(s=>{
    if (!s || typeof s.accountId!=="string" || !s.accountId.trim() || s.accountId.includes("/") ||
        seen.has(s.accountId) || !Number.isFinite(s.closingBalance) ||
        (s.id && s.id!==year+"_"+s.accountId))
      throw new HttpsError("invalid-argument","Invalid or duplicate account");
    seen.add(s.accountId);
    return [s.accountId,String(s.accountCode||""),s.closingBalance];
  }).sort((a,b)=>a[0]<b[0]?-1:1);
  const digest=require("node:crypto").createHash("sha256")
    .update(JSON.stringify([companyId,year,closingEntryId,rows])).digest("hex");
  const compRef=db.collection("companies").doc(companyId);
  const yearRef=compRef.collection("fiscal_years").doc(String(year));
  const beaconRef=compRef.collection("sync_beacons").doc("master");
  const closedBy=request.auth.uid;
  const confirmation={ok:true,companyId,year,snapshotsCount:rows.length,closedBy};
  return db.runTransaction(async tx=>{
    const [member,period,existing]=await tx.getAll(compRef.collection("members").doc(closedBy),
      compRef.collection("periods").doc("current"),yearRef);
    if(member.get("isActive")!==true || member.get("isDeleted") ||
        !["owner","admin"].includes(member.get("role")))
      throw new HttpsError("permission-denied","Active owner or admin required");
    if(existing.get("status")==="CLOSED"){
      if(existing.get("digest")===digest && existing.get("closedBy")===closedBy)
        return {...confirmation,closedAt:existing.get("closedAt")};
      throw new HttpsError("failed-precondition","Different or legacy closure already exists");
    }
    const review=await tx.get(compRef.collection("periods").doc("review"));
    const timeZone=review.get("timeZone");
    if(!timeZone || request.data.timeZone!==timeZone)
      throw new HttpsError("failed-precondition","Reload the owner time zone");
    const end=require("./businessZone").calendar(timeZone).start(year+1,1);
    if(end>Date.now())throw new HttpsError("failed-precondition","Year is not finished");
    if(review.get("pending.expires")>Date.now())
      throw new HttpsError("failed-precondition","Resolve pending period request");
    if(!Number.isSafeInteger(period.get("until")) || period.get("until")<end)
      throw new HttpsError("failed-precondition","Lock the period through year end first");
    // Verify the local cutoff against posted cloud lines, never current balances.
    const ledger=await tx.get(compRef.collection("journal_entries").where("entryDate","<",end)
      .select("status","isDeleted","lines"));
    const accounts=await tx.get(compRef.collection("accounts").select("code","nature","isLeaf","isDeleted"));
    const balances=new Map();
    const fail=()=>{throw new HttpsError("failed-precondition","Synchronize and review the trial balance");};
    for(const account of accounts.docs){
      if(account.get("isDeleted") || account.get("isLeaf")!==true)continue;
      if(!["CREDIT","DEBIT"].includes(account.get("nature")))fail();
      balances.set(account.id,{code:account.get("code")||"",credit:account.get("nature")==="CREDIT",net:0});
    }
    if(balances.size!==rows.length)fail();
    for(const doc of ledger.docs){
      if(doc.get("isDeleted") || !["POSTED","REVERSED"].includes(doc.get("status")))continue;
      const lines=doc.get("lines");
      if(!Array.isArray(lines))fail();
      let count=0,net=0;
      for(const line of lines){
        if(line?.isDeleted)continue;
        const account=balances.get(line?.accountId);
        if(!account || !Number.isFinite(line.debit) || !Number.isFinite(line.credit))fail();
        const delta=line.debit-line.credit;
        account.net+=delta;
        net+=delta;
        count++;
      }
      if(count<2 || Math.abs(net)>=0.005)fail();
    }
    let netCents=0;
    for(const [id,code,amount] of rows){
      const a=balances.get(id);
      if(!a || a.code!==code || Math.abs((a.credit?-a.net:a.net)-amount)>=0.005 ||
         Math.abs(amount*100-Math.round(amount*100))>0.00001)fail();
      const cents=Math.round(amount*100);
      if(!Number.isSafeInteger(cents))fail();
      netCents+=a.credit?-cents:cents;
      if(!Number.isSafeInteger(netCents))fail();
    }
    if(netCents!==0)fail();
    const now=admin.firestore.FieldValue.serverTimestamp();
    const closedAt=Date.now();
    tx.set(yearRef,{id:String(year),year,status:"CLOSED",closingEntryId,closedAt,closedBy,digest,timeZone,endExclusive:end,
      serverUpdatedAt:now},{merge:true});
    for(const [accountId,accountCode,closingBalance] of rows){
      const id=year+"_"+accountId;
      tx.create(compRef.collection("balance_snapshots").doc(id),{
        id,fiscalYear:year,accountId,accountCode,closingBalance,snapshotType:"YEAR_CLOSE",
        createdAt:closedAt,serverUpdatedAt:now
      });
    }
    tx.set(beaconRef,{
      journalVer:admin.firestore.FieldValue.increment(1),
      masterVer:admin.firestore.FieldValue.increment(1),
      serverUpdatedAt:now
    },{merge:true});
    return {...confirmation,closedAt};
  });
});
