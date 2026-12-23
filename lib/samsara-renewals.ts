export type SamsaraLine = { sku: string; name: string; quantity: number; monthly_rate: number | null };
export type SamsaraContract = {
  order_ref: string; label: string; quote_number: string | null; kind: "renewal" | "add_on";
  state: "active" | "review" | "historical"; issued_on: string | null; starts_on: string | null;
  renews_on: string | null; date_confirmed: boolean; term_months: number | null; recurring_invoice: number | null;
  first_invoice: number | null; previous_order_ref: string | null; source_file: string | null;
  notes: string | null; lines: SamsaraLine[];
};
export type SamsaraAsset = { serial: string; model: string; category: "vehicle_gateway" | "camera" | "asset_gateway"; asset_name: string | null; activation_status: string | null; last_connected: string | null; observed_on: string | null; order_ref: string | null; source_file: string | null };
export type LedgerInvoice = { vendor: string; description: string; invoice_date: string | null; due_date: string; paid_at: string | null; amount: number; status: string; samsara_contract_ref: string | null };
export const samsaraMoney = new Intl.NumberFormat("en-US", { style:"currency", currency:"USD" });
export const moneyOrUnknown = (amount: number | null) => amount === null ? "Not available" : samsaraMoney.format(amount);
export const isSamsara = (vendor: string) => /\bsamsara\b/i.test(vendor);
export const todayISO = () => new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export const daysTo = (date: string, today = todayISO()) => Math.round((Date.parse(date+"T00:00:00Z")-Date.parse(today+"T00:00:00Z"))/86400000);
export const renewalAlerts = (contracts: SamsaraContract[], today = todayISO()) => contracts.filter(c=>c.state!=="historical" && c.renews_on && daysTo(c.renews_on,today)<=90).sort((a,b)=>a.renews_on!.localeCompare(b.renews_on!));
export function pretaxMonthly(c: SamsaraContract) {
  return c.lines.length && c.lines.every(l=>l.monthly_rate!==null) ? c.lines.reduce((s,l)=>s+l.quantity*Number(l.monthly_rate),0) : null;
}
function monthDate(start: string, months: number) {
  const [y,m,d]=start.split("-").map(Number);
  const first = new Date(Date.UTC(y,m-1+months,1));
  first.setUTCDate(Math.min(d,new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate()));
  return first.toISOString().slice(0,10);
}
export function estimatedYearCosts(contracts: SamsaraContract[], invoices: LedgerInvoice[], year: string) {
  if(year==="all") return null;
  const entries: { order_ref:string; date:string; amount:number }[]=[];
  const relevantInvoices = invoices.filter(i=>i.status!=="void" && isSamsara(i.vendor));
  // Contract quotes are not invoices. Do not combine estimates with unmatched Samsara ledger entries.
  const unmatched = relevantInvoices.filter(i=>!i.samsara_contract_ref && [i.invoice_date,i.due_date,i.paid_at].some(d=>d?.startsWith(year)));
  for(const c of contracts) {
    if(c.state!=="active" || !c.starts_on || !c.term_months || c.recurring_invoice===null) continue;
    for(let n=0;n<Math.min(c.term_months,120);n++) {
      const date=monthDate(c.starts_on,n);
      if(!date.startsWith(year) || (c.renews_on && date>=c.renews_on)) continue;
      // Compare the invoice period month, not payment date. Linked invoices explicitly replace estimates.
      if(relevantInvoices.some(i=>i.samsara_contract_ref===c.order_ref && (i.invoice_date||i.due_date).slice(0,7)===date.slice(0,7))) continue;
      entries.push({order_ref:c.order_ref,date,amount:n===0 && c.first_invoice!==null ? Number(c.first_invoice) : Number(c.recurring_invoice)});
    }
  }
  return {entries,unmatched:unmatched.length,estimate:entries.reduce((s,e)=>s+e.amount,0)};
}
export function compareLines(previous: SamsaraContract,current: SamsaraContract){
  const old=new Map(previous.lines.map(l=>[l.sku,l]));
  const next=new Map(current.lines.map(l=>[l.sku,l]));
  return [...new Set([...old.keys(),...next.keys()])].map(sku=>{
    const a=old.get(sku), b=next.get(sku);
    const oq=a?.quantity??0,nq=b?.quantity??0,or=a?.monthly_rate??null,nr=b?.monthly_rate??null;
    return {sku,name:b?.name||a?.name||sku,oldQuantity:oq,newQuantity:nq,oldRate:or,newRate:nr,
      quantityDelta:nq-oq,rateDelta:or!==null&&nr!==null?nr-or:null,
      quantityEffect:nr!==null?(nq-oq)*nr:null,
      monthlyDelta:(oq===0||or!==null)&&(nq===0||nr!==null)?nq*Number(nr)-oq*Number(or):null};
  });
}


// A new dashboard export must be explicitly dated. Historical order observations
// are not proof of a current connection or an active, cancellable license.
export function deviceConnectionReview(assets:SamsaraAsset[],threshold:number,today=todayISO()){
 const dashboard=assets.filter(a=>a.activation_status==="Seen in dashboard export"&&a.observed_on&&a.observed_on<=today);
 const snapshot=dashboard.reduce<string|null>((latest,a)=>!latest||a.observed_on!>latest?a.observed_on:latest,null);
 const fresh=snapshot!==null&&daysTo(today,snapshot)<=30;
 const latest=dashboard.filter(a=>a.observed_on===snapshot);
 const stale=latest.filter(a=>a.last_connected&&a.last_connected<=snapshot!&&daysTo(snapshot!,a.last_connected)>=threshold);
 const missing=latest.filter(a=>!a.last_connected||a.last_connected>snapshot!);
 return {snapshot,fresh,latest,stale,missing,older:assets.filter(a=>!latest.includes(a))};
}

