"use client";

import {useCallback,useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {supabase} from "@/lib/supabase";
import {useAccessRole} from "@/components/AccessRole";
import {snapshotQuality, type DailyQuality} from "@/lib/dailyReportQuality";

type Recipient={name:string;email:string;recipient_type:"supervisor"|"distribution"|"cc"|"bcc";enabled:boolean};
type Delivery={id:number;report_type:"company"|"individual";supervisor:string;recipient_email:string;status:"pending"|"sent"|"failed"|"skipped";attempted_at:string;sent_at:string|null;error_message:string|null};
type Performance={supervisor?:string;contract_number?:string;total_stops:number;completed_stops:number;incomplete_stops:number;completion_percent:number;load_count:number};
type DashboardData={totals:Performance;supervisors:Performance[];supervisor_contracts:Performance[];contracts:Performance[]};
const empty:DashboardData={totals:{total_stops:0,completed_stops:0,incomplete_stops:0,completion_percent:0,load_count:0},supervisors:[],supervisor_contracts:[],contracts:[]};
const fmt=(n:number)=>Number(n||0).toLocaleString("en-US");
const pct=(n:number)=>((Number(n)||0)*100).toFixed(2)+"%";
const dateInNewYork=()=>{const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const part=(name:string)=>parts.find(p=>p.type===name)?.value||"";return [part("year"),part("month"),part("day")].join("-")};
const yesterday=()=>new Date(Date.parse(dateInNewYork()+"T12:00:00Z")-86400000).toISOString().slice(0,10);
const formatDate=(value:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"UTC",year:"numeric",month:"long",day:"numeric"}).format(new Date(value+"T12:00:00Z"));
const clean=(value:string)=>value.trim().toLowerCase();
const distinct=(emails:string[])=>[...new Set(emails.filter(Boolean).map(clean))];
const line=(row:Performance)=>[row.supervisor||row.contract_number||"Unassigned",pct(row.completion_percent),fmt(row.total_stops),fmt(row.completed_stops),fmt(row.incomplete_stops)].join(" | ");
const header="Supervisor / Contract | Completion | Total stops | Completed | Missed";

