const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const Module=require("node:module");
const code=ts.transpileModule(fs.readFileSync(require("node:path").join(__dirname,"../lib/helpGuides.ts"),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017}}).outputText;
const mod=new Module("helpGuides");mod._compile(code,"helpGuides.js");
const {starterGuides,canReadGuide,rankGuides}=mod.exports;
const base={role:"",payroll:false,fuel:false,approved:true};
test("unapproved account cannot see any guides",()=>assert.equal(starterGuides.filter(g=>canReadGuide(g,{...base,approved:false})).length,0));
test("tool-only access never grants admin/other tool guides",()=>{
  const payroll=starterGuides.filter(g=>canReadGuide(g,{...base,payroll:true}));
  assert.ok(payroll.some(g=>g.id==="adp-custom"));
  assert.ok(payroll.every(g=>["all","payroll"].includes(g.audience)));
});
test("limited role cannot see payroll even with conflicting flag",()=>{
  assert.ok(!canReadGuide({audience:"payroll"},{...base,role:"dashboard_contracts_fuel_viewer",payroll:true}));
});
test("admin without payroll grant cannot see payroll guides",()=>{
  assert.ok(canReadGuide({audience:"admin"},{...base,role:"admin"}));
  assert.ok(!canReadGuide({audience:"payroll"},{...base,role:"admin"}));
});
test("full text ranking supports ordinary questions and no-result case",()=>{
  assert.equal(rankGuides(starterGuides,"How do I move Chrome bookmarks?")[0].id,"chrome-bookmarks");
  assert.equal(rankGuides(starterGuides,"How do I create a custom ADP report?")[0].id,"adp-custom");
  assert.equal(rankGuides(starterGuides,"How do I reprint payroll sheets?")[0].id,"hub-reprint");
  assert.equal(rankGuides(starterGuides,"zzyzx qwerk").length,0);
});
test("starter guide IDs unique, checklist data present",()=>{
  assert.equal(new Set(starterGuides.map(x=>x.id)).size,starterGuides.length);
  for(const g of starterGuides)assert.ok(g.steps.length>=4&&g.verify&&g.stop&&g.source);
});
