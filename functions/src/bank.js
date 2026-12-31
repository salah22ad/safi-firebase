const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const {createHash}=require("node:crypto");
const check=(ok,code="failed-precondition")=>{
  if(!ok)throw new HttpsError(code,"BANK_RECONCILIATION");
};
const valid=id=>typeof id==="string" && /^[\w-]{1,180}$/.test(id);
const day=86400000,zone=10800000;
const local=ms=>new Date(ms+zone).toISOString().slice(0,10);
const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Certification of a matched statement only. No writes to accounts, vouchers or journals.
exports.confirmBankStatement=onCall(async({auth,data})=>{
  const {companyId,accountId,lines}=data||{};
  check(auth && valid(companyId) && (!auth.token.companyId || auth.token.companyId===companyId),"permission-denied");
  check(valid(accountId) && Array.isArray(lines) && lines.length>0 && lines.length<=20000,"invalid-argument");
  const expected=new Map();
  let first=Infinity,last=-Infinity;
  for(const line of lines){
    const {date,cents,number,reference}=line||{};
    const time=Date.parse(date+"T00:00:00+03:00");
    check(typeof date==="string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(time) && local(time)===date
      && Number.isSafeInteger(cents) && cents!==0 && typeof number==="string" && number.length>0 && number.length<=180
      && typeof reference==="string" && reference.length<=256,"invalid-argument");
    const key=date+"/"+cents;
    check(!expected.has(key));
    expected.set(key,{number,reference});
    first=Math.min(first,time);last=Math.max(last,time);
  }
  const db=admin.firestore(),shop=db.collection("companies").doc(companyId);
  const ref=shop.collection("bank_confirmations").doc(hash([accountId,first,last]));
  const fingerprint=hash([...expected.entries()].sort(([a],[b])=>a.localeCompare(b)));
  return db.runTransaction(async tx=>{
    const user=(await tx.get(shop.collection("members").doc(auth.uid))).data();
    check(user?.isActive===true && !user.isDeleted && (user.role==="owner" ||
      (["admin","accountant"].includes(user.role) && user.permissions?.canViewCapital===true
        && user.permissions?.canViewReports===true)),"permission-denied");
    const account=(await tx.get(shop.collection("accounts").doc(accountId))).data();
    check(account?.isActive && !account.isDeleted && account.isLeaf && /^1102/.test(account.code));
    const journal=await tx.get(shop.collection("journal_entries")
      .where("entryDate",">=",first).where("entryDate","<",last+day).limit(10001));
    check(journal.size<=10000,"resource-exhausted");
    const remaining=new Map(expected);
    const ids=[];
    for(const doc of journal.docs){
      const row=doc.data();
      if(row.isDeleted || !["POSTED","REVERSED"].includes(row.status))continue;
      check(Array.isArray(row.lines));
      for(const line of row.lines){
        if(line.accountId!==accountId || line.isDeleted || line.debit===line.credit)continue;
        check(Number.isFinite(line.debit)&&Number.isFinite(line.credit));
        const key=local(row.entryDate)+"/"+Math.round((line.debit-line.credit)*100);
        check(remaining.get(key)?.number===row.entryNumber);
        remaining.delete(key);
        ids.push([doc.id,doc.updateTime.seconds,doc.updateTime.nanoseconds]);
      }
    }
    check(!remaining.size);
    const ledger=hash(ids),prior=(await tx.get(ref)).data();
    if(prior){
      check(prior.fingerprint===fingerprint && prior.ledger===ledger);
      return {status:"EXISTS"};
    }
    tx.create(ref,{accountId,first,last,count:lines.length,fingerprint,ledger,by:auth.uid,
      at:admin.firestore.FieldValue.serverTimestamp()});
    return {status:"CONFIRMED"};
  });
});
