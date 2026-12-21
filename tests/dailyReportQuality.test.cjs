const {test}=require("node:test");
const assert=require("node:assert/strict");
const {dailyQuality,snapshotQuality}=require("../lib/dailyReportQuality.ts");
const stats=(total,completed)=>({loadCount:10,totalStops:total,completedStops:completed,incompleteStops:total-completed});
test("holds the Dec 19 and 20 incident snapshots",()=> {
  assert.equal(dailyQuality({loadCount:415,totalStops:990,completedStops:0,incompleteStops:990},20.5).held,true);
  assert.equal(dailyQuality({loadCount:136,totalStops:329,completedStops:0,incompleteStops:329},0).held,true);
});
test("normal 90-95 percent days still flow; below 90 is held without rounding",()=> {
  for (const n of [90,92,95,100]) assert.equal(dailyQuality(stats(100,n)).held,false);
  assert.equal(dailyQuality(stats(10000,8999)).held,true);
  assert.equal(dailyQuality(stats(5058,4795)).held,false);
});
test("missing, zero total, invalid or inconsistent counts fail closed",()=> {
  for (const d of [null,stats(0,0),{...stats(100,95),completedStops:null},{...stats(100,95),incompleteStops:0},{...stats(100,95),loadCount:0}]) assert.equal(dailyQuality(d).held,true);
});
test("available workbook tracking adds a hold even if completion is normal",()=> {
  assert.equal(dailyQuality(stats(100,95),20.5).held,true);
  assert.equal(dailyQuality(stats(100,95),98.7).held,false);
  assert.equal(dailyQuality(stats(100,95)).held,false);
});
test("snapshot lookup uses only selected operating day",()=> {
  const snapshot={daily:[{key:"2026-12-18",...stats(100,95)},{key:"2026-12-19",...stats(100,0)}]};
  assert.equal(snapshotQuality(snapshot,"2026-12-18").held,false);
  assert.equal(snapshotQuality(snapshot,"2026-12-19").held,true);
  assert.equal(snapshotQuality(snapshot,"2026-12-20").held,true);
});
