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
    check(valid(id) && ["register","post","updateAccounts"].includes(action),"Input");
    const ref=assets.doc(id);
    const old=(await tx.get(ref)).data();
    const now=Date.now();
    const account=async (code,prefix,type,nature)=>{
      check(typeof code==="string" && prefix.test(code),"Account");
      const result=await tx.get(company.collection("accounts").where("code","==",code));
      const docs=result.docs.filter(d=>!d.data().isDeleted);
      const a=docs[0]?.data();
      check(docs.length===1 && a.isActive && a.isLeaf && a.type===type && (!nature || a.nature===nature),"Account");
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
        Number.isSafeInteger(cost) && cost>0 && cost<=1e13 &&
        Number.isSafeInteger(residual) && residual>=0 &&
        Number.isInteger(life) && life>=1 && life<=1200 && cost-residual>=life,"Input");
      const [year,month]=start.split("-").map(Number);
      const acqDate=Date.UTC(year,month,1)-offset-1;
      await checkPeriod(acqDate,year);
      const debit=await account(expense,/^52\d+$/,"EXPENSE","DEBIT");
      const credit=await account(contra,/^12\d+$/,"ASSET","CREDIT");
      check(contra!=="1201","Account");
      const stamp=admin.firestore.FieldValue.serverTimestamp();
      const cumulative=months=>{
        const n=BigInt(life);
        return Number((BigInt(cost-residual)*BigInt(months)+n/2n)/n);
      };
      const postedInit=data.posted===undefined?0:data.posted;
      check(Number.isInteger(postedInit) && postedInit>=0 && postedInit<=life,"Input");
      const accInit=data.accumulated===undefined?cumulative(postedInit):data.accumulated;
      if(postedInit===life)check(accInit===cost-residual,"Input");
      check(Number.isSafeInteger(accInit) && accInit>=0 && accInit<=cost-residual,"Input");
      if(postedInit<life) check(cumulative(postedInit+1)>accInit,"Input");
      const legacy=postedInit>0 || accInit>0;
      const record={id,name:name.trim(),cost,residual,life,start,debit,credit,
        posted:postedInit,accumulated:accInit,legacy,createdBy:auth.uid,createdAt:now};
      let assetAcc=null;
      if(typeof data.assetAccount==="string" && data.assetAccount){
        assetAcc=await account(data.assetAccount,/^12\d+$/,"ASSET","DEBIT");
        check(assetAcc.accountCode!==contra,"Account");
        record.asset=assetAcc;
      }
      const acq=data.acquisition||null;
      if(acq){
        check(!legacy && assetAcc,"Input");
        check(["CASH","BANK","CREDIT"].includes(acq.method),"Input");
        const description="اقتناء أصل "+record.name;
        if(acq.method==="CREDIT"){
          check(valid(acq.partnerId),"Input");
          const partner=(await tx.get(company.collection("contacts").doc(acq.partnerId))).data();
          check(partner && !partner.isDeleted && ["SUPPLIER","BOTH"].includes(partner.type),"Account");
          const supplier=await account(partner.accountCode,/^2101\d+$/,"LIABILITY");
          check(supplier.accountId===partner.accountId,"Account");
          const entry=company.collection("journal_entries").doc("asset_acq_"+id);
          const lines=[assetAcc,supplier].map((a,i)=>({...a,partnerId:i?acq.partnerId:null,id:randomUUID(),lineOrder:i+1,description,
            debit:i?0:cost/100,credit:i?cost/100:0,currencyId:null,foreignAmount:0,exchangeRate:1}));
          tx.create(entry,{id:entry.id,entryNumber:entry.id,entryDate:acqDate,fiscalYear:year,description,
            referenceType:"ASSET_ACQUISITION",referenceId:id,status:"POSTED",totalDebit:cost/100,
            totalCredit:cost/100,userId:auth.uid,lines,isDeleted:false,clientUpdatedAt:now,serverUpdatedAt:stamp});
          record.acquisition={method:"CREDIT",partnerId:acq.partnerId,entryId:entry.id};
        }else{
          check(valid(acq.boxId),"Input");
          const box=(await tx.get(company.collection("boxes").doc(acq.boxId))).data();
          check(box && !box.isDeleted && box.isActive!==false,"Account");
          const currency=(await tx.get(company.collection("currencies").doc(box.currencyId))).data();
          check(currency && currency.isBaseCurrency && !currency.isDeleted,"Base currency only");
          const boxAcc=await account(box.accountCode,acq.method==="BANK"?/^1102\d+$/:/^1101\d+$/,"ASSET","DEBIT");
          check(boxAcc.accountId===box.accountId,"Account");
          const vid="asset_acq_"+id;
          const lines=[assetAcc,boxAcc].map((a,i)=>({...a,id:randomUUID(),lineOrder:i+1,description,
            debit:i?0:cost/100,credit:i?cost/100:0,
            currencyId:i?box.currencyId:null,foreignAmount:i?cost/100:0,exchangeRate:1}));
          tx.create(company.collection("vouchers").doc(vid),{
            id:vid,voucherNumber:vid,type:"PAYMENT",amount:cost/100,boxId:acq.boxId,
            accountId:assetAcc.accountId,userId:auth.uid,description,date:acqDate,
            currencyAmount:cost/100,currencySymbol:currency.symbol||currency.code,exchangeRate:1,
            isDeleted:false,clientUpdatedAt:now,serverUpdatedAt:stamp});
          tx.create(company.collection("journal_entries").doc(vid),{
            id:vid,entryNumber:vid,entryDate:acqDate,fiscalYear:year,description,
            referenceType:"PAYMENT",referenceId:vid,status:"POSTED",totalDebit:cost/100,
            totalCredit:cost/100,userId:auth.uid,lines,isDeleted:false,clientUpdatedAt:now,serverUpdatedAt:stamp});
          record.acquisition={method:acq.method,boxId:acq.boxId,voucherId:vid,entryId:vid};
        }
      }
      if(legacy){
        check(assetAcc,"Input");
        const offsetAcc=await account(data.offsetAccount||"310201",/^31\d+$/,"EQUITY");
        const entry=company.collection("journal_entries").doc("asset_open_"+id);
        const description="رصيد افتتاحي لأصل "+record.name;
        const lines=[
          {...assetAcc,id:randomUUID(),lineOrder:1,description,debit:cost/100,credit:0,
            currencyId:null,foreignAmount:0,exchangeRate:1},
          {...credit,id:randomUUID(),lineOrder:2,description,debit:0,credit:accInit/100,
            currencyId:null,foreignAmount:0,exchangeRate:1},
          {...offsetAcc,id:randomUUID(),lineOrder:3,description,debit:0,credit:(cost-accInit)/100,
            currencyId:null,foreignAmount:0,exchangeRate:1}
        ].filter(l=>l.debit>0||l.credit>0);
        tx.create(entry,{id:entry.id,entryNumber:entry.id,entryDate:acqDate,fiscalYear:year,description,
          referenceType:"ASSET_OPENING",referenceId:id,status:"POSTED",totalDebit:cost/100,
          totalCredit:cost/100,userId:auth.uid,lines,isDeleted:false,clientUpdatedAt:now,serverUpdatedAt:stamp});
        record.openingEntryId=entry.id;
      }
      tx.create(ref,record);
      if(record.acquisition||record.openingEntryId){
        tx.set(company.collection("sync_beacons").doc("master"),{
          journalVer:admin.firestore.FieldValue.increment(1),
          masterVer:admin.firestore.FieldValue.increment(1),
          ["userTxVer."+auth.uid]:admin.firestore.FieldValue.increment(1),
          serverUpdatedAt:stamp
        },{merge:true});
      }
      return {id};
    }
    check(old,"Missing");
    if(action==="updateAccounts"){
      check(old.posted===0 && !old.openingEntryId,"Posted");
      const debit=await account(data.expense,/^52\d+$/,"EXPENSE","DEBIT");
      const credit=await account(data.contra,/^12\d+$/,"ASSET","CREDIT");
      check(data.contra!=="1201" && data.contra!==old.asset?.accountCode,"Account");
      tx.update(ref,{debit,credit,updatedAt:now});
      return {id};
    }
    const {next,date,amount}=preview(old);
    check(next && next===data.month && amount===data.amount,"Refresh","aborted");
    check(date<=now,"Future");
    const fiscalYear=Number(next.slice(0,4));
    await checkPeriod(date,fiscalYear);
    const debit=await account(old.debit.accountCode,/^52\d+$/,"EXPENSE","DEBIT");
    const credit=await account(old.credit.accountCode,/^12\d+$/,"ASSET","CREDIT");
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
