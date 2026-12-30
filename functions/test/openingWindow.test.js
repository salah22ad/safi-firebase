const test=require("node:test");
const assert=require("node:assert/strict");
const {eligible,partnerOpeningWindow}=require("../src/openingWindow");
test("Aden window and strict creation cutoff",()=>{
  const start=Date.parse("2026-12-31T21:00:00Z");
  const end=Date.parse("2027-01-31T21:00:00Z");
  assert.equal(eligible(start-1,start-1),false);
  assert.equal(eligible(start-1,start),true);
  assert.equal(eligible(start,start),false);
  assert.equal(eligible(start+1,end-1),false);
  assert.equal(eligible(start-1,end-1),true);
  assert.equal(eligible(start-1,end),false);
  assert.equal(eligible(null,start),false);
});
test("Anonymous or wrong company cannot check",async()=>{
  for(const auth of [null,{token:{companyId:"other"}}])
    await assert.rejects(partnerOpeningWindow.run({auth,data:{companyId:"a"}}),{code:"permission-denied"});
});
