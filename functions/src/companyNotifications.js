const admin = require("firebase-admin");
const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {onDocumentCreated, onDocumentWritten} = require("firebase-functions/v2/firestore");
const {createHash} = require("node:crypto");
const {manager, eligible, quota} = require("./notificationPolicy");
const db = admin.firestore();
const now = () => admin.firestore.FieldValue.serverTimestamp();
const key = value => createHash("sha256").update(value).digest("hex");
const company = id => db.collection("companies").doc(id);
function scope(request) {
  const id = request.data?.companyId;
  if (!request.auth || typeof id !== "string" || !id || id.includes("/") ||
      (request.auth.token.companyId && request.auth.token.companyId !== id))
    throw new HttpsError("permission-denied","Invalid company");
  return {ref:company(id), uid:request.auth.uid};
}

exports.registerAnnouncementDevice = onCall(async req => {
  const {ref, uid} = scope(req);
  const {token, session} = req.data;
  if (typeof token !== "string" || token.length < 20 || token.length > 4096 ||
      typeof session !== "string" || !/^[a-f0-9-]{36}$/.test(session))
    throw new HttpsError("invalid-argument","Invalid registration");
  const device = db.collection("announcementDevices").doc(key(token));
  await db.runTransaction(async tx => {
    const member = await tx.get(ref.collection("members").doc(uid));
    if (member.data()?.isActive !== true) throw new HttpsError("permission-denied","Inactive");
    tx.set(device,{companyId:ref.id, uid, token, session, updatedAt:now()});
  });
  return {ok:true};
});

exports.sendCompanyAnnouncement = onCall(async req => {
  const {ref, uid} = scope(req);
  const body = typeof req.data.message === "string" ? req.data.message.trim() : "";
  const requestId = req.data.requestId;
  if (!body || body.length > 600 || typeof requestId !== "string" || !/^[a-f0-9-]{36}$/.test(requestId))
    throw new HttpsError("invalid-argument","Invalid announcement");
  const doc = ref.collection("announcements").doc(key(uid+":"+requestId));
  const result = await db.runTransaction(async tx => {
    const [member, shop, previous] = await tx.getAll(ref.collection("members").doc(uid), ref, doc);
    if (!shop.exists || !manager(member.data())) throw new HttpsError("permission-denied","Management only");
    if (previous.exists) {
      const old = previous.data();
      if (old.message !== body) throw new HttpsError("invalid-argument","Request reused");
      return {remaining:old.remaining, inboxes:old.inboxes ?? null, accepted:old.accepted ?? null};
    }
    const active = await tx.get(ref.collection("members").where("isActive","==",true));
    const recipients = active.docs.filter(m => m.id !== uid && m.data().role !== "owner");
    if (!recipients.length) throw new HttpsError("failed-precondition","No employees");
    const day = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Aden"}).format(new Date());
    const counter = ref.collection("announcementQuota").doc(day);
    const count = quota((await tx.get(counter)).data()?.count ?? 0);
    if (!count) throw new HttpsError("resource-exhausted","Daily limit");
    tx.set(counter,{count});
    const title = "تعميم - "+(shop.data().name || shop.data().companyName || "الإدارة");
    // Commit quota and inboxes together. Device push is a separate best-effort channel.
    for (const m of recipients) {
      tx.create(ref.collection("notifications").doc(m.id).collection("items").doc(doc.id),
        {category:"announcement",title,message:body,createdAt:now(),read:false});
    }
    const ids = recipients.map(m => m.id);
    tx.create(doc,{title,message:body,sender:uid,createdAt:now(),remaining:3-count,
      inboxes:ids.length,recipientIds:ids});
    return {remaining:3-count,inboxes:ids.length,ids};
  });
  if (!result.ids) return result;
  const {ids,...summary} = result;
  try {
    const accepted = await push(ref.id,doc.id,new Set(ids));
    await doc.update({accepted});
    return {...summary,accepted};
  } catch (err) {
    console.error("Announcement push failed",err.code || "unknown");
    await doc.update({pushFailed:true}).catch(()=>{});
    return {...summary,accepted:null};
  }
});

async function deliver(ref, member, id, content) {
  const item = ref.collection("notifications").doc(member.id).collection("items").doc(id);
  try {
    await item.create({...content, createdAt:now(), read:false});
  } catch (err) {
    if (err.code !== 6) throw err;
  }
}
exports.dispatchCompanyAnnouncement = onDocumentCreated({
  document:"companies/{companyId}/announcements/{id}", retry:true
}, async event => {
  const {companyId, id} = event.params;
  const ref = company(companyId);
  const {title,message,sender,recipientIds} = event.data.data();
  if (recipientIds) {
    const latest = (await event.data.ref.get()).data();
    if (!latest || latest.accepted != null) return;
    if (!latest.pushFailed && Date.now()-event.data.createTime.toMillis()<90000)
      throw new Error("Waiting for inline delivery");
    const accepted = await push(companyId,id,new Set(recipientIds));
    await event.data.ref.update({accepted});
    return;
  }
  const members = await ref.collection("members").where("isActive","==",true).get();
  const recipients = new Map(members.docs.filter(m => m.id !== sender && m.data().role !== "owner").map(m => [m.id,m]));
  await Promise.all([...recipients.values()].map(m => deliver(ref,m,id,{category:"announcement",title,message})));
  await push(companyId,id,recipients);
});

