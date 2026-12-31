const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
const check=(ok,code="invalid-argument")=>{
  if(!ok)throw new HttpsError(code,"EXPENSE_SCHEDULE");
};
const uuid=x=>typeof x==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x);
const text=x=>typeof x==="string" && x.trim().length>0 && x.length<=180;
function due({first,interval,index}){
  const [year,month,day]=first.split("-").map(Number);
  if(interval===0)return new Date(Date.UTC(year,month-1,day+7*index)).toISOString().slice(0,10);
  const m=month-1+index*(interval===1?1:12);
  const end=new Date(Date.UTC(year,m+1,0)).getUTCDate();
  return new Date(Date.UTC(year,m,Math.min(day,end))).toISOString().slice(0,10);
}
exports.due=due;
// Materialize one reviewable occurrence per plan. Only the voucher sync advances it.
exports.expenseSchedule=onCall(async ({auth,data})=>{
  const {companyId,action,plan,client}=data||{};
  check(auth && text(companyId) && /^[\w-]+$/.test(companyId) &&
    (!auth.token.companyId || auth.token.companyId===companyId),"permission-denied");
  const db=admin.firestore(),company=db.collection("companies").doc(companyId);
  const member=company.collection("members").doc(auth.uid);
  const plans=company.collection("expense_schedules").doc(auth.uid).collection("plans");
  return db.runTransaction(async tx=>{
    const m=(await tx.get(member)).data();
    check(m?.isActive===true && !m.isDeleted && (["owner","admin"].includes(m.role) ||
      m.permissions?.canAddExpense===true || m.permissions?.canCreatePayment===true),"permission-denied");
    const today=new Date(Date.now()+3*3600000).toISOString().slice(0,10);
    if(action==="list"){
      const docs=await tx.get(plans.where("active","==",true).limit(100));
      const rows=[],updates=[];
      for(const doc of docs.docs){
        const p=doc.data();
        if(p.claim){
          const voucher=await tx.get(company.collection("vouchers").doc(p.occurrenceId));
          if(voucher.exists && voucher.get("type")==="PAYMENT" && voucher.get("boxId")===p.box && voucher.get("currencyAmount")===p.amount){
            p.index++;
            p.claim=null;
            p.occurrenceId=randomUUID();
            updates.push([doc.ref,p]);
          }
        }
        const {claim,...view}=p;
        rows.push({...view,cloud:true,ready:due(p)<=today,waiting:!!claim && claim!==client});
      }
      for(const [ref,p] of updates)tx.set(ref,p);
      return {rows};
    }
    check(uuid(plan?.id));
    const ref=plans.doc(plan.id);
    const old=(await tx.get(ref)).data();
    if(action==="create"){
      check(!old,"already-exists");
      const {id,first,category,account,box,currency,note,interval,amount}=plan;
      check([0,1,2].includes(interval) && [box,currency,category].every(text) &&
        (account==null || text(account)) && typeof note==="string" && note.length<=1000 &&
        Number.isFinite(amount) && amount>0 && amount<=1e12 &&
        /^20\d\d-\d\d-\d\d$/.test(first) && due({first,index:0,interval:0})===first);
      const active=await tx.get(plans.where("active","==",true).limit(100));
      check(active.size<100,"resource-exhausted");
      tx.create(ref,{id,first,category,account:account??null,box,currency,note,interval,amount,
        active:true,index:0,occurrenceId:randomUUID()});
      return {saved:true};
    }
    check(old?.active && plan.occurrenceId===old.occurrenceId,"failed-precondition");
    if(action==="remove"){
      check(!old.claim,"failed-precondition");
      tx.update(ref,{active:false});
      return {removed:true};
    }
    check(action==="claim" && uuid(client) && due(old)<=today,"failed-precondition");
    check(!old.claim || old.claim===client,"already-exists");
    const v=await tx.get(company.collection("vouchers").doc(old.occurrenceId));
    check(!v.exists,"already-exists");
    tx.update(ref,{claim:client});
    return {claimed:true};
  });
});
