const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");

const db = admin.firestore();

/**
 * عكس قيد يومي ذرّياً (بما أن firestore.rules تمنع update/delete على journal_entries من العميل).
 */
exports.reverseJournalEntry = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required");
  }
  const companyId = String(request.data?.companyId || "").trim();
  const entryId = String(request.data?.entryId || "").trim();
  const reversalEntry = request.data?.reversalEntry || null;
  const reason = String(request.data?.reason || "").trim();

  const checkOnly=request.data?.checkOnly===true;
  if (!companyId || !entryId || companyId.includes("/") || entryId.includes("/") ||
      (!checkOnly && (!reversalEntry || !reversalEntry.id ||
      [companyId,entryId,reversalEntry.id].some(x => typeof x !== "string" || x.includes("/"))))) {
    throw new HttpsError("invalid-argument", "companyId, entryId and reversalEntry.id are required");
  }

  const compRef = db.collection("companies").doc(companyId);
  const callerSnap = await compRef.collection("members").doc(request.auth.uid).get();
  if (!callerSnap.exists || callerSnap.data()?.isActive !== true || callerSnap.get("isDeleted")===true ||
      (request.auth.token?.companyId && request.auth.token.companyId!==companyId)) {
    throw new HttpsError("permission-denied", "Active company member required");
  }

  const origRef = compRef.collection("journal_entries").doc(entryId);
  const related=compRef.collection("journal_entries").where("referenceId","==",entryId);
  const hasReversal=snapshot=>snapshot.docs.some(d=>d.get("referenceType")==="REVERSAL" && !d.get("isDeleted"));
  if (entryId.startsWith("asset_") || reversalEntry?.id?.startsWith("asset_")) throw new HttpsError("failed-precondition","Asset entry");
  if (checkOnly) {
    const [source,claim]=await db.getAll(origRef,compRef.collection("payroll_sources").doc(entryId));
    if (hasReversal(await related.get()) || !source.exists || source.get("status")!=="POSTED" || source.get("isDeleted") || source.get("reversedByEntryId"))
      throw new HttpsError("failed-precondition","Unavailable entry");
    return {available:!claim.exists};
  }
  const revRef = compRef.collection("journal_entries").doc(String(reversalEntry.id));
  const beaconRef = compRef.collection("sync_beacons").doc("master");

  await db.runTransaction(async (tx) => {
    const origSnap = await tx.get(origRef);
    if (!origSnap.exists) {
      throw new HttpsError("not-found", "Original journal entry not found");
    }
    if ((await tx.get(compRef.collection("payroll_sources").doc(entryId))).exists)
      throw new HttpsError("failed-precondition","Payroll settlement");
    if (entryId.startsWith("payroll_") || reversalEntry.id.startsWith("payroll_"))
      throw new HttpsError("failed-precondition","Payroll entry");
    if (origSnap.data()?.status === "REVERSED" || hasReversal(await tx.get(related))) {
      throw new HttpsError("failed-precondition", "Journal entry already reversed");
    }

    const until = (await tx.get(compRef.collection("periods").doc("current"))).data()?.until || 0;
    if (until && [origSnap.data().entryDate,reversalEntry.entryDate].some(t => !Number.isSafeInteger(t) || t < until))
      throw new HttpsError("failed-precondition","Closed month");
    if ((await tx.get(revRef)).exists) throw new HttpsError("already-exists","Reversal exists");
    // Derive the inverse from the immutable original, including currency and account metadata.
    const original=origSnap.data();
    if (original.status!=="POSTED" || original.isDeleted || original.reversedByEntryId ||
        !Array.isArray(original.lines) || original.lines.length<2 ||
        !Number.isSafeInteger(reversalEntry.entryDate) || reversalEntry.entryDate<=0)
      throw new HttpsError("failed-precondition","Invalid original or date");
    let debit=0,credit=0;
    const lines=original.lines.map((line,i)=>{
      const dr=line.debit??0, cr=line.credit??0;
      if (!line.accountId || !Number.isFinite(dr) || !Number.isFinite(cr) || dr<0 || cr<0 || (dr && cr))
        throw new HttpsError("failed-precondition","Invalid journal line");
      debit+=dr;
      credit+=cr;
      return {...line,id:revRef.id+"_"+i,journalEntryId:revRef.id,debit:cr,credit:dr};
    });
    if (!(debit>0 && Math.abs(debit-credit)<0.005 && Math.abs(original.totalDebit-debit)<0.005 &&
        Math.abs(original.totalCredit-credit)<0.005))
      throw new HttpsError("failed-precondition","Unbalanced original");
    const now = admin.firestore.FieldValue.serverTimestamp();
    tx.update(origRef, {
      status: "REVERSED",
      reversedByEntryId: String(reversalEntry.id),
      reversalReason: reason,
      serverUpdatedAt: now
    });

    tx.set(revRef, {
      id:revRef.id,entryDate:reversalEntry.entryDate,entryNumber:String(reversalEntry.entryNumber||revRef.id),
      fiscalYear:reversalEntry.fiscalYear??original.fiscalYear??new Date(reversalEntry.entryDate).getUTCFullYear(),
      userId:String(reversalEntry.userId||request.auth.uid),description:String(reversalEntry.description||reason),
      referenceType:"REVERSAL",referenceId:entryId,totalDebit:credit,totalCredit:debit,lines,isDeleted:false,
      status: "POSTED",
      reversedEntryId: entryId,
      createdBy: request.auth.uid,
      serverUpdatedAt: now
    });

    tx.set(beaconRef, {
      journalVer: admin.firestore.FieldValue.increment(1),
      masterVer: admin.firestore.FieldValue.increment(1),
      serverUpdatedAt: now
    }, { merge: true });
  });

  return { ok: true, companyId, entryId, reversedByEntryId: String(reversalEntry.id) };
});
