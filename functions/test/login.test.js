const test = require("node:test");
const assert = require("node:assert/strict");
const {createHash,randomUUID} = require("node:crypto");
const admin = require("firebase-admin");
const hash = s => createHash("sha256").update(s).digest("hex");

test("employee registration, email and phone login, limits and disabled account", async t => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT = "demo-login";
  const {saveEmployee,resolveEmployeeLogin} = require("../index");
  t.after(() => admin.app().delete());
  const companyId = randomUUID(), memberId = randomUUID(), password = randomUUID();
  const email = memberId+"@example.test", phone = String(Date.now());
  const emailKey = "em_"+hash(email), phoneKey = "ph_"+hash(phone);
  const members = admin.firestore().collection("companies").doc(companyId).collection("members");
  await members.doc("owner").set({role:"owner",isActive:true});
  const auth = admin.auth();
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (emulator) assert.match(emulator, /^127\.0\.0\.1:\d+$/);
  const createToken = auth.createCustomToken.bind(auth);
  // Early role checks also sign tokens. Keep offline tests independent of IAM.
  const earlySigner = emulator ? null : t.mock.method(auth,"createCustomToken",async (id,claims)=>{
    assert.equal(claims.companyId,companyId);
    return "test-token";
  });
  // A legacy client sent EMP for every role. A rejected save has no login index.
  for (const [role,code] of [["cashier","EMP"],["store_keeper","STR"],["accountant","ACC"]]) {
    const id = randomUUID(), address = id+"@example.test", number = id.replace(/[^0-9]/g,"");
    const key = "em_"+hash(address), phoneLookup = "ph_"+hash(number);
    const save = employeeCode => saveEmployee.run({auth:{uid:"owner"},data:{
      companyId,memberId:id,emailKey:key,phoneKey:phoneLookup,employeeCode,
      memberData:{employeeId:id,email:address,phone:number,passwordHash:hash(password),role,isActive:true}
    }});
    const signIn = lookupKey => resolveEmployeeLogin.run({data:{lookupKey,password,deviceId:"one"}});
    if (code !== "EMP") {
      assert.equal((await save("EMP")).status,"CONFLICT_CODE");
      assert.equal((await signIn(key)).status,"INVALID");
    }
    assert.equal((await save(code)).status,"OK");
    await members.parent.collection("employees").doc(id).set({accountId:"gl-"+id,baseSalary:90});
    for (const lookup of [key,phoneLookup]) {
      const index = await admin.firestore().collection("employee_login_index").doc(lookup).get();
      assert.equal(index.get("passwordHash"),undefined);
      const result = await signIn(lookup);
      assert.equal(result.status,"OK");
      assert.equal(result.memberId,id);
      assert.equal(result.role,role);
      assert.equal(result.memberData.employeeAccountId,"gl-"+id);
      assert.equal((await members.doc(id).get()).get("employeeAccountId"),"gl-"+id);
      assert.equal(result.memberData.baseSalary,undefined);
    }
  }
  earlySigner?.mock.restore();
  const signer = t.mock.method(auth,"createCustomToken",async (id,claims) => {
    assert.equal(id,memberId);
    assert.equal(claims.companyId,companyId);
    return emulator ? createToken(id,claims) : "test-token";
  });
  const saved = await saveEmployee.run({auth:{uid:"owner"},data:{
    companyId,memberId,emailKey,phoneKey,employeeCode:"TEST",
    memberData:{email,phone,passwordHash:hash(password),role:"cashier",isActive:true}
  }});
  assert.equal(saved.status,"OK");
  const login = overrides => resolveEmployeeLogin.run({data:{lookupKey:emailKey,password,deviceId:"one",...overrides}});
  assert.equal((await login({password:"wrong"})).status,"INVALID");
  signer.mock.mockImplementationOnce(async () => { throw new Error("Permission iam.serviceAccounts.signBlob denied on resource"); });
  await assert.rejects(login({deviceId:"failed-device"}), /SIGNBLOB_DENIED/);
  assert.equal((await members.doc(memberId).get()).data().devices, undefined);
  const ok = await login({});
  assert.equal(ok.status,"OK");
  if (emulator) {
    const result = await fetch("http://" + emulator +
      "/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-login", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({token:ok.customToken,returnSecureToken:true})
    });
    assert.equal(result.status,200);
    const session = await auth.verifyIdToken((await result.json()).idToken);
    assert.equal(session.uid,memberId);
    assert.equal(session.companyId,companyId);
    assert.equal(session.role,"cashier");
  } else {
    assert.equal(ok.customToken,"test-token");
  }
  assert.equal(ok.memberData.email,email);
  assert.ok(!("passwordHash" in ok.memberData));
  assert.equal((await login({lookupKey:phoneKey})).status,"OK");
  assert.equal((await login({deviceId:"two"})).status,"LIMIT");
  assert.equal((await login({deviceId:"two",replaceId:"missing"})).status,"LIMIT");
  assert.equal((await login({deviceId:"two",replaceId:"one",password:"wrong"})).status,"INVALID");
  assert.equal((await login({deviceId:"two",replaceId:"one"})).status,"LIMIT");
  await members.doc("manager").set({isActive:true,permissions:{canManageUsers:true}});
  const request={deviceId:"two",requestRemoval:"one"};
  assert.equal((await login({...request,password:"wrong"})).status,"INVALID");
  for(let i=0;i<2;i++) assert.equal((await login(request)).status,"REQUESTED");
  assert.deepEqual(Object.keys((await members.doc(memberId).get()).data().devices),["one"]);
  const inbox=uid=>members.parent.collection("notifications").doc(uid).collection("items");
  const list=await inbox("owner").get();
  assert.equal(list.size,1);
  const id=list.docs[0].id;
  const decide=uid=>require("../index").decideDeviceRequest.run({auth:{uid},data:{companyId,id,approve:true}});
  await assert.rejects(decide(memberId),{code:"permission-denied"});
  assert.deepEqual((await Promise.all([decide("owner"),decide("manager")])).map(x=>x.status).sort(),["CLOSED","REMOVED"]);
  for(const uid of ["owner","manager"]) assert.equal((await inbox(uid).get()).size,0);
  assert.equal((await login({deviceId:"two"})).status,"OK");
  assert.deepEqual(Object.keys((await members.doc(memberId).get()).data().devices),["two"]);
  assert.equal((await login({deviceId:"three",replaceId:"one"})).status,"LIMIT");
  await saveEmployee.run({auth:{uid:"owner"},data:{
    companyId,memberId,emailKey,phoneKey,employeeCode:"TEST",isEditMode:true,
    memberData:{isActive:false,maxDiscountPercent:10,permissions:{canViewReports:true}}
  }});
  const events = (await members.parent.collection("staff_history").where("memberId","==",memberId).get())
    .docs.map(d=>d.data());
  assert.deepEqual(events.map(e=>e.action).sort(),["CREATE","DEVICE_REMOVED","LOGIN","LOGIN","LOGIN","UPDATE"]);
  assert.equal(events.find(e=>e.action==="DEVICE_REMOVED").previousDevice,"one");
  const edit = events.find(e=>e.action==="UPDATE");
  assert.equal(edit.actor,"owner");
  assert.deepEqual(edit.changes.find(c=>c.key==="isActive"),{key:"isActive",before:true,after:false});
  for (const secret of [password,hash(password),email,phone,"test-token"])
    assert.ok(!JSON.stringify(events).includes(secret));
  assert.equal((await login({})).status,"DISABLED");
  assert.equal(signer.mock.callCount(),4);
});