// Exact SKU matches are evidence of similar license scope, not proof of the
// same account, contract, or fleet cohort. A saved comparison wins, even if
// its license set differs (a missing line may be the renewal's key change).
const skuSet=(c:SamsaraContract)=>new Set(c.lines.map(l=>l.sku.trim().toUpperCase()).filter(Boolean));
const comparisonDate=(c:SamsaraContract)=>c.starts_on||c.issued_on;
export function renewalMatchCandidates(current:SamsaraContract,contracts:SamsaraContract[]){
 const next=skuSet(current), date=comparisonDate(current);
 const rows=contracts.filter(c=>c.order_ref!==current.order_ref).flatMap(c=>{
   const saved=c.order_ref===current.previous_order_ref;
   const previousDate=comparisonDate(c);
   if(!saved&&date&&previousDate&&previousDate>=date)return [];
   if(!saved&&date&&!previousDate&&c.renews_on&&c.renews_on>date)return [];
   const old=skuSet(c),shared=[...next].filter(s=>old.has(s)).length;
   const exact=shared>0&&shared===old.size&&shared===next.size;
   const issueGap=current.issued_on&&c.issued_on?daysTo(current.issued_on,c.issued_on):date&&previousDate?daysTo(date,previousDate):null;
   const expiryGap=date&&c.renews_on?Math.abs(daysTo(date,c.renews_on)):null;
   const cycle=Boolean(current.starts_on&&c.renews_on?expiryGap!==null&&expiryGap<=21:(expiryGap!==null&&expiryGap<=21)||(issueGap!==null&&issueGap>=300&&issueGap<=430));
   const sameKind=current.kind===c.kind;
   const quantityDistance=[...next].reduce((s,sku)=>{const a=current.lines.find(l=>l.sku.trim().toUpperCase()===sku)?.quantity??0,b=c.lines.find(l=>l.sku.trim().toUpperCase()===sku)?.quantity??0;return s+Math.abs(a-b)/Math.max(a,b,1);},0);
   return [{contract:c,saved,shared,exact,cycle,sameKind,quantityDistance,issueGap,coverage:shared/Math.max(next.size,old.size,1)}];
 });
 return rows.sort((a,b)=>Number(b.saved)-Number(a.saved)||Number(b.exact)-Number(a.exact)||Number(b.sameKind)-Number(a.sameKind)||Number(b.cycle)-Number(a.cycle)||b.coverage-a.coverage||a.quantityDistance-b.quantityDistance||Math.abs((a.issueGap??9999)-365)-Math.abs((b.issueGap??9999)-365)||(comparisonDate(b.contract)||"").localeCompare(comparisonDate(a.contract)||""));
}
export function suggestedPrior(current:SamsaraContract,contracts:SamsaraContract[]){
 const rows=renewalMatchCandidates(current,contracts);
 const saved=rows.find(r=>r.saved);
 if(saved)return saved;
 // Only automatically choose an unlinked candidate when the exact SKU
 // signature and annual timing yield one clear match. Otherwise let the
 // user compare other matching license types without asserting lineage.
 const exactCycle=rows.filter(r=>r.exact&&r.cycle&&r.sameKind&&!r.contract.order_ref.startsWith("BASELINE-"));
 return exactCycle.length===1?exactCycle[0]:undefined;
}
export const currentRenewalChoices=(contracts:SamsaraContract[])=>{
 const nonhistorical=contracts.filter(c=>c.kind==="renewal"&&c.state!=="historical");
 const referenced=new Set(nonhistorical.map(c=>c.previous_order_ref).filter(Boolean));
 const decisionDate=(c:SamsaraContract)=>c.state==="review"&&c.previous_order_ref?contracts.find(p=>p.order_ref===c.previous_order_ref)?.renews_on||c.renews_on||c.starts_on||"9999-12-31":c.renews_on||c.starts_on||"9999-12-31";
 return nonhistorical.filter(c=>!referenced.has(c.order_ref)).sort((a,b)=>decisionDate(a).localeCompare(decisionDate(b))||(b.issued_on||"").localeCompare(a.issued_on||""));
};
// Only current, included orders qualify for expense totals. Review/pending
// orders are displayed individually, never added to included license counts.
export function licenseRollup(contracts:SamsaraContract[],today=todayISO()){
 const included=contracts.filter(c=>c.state==="active"&&(!c.starts_on||c.starts_on<=today)&&(!c.renews_on||c.renews_on>today));
 const groups=new Map<string,{sku:string;name:string;quantity:number;monthly:number|null;orders:{contract:SamsaraContract;line:SamsaraLine}[]}>();
 for(const contract of included)for(const line of contract.lines){
  const item=groups.get(line.sku)||{sku:line.sku,name:line.name,quantity:0,monthly:0,orders:[]};
  item.quantity+=line.quantity;
  item.monthly=item.monthly===null||line.monthly_rate===null?null:item.monthly+line.quantity*Number(line.monthly_rate);
  item.orders.push({contract,line});groups.set(line.sku,item);
 }
 return [...groups.values()].sort((a,b)=>(b.monthly??-1)-(a.monthly??-1)||a.name.localeCompare(b.name));
}
