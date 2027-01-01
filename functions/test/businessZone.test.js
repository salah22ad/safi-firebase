const test=require("node:test");
const assert=require("node:assert/strict");
const {calendar}=require("../src/businessZone");
test("global year boundaries and DST",()=>{
  const ny=calendar("America/New_York");
  assert.equal(ny.start(2027,1),Date.UTC(2027,0,1,5));
  assert.equal(ny.start(2026,3,9)-ny.start(2026,3,8),23*3600000);
  assert.equal(ny.start(2026,11,2)-ny.start(2026,11,1),25*3600000);
  assert.equal(calendar("Pacific/Kiritimati").start(2027,1),Date.UTC(2026,11,31,10));
  assert.equal(calendar("Asia/Kathmandu").start(2027,1),Date.UTC(2026,11,31,18,15));
  assert.equal(calendar("Europe/London").start(2027,1),Date.UTC(2027,0,1));
});
