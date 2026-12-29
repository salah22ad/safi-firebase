const {onCall,HttpsError}=require("firebase-functions/v2/https");
const {randomUUID}=require("node:crypto");
const admin=require("firebase-admin");
const stamp=()=>admin.firestore.FieldValue.serverTimestamp();
const authorized=m=>m?.isActive===true && !m.isDeleted &&
  (["owner","admin"].includes(m.role) || m.permissions?.canManageUsers===true);
const inbox=(company,uid,id)=>company.collection("notifications").doc(uid).collection("items").doc(id);

// Called only after the password, login index and member have been verified.
exports.request=async (tx,ref,member,previousDevice)=>{
  const company=ref.parent.parent;
  const pending=company.collection("device_requests").doc(ref.id);
  const old=(await tx.get(pending)).data();
  if(old) return {status:"REQUESTED"};
  const members=await tx.get(company.collection("members").where("isActive","==",true));
  const recipients=members.docs.filter(m=>m.id!==ref.id && authorized(m.data())).map(m=>m.id);
  if(!recipients.length || recipients.length>490) throw new HttpsError("failed-precondition","Reviewer count");
  const id="device_"+randomUUID();
  const device=member.devices[previousDevice];
  const message=[member.name||member.employeeCode||ref.id,device.deviceName||"Android",previousDevice].join(" • ");
  tx.create(pending,{id,previousDevice,recipients,createdAt:stamp(),binding:device.binding||null});
  for(const uid of recipients) tx.create(inbox(company,uid,id),{category:"device",title:"طلب إزالة جهاز",
    message,createdAt:stamp(),read:false});
  return {status:"REQUESTED"};
};

exports.decide=onCall(async ({auth,data})=>{
  const {companyId,id,approve}=data||{};
  if(!auth || typeof companyId!=="string" || !/^[\w-]+$/.test(companyId) ||
    (auth.token?.companyId && auth.token.companyId!==companyId) || typeof id!=="string" ||
    !/^device_[a-f0-9-]{36}$/.test(id) || typeof approve!=="boolean")
    throw new HttpsError("permission-denied","Invalid request");
  const db=admin.firestore();
  const company=db.collection("companies").doc(companyId);
  return db.runTransaction(async tx=>{
    const members=company.collection("members");
    if(!authorized((await tx.get(members.doc(auth.uid))).data()))
      throw new HttpsError("permission-denied","Reviewer");
    const result=await tx.get(company.collection("device_requests").where("id","==",id).limit(1));
    if(result.empty) return {status:"CLOSED"};
    const doc=result.docs[0],request=doc.data();
    if(auth.uid===doc.id || !request.recipients.includes(auth.uid))
      throw new HttpsError("permission-denied","Reviewer");
    const ref=members.doc(doc.id);
    const member=(await tx.get(ref)).data();
    const key=request.previousDevice;
    const device=member?.devices?.[key];
    const remove=approve && device && (device.binding||null)===request.binding;
    if(remove) tx.update(ref,new admin.firestore.FieldPath("devices",key),admin.firestore.FieldValue.delete());
    tx.create(company.collection("staff_history").doc(),{actor:auth.uid,memberId:doc.id,name:member?.name||"",
      action:remove?"DEVICE_REMOVED":approve?"DEVICE_STALE":"DEVICE_DENIED",previousDevice:key,createdAt:stamp()});
    for(const uid of request.recipients) tx.delete(inbox(company,uid,id));
    tx.delete(doc.ref);
    return {status:remove?"REMOVED":approve?"CLOSED":"DENIED"};
  });
});
