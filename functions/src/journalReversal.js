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

  if (!companyId || !entryId || !reversalEntry || !reversalEntry.id ||
      [companyId,entryId,reversalEntry.id].some(x => typeof x !== "string" || x.includes("/"))) {
    throw new HttpsError("invalid-argument", "companyId, entryId and reversalEntry.id are required");
  }

  const compRef = db.collection("companies").doc(companyId);
  const callerSnap = await compRef.collection("members").doc(request.auth.uid).get();
  if (!callerSnap.exists || callerSnap.data()?.isActive !== true) {
    throw new HttpsError("permission-denied", "Active company member required");
  }

  const origRef = compRef.collection("journal_entries").doc(entryId);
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
    if (origSnap.data()?.status === "REVERSED") {
      throw new HttpsError("failed-precondition", "Journal entry already reversed");
    }

    const until = (await tx.get(compRef.collection("periods").doc("current"))).data()?.until || 0;
    if (until && [origSnap.data().entryDate,reversalEntry.entryDate].some(t => !Number.isSafeInteger(t) || t < until))
      throw new HttpsError("failed-precondition","Closed month");
    if ((await tx.get(revRef)).exists) throw new HttpsError("already-exists","Reversal exists");
    const now = admin.firestore.FieldValue.serverTimestamp();
    tx.update(origRef, {
      status: "REVERSED",
      reversedByEntryId: String(reversalEntry.id),
      reversalReason: reason,
      serverUpdatedAt: now
    });

    tx.set(revRef, {
      ...reversalEntry,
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
