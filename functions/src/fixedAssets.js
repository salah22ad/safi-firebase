const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
function check(ok,message,code="failed-precondition"){
  if(!ok) throw new HttpsError(code,message);
}
const offset=10800000; // Same fiscal clock as payroll
const valid=id=>typeof id==="string" && /^[\w-]{1,100}$/.test(id);
function preview(a){
  if(a.posted===a.life) return {...a,next:null,amount:0};
  const [y,m]=a.start.split("-").map(Number);
  const end=Date.UTC(y,m+a.posted,1);
  // Round the cumulative target once, so the last month lands exactly on residual.
  const n=BigInt(a.life);
  const target=Number((BigInt(a.cost-a.residual)*BigInt(a.posted+1)+n/2n)/n);
  return {...a,next:new Date(end-1).toISOString().slice(0,7),date:end-offset-1,
    amount:target-a.accumulated};
}
exports.manageAssets=onCall(async ({auth,data})=>{
  const {companyId,action,id}=data||{};
  check(auth && valid(companyId) && (!auth.token?.companyId || auth.token.companyId===companyId),"Company","permission-denied");
  const db=admin.firestore(),company=db.collection("companies").doc(companyId);
  const assets=company.collection("fixed_assets");
  return db.runTransaction(async tx=>{
    const actor=(await tx.get(company.collection("members").doc(auth.uid))).data();
    const manager=["owner","admin"].includes(actor?.role);
    check(actor?.isActive===true && !actor.isDeleted && (manager ||
      (actor.role==="accountant" && actor.permissions?.canViewReports===true &&
      actor.permissions?.canViewCostPrice===true)),"Member","permission-denied");
    if(action==="list"){
      let q=assets.orderBy("id");
      if(id){check(valid(id),"Cursor");q=q.startAfter(id);}
      const page=await tx.get(q.limit(51));
      return {more:page.size>50,rows:page.docs.slice(0,50).map(d=>preview(d.data()))};
    }
    check(manager || actor.permissions?.canManageJournals===true,"Manager","permission-denied");
    check(valid(id) && ["register","post"].includes(action),"Input");
    const ref=assets.doc(id);
    const old=(await tx.get(ref)).data();
    const now=Date.now();
    const account=async (code,prefix,type)=>{
      check(typeof code==="string" && prefix.test(code),"Account");
      const result=await tx.get(company.collection("accounts").where("code","==",code));
      const docs=result.docs.filter(d=>!d.data().isDeleted);
      const a=docs[0]?.data();
      check(docs.length===1 && a.isActive && a.isLeaf && a.type===type,"Account");
      return {accountId:docs[0].id,accountCode:code};
    };
    const checkPeriod=async(date,fiscalYear)=>{
      const lock=await tx.get(company.collection("periods").doc("current"));
      const fiscal=await tx.get(company.collection("fiscal_years").doc(String(fiscalYear)));
      check(date>=(lock.data()?.until||0) && fiscal.data()?.status!=="CLOSED","Closed period");
    };
    if(action==="register"){
      check(!old,"Duplicate","already-exists");
      const {name,start,cost,residual,life,expense,contra}=data;
      check(typeof name==="string" && name.trim() && name.length<=100 &&
        typeof start==="string" && /^20\d\d-(0[1-9]|1[012])$/.test(start) &&
        Number.isSafeInteger(cost) && cost<=1e13 && Number.isSafeInteger(residual) && residual>=0 &&
        Number.isInteger(life) && life>=1 && life<=1200 && cost-residual>=life,"Input");
      const [year,month]=start.split("-").map(Number);
      await checkPeriod(Date.UTC(year,month,1)-offset-1,year);
      const debit=await account(expense,/^52\d+$/,"EXPENSE");
      const credit=await account(contra,/^12\d+$/,"ASSET");
      check(contra!=="1201","Account");
      tx.create(ref,{id,name:name.trim(),cost,residual,life,start,debit,credit,posted:0,
        accumulated:0,createdBy:auth.uid,createdAt:now});
      return {id};
    }
    check(old,"Missing");
    const {next,date,amount}=preview(old);
    check(next && next===data.month && amount===data.amount,"Refresh","aborted");
    check(date<=now,"Future");
    const fiscalYear=Number(next.slice(0,4));
    await checkPeriod(date,fiscalYear);
    const debit=await account(old.debit.accountCode,/^52\d+$/,"EXPENSE");
    const credit=await account(old.credit.accountCode,/^12\d+$/,"ASSET");
    check(debit.accountId===old.debit.accountId && credit.accountId===old.credit.accountId,"Account");
    const entry=company.collection("journal_entries").doc("asset_"+id+"_"+next);
    const description="إهلاك "+old.name+" "+next;
    const lines=[debit,credit].map((a,i)=>({...a,id:randomUUID(),lineOrder:i+1,description,
      debit:i?0:amount/100,credit:i?amount/100:0,currencyId:null,foreignAmount:0,exchangeRate:1}));
    const stamp=admin.firestore.FieldValue.serverTimestamp();
    tx.update(ref,{posted:old.posted+1,accumulated:old.accumulated+amount});
    tx.create(entry,{id:entry.id,entryNumber:entry.id,entryDate:date,fiscalYear,description,
      referenceType:"ASSET_DEPRECIATION",referenceId:id,status:"POSTED",totalDebit:amount/100,
      totalCredit:amount/100,userId:auth.uid,lines,isDeleted:false,clientUpdatedAt:now,serverUpdatedAt:stamp});
    tx.set(company.collection("sync_beacons").doc("master"),{
      journalVer:admin.firestore.FieldValue.increment(1),serverUpdatedAt:stamp
    },{merge:true});
    return {entryId:entry.id};
  });
});
