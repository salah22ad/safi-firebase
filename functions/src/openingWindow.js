const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");

const start=Date.parse("2027-01-01T00:00:00+03:00");
const end=Date.parse("2027-02-01T00:00:00+03:00");

function eligible(created,now){
  return Number.isFinite(created) && created>0 && created<start && now>=created && now<end;
}

const partnerOpeningWindow=onCall(async ({auth,data})=>{
  const id=data?.companyId;
  if(!auth || typeof id!=="string" || !id || id.includes("/") ||
     (auth.token?.companyId && auth.token.companyId!==id))
    throw new HttpsError("permission-denied","Company required");
  const company=admin.firestore().collection("companies").doc(id);
  const [doc,member]=await admin.firestore().getAll(company,company.collection("members").doc(auth.uid));
  const actor=member.data();
  if(!doc.exists || doc.get("isDeleted") || !actor?.isActive || actor.isDeleted ||
      !(actor.role==="owner" || actor.role==="admin" || actor.permissions?.canManageAccounts===true ||
        actor.permissions?.canManageJournals===true))
    throw new HttpsError("permission-denied","Financial access required");
  const now=Date.now();
  return {allowed:eligible(doc.createTime.toMillis(),now),now,end};
});
module.exports={eligible,partnerOpeningWindow};
