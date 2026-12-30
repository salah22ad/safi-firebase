const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const deny=()=>{throw new HttpsError("permission-denied","Owner access required");};
const day=86400000,offset=10800000;
const fresh=()=>({sales:0,profit:0,expenses:0,cost:0,inventory:0});
const money=n=>Math.round(n*100)/100;
const totals=x=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,money(v)]));

exports.ownerOverview=onCall(async({auth,data})=>{
  if(!auth)throw new HttpsError("unauthenticated","Sign in");
  const days=data?.days;
  if(![1,7,30].includes(days))throw new HttpsError("invalid-argument","Period");
  const db=admin.firestore(),now=Date.now();
  const start=Math.floor((now+offset)/day)*day-offset-(days-1)*day;
  return db.runTransaction(async tx=>{
    const id=(await tx.get(db.collection("users").doc(auth.uid))).get("activeCompanyId");
    if(typeof id!=="string" || !id || id.includes("/") || (data.companyId && data.companyId!==id) ||
       (auth.token.companyId && auth.token.companyId!==id))deny();
    const shop=db.collection("companies").doc(id),members=shop.collection("members");
    const company=(await tx.get(shop)).data(),actor=(await tx.get(members.doc(auth.uid))).data();
    if(company?.ownerUid!==auth.uid || company.isDeleted || company.isActive===false ||
       actor?.role!=="owner" || actor.isActive!==true || actor.isDeleted)deny();
    const col=name=>shop.collection(name);
    const read=async query=>{
      const snap=await tx.get(query.limit(5001));
      if(snap.size>5000)throw new HttpsError("resource-exhausted","Narrow the period");
      return snap.docs;
    };
    const [entries,staff,branches,shifts,requests,devices,period,sync]=await Promise.all([
      read(col("journal_entries").where("entryDate",">=",start).where("entryDate","<=",now)
        .select("status","isDeleted","lines","userId","branchId","entryDate")),
      read(members.select("name","isActive","isDeleted")),read(col("branches").select("name","isDeleted")),
      read(col("shifts").where("status","in",["OPEN","PENDING_HANDOVER"]).select("status","isDeleted","userName","shiftNumber")),
      read(col("ledger_reviews").where("expires",">",now).select("number")),
      read(col("device_requests").select("createdAt")),
      tx.get(col("periods").doc("review")),tx.get(col("sync_beacons").doc("master"))
    ]);
    const people=new Map(staff.map(d=>[d.id,d.get("name")||"—"]));
    const units=new Map(branches.map(d=>[d.id,d.get("name")||"—"]));
    const perBranch=new Map(),perUser=new Map(),all=fresh();
    const daily=Array.from({length:days},()=>fresh());
    const group=(map,key)=>{
      if(!map.has(key))map.set(key,fresh());
      return map.get(key);
    };
    for(const doc of entries){
      const e=doc.data();
      if(e.isDeleted || !["POSTED","REVERSED"].includes(e.status))continue;
      const targets=[all,daily[Math.floor((e.entryDate-start)/day)],group(perBranch,e.branchId),group(perUser,e.userId)];
      const invalid=()=>{throw new HttpsError("failed-precondition","Incomplete journal");};
      if(!Array.isArray(e.lines)||!e.lines.length)invalid();
      let balance=0;
      for(const line of e.lines){
        if(line.isDeleted)continue;
        const code=String(line.accountCode||"");
        if(!code || !Number.isFinite(line.debit)||!Number.isFinite(line.credit))invalid();
        const net=line.credit-line.debit;
        balance+=net;
        for(const t of targets){
          if(/^410[1-4]/.test(code))t.sales+=net;
          if(/^[45]/.test(code))t.profit+=net;
          if(/^5101/.test(code))t.cost-=net;
          else if(/^5/.test(code))t.expenses-=net;
          if(/^1104/.test(code))t.inventory-=net;
        }
      }
      if(money(balance)!==0)invalid();
    }
    const rows=(map,names)=>Array.from(map,([key,x])=>({name:names.get(key)||"—",...totals(x)}))
      .sort((a,b)=>b.sales-a.sales);
    return {name:company.name||"",currency:company.baseCurrencyCode||company.baseCurrencySymbol||"",
      start,now,synced:sync.get("serverUpdatedAt")?.toMillis?.()||null,
      totals:totals(all),daily:daily.map(totals),branches:rows(perBranch,units),
      staff:rows(perUser,people),active:staff.filter(d=>d.get("isActive")&&!d.get("isDeleted")).length,
      shifts:shifts.filter(d=>!d.get("isDeleted")).map(d=>({name:d.get("userName")||"—",number:d.get("shiftNumber")||"—",status:d.get("status")})),
      reviews:requests.length,devices:devices.length,period:period.get("pending.expires")>now?1:0};
  },{readOnly:true});
});