export default function DailyReportsPage(){
 const role=useAccessRole();
 const [day,setDay]=useState(yesterday);
 const [directory,setDirectory]=useState<Recipient[]>([]);
 const [reviewThreshold,setReviewThreshold]=useState(95);
 const [data,setData]=useState<DashboardData>(empty);
 const [deliveries,setDeliveries]=useState<Delivery[]>([]);
 const [deliverySettings,setDeliverySettings]=useState<{delivery_enabled:boolean;company_enabled:boolean;individual_enabled:boolean}|null>(null);
 const [lastSent,setLastSent]=useState<string|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [quality,setQuality]=useState<DailyQuality|null>(null);
 const [message,setMessage]=useState("");
 const allowed=role==="admin";

 const refresh=useCallback(async()=>{
  if(!allowed)return;
  setLoading(true);setError("");setMessage("");setDeliverySettings(null);setLastSent(null);setDeliveries([]);setQuality(null);
  const [recipients,report,deliveryAudit,emailSettings,lastDelivery,snapshot]=await Promise.all([
   supabase.from("daily_report_recipients").select("name,email,recipient_type,enabled").order("recipient_type").order("name"),
   supabase.rpc("dashboard_hub_filtered",{p_start:day,p_end:day,p_grain:"day",p_contracts:null,p_supervisors:null,p_exclude_august_2026:false,p_max_completion:null,p_min_missed_stops:null}),
   supabase.from("daily_report_deliveries").select("id,report_type,supervisor,recipient_email,status,attempted_at,sent_at,error_message").eq("operating_date",day).order("attempted_at",{ascending:false}).limit(500),
   supabase.from("daily_email_settings").select("threshold_percent,delivery_enabled,company_enabled,individual_enabled").eq("id",1).single(),
   supabase.from("daily_report_deliveries").select("sent_at").eq("status","sent").not("sent_at","is",null).order("sent_at",{ascending:false}).limit(1),
   supabase.from("report_history").select("data").eq("report_type","usps_loads").eq("period_start",day).eq("period_end",day).limit(1)
  ]);
  if(recipients.error||report.error||deliveryAudit.error||emailSettings.error){setError(recipients.error?.message||report.error?.message||deliveryAudit.error?.message||emailSettings.error?.message||"Unable to load reports");setLoading(false);return;}
  setQuality(snapshot.error?null:snapshotQuality(snapshot.data?.[0]?.data,day));
  setReviewThreshold(Number(emailSettings.data?.threshold_percent??95));
  setDeliverySettings(emailSettings.data);
  setLastSent(lastDelivery.data?.[0]?.sent_at??null);
  const saved=recipients.data as Recipient[];
  setDirectory(saved);
  setDeliveries((deliveryAudit.data||[]) as Delivery[]);
  setData((report.data as unknown as DashboardData)||empty);setLoading(false);
 },[allowed,day]);
 useEffect(()=>{void refresh()},[refresh]);

 const listed=useMemo(()=>data.supervisors.filter(r=>r.supervisor&&r.supervisor!=="Unassigned"&&Number(r.total_stops)>0),[data]);
 // Tonya's assigned trips remain in company-wide performance totals, but she
 // receives ONLY a separately authorized Monday-only report, never a daily review.
 const isTonya=(name:string,email="")=>{
  const normalized=name.toLowerCase().replace(/[^a-z]/g,"");
  return ["tonyacappsowen","tonyacappsowens","tonyaowen","tonyaowens","tonyacapps"].includes(normalized)
   ||clean(email)==="tocapps@bellsouth.net";
 };
 const failingBySupervisor=useMemo(()=>{
  const contractMap=new Map<string,Performance[]>();
  for(const contract of data.supervisor_contracts){
   if(!contract.supervisor||Number(contract.total_stops)<=0||Number(contract.completion_percent)>=reviewThreshold/100)continue;
   const key=clean(contract.supervisor);
   contractMap.set(key,[...(contractMap.get(key)||[]),contract]);
  }
  return contractMap;
 },[data.supervisor_contracts,reviewThreshold]);
 const below=listed.filter(r=>!isTonya(r.supervisor||"")&&
  (Number(r.completion_percent)<reviewThreshold/100||(failingBySupervisor.get(clean(r.supervisor||""))?.length||0)>0));
 const excludedDaily=listed.filter(r=>isTonya(r.supervisor||""));
 const active=directory.filter(r=>r.enabled);
 const lookup=(name:string)=>active.find(r=>r.recipient_type==="supervisor"&&!isTonya(r.name,r.email)&&clean(r.name)===clean(name));
 // A disabled/excluded supervisor must not be inadvertently added through
 // another recipient group, even if an old address is later re-enabled.
 const dailyRecipients=active.filter(r=>!isTonya(r.name,r.email));
 const supervisors=dailyRecipients.filter(r=>r.recipient_type==="supervisor");
 const distribution=dailyRecipients.filter(r=>r.recipient_type==="distribution");
 const cc=dailyRecipients.filter(r=>r.recipient_type==="cc");
 const bcc=dailyRecipients.filter(r=>r.recipient_type==="bcc");
 const missing=listed.filter(r=>!isTonya(r.supervisor||"")&&!lookup(r.supervisor||""));
 const dayReady=Number(data.totals.total_stops)>0;
 const sentCount=deliveries.filter(d=>d.status==="sent").length;
 const failedCount=deliveries.filter(d=>d.status==="failed").length;
 const pendingCount=deliveries.filter(d=>d.status==="pending").length;
 const paused=deliverySettings!==null&&(!deliverySettings.delivery_enabled||(!deliverySettings.company_enabled&&!deliverySettings.individual_enabled));
 const qualityHeld=!quality||quality.held;
 const automationStatus=loading?"Checking…":!deliverySettings?"Status unavailable":paused?"Paused":qualityHeld?"Data quality hold":failedCount?"Delivery errors":lastSent||sentCount?"Delivery verified":"Enabled · not yet verified";
 const generalTo=distinct([...supervisors.map(r=>r.email),...distribution.map(r=>r.email)]);
 const generalCc=distinct(cc.map(r=>r.email));
 const generalBcc=distinct(bcc.map(r=>r.email));
 const oversight=distinct(dailyRecipients.filter(r=>["Emily Stafford","Chasity Cochran","Gary","Amber Smith"].includes(r.name)).map(r=>r.email));
 const companyBody=[
  "Davenport Transportation — USPS Daily Completion Report",
  "Operating day: "+formatDate(day),
  "Overall completion: "+pct(data.totals.completion_percent),
  "Total stops: "+fmt(data.totals.total_stops)+" | Completed: "+fmt(data.totals.completed_stops)+" | Missed: "+fmt(data.totals.incomplete_stops),
  "",
  "Supervisor Performance",header,...listed.map(line),"",
  "Contract Performance",header,...data.contracts.map(line),"",
  "Full performance figures are included above."
 ].join("\n");
 const individualBody=(r:Performance)=>{
  const contracts=data.supervisor_contracts.filter(c=>c.supervisor===r.supervisor).sort((a,b)=>Number(a.completion_percent)-Number(b.completion_percent)||(a.contract_number||"").localeCompare(b.contract_number||"",undefined,{numeric:true}));
  return [
   "Davenport Transportation — Daily Supervisor Performance Review",
   "Operating day: "+formatDate(day),
   "Supervisor: "+r.supervisor,
   "Completion: "+pct(r.completion_percent),
   "Review reason: "+(Number(r.completion_percent)<reviewThreshold/100?"Overall supervisor below "+reviewThreshold+"%":"One or more individual contracts below "+reviewThreshold+"%"),
   "Total stops: "+fmt(r.total_stops)+" | Completed: "+fmt(r.completed_stops)+" | Missed: "+fmt(r.incomplete_stops),
   "", "ALL ASSIGNED CONTRACTS",
   "Contract | Completion | Total stops | Completed | Missed | Review",
   ...contracts.map(c=>[c.contract_number||"Unassigned contract",pct(c.completion_percent),fmt(c.total_stops),fmt(c.completed_stops),fmt(c.incomplete_stops),Number(c.total_stops)>0&&Number(c.completion_percent)<reviewThreshold/100?"BELOW "+reviewThreshold+"%":"—"].join(" | ")),
   "", "Contract numbers and performance are included here for review.",
   "The scheduled email also includes incomplete stops by trip, affected load numbers, and saved operational notes directly in the message."
  ].join("\n");
 };
 async function copy(content:string){
  try{await navigator.clipboard.writeText(content);setMessage("Copied report preview. This does not send an email.");}
  catch{setError("Clipboard access is unavailable in this browser.");}
 }
 if(!allowed)return <main className="page-shell operations-polish"><h1>Daily Email Reports</h1><p>Only approved DT administrators can manage recipients and report previews.</p></main>;
 return <main className="page-shell dashboard-page operations-polish ops-daily-reports">
   <header className="hub-header"><div><p className="eyebrow">DT Intelligence Hub</p><h1>Daily Email Reports</h1><p>Preview previous-day results, verify recipients, and prepare the 8:00 AM Eastern distribution.</p></div><Link className="hub-secondary-link" href="/admin/daily-email-settings">Email Settings</Link></header>
   <section className="panel">
    <div className="panel-heading"><div><h2>Automation status</h2><span>Sender: it@dtexpress.net · Daily at 8:00 AM Eastern</span></div><strong className={paused||failedCount||qualityHeld?"ops-automation-off":"ops-inline-note"}>{automationStatus}</strong></div>
    <p className="ops-summary">Scheduled delivery runs through Microsoft Power Automate. Status reflects saved Hub settings and recorded Microsoft 365 delivery results, not a live connection test. No messages are sent from this page.</p>
    {!loading&&deliverySettings&&<><p className="ops-summary"><strong>Company report:</strong> {deliverySettings.delivery_enabled&&deliverySettings.company_enabled?"Enabled":"Paused"} · <strong>Individual reviews:</strong> {deliverySettings.delivery_enabled&&deliverySettings.individual_enabled?"Enabled":"Paused"}<br/><strong>Last recorded successful delivery:</strong> {lastSent?new Date(lastSent).toLocaleString("en-US",{timeZone:"America/New_York"} )+" ET":"Not available"}</p><div className="ops-daily-stats"><div><small>Sent · selected day</small><strong>{sentCount}</strong></div><div><small>Failed · selected day</small><strong>{failedCount}</strong></div><div><small>Pending · selected day</small><strong>{pendingCount}</strong></div></div></>}
    <div className="ops-filter-grid"><label>Operating day<input type="date" value={day} onChange={e=>setDay(e.target.value)}/></label><div className="ops-daily-actions"><button type="button" className="hub-secondary-link" onClick={()=>setDay(yesterday())}>Previous day</button><button type="button" className="hub-secondary-link" onClick={()=>void refresh()} disabled={loading}>{loading?"Loading…":"Refresh"}</button></div></div>
   </section>
   {error&&<div className="alert alert-error" role="alert">{error}</div>}
   {message&&<p role="status" className="ops-inline-note">{message}</p>}
   {loading?<section className="panel ops-form-section">Loading daily performance…</section>:<>
    {qualityHeld&&<div role="alert" className="alert alert-error"><strong>Daily report held — investigate data quality.</strong><p>{quality?.reason||"Daily source snapshot could not be verified."} Company and individual automated emails are blocked for this report until a valid source is available. Existing delivery records are preserved.</p></div>}
    {!qualityHeld&&quality?.completionPercent!==null&&quality?.completionPercent!==undefined&&quality.completionPercent<95&&<p className="ops-summary"><strong>Company completion below 95% target.</strong> Normal supervisor review rules apply.</p>}
    <section className="panel">
     <div className="panel-heading"><div><h2>Previous-day performance</h2><span>{formatDate(day)}</span></div><span>{qualityHeld?"Held for investigation":dayReady?below.length+" daily review(s) required":"No saved stops for this day"}</span></div>
     <div className="ops-daily-stats">
      <div><small>Completion</small><strong>{dayReady?pct(data.totals.completion_percent):"—"}</strong></div>
      <div><small>Missed stops</small><strong>{fmt(data.totals.incomplete_stops)}</strong></div>
      <div><small>Daily supervisor reviews (overall or contract below {reviewThreshold}%)</small><strong>{qualityHeld?"Held":below.length}</strong></div>
      <div><small>Supervisor emails missing</small><strong>{missing.length}</strong></div>
     </div>
     {!dayReady?<p className="ops-summary">No saved loads exist for this operating day. Do not send the daily report until the FourKites file has been fully imported and verified.</p>:missing.length>0?<p className="ops-summary">Recipient check: {missing.map(r=>r.supervisor).join(", ")} {missing.length===1?"does":"do"} not have an active matching address in the directory. Confirm before turning on distribution.</p>:<p className="ops-summary">Daily distribution addresses matched for the selected day. Verify report completeness before any automatic sending.</p>}
     {dayReady&&excludedDaily.length>0&&<p className="ops-summary">Tonya Capps-Owens is included in performance totals but excluded from ALL daily email distribution. Her individually assigned trips are reserved for her separate Monday-only report.</p>}
    </section>
    {dayReady&&!qualityHeld&&<section className="panel">
     <div className="panel-heading"><div><h2>Company-wide report preview</h2><span>To: {generalTo.length} unique addresses · CC: {generalCc.length} · BCC: {generalBcc.length} · same report every day</span></div><button className="hub-secondary-link" onClick={()=>void copy(companyBody)}>Copy preview</button></div>
     <pre className="ops-daily-preview">{companyBody}</pre>
    </section>}
    <section className="panel">
     <div className="panel-heading"><div><h2>Individual reviews — overall or any contract below {reviewThreshold}%</h2><span>All assigned contracts included. Daily recipients: supervisor and approved oversight contacts; Tonya excluded.</span></div></div>
     {qualityHeld?<p className="ops-summary">Individual review previews are withheld while the company report is under investigation.</p>:!below.length?<p className="ops-summary">{dayReady?`No eligible supervisor has an overall or individual contract below ${reviewThreshold}% for this day.`:"No completed daily report to evaluate yet."}</p>:below.map(r=>{
       const recipient=lookup(r.supervisor||"");
       const to=distinct([...(recipient?[recipient.email]:[]),...oversight]);
       const failing=failingBySupervisor.get(clean(r.supervisor||""))||[];
       const reason=Number(r.completion_percent)<reviewThreshold/100?`Overall below ${reviewThreshold}%`:`Contract below ${reviewThreshold}%: ${failing.map(c=>c.contract_number||"Unknown").join(", ")}`;
       return <details className="ops-daily-individual" key={r.supervisor}><summary><strong>{r.supervisor}</strong><span>{pct(r.completion_percent)} overall · {reason} · {fmt(r.incomplete_stops)} missed · {recipient?recipient.email:"ADDRESS MISSING"}</span></summary>
        <div className="ops-daily-individual-content"><p><strong>To:</strong> {to.join("; ")}</p><pre className="ops-daily-preview">{individualBody(r)}</pre><button className="hub-secondary-link" onClick={()=>void copy(individualBody(r))}>Copy individual preview</button></div></details>;
     })}
    </section>
    <section className="panel">
     <div className="panel-heading"><div><h2>Actual email delivery history</h2><span>Microsoft 365 send results only · operating day {formatDate(day)}</span></div><span>{deliveries.length} recorded recipient(s)</span></div>
     {!deliveries.length?<p className="ops-summary"><strong>No delivery records for this operating day.</strong> This does not establish whether the Microsoft 365 connection is active. Previewing or copying reports does not count as sending.</p>:
      <div className="table-scroll"><table className="data-table"><thead><tr><th>Report</th><th>Supervisor</th><th>Recipient</th><th>Status</th><th>Recorded</th></tr></thead><tbody>{deliveries.map(item=><tr key={item.id}><td>{item.report_type==="company"?"Company-wide":"Individual"}</td><td>{item.supervisor||"—"}</td><td>{item.recipient_email}</td><td><strong>{item.status.toUpperCase()}</strong>{item.error_message&&<small style={{display:"block"}}>{item.error_message}</small>}</td><td>{new Date(item.sent_at||item.attempted_at).toLocaleString("en-US",{timeZone:"America/New_York"})}</td></tr>)}</tbody></table></div>}
    </section>
   </>}
 </main>;
}
