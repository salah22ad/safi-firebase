const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
test('owner only, duplicate requests, cancellation and deadline', async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
  const fn = require('../index').requestCompanyDeletion;
  const db = require('firebase-admin').firestore();
  const id = randomUUID();
  const company = db.doc('companies/'+id);
  const queue = db.doc('company_deletion_requests/'+id);
  const owner = company.collection('members').doc(id);
  const run = (action,extra={},uid=id,age=0)=>fn.run({
    auth:{uid,token:{auth_time:Date.now()/1000-age,firebase:{sign_in_provider:'password'}}},
    data:{action,companyId:id,confirmation:'متجر',confirm:true,...extra}});
  await company.set({name:'متجر',ownerUid:id});
  await owner.set({role:'owner',isActive:false});
  await assert.rejects(run('request'));
  await owner.update({isActive:true});
  await company.collection('members').doc('other').set({role:'owner',isActive:true});
  await assert.rejects(run('request',{},'other'));
  await assert.rejects(run('request',{},id,700));
  await assert.rejects(run('request',{confirmation:'x'}));
  await Promise.all([run('request'),run('request')]);
  const [first] = await run('list');
  assert.ok(first.canCancel);
  await run('request');
  assert.deepEqual(await run('list'),[first]);
  await run('cancel',first);
  assert.equal((await queue.get()).exists,false);
  await run('request');
  await assert.rejects(run('cancel',first));
  await queue.update({dueAt:new Date(0)});
  const [expired] = await run('list');
  assert.equal(expired.canCancel,false);
  await assert.rejects(run('cancel',expired));
  assert.equal((await company.get()).exists,true);
  await db.terminate();
});
