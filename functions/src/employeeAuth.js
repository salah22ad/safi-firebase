const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");

const db = admin.firestore();

function normalizeCode(raw) {
  return String(raw || "").trim().toUpperCase();
}

/**
 * التحقق من رمز الموظف أو مفتاح الدخول بدون فتح employee_login_index للعامة.
 * يُرجع customToken لتسجيل الدخول المباشر أو بيانات العضوية المحدودة بعد التحقق.
 */
exports.resolveEmployeeLogin = onCall(async (request) => {
  const companyId = String(request.data?.companyId || "").trim();
  const employeeCode = normalizeCode(request.data?.employeeCode);
  const verificationCode = String(request.data?.verificationCode || "").trim();

  if (!employeeCode) {
    throw new HttpsError("invalid-argument", "employeeCode is required");
  }

  let resolvedCompanyId = companyId;
  let memberUid = null;

  if (!resolvedCompanyId) {
    const idxSnap = await db.collection("employee_login_index").doc(employeeCode).get();
    if (!idxSnap.exists) {
      throw new HttpsError("not-found", "Invalid employee code");
    }
    const idxData = idxSnap.data() || {};
    resolvedCompanyId = String(idxData.companyId || "").trim();
    memberUid = String(idxData.uid || "").trim();
  } else {
    const codeSnap = await db.collection("companies").doc(resolvedCompanyId)
      .collection("employee_codes").doc(employeeCode).get();
    if (!codeSnap.exists) {
      throw new HttpsError("not-found", "Invalid employee code for company");
    }
    memberUid = String((codeSnap.data() || {}).uid || "").trim();
  }

  if (!resolvedCompanyId || !memberUid) {
    throw new HttpsError("not-found", "Employee mapping incomplete");
  }

  const memberSnap = await db.collection("companies").doc(resolvedCompanyId)
    .collection("members").doc(memberUid).get();
  if (!memberSnap.exists || memberSnap.data()?.isActive !== true) {
    throw new HttpsError("permission-denied", "Employee account is inactive");
  }

  const member = memberSnap.data() || {};
  if (member.verificationCode && String(member.verificationCode).trim() !== verificationCode) {
    throw new HttpsError("permission-denied", "Invalid verification code");
  }

  const customToken = await admin.auth().createCustomToken(memberUid, {
    companyId: resolvedCompanyId,
    role: member.role || "employee",
    employeeCode
  });

  return {
    ok: true,
    companyId: resolvedCompanyId,
    memberId: memberUid,
    employeeCode,
    role: member.role || "employee",
    customToken
  };
});

/**
 * إسناد أو تحديث رمز الموظف وربطه ذرّياً في employee_codes و employee_login_index.
 * مخصص للمالك أو المدير فقط.
 */
exports.assignEmployeeCode = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required");
  }
  const companyId = String(request.data?.companyId || "").trim();
  const memberUid = String(request.data?.memberUid || "").trim();
  const newCode = normalizeCode(request.data?.employeeCode);
  const verificationCode = String(request.data?.verificationCode || "").trim();

  if (!companyId || !memberUid || !newCode) {
    throw new HttpsError("invalid-argument", "companyId, memberUid and employeeCode are required");
  }

  const compRef = db.collection("companies").doc(companyId);
  const callerSnap = await compRef.collection("members").doc(request.auth.uid).get();
  const caller = callerSnap.data() || {};
  const isAllowed = callerSnap.exists && caller.isActive === true &&
    (caller.role === "owner" || caller.role === "admin" || caller.permissions?.canManageUsers === true);
  if (!isAllowed) {
    throw new HttpsError("permission-denied", "Only owner/admin can assign employee codes");
  }

  await db.runTransaction(async (tx) => {
    const codeRef = compRef.collection("employee_codes").doc(newCode);
    const codeSnap = await tx.get(codeRef);
    if (codeSnap.exists && codeSnap.data()?.uid !== memberUid) {
      throw new HttpsError("already-exists", "Employee code already in use");
    }

    const memberRef = compRef.collection("members").doc(memberUid);
    const idxRef = db.collection("employee_login_index").doc(newCode);
    const now = admin.firestore.FieldValue.serverTimestamp();

    tx.set(codeRef, { uid: memberUid, updatedAt: now }, { merge: true });
    tx.set(idxRef, { companyId, uid: memberUid, employeeCode: newCode, updatedAt: now }, { merge: true });
    const memberPatch = { employeeCode: newCode, serverUpdatedAt: now };
    if (verificationCode) memberPatch.verificationCode = verificationCode;
    tx.set(memberRef, memberPatch, { merge: true });
  });

  return { ok: true, companyId, memberUid, employeeCode: newCode };
});
