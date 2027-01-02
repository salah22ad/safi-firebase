const test=require("node:test"),assert=require("node:assert/strict");
const admin=require("firebase-admin");
test("Android defaults, concurrent reads, public fields and store validation",async t=>{
  assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
  admin.initializeApp({projectId:"demo-config206"});
  t.after(()=>admin.app().delete());
  const {readAndroidConfig:read}=require("../src/appConfig");
  const doc=admin.firestore().doc("appConfig/android");
  await doc.delete();
  const [a,b]=await Promise.all([read(),read()]);
  assert.deepEqual(a,b);
  assert.equal(a.min_version,1);
  assert.equal(a.uptodown_url,"https://com-hpp-accountantpro-accounting.uptodown.com/android");
  await doc.set({...a,min_version:2,uptodown_url:""});
  assert.equal((await read()).uptodown_url,a.uptodown_url);
  assert.equal((await doc.get()).get("min_version"),2);
  assert.equal(a.pro_monthly_usd_cents,2999);
  await doc.update({min_version:9,private_value:"never",pro_monthly_usd_cents:1500,
    google_play_url:"https://play.google.com/store/apps/details?id=wrong",
    uptodown_url:"https://example.uptodown.com.evil.test/android",admob_banner_id:"bad"});
  const updated=await read();
  assert.equal(updated.min_version,9);
  assert.equal(updated.pro_monthly_usd_cents,1500);
  assert.equal(updated.google_play_url,a.google_play_url);
  assert.equal(updated.uptodown_url,"");
  assert.equal(updated.private_value,undefined);
  assert.equal(updated.admob_banner_id,undefined);
  await doc.update({uptodown_url:"https://example.en.uptodown.com/android"});
  assert.equal((await read()).uptodown_url,"https://example.en.uptodown.com/android");
  await doc.update({min_version:-1});
  await assert.rejects(read());
});
