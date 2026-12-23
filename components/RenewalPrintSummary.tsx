"use client";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { type SamsaraContract, compareLines, pretaxMonthly, samsaraMoney } from "@/lib/samsara-renewals";
import "./renewal-print.css";

type PrintInvoice={vendor:string;description:string;invoice_number:string|null;account_number:string|null;invoice_date:string|null;due_date:string;billing_frequency:string;amount:number;status:string};
const money=(n:number|null|undefined)=>n==null?"Not available":samsaraMoney.format(Number(n));
const signed=(n:number|null)=>n===null?"Not available":(n>0?"+":"")+money(n);
const date=(value:string|null|undefined)=>value?new Date(value+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):"Not available";
const pct=(old:number|null,cur:number|null)=>old!==null&&cur!==null&&old>0?new Intl.NumberFormat("en-US",{style:"percent",signDisplay:"exceptZero",maximumFractionDigits:2}).format((cur-old)/old):"Not available";
const change=(old:number|null,cur:number|null)=>old!==null&&cur!==null?cur-old:null;
const tone=(n:number|null)=>n===null?"neutral":n>0?"increase":n<0?"decrease":"neutral";
const contractStatus=(c:SamsaraContract)=>c.state==="review"?"Review / pending; not verified as current":c.state==="active"?"Included in licensing estimate":"Historical / comparison record";
const totalQty=(c:SamsaraContract)=>c.lines.reduce((s,l)=>s+l.quantity,0);
function Summary({vendor,title,subtitle,oldLabel,newLabel,oldCost,newCost,costLabel,previousDetails,currentDetails,children,notes}:{vendor:string;title:string;subtitle:string;oldLabel:string;newLabel:string;oldCost:number|null;newCost:number|null;costLabel:string;previousDetails:ReactNode;currentDetails:ReactNode;children?:ReactNode;notes:ReactNode}){
 const delta=change(oldCost,newCost);
 return <article className="renewal-print-sheet">
  <header><div className="renewal-print-company">DAVENPORT TRANSPORTATION</div><div className="renewal-print-prepared">Prepared {new Date().toLocaleDateString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",year:"numeric"})}</div></header>
  <h1>Renewal comparison</h1><h2>{vendor} · {title}</h2><p className="renewal-print-subtitle">{subtitle}</p>
  <div className="renewal-print-metrics"><div><span>Previous {costLabel}</span><strong>{money(oldCost)}</strong></div><div><span>Current {costLabel}</span><strong>{money(newCost)}</strong></div><div className={tone(delta)}><span>Change</span><strong>{signed(delta)}</strong><small>{delta===null?"Prior/current amount missing":pct(oldCost,newCost)}</small></div></div>
  <div className="renewal-print-periods"><section><h3>Previous · {oldLabel}</h3>{previousDetails}</section><section><h3>Current · {newLabel}</h3>{currentDetails}</section></div>
  {children}
  <section className="renewal-print-notes"><h3>Review before approval</h3>{notes}</section>
  <footer>DT Intelligence Hub · Technology Costs &amp; Renewals · Internal use</footer>
 </article>;
}
function PrintControl({children}:{children:ReactNode}){
 const [ready,setReady]=useState(false);
 useEffect(()=>{setReady(true);},[]);
 return <><button className="secondary-link" type="button" disabled={!ready} onClick={()=>window.print()}>Print renewal summary</button>{ready&&createPortal(<div className="renewal-print-root">{children}</div>,document.body)}</>;
}
export function InvoicePrintSheet({current,prior}:{current:PrintInvoice;prior?:PrintInvoice}){
 const p=prior?Number(prior.amount):null,c=Number(current.amount);
 const same=prior&&[prior.description,prior.account_number,prior.billing_frequency].map(v=>String(v||"").trim().toLowerCase()).join("|")===[current.description,current.account_number,current.billing_frequency].map(v=>String(v||"").trim().toLowerCase()).join("|");
 const details=(i:PrintInvoice)=><dl><dt>Service</dt><dd>{i.description}</dd><dt>Invoice</dt><dd>{i.invoice_number||"Not available"}</dd><dt>Account</dt><dd>{i.account_number||"Not available"}</dd><dt>Invoice date</dt><dd>{date(i.invoice_date)}</dd><dt>Due date</dt><dd>{date(i.due_date)}</dd><dt>Frequency / status</dt><dd>{i.billing_frequency} · {i.status}</dd></dl>;
 return <Summary vendor={current.vendor} title={current.description} subtitle="Recorded invoice totals · compare equivalent services and billing periods" oldLabel={prior?date(prior.invoice_date||prior.due_date):"No invoice selected"} newLabel={date(current.invoice_date||current.due_date)} oldCost={p} newCost={c} costLabel="invoice" previousDetails={prior?details(prior):<p>Import or select a comparable prior-year invoice.</p>} currentDetails={details(current)} notes={<><p>{!prior?"Prior invoice is missing; the year-over-year change cannot be calculated.":same?"Service, account and frequency text match. Verify that the quantities and coverage are comparable.":"Service, account or frequency differs. Verify that these invoices cover an equivalent service and period."}</p><p>Invoice amounts are billed totals. Rates, quantities, tax and term effects cannot be separated from the available invoice register.</p></>}/>;
}
export function SamsaraPrintSheet({current,prior}:{current:SamsaraContract;prior?:SamsaraContract}){
 const p=prior?pretaxMonthly(prior):null,c=pretaxMonthly(current);
 const lines=compareLines(prior??{...current,lines:[]},current);
 const details=(item:SamsaraContract)=><dl><dt>Order / quote</dt><dd>{item.order_ref}{item.quote_number?" / "+item.quote_number:""}</dd><dt>Term start</dt><dd>{date(item.starts_on)}</dd><dt>Expiration</dt><dd>{date(item.renews_on)}{item.renews_on?" ("+(item.date_confirmed?"confirmed":"estimated")+")":""}</dd><dt>Term</dt><dd>{item.term_months==null?"Not available":item.term_months+" months"}</dd><dt>Status</dt><dd>{contractStatus(item)}</dd></dl>;
 const qtyDifference=prior?totalQty(current)-totalQty(prior):null;
 const qtyEffect=prior&&lines.every(l=>l.quantityDelta===0||l.quantityEffect!==null)?lines.reduce((s,l)=>s+(l.quantityEffect??0),0):null;
 const rate=(value:number|null,qty:number)=>qty===0?"Not listed":money(value);
 return <Summary vendor="Samsara" title={current.label} subtitle="Monthly licensing comparison · before tax · annualized amounts are run rates, not paid invoices" oldLabel={prior?prior.label:"No contract selected"} newLabel={current.label} oldCost={p} newCost={c} costLabel="monthly" previousDetails={prior?details(prior):<p>Prior contract or order not selected.</p>} currentDetails={details(current)} notes={<><p>{!prior?"Find the comparable prior order before calculating a change.":p===null||c===null?"Historical or current rates are missing; a full price change cannot be calculated.":"Compare contract scope, term and any add-ons before approving."} An absent line means not listed on that order, not confirmed cancellation.</p>{qtyEffect!==null&&qtyDifference!==null&&<p>Quantity effect at current documented rates: <strong>{signed(qtyEffect)}/month</strong>. This is not the full price change.</p>}{current.notes&&<p><strong>Current record:</strong> {current.notes}</p>}{prior?.notes&&<p><strong>Previous record:</strong> {prior.notes}</p>}</>}>
  <table><thead><tr><th>License</th><th>Prior qty</th><th>New qty</th><th>Qty Δ</th><th>Prior rate/mo</th><th>New rate/mo</th><th>Rate Δ</th><th>Cost Δ/mo</th></tr></thead><tbody>{lines.map(l=><tr key={l.sku}><td>{l.name}</td><td>{prior?l.oldQuantity:"—"}</td><td>{l.newQuantity}</td><td>{prior?(l.quantityDelta>0?"+":"")+l.quantityDelta:"—"}</td><td>{prior?rate(l.oldRate,l.oldQuantity):"—"}</td><td>{rate(l.newRate,l.newQuantity)}</td><td className={tone(l.rateDelta)}>{prior?signed(l.rateDelta):"—"}</td><td className={tone(l.monthlyDelta)}>{prior?signed(l.monthlyDelta):"—"}</td></tr>)}</tbody><tfoot><tr><th>Total license lines</th><td>{prior?totalQty(prior):"—"}</td><td>{totalQty(current)}</td><td>{qtyDifference===null?"—":(qtyDifference>0?"+":"")+qtyDifference}</td><td colSpan={4}>License counts include software add-ons, not unique devices.</td></tr></tfoot></table>
  <table className="renewal-print-totals"><thead><tr><th>Cost basis</th><th>Previous</th><th>Current</th><th>Change</th></tr></thead><tbody><tr><td>Annualized licensing, pre-tax</td><td>{money(p===null?null:p*12)}</td><td>{money(c===null?null:c*12)}</td><td className={tone(change(p,c))}>{signed(p===null||c===null?null:(c-p)*12)}</td></tr><tr><td>Quoted recurring invoice, tax incl.</td><td>{money(prior?.recurring_invoice)}</td><td>{money(current.recurring_invoice)}</td><td>{signed(change(prior?.recurring_invoice==null?null:Number(prior.recurring_invoice),current.recurring_invoice==null?null:Number(current.recurring_invoice)))}</td></tr></tbody></table>
 </Summary>;
}

export function InvoicePrintSummary(props:{current:PrintInvoice;prior?:PrintInvoice}){return <PrintControl><InvoicePrintSheet {...props}/></PrintControl>;}
export function SamsaraPrintSummary(props:{current:SamsaraContract;prior?:SamsaraContract}){return <PrintControl><SamsaraPrintSheet {...props}/></PrintControl>;}
