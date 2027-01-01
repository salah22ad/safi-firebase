const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {randomUUID} = require("node:crypto");

function owns(uid, company, member) {
  return company?.ownerUid === uid && !company.isDeleted &&
    member?.role === "owner" && member.isActive === true && !member.isDeleted;
}

exports.requestCompanyDeletion = onCall(async ({auth, data}) => {
  if (!auth) throw new HttpsError("unauthenticated", "Sign in");
  const {uid, token} = auth;
  const age = Date.now()/1000 - token.auth_time;
  if (!(age >= -60 && age < 600) ||
      !["google.com","password"].includes(token.firebase?.sign_in_provider)) {
    throw new HttpsError("permission-denied", "Fresh owner sign-in required");
  }
  const db = getFirestore();
  const companies = db.collection("companies");
  const queue = db.collection("company_deletion_requests");
  const {action, companyId, requestId, confirmation} = data || {};
  if (action === "list") {
    const result = await companies.where("ownerUid","==",uid).get();
    const rows = await Promise.all(result.docs.map(async doc => {
      const [member, req] = await db.getAll(doc.ref.collection("members").doc(uid),queue.doc(doc.id));
      if (!owns(uid,doc.data(),member.data())) return null;
      const row = {id:doc.id,name:doc.get("name") || doc.id};
      if (req.exists && req.get("ownerUid") === uid) {
        row.requestId = req.get("requestId");
        row.due = req.get("dueAt").toMillis();
        row.canCancel = req.get("status") === "pending" && Date.now() < row.due;
      }
      return row;
    }));
    return rows.filter(Boolean);
  }
  if (!["request","cancel"].includes(action) || typeof companyId !== "string" ||
      !companyId || companyId.includes("/") || [".",".."].includes(companyId)) {
    throw new HttpsError("invalid-argument","Invalid request");
  }
  const company = companies.doc(companyId);
  const ref = queue.doc(companyId);
  return db.runTransaction(async tx => {
    const [doc, member, req] = await tx.getAll(company,company.collection("members").doc(uid),ref);
    if (!owns(uid,doc.data(),member.data()) || (req.exists && req.get("ownerUid") !== uid)) {
      throw new HttpsError("permission-denied","Owner required");
    }
    const now = Date.now();
    if (action === "cancel") {
      if (!req.exists || req.get("requestId") !== requestId ||
          req.get("status") !== "pending" || now >= req.get("dueAt").toMillis()) {
        throw new HttpsError("failed-precondition","Cannot cancel");
      }
      tx.delete(ref);
      return {cancelled:true};
    }
    if (confirmation !== (doc.get("name") || companyId) || data.confirm !== true) {
      throw new HttpsError("invalid-argument","Name mismatch");
    }
    if (!req.exists) tx.create(ref,{ownerUid:uid,requestId:randomUUID(),status:"pending",
      createdAt:Timestamp.fromMillis(now),dueAt:Timestamp.fromMillis(now+30*86400000)});
    return {requested:true};
  });
});
