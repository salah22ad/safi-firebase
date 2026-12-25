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

  const compRef = db.collection("companies").doc(companyId);
  const callerSnap = await compRef.collection("members").doc(request.auth.uid).get();
  const caller = callerSnap.data() || {};
  const isAllowed = callerSnap.exists && caller.isActive === true &&
    (caller.role === "owner" || caller.role === "admin");
  if (!isAllowed) {
    throw new HttpsError("permission-denied", "Only owner/admin can close fiscal year");
  }

  const yearRef = compRef.collection("fiscal_years").doc(String(year));
  const beaconRef = compRef.collection("sync_beacons").doc("master");

  await db.runTransaction(async (tx) => {
    const yearSnap = await tx.get(yearRef);
    if (yearSnap.exists && yearSnap.data()?.status === "CLOSED") {
      throw new HttpsError("failed-precondition", `Fiscal year ${year} is already closed`);
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    tx.set(yearRef, {
      id: String(year),
      year,
      status: "CLOSED",
      closingEntryId,
      closedAt: Date.now(),
      closedBy: request.auth.uid,
      serverUpdatedAt: now
    }, { merge: true });

    for (const s of snapshots) {
      if (!s || !s.accountId) continue;
      const snapId = s.id || `${year}_${s.accountId}`;
      tx.set(compRef.collection("balance_snapshots").doc(String(snapId)), {
        id: String(snapId),
        fiscalYear: year,
        accountId: String(s.accountId),
        accountCode: String(s.accountCode || ""),
        closingBalance: Number(s.closingBalance || 0),
        snapshotType: String(s.snapshotType || "YEAR_CLOSE"),
        createdAt: Date.now(),
        serverUpdatedAt: now
      }, { merge: true });
    }

    tx.set(beaconRef, {
      journalVer: admin.firestore.FieldValue.increment(1),
      masterVer: admin.firestore.FieldValue.increment(1),
      serverUpdatedAt: now
    }, { merge: true });
  });

  return { ok: true, companyId, year, snapshotsCount: snapshots.length };
});
