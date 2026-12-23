"use client";
import {useMemo,useState} from "react";
import {InvoicePrintSummary} from "./RenewalPrintSummary";
type RenewalInvoice={id:string;vendor:string;invoice_number:string|null;account_number:string|null;description:string;category:string;billing_frequency:string;invoice_date:string|null;due_date:string;amount:number;status:string;paid_at:string|null};
const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const shortDate=(v:string)=>new Date(v+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
const norm=(v:string|null)=>String(v||"").trim().toLowerCase().replace(/\s+/g," ");
const period=(i:RenewalInvoice)=>i.invoice_date||i.due_date;
function datePlusYear(value:string){const [y,m,d]=value.split("-").map(Number);const last=new Date(Date.UTC(y+1,m,0)).getUTCDate();return [y+1,String(m).padStart(2,"0"),String(Math.min(d,last)).padStart(2,"0")].join("-");}
export function annualInvoiceRenewals(invoices:RenewalInvoice[],today:string,windowDays=90){
 const groups=new Map<string,RenewalInvoice>();for(const i of invoices){if(i.status==="void"||i.billing_frequency!=="yearly")continue;const k=[norm(i.vendor),norm(i.account_number),norm(i.description)].join("|");const old=groups.get(k);if(!old||i.due_date>old.due_date)groups.set(k,i);}
 const cutoff=new Date(Date.parse(today+"T00:00:00Z")+windowDays*86400000).toISOString().slice(0,10);
 return [...groups.values()].flatMap(i=>{if(i.status==="open"&&i.due_date<today)return [{invoice:i,date:i.due_date,estimated:false,overdue:true}];let date=i.due_date;let estimated=false;for(let j=0;date<today||(!estimated&&i.status==="paid");j++){if(j>100)return [];date=datePlusYear(date);estimated=true;}return date<=cutoff?[{invoice:i,date,estimated,overdue:false}]:[];}).sort((a,b)=>a.date.localeCompare(b.date));
}
export default function TechRenewalComparison({invoices,today}:{invoices:RenewalInvoice[];today:string}){
 const active=useMemo(()=>invoices.filter(i=>i.status!=="void").sort((a,b)=>period(b).localeCompare(period(a))),[invoices]);
 const yearly=active.filter(i=>i.billing_frequency==="yearly");
 const vendors=[...new Set(active.map(i=>i.vendor))].sort();
 const [vendor,setVendor]=useState("");
 const [currentID,setCurrentID]=useState("");
 const [priorID,setPriorID]=useState<string|null>(null);
 const chosenVendor=vendor||yearly[0]?.vendor||vendors[0]||"";
 const list=active.filter(i=>i.vendor===chosenVendor);
 const current=list.find(i=>i.id===currentID)||list.find(i=>i.billing_frequency==="yearly")||list[0];
 const candidates=list.filter(i=>current&&i.id!==current.id&&period(i)<=period(current));
 const exact=(i:RenewalInvoice)=>current&&norm(i.description)===norm(current.description)&&norm(i.account_number)===norm(current.account_number);
 const annualMatches=current&&current.billing_frequency==="yearly"?candidates.filter(i=>{
   const gap=(Date.parse(period(current))-Date.parse(period(i)))/86400000;
   return exact(i)&&gap>=285&&gap<=445;
 }):[];
 const autoPrior=annualMatches.length===1?annualMatches[0]:undefined;
 const prior=priorID===null?autoPrior:candidates.find(i=>i.id===priorID);
 const alerts=annualInvoiceRenewals(active,today);
 const delta=current&&prior?Number(current.amount)-Number(prior.amount):null;
 const pct=delta!==null&&prior&&Number(prior.amount)>0?delta/Number(prior.amount):null;
 const signed=(v:number)=> (v>0?"+":"")+money.format(v);
 const option=(i:RenewalInvoice)=>shortDate(period(i))+" · "+i.description+" · "+money.format(Number(i.amount))+(i.invoice_number?" · "+i.invoice_number:"");
 return <section className="invoice-tracker">
 <section className="invoice-reminders"><h2>Yearly invoice reminders</h2><p>90-day view based on recurring invoice due dates. These are payment projections, not verified contract expiration dates.</p>{alerts.length?<ul className="invoice-reminder-list">{alerts.map(a=><li key={a.invoice.id}><div><strong>{a.invoice.vendor}: {a.invoice.description}</strong><span>{a.overdue?"Overdue actual invoice":a.estimated?"Projected anniversary":"Recorded invoice due"}</span></div><div><strong>{shortDate(a.date)}</strong><span>{money.format(Number(a.invoice.amount))}</span></div></li>)}</ul>:<p>No yearly invoices due in the next 90 days.</p>}</section>
 <section id="yearly-invoice-compare" className="invoice-breakdown"><div className="invoice-actions"><h2>Compare invoices and renewals</h2>{current&&<InvoicePrintSummary current={current} prior={prior}/>}</div><p>Choose the current invoice; a matching prior-year service/account is suggested when exactly one likely match is on file. You may choose an older one-time invoice manually. Invoice records contain billed totals, not license-level quantities or rates.</p>
 <div className="invoice-form-grid"><label>Vendor<select value={chosenVendor} onChange={e=>{setVendor(e.target.value);setCurrentID("");setPriorID(null);}}>{vendors.map(v=><option value={v} key={v}>{v}</option>)}</select></label>
 <label>Current invoice<select value={current?.id||""} onChange={e=>{setCurrentID(e.target.value);setPriorID(null);}}>{list.map(i=><option value={i.id} key={i.id}>{option(i)}</option>)}</select></label>
 <label>Previous comparable invoice<select value={prior?.id||""} onChange={e=>setPriorID(e.target.value==="__auto__"?null:e.target.value)}><option value="">Choose prior invoice</option><option value="__auto__">Use automatic suggestion</option>{[...candidates].sort((a,b)=>Number(Boolean(exact(b)))-Number(Boolean(exact(a)))).map(i=><option value={i.id} key={i.id}>{exact(i)?"Matching service · ":""}{option(i)}</option>)}</select></label></div>
 {current&&prior&&delta!==null?<>{priorID===null&&autoPrior&&<div className="renewal-match-banner suggested"><strong>Suggested prior-year match</strong><span>Same service and account text, approximately one year earlier. Confirm comparable term and scope.</span></div>}<div className="invoice-metrics"><article><span>Previous billed total</span><strong>{money.format(Number(prior.amount))}</strong><small>{shortDate(period(prior))}</small></article><article><span>Current billed total</span><strong>{money.format(Number(current.amount))}</strong><small>{shortDate(period(current))}</small></article><article className={delta>0?"is-overdue":""}><span>Change in billed total</span><strong>{signed(delta)}</strong><small>{pct===null?"Previous total unavailable":new Intl.NumberFormat("en-US",{style:"percent",signDisplay:"exceptZero",maximumFractionDigits:2}).format(pct)}</small></article></div>
 <div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th>Detail</th><th>Previous</th><th>Current</th></tr></thead><tbody><tr><td>Service / description</td><td>{prior.description}</td><td>{current.description}</td></tr><tr><td>Invoice number</td><td>{prior.invoice_number||"—"}</td><td>{current.invoice_number||"—"}</td></tr><tr><td>Account</td><td>{prior.account_number||"—"}</td><td>{current.account_number||"—"}</td></tr><tr><td>Frequency</td><td>{prior.billing_frequency}</td><td>{current.billing_frequency}</td></tr><tr><td>Amount</td><td>{money.format(Number(prior.amount))}</td><td>{money.format(Number(current.amount))}</td></tr></tbody></table></div><p>{exact(prior)?"Service and account text match.":"Confirm these invoices cover the same service and billing period."} The difference is a billed-total comparison; quantity, term, tax and rate effects cannot be separated without item detail.</p></>:<p>Pick a previous invoice to see the dollar and percentage change. If a prior year is missing, import that invoice first.</p>}</section>
 <section className="invoice-breakdown"><h2>Yearly invoices on file</h2><div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th>Vendor</th><th>Service</th><th>Invoice date</th><th>Amount</th><th>Compare</th></tr></thead><tbody>{yearly.map(i=><tr key={i.id}><td>{i.vendor}</td><td>{i.description}</td><td>{shortDate(period(i))}</td><td>{money.format(Number(i.amount))}</td><td><button type="button" className="text-button" onClick={()=>{setVendor(i.vendor);setCurrentID(i.id);setPriorID(null);document.getElementById("yearly-invoice-compare")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Compare</button></td></tr>)}</tbody></table></div></section>
 </section>;
}

