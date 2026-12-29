const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {randomUUID}=require("node:crypto");
const check=(ok,message,code="failed-precondition")=>{
  if(!ok) throw new HttpsError(code,message);
};
const valid=id=>typeof id==="string" && /^[\w-]{1,128}$/.test(id);
const offset=3*3600000;
const fields=["salary","allowance","bonus","commission","deduction","advance","shortage"];

exports.postPayroll=onCall(async ({auth,data})=>{
  const {companyId,employeeId,month,action,boxId}=data||{};
  check(auth && valid(companyId) && (!auth.token?.companyId || auth.token.companyId===companyId),
    "Company","permission-denied");
  check(valid(employeeId) && typeof month==="string" && /^20\d\d-(0[1-9]|1[012])$/.test(month)
    && ["accrue","pay"].includes(action),"Input","invalid-argument");
  const pay=action==="pay";
  const db=admin.firestore();
  const company=db.collection("companies").doc(companyId);
  const ref=company.collection("payroll").doc(month+"_"+employeeId);
  const entry=company.collection("journal_entries").doc("payroll_"+action+"_"+ref.id);
  return db.runTransaction(async tx=>{
    const read=async (collection,id)=>{
      check(valid(id),"Missing link");
      return (await tx.get(company.collection(collection).doc(id))).data();
    };
    const actor=await read("members",auth.uid);
    check(actor?.isActive===true && !actor.isDeleted && ["owner","admin"].includes(actor.role),
      "Manager","permission-denied");
    const old=(await tx.get(ref)).data();
    check(pay ? old?.state==="ACCRUED" : !old,"Refresh payroll","already-exists");
    const now=Date.now();
    const [year,m]=month.split("-").map(Number);
    const end=Date.UTC(year,m,1)-offset;
    check(Date.UTC(year,m-1,1)-offset<=now,"Future month");
    const date=pay?now:Math.min(end-1,now);
    const fiscalYear=new Date(date+offset).getUTCFullYear();
    const lock=await read("periods","current");
    const fiscal=await read("fiscal_years",String(fiscalYear));
    check(date>=(lock?.until||0) && fiscal?.status!=="CLOSED","Closed period");
    const employee=await read("employees",employeeId);
    check(employee && !employee.isDeleted && (pay || (employee.isActive && (!employee.hireDate || employee.hireDate<end))),"Employee");
    const account=async (id,prefix)=>{
      const a=await read("accounts",id);
      check(a?.isLeaf && a.isActive && !a.isDeleted && prefix.test(a.code),"Account");
      return {accountId:id,accountCode:a.code};
    };
    const staff=await account(employee.accountId,/^2103\d+$/);
    let record,other,currencyId=null;
    if(pay){
      check(old.accountId===employee.accountId && data.net===old.net && old.net>0,"Changed payroll");
      const box=await read("boxes",boxId);
      check(box && !box.isDeleted && box.isActive!==false,"Box");
      currencyId=box.currencyId;
      const currency=await read("currencies",currencyId);
      check(currency?.isBaseCurrency && !currency.isDeleted,"Base currency only");
      other=await account(box.accountId,/^110[12]\d+$/);
      record={...old,state:"PAID",boxId,paidBy:auth.uid,paidAt:now,paymentId:entry.id};
    }else{
      const amounts={};
      for(const key of fields){
        const n=data[key];
        check(Number.isSafeInteger(n) && n>=0 && n<=1e13,"Amounts","invalid-argument");
        amounts[key]=n;
      }
      const {salary,allowance,bonus,commission,deduction,advance,shortage}=amounts;
      check(salary===Math.round(employee.baseSalary*100),"Salary changed");
      const expense=salary+allowance+bonus+commission-deduction;
      // Advances and accepted shortages are prior debits to the same employee account.
      const net=expense-advance-shortage;
      check(expense>0 && net>=0 && net===data.net,"Net pay");
      const accounts=(await tx.get(company.collection("accounts").where("code","==","5201")))
        .docs.filter(d=>!d.data().isDeleted && d.data().isActive && d.data().isLeaf);
      check(accounts.length===1,"Salary expense");
      other={accountId:accounts[0].id,accountCode:"5201"};
      record={...amounts,month,employeeId,accountId:employee.accountId,name:employee.fullName||employeeId,
        expense,net,state:net?"ACCRUED":"SETTLED",accruedBy:auth.uid,accruedAt:now,accrualId:entry.id};
      record.allocations=await require("./payrollSources").allocate(tx,company,record,data.allocations,date);
    }
    const amount=(pay?record.net:record.expense)/100;
    const description=(pay?"صرف راتب ":"استحقاق راتب ")+month;
    const lines=(pay?[staff,other]:[other,staff]).map((a,i)=>({
      ...a,id:randomUUID(),lineOrder:i+1,description,debit:i?0:amount,credit:i?amount:0,
      currencyId:i?currencyId:null,foreignAmount:i && pay?amount:0,exchangeRate:1
    }));
    const stamp=admin.firestore.FieldValue.serverTimestamp();
    tx.set(ref,record);
    tx.create(entry,{id:entry.id,entryNumber:entry.id,entryDate:date,fiscalYear,description,
      referenceType:pay?"PAYROLL_PAYMENT":"PAYROLL_ACCRUAL",referenceId:ref.id,status:"POSTED",
      totalDebit:amount,totalCredit:amount,userId:auth.uid,lines,isDeleted:false,clientUpdatedAt:now,serverUpdatedAt:stamp});
    tx.set(company.collection("sync_beacons").doc("master"),{
      journalVer:admin.firestore.FieldValue.increment(1),serverUpdatedAt:stamp
    },{merge:true});
    return {state:record.state};
  });
});
