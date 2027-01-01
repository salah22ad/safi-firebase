const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {randomUUID} = require("node:crypto");

function owns(uid, company, member) {
  return company?.ownerUid === uid && !company.isDeleted &&
    member?.role === "owner" && member.isActive === true && !member.isDeleted;
}

exports.requestCompanyDeletion = onCall({timeoutSeconds:540},async ({auth, data}) => {
  if (!auth) throw new HttpsError("unauthenticated", "Sign in");
  const {uid, token} = auth;
  const age = Date.now()/1000 - token.auth_time;
  if ((!["cancel","status"].includes(data?.action) && !(age >= -60 && age < 600)) ||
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
  if (!["request","cancel","now","status"].includes(action) || typeof companyId !== "string" ||
      !companyId || companyId.includes("/") || [".",".."].includes(companyId)) {
    throw new HttpsError("invalid-argument","Invalid request");
  }
  const company = companies.doc(companyId);
  const ref = queue.doc(companyId);
  const result = await db.runTransaction(async tx => {
    const [doc, member, req] = await tx.getAll(company,company.collection("members").doc(uid),ref);
    if (!owns(uid,doc.data(),member.data()) || (req.exists && req.get("ownerUid") !== uid)) {
      throw new HttpsError("permission-denied","Owner required");
    }
    const now = Date.now();
    if (action === "status") {
      if (!req.exists || req.get("status") !== "pending") return {canCancel:false};
      const due=req.get("dueAt").toMillis();
      return {canCancel:now<due,days:Math.ceil((due-now)/86400000),due,requestId:req.get("requestId")};
    }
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
    if (action === "now") {
      if (!req.exists || req.get("status") !== "pending" || !requestId ||
          req.get("requestId") !== requestId || data.permanent !== true) {
        throw new HttpsError("failed-precondition","Confirm current request");
      }
      tx.update(ref,{dueAt:Timestamp.now(),automatic:true});
      return {immediate:true};
    }
    if (data.automatic !== true) throw new HttpsError("failed-precondition","Reload deletion page");
    if (!req.exists) tx.create(ref,{automatic:true,ownerUid:uid,requestId:randomUUID(),status:"pending",
      createdAt:Timestamp.fromMillis(now),dueAt:Timestamp.fromMillis(now+30*86400000)});
    return {requested:true};
  });
  if (result.immediate) return executeDeletion(ref,requestId);
  return result;
});

// The private request is the durable lock. An expired lease allows retries
// after a timeout, without re-authorizing against already removed members.
async function executeDeletion(ref, id, removeAuth=uid=>require("firebase-admin/auth").getAuth().deleteUser(uid)) {
  const db=ref.firestore;
  const company=db.collection("companies").doc(ref.id);
  const owner=await db.runTransaction(async tx=>{
    const request=(await tx.get(ref)).data();
    if (!request?.automatic || request.requestId!==id || request.dueAt.toMillis()>Date.now() ||
        request.leaseUntil?.toMillis()>Date.now()) return null;
    const uid=request.ownerUid;
    const doc=await tx.get(company);
    if (request.status==="pending") {
      const member=await tx.get(company.collection("members").doc(uid));
      if (!owns(uid,doc.data(),member.data())) {
        tx.update(ref,{status:"blocked"});
        return null;
      }
    } else if (request.status!=="deleting" || (doc.exists && doc.get("ownerUid")!==uid)) return null;
    tx.update(ref,{status:"deleting",leaseUntil:Timestamp.fromMillis(Date.now()+600000)});
    return uid;
  });
  if (!owner) return {deleted:false};
  // Remove access first. Keep the root until nested collections are gone.
  await db.recursiveDelete(company.collection("members"));
  for (const group of ["announcementDevices","employee_login_index"]) {
    const docs=await db.collection(group).where("companyId","==",company.id).get();
    for (const doc of docs.docs) await doc.ref.delete({lastUpdateTime:doc.updateTime});
  }
  for (const child of await company.listCollections()) await db.recursiveDelete(child);
  const profile=db.collection("users").doc(owner);
  // Membership IDs may not have a uid field on older installations.
  let shared=false;
  for await (const other of db.collection("companies").select("ownerUid").stream()) {
    if (other.id!==company.id && (other.get("ownerUid")===owner ||
        (await other.ref.collection("members").doc(owner).get()).exists)) {
      shared=true;
      break;
    }
  }
  const user=await profile.get();
  if (shared) {
    if (user.exists) {
      const patch={companyIds:require("firebase-admin/firestore").FieldValue.arrayRemove(company.id)};
      if (user.get("activeCompanyId")===company.id) patch.activeCompanyId="";
      await profile.update(patch,{lastUpdateTime:user.updateTime});
    }
  } else {
    try { await removeAuth(owner); }
    catch(err) { if(err.code!=="auth/user-not-found") throw err; }
    await db.recursiveDelete(profile);
  }
  await db.runTransaction(async tx=>{
    const [current,job]=await tx.getAll(company,ref);
    if ((current.exists && current.get("ownerUid")!==owner) || job.get("requestId")!==id)
      throw Error("Deletion target changed");
    tx.delete(company);
    tx.delete(ref);
  });
  return {deleted:true};
}
exports.executeDeletion=executeDeletion;

exports.processCompanyDeletions=require("firebase-functions/v2/scheduler").onSchedule(
  {schedule:"every 5 minutes",timeoutSeconds:540,maxInstances:1}, async()=>{
    const due=await getFirestore().collection("company_deletion_requests")
      .where("dueAt","<=",Timestamp.now()).get();
    let failed=0;
    for (const job of due.docs) {
      if (!job.get("automatic") || job.get("status")==="blocked") continue;
      try { await executeDeletion(job.ref,job.get("requestId")); }
      catch(e) { failed++; console.error("Deletion retry required",job.get("requestId"),e.code); }
    }
    if (failed) throw Error("Unfinished deletions: "+failed);
  });
