const {onCall, HttpsError} = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const {randomUUID} = require("node:crypto");

const {calendar}=require("./businessZone");
const managers = ["owner","admin"];

exports.managePeriod = onCall(async ({auth,data}) => {
  if (!auth) throw new HttpsError("unauthenticated","Sign in");
  const {companyId,action,month:period,reason,id} = data || {};
  // Old servers reject a full date instead of treating a daily request as a month.
  const day=typeof period==="string" && period.length===10 ? period : null;
  const month=day?day.slice(0,7):period;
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
    const {until=0,pending=null,first=null,top=null,timeZone} = (await tx.get(state)).data() || {};
    if(action==="zone"){
      if(actor.role!=="owner" || (await tx.get(company)).get("ownerUid")!==auth.uid)
        throw new HttpsError("permission-denied","Owner required");
      if(timeZone)return {timeZone};
      try{calendar(data.timeZone);}catch(e){throw new HttpsError("invalid-argument","Invalid time zone");}
      const current=company.collection("periods").doc("current");
      const existing=(await tx.get(current)).get("until")||0;
      const preserved=Math.max(until,existing);
      tx.set(state,{timeZone:data.timeZone,until:preserved},{merge:true});
      tx.set(current,{timeZone:data.timeZone,until:preserved},{merge:true});
      return {timeZone:data.timeZone};
    }
    // Preserve legacy monthly clients until the registered owner initializes the zone.
    const zone=calendar(timeZone||"Etc/GMT-3");
    const monthAt=ms=>zone.dateAt(ms).slice(0,7);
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
      const daily=day!==null;
      if (typeof month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month) ||
          typeof reason !== "string" || !reason.trim() || reason.length > 300 ||
          (daily && (data.version!==2 || typeof day!=="string" || !/^20\d\d-\d\d-\d\d$/.test(day)
                    || !day.startsWith(month+"-"))))
        throw new HttpsError("invalid-argument","Period and reason required");
      const [y,m] = month.split("-").map(Number);
      const start = zone.start(y,m);
      const monthEnd = zone.start(y,m+1);
      const dayStart=daily?zone.start(y,m,Number(day.slice(-2))):start;
      if(daily && (zone.dateAt(dayStart)!==day || dayStart<start || dayStart>=monthEnd))
        throw new HttpsError("invalid-argument","Invalid calendar date");
      const end=daily?zone.start(y,m,Number(day.slice(-2))+1):monthEnd;
      if(end>now || (action==="close" ?
          (until && (until<dayStart || until>=end)) :
          (end!==until || (top ? (top.day||null)!==(day||null) : daily))))
        throw new HttpsError("failed-precondition","Choose the next completed or last locked period");
      const through=end===monthEnd?month:monthAt(start-1);
      if(action==="close") await requireDepreciation(through);
      const proposal = {id:randomUUID(),timeZone:timeZone||"Etc/GMT-3",action,month,requester:auth.uid,reason:reason.trim(),
        day:day||null,through,previous:until,previousId:top?.id||null,
        at:now,expires:now+86400000,until:action === "close" ? end : top ? top.previous : first === month ? 0 : start};
      if (pending) tx.update(state.collection("history").doc(pending.id),{status:"expired"});
      tx.create(state.collection("history").doc(proposal.id),{...proposal,status:"pending"});
      tx.set(state,{pending:proposal},{merge:true});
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
      if(pending.day && data.version!==2)throw new HttpsError("failed-precondition","Update app to review daily close");
      if(pending.action==="close") await requireDepreciation(pending.through||pending.month);
    }
    const next = action === "approve" ? pending.until : until;
    if(action==="approve" && next<until){
      const closed=await tx.get(company.collection("fiscal_years").where("status","==","CLOSED"));
      if(closed.docs.some(doc=>(doc.get("endExclusive")||zone.start(doc.get("year")+1,1))>next))
        throw new HttpsError("failed-precondition","Final year-end snapshot is locked");
    }
    let newTop=top;
    if(action==="approve"){
      if(pending.action==="close"){
        newTop={id,day:pending.day||null,previous:until,previousId:top?.id||null};
      }else{
        newTop=null;
        if(top?.previousId){
          const prior=(await tx.get(state.collection("history").doc(top.previousId))).data();
          if(prior?.status!=="approve" || prior.action!=="close" || prior.until!==next)
            throw new HttpsError("failed-precondition","Invalid closure history");
          newTop={id:prior.id,day:prior.day||null,previous:prior.previous,previousId:prior.previousId||null};
        }
      }
    }
    tx.update(state.collection("history").doc(id),{status:action,by:auth.uid,decidedAt:now,previous:until});
    tx.set(company.collection("periods").doc("current"),{until:next},{merge:true});
    tx.set(state,{...(timeZone?{timeZone}:{}),until:next,top:newTop,first:next ? first || pending.month : null,
      closedThrough:next ? newTop?.day || monthAt(next-1) : null,pending:null});
    return {until:next};
  });
});
