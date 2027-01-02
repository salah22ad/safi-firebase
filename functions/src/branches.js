const {onCall,HttpsError}=require("firebase-functions/v2/https");
const admin=require("firebase-admin");
const db=admin.firestore();
function check(ok,reason="invalid"){
  if(!ok)throw new HttpsError(reason==="access"?"permission-denied":"failed-precondition",reason);
}
const valid=s=>typeof s==="string"&&/^[\w-]{1,150}$/.test(s)&&!Object.hasOwn(Object.prototype,s);
const active=a=>a&&!a.isDeleted&&a.isActive!==false;
const config=c=>c.collection("branch_config").doc("current");
function branch(conf,group,id){return conf?.[group]?.[id]||"main";}
function codes(text){
  check(typeof text==="string"&&text.length<15000);
  const ids=text.trim().toUpperCase().split(/[\s,،]+/).filter(Boolean);
  check(ids.length<=150&&ids.every(x=>/^[A-Z0-9_.:-]{1,80}$/.test(x))&&new Set(ids).size===ids.length,"serial");
  return ids;
}
const unit=(c,id)=>c.collection("serial_units").doc("sn_"+id);
const holdVersion=rows=>rows.docs.map(d=>d.id+":"+d.updateTime.valueOf()).sort().join("|");
const tracked=(c,id)=>c.collection("serial_products").doc(id);
function event(tx,ref,row,actor,kind,source,time){
  tx.set(ref,row);
  tx.create(ref.collection("events").doc(),{kind,source,time,store:row.store,actor});
}
exports.transfer=async(tx,c,auth,data)=>{
  const {from,to,productId,quantity,requestId}=data;
  const conf=(await tx.get(config(c))).data();
  const fromBranch=branch(conf,"warehouses",from),toBranch=branch(conf,"warehouses",to);
  if(conf){
    const owner=(await tx.get(c)).get("ownerUid")===auth.uid;
    check(owner||[fromBranch,toBranch].every(b=>b===branch(conf,"members",auth.uid)),"access");
  }
  const ids=codes(data.serials||"");
  const enabled=(await tx.get(tracked(c,productId))).exists;
  check(enabled?ids.length===quantity:!ids.length,"serial");
  if(ids.length){
    const rows=await tx.getAll(...ids.map(id=>unit(c,id)));
    for(const row of rows){
      const a=row.data();
      check(!a?.hold&&a?.store===from&&a.product===productId&&a.state==="IN","serial");
      event(tx,row.ref,{...a,store:to,changed:Date.now()},auth.uid,"TRANSFER",requestId,Date.now());
    }
  }
  return {fromBranch,toBranch,serials:ids};
};
exports.codes=codes;
exports.branchDesk=onCall(async({auth,data})=>{
  const {companyId,action}=data||{};
  check(auth&&valid(companyId)&&(!auth.token.companyId||auth.token.companyId===companyId),"access");
  const c=db.collection("companies").doc(companyId),uid=auth.uid;
  const ref=group=>c.collection(group);
  return db.runTransaction(async tx=>{
    const [org,member,settings]=await tx.getAll(c,ref("members").doc(uid),config(c));
    const user=member.data(),owner=org.get("ownerUid")===uid&&user?.role==="owner";
    check(org.exists&&!org.get("isDeleted")&&user?.isActive===true&&!user.isDeleted&&
      (action==="scope"||action==="catalog"||owner||user.role==="admin"||user.permissions?.canAccessInventory===true||(["reserve","release","finish"].includes(action)&&user.permissions?.canOpenPOS===true)),"access");
    const cfg=settings.data()||{names:{main:"الرئيسي"},members:{},boxes:{},warehouses:{},revision:0};
    const home=branch(cfg,"members",uid);
    const visible=store=>owner||branch(cfg,"warehouses",store)===home;
    const permitted=store=>visible(store)&&(owner||!user.defaultStoreId||user.defaultStoreId===store);
    const all=async group=>(await tx.get(ref(group))).docs.filter(d=>active(d.data()));
    if(action==="catalog"){
      check(!data.after||valid(data.after));
      const query=ref("products").orderBy(admin.firestore.FieldPath.documentId());
      const docs=(await tx.get((data.after?query.startAfter(data.after):query).limit(100))).docs;
      const rows=docs.map(d=>{
        const p=d.data();
        const row={id:d.id,updated:p.serverUpdatedAt?.toMillis?.()||0};
        for(const field of ["name","barcode","type","description","imageMediaId","imageHash","costPrice",
          "sellPriceRetail","sellPriceWholesale","taxPercent","unitName","categoryName","minStockAlert",
          "minStockAlertUnitId","expiryDate","expiryWarningDays","defaultSupplierId","isActive","isDeleted",
          "clientUpdatedAt","units","serialTracking"])if(p[field]!==undefined)row[field]=p[field];
        if(p.defaultStoreId&&permitted(p.defaultStoreId))row.defaultStoreId=p.defaultStoreId;
        if(p.stockByStore)row.stockByStore=Object.fromEntries(Object.entries(p.stockByStore).filter(([store])=>permitted(store)));
        if(Array.isArray(p.stockBalances))row.stockBalances=p.stockBalances.filter(b=>b.storeId&&permitted(b.storeId));
        return row;
      });
      return {rows,after:rows.length===100?docs.at(-1).id:null};
    }
    if(action==="scope"){
      const result={branch:home,revision:cfg.revision,global:owner};
      if(owner)result.assignments={warehouses:cfg.warehouses,boxes:cfg.boxes};
      for(const group of ["warehouses","boxes"]){
        result[group]=(await all(group)).filter(d=>owner||branch(cfg,group,d.id)===home).map(d=>d.id);
      }
      return result;
    }
    if(action==="finish"){
      check(valid(data.line));
      const hold=ref("serial_holds").doc(data.line);
      const reservation=(await tx.get(hold)).data();
      if(!reservation)return {finished:true};
      const {invoice,product,ids,store,days=0}=reservation;
      check(reservation.uid===uid&&permitted(store),"access");
      const head=(await tx.get(ref("sales").doc(invoice))).data();
      if(!head||head.status!=="POSTED")return {finished:false};
      const item=head.items?.find(i=>i.id===data.line);
      check(active(head)&&head.type==="SALES"&&item?.productId===product&&
        Math.abs(item.quantity*(item.conversionFactor||1)-ids.length)<0.000001,"source");
      const movements=await tx.get(ref("stock_movements").where("referenceId","==",invoice));
      let move;
      for(const d of movements.docs){
        const m=d.data();
        if(active(m)&&m.storeId===store&&m.movementType==="SALE"&&m.productId===product&&
          m.quantityOut===ids.length&&!(await tx.get(ref("serial_bindings").doc(d.id))).exists){
          move=d;
          break;
        }
      }
      if(!move)return {finished:false};
      const time=move.get("movementDate");
      check(Number.isSafeInteger(time)&&time>0);
      const customer=valid(head.partnerId)?(await tx.get(ref("contacts").doc(head.partnerId))).get("name")||"":"";
      const units=await tx.getAll(...ids.map(id=>unit(c,id)));
      for(const u of units){
        const a=u.data();
        check(a?.hold===data.line&&a.state==="IN"&&a.product===product&&a.store===store,"duplicate");
        event(tx,u.ref,{...a,hold:null,state:"SOLD",sale:invoice,saleNumber:head.invoiceNumber||invoice,
          customer,customerId:head.partnerId||null,changed:Math.max(a.changed,time),
          until:days?time+86400000*days:0},uid,"SALE",head.invoiceNumber||invoice,time);
      }
      tx.create(ref("serial_bindings").doc(move.id),{serials:ids,invoice,store,product,kind:"SALE",actor:uid,time});
      tx.delete(hold);
      return {finished:true};
    }
    if(action==="recover"){
      check(owner,"access");
      check(valid(data.invoice)&&valid(data.line));
      const invoice=data.invoice;
      const cancelled=ref("cancelled_serial_sales").doc(invoice);
      const [sale,prior]=await tx.getAll(ref("sales").doc(invoice),cancelled);
      check(!sale.exists,"stale");
      if(prior.exists){
        check(prior.get("line")===data.line&&prior.get("version")===data.version,"stale");
        return {ok:true};
      }
      const holds=await tx.get(ref("serial_holds").where("invoice","==",invoice));
      const selected=holds.docs.find(d=>d.id===data.line);
      check(selected&&holdVersion(holds)===data.version,"stale");
      const lines=holds.docs.flatMap(d=>d.get("ids").map(id=>({id,d})));
      check(lines.length>0&&lines.length+holds.size<498,"serial");
      const units=await tx.getAll(...lines.map(({id})=>unit(c,id)));
      units.forEach((u,i)=>{
        const d=lines[i].d;
        check(u.get("hold")===d.id&&u.get("state")==="IN"&&u.get("product")===d.get("product")&&
          u.get("store")===d.get("store"),"stale");
        tx.update(u.ref,{hold:null});
      });
      for(const d of holds.docs)tx.delete(d.ref);
      tx.create(cancelled,{actor:uid,time:admin.firestore.FieldValue.serverTimestamp(),line:data.line,
        version:data.version,holds:holds.docs.map(d=>({line:d.id,...d.data()}))});
      return {ok:true};
    }
    if(["reserve","release"].includes(action)){
      const {product,invoice,line,days=0}=data;
      check(Number.isInteger(days)&&days>=0&&days<=3650);
      check([product,invoice,line].every(valid));
      check(owner||user.role==="admin"||user.permissions?.canOpenPOS===true,"access");
      const hold=ref("serial_holds").doc(line);
      check(!(await tx.get(ref("cancelled_serial_sales").doc(invoice))).exists,"stale");
      const previous=(await tx.get(hold)).data();
      const ids=codes(data.serials);
      check(ids.length>0&&ids.length===data.qty,"serial");
      if(previous)check(previous.uid===uid&&previous.invoice===invoice&&previous.product===product&&
        JSON.stringify(ids)===JSON.stringify(previous.ids),"duplicate");
      const units=await tx.getAll(...ids.map(i=>unit(c,i)));
      const store=units[0].get("store");
      check(store&&permitted(store),"access");
      const release=action==="release";
      if(release)check(previous&&!(await tx.get(ref("sales").doc(invoice))).exists,"stale");
      for(const u of units){
        const a=u.data();
        check(a?.product===product&&a.store===store&&a.state==="IN"&&(!a.hold||a.hold===line),"duplicate");
        tx.update(u.ref,{hold:release?null:line});
      }
      if(release)tx.delete(hold);
      else tx.set(hold,{uid,invoice,product,ids,store,days});
      return {store};
    }
    if(action==="list"){
      const branches=Object.entries(cfg.names).filter(([id])=>owner||id===home).map(([id,name])=>({id,name}));
      const resources=[];
      if(owner)for(const group of ["warehouses","boxes","members"]){
        for(const d of await all(group)){
          if(group==="members"&&d.id===uid)continue;
          resources.push({group,id:d.id,name:d.get("name")||d.get("displayName")||d.get("email")||d.id,branch:branch(cfg,group,d.id)});
        }
      }
      return {owner,branches,resources,revision:cfg.revision};
    }
    if(action==="save"){
      check(owner,"access");
      check(data.revision===cfg.revision,"stale");
      const name=String(data.name||"").trim();
      const id=data.branch||ref("branch_history").doc().id;
      check(valid(id)&&(!data.branch||cfg.names[id])&&name&&name.length<=64&&
        !Object.entries(cfg.names).some(([key,n])=>key!==id&&n===name));
      cfg.names[id]=name;
      check(Array.isArray(data.resources)&&data.resources.length<=300);
      for(const r of data.resources){
        check(["members","warehouses","boxes"].includes(r.group)&&valid(r.id)&&
          !(r.group==="members"&&r.id===uid)&&active((await tx.get(ref(r.group).doc(r.id))).data()));
        cfg[r.group][r.id]=id;
      }
      for(const m of await all("members")){
        if(m.id===uid)continue;
        const b=branch(cfg,"members",m.id);
        if(m.get("defaultStoreId"))check(branch(cfg,"warehouses",m.get("defaultStoreId"))===b,"assignment");
        if(m.get("defaultBoxId"))check(branch(cfg,"boxes",m.get("defaultBoxId"))===b,"assignment");
      }
      cfg.revision++;
      tx.set(config(c),cfg);
      tx.set(ref("sync_beacons").doc("master"),{branchRevision:cfg.revision,
        masterVer:admin.firestore.FieldValue.increment(1),serverUpdatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      tx.create(ref("branch_history").doc(),{id,name,actor:uid,time:Date.now(),resources:data.resources,revision:cfg.revision});
      return {ok:true};
    }
    if(action==="compare"){
      check(owner,"access");
      const totals=new Map(Object.entries(cfg.names).map(([id,name])=>[id,{name,sales:0,buy:0,incoming:0,outgoing:0}]));
      for(const d of await all("stock_movements")){
        const m=d.data(),row=totals.get(m.assignedBranch||branch(cfg,"warehouses",m.storeId));
        if(m.movementType==="TRANSFER_IN")row.incoming+=m.quantityIn;
        if(m.movementType==="TRANSFER_OUT")row.outgoing+=m.quantityOut;
      }
      let unmatched=0;
      for(const group of ["sales","purchases","returns"])for(const d of await all(group)){
        const h=d.data();
        if(h.status!=="POSTED")continue;
        const branches=new Set((h.items||[]).filter(i=>i.storeId).map(i=>branch(cfg,"warehouses",i.storeId)));
        if(h.boxId)branches.add(branch(cfg,"boxes",h.boxId));
        if(branches.size!==1||!Number.isFinite(h.netAmount)){unmatched++;continue;}
        const row=totals.get([...branches][0]);
        row[h.type.startsWith("PURCHASE")?"buy":"sales"]+=h.netAmount*(h.type.endsWith("_RETURN")?-1:1);
      }
      for(const row of totals.values()){
        for(const k of ["sales","buy"])row[k]=Math.round(row[k]*100)/100;
      }
      return {rows:[...totals.values()],unmatched};
    }
    if(action==="lookup"){
      const ids=codes(data.serials);
      check(ids.length===1,"serial");
      const u=unit(c,ids[0]),a=(await tx.get(u)).data();
      check(a&&permitted(a.store),"missing");
      const store=(await tx.get(ref("warehouses").doc(a.store))).get("name");
      const history=(await tx.get(u.collection("events").orderBy("time","desc").limit(100))).docs
        .filter(d=>permitted(d.get("store"))).map(d=>({kind:d.get("kind")==="FOUND"&&!data.showFound?"COUNT_IN":d.get("kind"),source:d.get("source"),time:d.get("time")}));
      let recovery=null;
      if(owner&&a.hold){
        const h=await tx.get(ref("serial_holds").doc(a.hold));
        if(h.exists&&!(await tx.get(ref("sales").doc(h.get("invoice")))).exists)
        {
          const holds=await tx.get(ref("serial_holds").where("invoice","==",h.get("invoice")));
          recovery={line:h.id,invoice:h.get("invoice"),version:holdVersion(holds),
            count:holds.docs.reduce((n,d)=>n+d.get("ids").length,0)};
        }
      }
      return {recovery,name:a.name,state:a.state,store:store||a.store,until:a.until||0,history,
        customer:owner||user.role==="admin"?a.customer||"":"",sale:a.saleNumber||"",purchase:owner?a.purchaseNumber:""};
    }
    check(["moves","bind"].includes(action));
    const types={PURCHASE:"purchases",SALE:"sales",SALES_RETURN:"returns",PURCHASE_RETURN:"returns"};
    function inventoryKind(m){
      if(m.movementType==="OPENING"&&m.referenceType==="OPENING"&&m.referenceId===m.productId&&
         m.quantityOut===0&&m.quantityIn>0)return "OPENING";
      if(m.referenceType!=="STOCK_AUDIT")return null;
      if(m.movementType==="ADJUSTMENT_IN"&&m.quantityOut===0&&m.quantityIn>0)return "COUNT_IN";
      if(m.movementType==="ADJUSTMENT_OUT"&&m.quantityIn===0&&m.quantityOut>0)
        return m.referenceId.startsWith("expiry_")?"DISPOSAL":"COUNT_OUT";
      return null;
    }
    if(action==="moves"){
      const q=ref("stock_movements").orderBy("movementDate","desc").orderBy(admin.firestore.FieldPath.documentId());
      const page=await tx.get((data.cursor?q.startAfter(data.cursor.time,data.cursor.id):q).limit(60));
      const rows=[];
      for(const d of page.docs){
        const m=d.data();
        if(!active(m)||!permitted(m.storeId)||!valid(m.referenceId)||!valid(m.productId))continue;
        const inventory=inventoryKind(m);
        if(inventory?data.inventorySerials!==true||!(owner||user.role==="admin"):!Object.hasOwn(types,m.movementType))continue;
        const [h,p,s,b]=await tx.getAll(inventory?d.ref:ref(types[m.movementType]).doc(m.referenceId),ref("products").doc(m.productId),
          ref("warehouses").doc(m.storeId),ref("serial_bindings").doc(d.id));
        if((!inventory&&h.get("status")!=="POSTED")||h.get("isDeleted")||!p.exists||!s.exists)continue;
        const qty=m.quantityIn||m.quantityOut;
        if(!Number.isInteger(qty)||qty<=0||qty>150)continue;
        rows.push({id:d.id,product:m.productId,name:p.get("name"),store:s.get("name"),number:inventory==="OPENING"?s.get("name"):h.get("invoiceNumber")||m.referenceId,
          lot:m.lotCode||"",kind:inventory||m.movementType,qty,serials:b.get("serials")||[]});
      }
      const last=page.docs.at(-1);
      return {rows,cursor:page.size===60?{time:last.get("movementDate"),id:last.id}:null};
    }
    check(valid(data.id));
    const movement=(await tx.get(ref("stock_movements").doc(data.id))).data();
    check(active(movement)&&permitted(movement.storeId)&&valid(movement.productId)&&valid(movement.referenceId),"access");
    const {storeId:store,productId:product,referenceId:invoice,movementDate:time}=movement;
    const inventory=inventoryKind(movement),kind=inventory||movement.movementType;
    check((inventory||Object.hasOwn(types,kind))&&Number.isSafeInteger(time));
    if(inventory)check(owner||user.role==="admin","access");
    const registering=["PURCHASE","OPENING","COUNT_IN"].includes(kind);
    const ids=codes(data.serials);
    check(ids.length>0&&ids.length===(registering||kind==="SALES_RETURN"?movement.quantityIn:movement.quantityOut),"serial");
    const binding=ref("serial_bindings").doc(data.id);
    const [h,p,old,...units]=await tx.getAll(inventory?ref("warehouses").doc(store):ref(types[kind]).doc(invoice),ref("products").doc(product),binding,...ids.map(id=>unit(c,id)));
    const head=h.data();
    if(inventory){
      check(active(head)&&active(p.data()));
      if(kind==="DISPOSAL"){
        const record=(await tx.get(ref("expiry_disposals").doc(invoice.slice(7)))).data();
        check(record&&record.movement===data.id&&record.productId===product&&record.store===store&&record.quantity===ids.length);
      }
    }else{
      check(active(head)&&head.status==="POSTED"&&head.type===(kind==="SALE"?"SALES":kind)&&
        head.items?.some(i=>i.productId===product&&(!i.storeId||i.storeId===store))&&active(p.data()));
      check(owner||user.role==="admin"||head.userId===uid,"access");
    }
    if(old.exists){
      check(JSON.stringify(old.get("serials"))===JSON.stringify(ids),"stale");
      return {ok:true};
    }
    const holds=new Set(units.map(u=>u.get("hold")).filter(Boolean));
    for(const key of holds){
      const reservation=ref("serial_holds").doc(key);
      const a=(await tx.get(reservation)).data();
      check(kind==="SALE"&&a?.invoice===invoice&&a.product===product&&a.ids.length===ids.length&&a.ids.every(i=>ids.includes(i)),"duplicate");
    }

    let customer="";
    if(kind==="SALE"&&valid(head.partnerId))customer=(await tx.get(ref("contacts").doc(head.partnerId))).get("name")||"";
    for(const key of holds)tx.delete(ref("serial_holds").doc(key));
    for(const u of units){
      let a=u.data();
      const found=kind==="COUNT_IN"&&a?.state==="MISSING";
      if(found){
        check(a.product===product&&a.store===store&&!a.hold&&time>a.changed,"serial");
        a.state="IN";
      }else if(registering){
        check(!a,"duplicate");
        a={product,name:p.get("name"),store,purchase:inventory?null:invoice,purchaseNumber:inventory?"":head.invoiceNumber||invoice,state:"IN"};
      }else{
        check(a&&a.product===product&&a.store===store&&a.changed<=Math.max(time,movement.createdAt||0),"serial");
        if(kind==="SALE"){
          check(a.state==="IN","duplicate");
          check(Number.isInteger(data.days)&&data.days>=0&&data.days<=3650);
          Object.assign(a,{state:"SOLD",hold:null,sale:invoice,saleNumber:head.invoiceNumber||invoice,customer,
            customerId:head.partnerId||null,until:data.days?time+86400000*data.days:0});
        }else if(kind==="SALES_RETURN"){
          check(a.state==="SOLD"&&a.sale===head.referenceInvoiceId&&a.customerId===(head.partnerId||null),"source");
          Object.assign(a,{state:"IN",sale:null,saleNumber:null,until:0,customer:"",customerId:null});
        }else if(inventory){
          check(a.state==="IN"&&!a.hold,"duplicate");
          a.state=kind==="DISPOSAL"?"DISPOSED":"MISSING";
        }else{
          check(a.state==="IN"&&a.purchase&&a.purchase===head.referenceInvoiceId,"source");
          a.state="RETURNED";
        }
      }
      a.changed=Math.max(a.changed||0,time);
      event(tx,u.ref,a,uid,found?"FOUND":kind,head.invoiceNumber||invoice,time);
    }
    if(registering){
      tx.set(tracked(c,product),{enabled:true});
      tx.update(p.ref,{serialTracking:true,serverUpdatedAt:admin.firestore.FieldValue.serverTimestamp()});
      tx.set(ref("sync_beacons").doc("master"),{productsVer:admin.firestore.FieldValue.increment(1),
        serverUpdatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    }
    tx.create(binding,{serials:ids,invoice,store,product,kind,actor:uid,time});
    return {ok:true};
  });
});
