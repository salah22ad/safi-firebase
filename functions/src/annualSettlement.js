const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {calendar}=require("./businessZone");
const hash=x=>require("node:crypto").createHash("sha256").update(JSON.stringify(x)).digest("hex");
function check(ok,msg="ledger"){
  if(!ok)throw new HttpsError("failed-precondition",msg);
}
function cents(n){
  check(Number.isSafeInteger(n));
  return n;
}
// Assign residual cents to the largest remainders, preserving input order on ties.
function split(total,weights){
  const products=weights.map(w=>BigInt(total)*BigInt(w));
  const parts=products.map(n=>Number(n/10000n));
  const rest=total-parts.reduce((a,b)=>a+b,0);
  products.map((n,i)=>({i,r:Number(n%10000n)})).sort((a,b)=>b.r-a.r)
    .slice(0,rest).forEach(({i})=>parts[i]++);
  return parts;
}
function allocate(available,reserve,pay,partners){
  const valid=n=>Number.isInteger(n)&&n>=0&&n<=10000;
  check(valid(reserve)&&valid(pay)&&reserve+pay<=10000&&
    (available>0||reserve+pay===0)&&Array.isArray(partners)&&partners.length<=99,"shares");
  const [saved,due,kept]=split(available,[reserve,pay,10000-reserve-pay]);
  check((!pay||due>0)&&(!reserve||saved>0)&&Boolean(due)===Boolean(partners.length),"shares");
  const names=new Set();
  const rows=partners.map(p=>{
    const name=typeof p?.name==="string"?p.name.normalize("NFKC").trim().replace(/\s+/g," "):"";
    const key=name.toLowerCase();
    check(name&&name.length<=70&&!names.has(key)&&valid(p.weight)&&p.weight>0,"shares");
    names.add(key);
    return {name,weight:p.weight};
  });
  check(rows.reduce((a,p)=>a+p.weight,0)===(due?10000:0),"shares");
  const shares=split(due,rows.map(p=>p.weight));
  rows.forEach((p,i)=>{check(shares[i]>0,"shares");p.amount=shares[i];});
  return {saved,due,kept,rows};
}
exports.allocate=allocate;
exports.settleFiscalYear=onCall(async ({auth,data})=>{
  const {companyId,year,action}=data||{};
  if(!auth||typeof companyId!=="string"||!companyId||companyId.includes("/")||
      (auth.token.companyId&&auth.token.companyId!==companyId))throw new HttpsError("permission-denied","owner");
  check(Number.isInteger(year)&&year>=2000&&year<=2100&&["preview","post","read"].includes(action));
  const db=admin.firestore(),company=db.collection("companies").doc(companyId);
  const ref=company.collection("fiscal_years").doc(String(year));
  const uid=auth.uid;
  return db.runTransaction(async tx=>{
    const [org,user,fy,lock,review]=await tx.getAll(company,company.collection("members").doc(uid),ref,
      company.collection("periods").doc("current"),company.collection("periods").doc("review"));
    if(org.get("ownerUid")!==uid||org.get("isDeleted")||user.get("role")!=="owner"||
        user.get("isActive")!==true||user.get("isDeleted"))throw new HttpsError("permission-denied","owner");
    const prior=fy.get("settlement");
    if(prior){
      check(action!=="post"||data.token===prior.token,"changed");
      return prior;
    }
    check(action!=="read"&&fy.get("status")==="CLOSED"&&fy.get("digest")&&!fy.get("closingEntryId")&&
      fy.get("timeZone")&&review.get("timeZone")===fy.get("timeZone"),"freeze");
    const zone=calendar(fy.get("timeZone")),start=zone.start(year,1),end=zone.start(year+1,1);
    check(end<=Date.now()&&fy.get("endExclusive")===end&&lock.get("until")===end&&
      !(review.get("pending.expires")>Date.now()),"lock");
    const accounts=company.collection("accounts"),journal=company.collection("journal_entries");
    const byId=new Map(),codes=new Map(),created=[];
    for(const d of (await tx.get(accounts)).docs){
      const a={...d.data(),id:d.id,net:0};
      byId.set(d.id,a);
      if(!a.isDeleted){
        check(!codes.has(a.code),"accounts");
        codes.set(a.code,a);
      }
    }
    const temp=a=>["REVENUE","EXPENSE"].includes(a.type);
    let period=0;
    const entries=await tx.get(journal.where("entryDate","<",end).select("status","isDeleted","entryDate","lines","referenceType"));
    for(const d of entries.docs){
      if(d.get("isDeleted")||!["POSTED","REVERSED"].includes(d.get("status")))continue;
      const current=d.get("entryDate")>=start;
      check(!current||d.get("referenceType")!=="YEAR_CLOSING");
      let net=0;
      for(const l of d.get("lines")||[]){
        if(l.isDeleted)continue;
        const a=byId.get(l.accountId);
        check(a?.isLeaf&&!a.isDeleted&&Number.isFinite(l.credit)&&Number.isFinite(l.debit));
        const delta=l.credit-l.debit;
        a.net+=delta;
        net+=delta;
        if(current&&temp(a))period+=delta;
      }
      check(Math.abs(net)<0.005);
    }
    const snapshots=await tx.get(company.collection("balance_snapshots").where("fiscalYear","==",year));
    const frozen=new Set();
    for(const d of snapshots.docs){
      const a=byId.get(d.get("accountId"));
      check(a?.isLeaf&&!a.isDeleted&&["CREDIT","DEBIT"].includes(a.nature)&&
        Math.abs(a.net-(a.nature==="CREDIT"?1:-1)*d.get("closingBalance"))<0.005);
      frozen.add(a.id);
    }
    check(frozen.size>0);
    const stamp=admin.firestore.FieldValue.serverTimestamp(),now=Date.now();
    function account(code,name,parent,type,leaf){
      const root=codes.get(parent),id="annual_"+code;
      check(root&&root.isLeaf===false&&root.type===type&&root.isActive!==false,"accounts");
      let a=codes.get(code);
      if(a){
        check(a.id===id&&a.parentId===root.id&&a.type===type&&a.nature==="CREDIT"&&
          a.isLeaf===leaf&&a.isActive===true&&a.name===name,"accounts");
      }else{
        check(!byId.has(id),"accounts");
        a={id,code,name,parentId:root.id,parentCode:parent,type,nature:"CREDIT",level:(root.level||1)+1,
          isLeaf:leaf,isActive:true,isSystem:true,isDeleted:false,codeStatus:"CONFIRMED",
          createdAt:now,clientUpdatedAt:now,serverUpdatedAt:stamp};
        created.push(a);
        codes.set(code,a);
      }
      return a;
    }
    const closing=[],allocation=[];
    function line(lines,a,value){
      if(value)lines.push({accountId:a.id,accountCode:a.code,debit:Math.max(0,-value)/100,
        credit:Math.max(0,value)/100,lineOrder:lines.length});
    }
    let cumulative=0;
    for(const a of byId.values()){
      if(!a.net)continue;
      check(frozen.has(a.id));
      if(!temp(a))continue;
      const amount=cents(Math.round(a.net*100));
      check(Math.abs(a.net*100-amount)<0.00001);
      cumulative=cents(cumulative+amount);
      line(closing,a,-amount);
    }
    const profit=cents(Math.round(period*100));
    account("3103","نتائج السنوات","3","EQUITY",false);
    const earnings=account("310301","أرباح وخسائر مرحلة","3103","EQUITY",true);
    line(closing,earnings,cumulative);
    const balance=cents(cumulative+Math.round((earnings.net||0)*100));
    const available=Math.max(0,Math.min(profit,balance));
    const plan=allocate(available,data.reserve,data.pay,data.partners);
    line(allocation,earnings,-plan.saved-plan.due);
    if(plan.saved)line(allocation,account("310302","احتياطي الأرباح","3103","EQUITY",true),plan.saved);
    if(plan.due)account("2198","أرباح مستحقة للشركاء","21","LIABILITY",false);
    for(const p of plan.rows){
      const existing=[...codes.values()].find(a=>a.parentId==="annual_2198"&&a.name.toLowerCase()===p.name.toLowerCase());
      let n=1;
      while(n<=99&&codes.has("2198"+String(n).padStart(2,"0")))n++;
      check(existing||n<=99,"accounts");
      p.code=existing?.code||"2198"+String(n).padStart(2,"0");
      p.name=existing?.name||p.name;
      line(allocation,account(p.code,p.name,"2198","LIABILITY",true),p.amount);
    }
    const report={year,profit,cumulative,available,balance,remaining:balance-plan.saved-plan.due,...plan};
    const token=hash([companyId,uid,fy.get("digest"),report,closing,allocation]);
    if(action==="preview")return {...report,token,posted:false};
    check(data.token===token,"changed");
    for(const a of created)tx.create(accounts.doc(a.id),a);
    function post(lines,prefix,description){
      if(!lines.length)return null;
      const id=prefix+"-"+year;
      const total=key=>lines.reduce((sum,l)=>cents(sum+Math.round(l[key]*100)),0);
      check(total("debit")===total("credit"));
      tx.create(journal.doc(id),{id,entryNumber:id,entryDate:end-1,fiscalYear:year,referenceType:"YEAR_CLOSING",
        referenceId:String(year),description,userId:uid,status:"POSTED",isDeleted:false,
        totalDebit:total("debit")/100,totalCredit:total("credit")/100,
        lines:lines.map((l,i)=>({...l,id:id+"-"+i,description})),
        createdAt:now,clientUpdatedAt:now,serverUpdatedAt:stamp});
      return id;
    }
    const closingEntryId=post(closing,"YC","إقفال نتيجة السنة "+year);
    const allocationId=post(allocation,"YA","توزيع الأرباح "+year);
    const settlement={...report,token,posted:true,postedBy:uid,postedAt:now,closingEntryId,allocationId};
    tx.update(ref,{settlement,closingEntryId,serverUpdatedAt:stamp});
    const inc=admin.firestore.FieldValue.increment(1);
    tx.set(company.collection("sync_beacons").doc("master"),{masterVer:inc,journalVer:inc,serverUpdatedAt:stamp},{merge:true});
    return settlement;
  });
});
