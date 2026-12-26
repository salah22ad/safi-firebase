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
  const signer = t.mock.method(auth,"createCustomToken",async (id,claims) => {
    assert.equal(id,memberId);
    assert.equal(claims.companyId,companyId);
    return "test-token";
  });
  const saved = await saveEmployee.run({auth:{uid:"owner"},data:{
    companyId,memberId,emailKey,phoneKey,employeeCode:"TEST",
    memberData:{email,phone,passwordHash:hash(password),role:"cashier",isActive:true}
  }});
  assert.equal(saved.status,"OK");
  const login = overrides => resolveEmployeeLogin.run({data:{lookupKey:emailKey,password,deviceId:"one",...overrides}});
  assert.equal((await login({password:"wrong"})).status,"INVALID");
  signer.mock.mockImplementationOnce(async () => { throw new Error("Signing unavailable"); });
  await assert.rejects(login({deviceId:"failed-device"}), /Signing unavailable/);
  assert.equal((await members.doc(memberId).get()).data().devices, undefined);
  const ok = await login({});
  assert.equal(ok.status,"OK");
  assert.equal(ok.customToken,"test-token");
  assert.equal(ok.memberData.email,email);
  assert.ok(!("passwordHash" in ok.memberData));
  assert.equal((await login({lookupKey:phoneKey})).status,"OK");
  assert.equal((await login({deviceId:"two"})).status,"LIMIT");
  await members.doc(memberId).update({isActive:false});
  assert.equal((await login({})).status,"DISABLED");
  assert.equal(signer.mock.callCount(),3);
});
