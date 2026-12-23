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