async function push(companyId,id,recipients) {
  let accepted = 0;
  const devices = await db.collection("announcementDevices").where("companyId","==",companyId).get();
  const targets = devices.docs.filter(d => recipients.has(d.data().uid));
  for (let i=0;i<targets.length;i+=500) {
    const batch = targets.slice(i,i+500);
    const response = await admin.messaging().sendEach(batch.map(d => {
      const {uid,session,token} = d.data();
      return {token, android:{priority:"high",ttl:86400000},
        data:{kind:"company",companyId,uid,session,id}};
    }));
    for (const [j,result] of response.responses.entries()) {
      if (result.success) { accepted++; continue; }
      if (["messaging/registration-token-not-registered","messaging/invalid-registration-token"].includes(result.error.code)) {
        await batch[j].ref.delete({lastUpdateTime:batch[j].updateTime}).catch(()=>{});
      } else if (!["messaging/invalid-argument","messaging/mismatched-credential"].includes(result.error.code)) {
        throw result.error;
      }
    }
  }
  return accepted;
}

function low(p) {
  if (!(p.minStockAlert > 0)) return false;
  const unit = (p.units || []).find(u=>u.id === p.minStockAlertUnitId);
  const quantities = p.stockByStore && Object.keys(p.stockByStore).length ? Object.values(p.stockByStore) : (p.stockBalances || []).map(b=>b.quantity);
  return quantities.reduce((n,v)=>n+Number(v),0) <= p.minStockAlert * (unit?.conversionFactor || 1);
}
function topic(group, before, after) {
  if (!after || after.isDeleted || after.deleted || after.is_deleted) return;
  switch (group) {
    case "sales": case "purchases": case "returns":
      if (after.status === "POSTED" && before.status !== "POSTED") return group;
      break;
    case "vouchers": if (!before.userId && after.userId) return group;
      break;
    case "shifts": if (after.status && before.status !== after.status) return group;
      break;
    case "products": if (low(after) && !low(before)) return "inventory";
      break;
    case "partners": if (after.creditLimit > 0 && after.balance > after.creditLimit &&
        !(before.creditLimit > 0 && before.balance > before.creditLimit)) return "credit";
      break;
    case "members":
      if (before.role && (before.role !== after.role || JSON.stringify(before.permissions) !== JSON.stringify(after.permissions)
          || before.isActive !== after.isActive)) return "access";
      if (after.lastLoginAt && String(after.lastLoginAt) !== String(before.lastLoginAt)) return "login";
  }
}
for (const group of ["sales","purchases","returns","vouchers","shifts","products","partners","members"]) {
  exports["bell_"+group] = onDocumentWritten({document:"companies/{companyId}/"+group+"/{id}",retry:true}, async event => {
    const after = event.data.after.data();
    const category = topic(group,event.data.before.data() || {},after);
    if (!category) return;
    const ref = company(event.params.companyId);
    const actor = group === "members" ? event.params.id : after.userId;
    const members = await ref.collection("members").where("isActive","==",true).get();
    const id = key(group+":"+event.id);
    const detail = after.invoiceNumber || after.voucherNumber || after.name || "";
    await Promise.all(members.docs.filter(m=>eligible(m.data(),m.id,category,actor,after.type))
      .map(m=>deliver(ref,m,id,{category,message:String(detail).slice(0,100),
        status:group==="shifts" ? after.status : "", sourceId:event.params.id})));
  });
}

exports.releaseAnnouncementDevice = onCall(async req => {
  const {ref,uid} = scope(req);
  const {session,token} = req.data;
  if (typeof token !== "string") throw new HttpsError("invalid-argument","Missing token");
  const device = db.collection("announcementDevices").doc(key(token));
  await db.runTransaction(async tx=>{
    const old = (await tx.get(device)).data();
    if (old && old.uid === uid && old.companyId === ref.id && old.session === session) tx.delete(device);
  });
  return {ok:true};
});

// Server-side inbox for clients whose realtime listener is unavailable.
// The recipient always comes from Firebase Auth, never the client payload.
exports.companyInbox = onCall(async req => {
  const {ref,uid} = scope(req);
  const {id,action} = req.data;
  if (req.auth.token.companyId != null && req.auth.token.companyId !== ref.id)
    throw new HttpsError("permission-denied","Invalid scope");
  const items = ref.collection("notifications").doc(uid).collection("items");
  return db.runTransaction(async tx => {
    const member = await tx.get(ref.collection("members").doc(uid));
    if (member.data()?.isActive !== true) throw new HttpsError("permission-denied","Inactive");
    if (action === "unread") {
      const docs = await tx.get(items.where("read","==",false).limit(100));
      return {count:docs.size};
    }
    if (action === "list") {
      const docs = await tx.get(items.orderBy("createdAt","desc").limit(100));
      return {items:docs.docs.map(d=>{
        const {category,title,message,read,createdAt} = d.data();
        return {id:d.id,category,title:title || "",message:message || "",
          read:read===true,time:createdAt?.toMillis?.() || 0};
      })};
    }
    if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id))
      throw new HttpsError("invalid-argument","Invalid item");
    const doc = await tx.get(items.doc(id));
    if (!doc.exists) throw new HttpsError("not-found","Unknown item");
    if (action === "read") {
      tx.update(doc.ref,{read:true});
      return {ok:true};
    }
    if (action === "announcement" && doc.get("category")==="announcement" && !doc.get("read"))
      return {title:doc.get("title"),message:doc.get("message")};
    throw new HttpsError("failed-precondition","Unavailable");
  });
});
