const {onCall, HttpsError} = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const {randomUUID} = require("node:crypto");

const adenOffset = 3 * 3600000;
const monthAt = ms => new Date(ms + adenOffset).toISOString().slice(0,7);
const managers = ["owner","admin"];

exports.managePeriod = onCall(async ({auth,data}) => {
  if (!auth) throw new HttpsError("unauthenticated","Sign in");
  const {companyId,action,month,reason,id} = data || {};
  if (typeof companyId !== "string" || !companyId || companyId.includes("/") ||
      (auth.token?.companyId && auth.token.companyId !== companyId))
    throw new HttpsError("permission-denied","Invalid company");
  const db = admin.firestore();
  const company = db.collection("companies").doc(companyId);
  const state = company.collection("periods").doc("review");
  const members = company.collection("members");
  return db.runTransaction(async tx => {
    const actor = (await tx.get(members.doc(auth.uid))).data();
    const manager = managers.includes(actor?.role);
    if (actor?.isActive !== true || actor.isDeleted || (!manager && actor.role !== "accountant"))
      throw new HttpsError("permission-denied","Active supervisor required");
    const {until=0,pending=null,first=null} = (await tx.get(state)).data() || {};
    const now = Date.now();
    // Re-read in the approval transaction: assets can be added after the request.
    const requireDepreciation=async through=>{
      const assets=await tx.get(company.collection("fixed_assets").where("start","<=",through)
        .select("start","life","posted","name"));
      for(const asset of assets.docs){
        const {start,life,posted,name}=asset.data();
        const [year,month]=start.split("-").map(Number);
        const due=new Date(Date.UTC(year,month-1+posted,1)).toISOString().slice(0,7);
        if(posted<life && due<=through)
          throw new HttpsError("failed-precondition","Depreciation pending",
            {reason:"DEPRECIATION",asset:asset.id,name,month:due});
      }
    };
    if (action === "close" || action === "reopen") {
      if (pending && pending.expires > now) throw new HttpsError("already-exists","Pending review");
      if (typeof month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month) ||
          typeof reason !== "string" || !reason.trim() || reason.length > 300)
        throw new HttpsError("invalid-argument","Month and reason required");
      const [y,m] = month.split("-").map(Number);
      const end = Date.UTC(y,m,1) - adenOffset;
      const start = Date.UTC(y,m-1,1) - adenOffset;
      if (end > now || (action === "close" ? until && start !== until : end !== until))
        throw new HttpsError("failed-precondition","Choose the next completed or last locked month");
      if(action==="close") await requireDepreciation(month);
      const proposal = {id:randomUUID(),action,month,requester:auth.uid,reason:reason.trim(),
        at:now,expires:now+86400000,until:action === "close" ? end : first === month ? 0 : start};
      if (pending) tx.update(state.collection("history").doc(pending.id),{status:"expired"});
      tx.create(state.collection("history").doc(proposal.id),{...proposal,status:"pending"});
      tx.set(state,{pending:proposal,until,first});
      return {id:proposal.id,until};
    }
    if (!manager) throw new HttpsError("permission-denied","Manager required");
    if (!pending || pending.id !== id || pending.expires <= now || !["approve","reject"].includes(action))
      throw new HttpsError("failed-precondition","Refresh pending request");
    if (action === "approve") {
      const requester = (await tx.get(members.doc(pending.requester))).data();
      if (requester?.isActive !== true || requester.isDeleted || ![...managers,"accountant"].includes(requester.role) ||
          (auth.uid === pending.requester && actor.role !== "owner"))
        throw new HttpsError("permission-denied","Independent manager required");
      if(pending.action==="reopen" && actor.role!=="owner")
        throw new HttpsError("permission-denied","Owner must approve reopening");
      if(pending.action==="close") await requireDepreciation(pending.month);
    }
    const next = action === "approve" ? pending.until : until;
    tx.update(state.collection("history").doc(id),{status:action,by:auth.uid,decidedAt:now});
    tx.set(company.collection("periods").doc("current"),{until:next});
    tx.set(state,{until:next,first:next ? first || pending.month : null,
      closedThrough:next ? monthAt(next-1) : null,pending:null});
    return {until:next};
  });
});
