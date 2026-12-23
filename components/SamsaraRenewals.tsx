"use client";
import { useEffect, useMemo, useState, type FormEvent, type ChangeEvent } from "react";
import { SamsaraPrintSummary } from "./RenewalPrintSummary";
import { supabase } from "@/lib/supabase";
import { type SamsaraContract, type SamsaraLine, type SamsaraAsset, compareLines, pretaxMonthly, renewalAlerts, daysTo, deviceConnectionReview, moneyOrUnknown, samsaraMoney, todayISO } from "@/lib/samsara-renewals";
const blank = (): SamsaraContract => ({order_ref:"",label:"",quote_number:null,kind:"renewal",state:"review",issued_on:null,starts_on:null,renews_on:null,date_confirmed:false,term_months:12,recurring_invoice:null,first_invoice:null,previous_order_ref:null,source_file:null,notes:null,lines:[]});
const newLine=():SamsaraLine=>({sku:"",name:"",quantity:0,monthly_rate:null});
const labels={active:"Included in estimate",review:"Review / pending",historical:"Historical"};
const displayDate=(v: string|null)=>v ? new Date(v+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):"Not confirmed";
const alertText=(c:SamsaraContract)=> {const d=daysTo(c.renews_on!);return d<0?"Past scheduled expiration":d===0?"Expires today":d+" days remaining";};
const money=samsaraMoney.format.bind(samsaraMoney);
export default function SamsaraRenewals({contracts,onChanged,loadError}:{contracts:SamsaraContract[];onChanged:()=>Promise<void>;loadError:string}){
  const [view,setView]=useState<"renewals"|"licenses"|"assets"|"documents">("renewals");
  const [selected,setSelected]=useState("");
  const [previous,setPrevious]=useState("");
  const [draft,setDraft]=useState<SamsaraContract|null>(null);
  const [editing,setEditing]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [assetList,setAssetList]=useState<SamsaraAsset[]>([]);
  const [assetsLoading,setAssetsLoading]=useState(false);
  const [assetSearch,setAssetSearch]=useState("");
  const [assetKind,setAssetKind]=useState("all");
  const [assetPage,setAssetPage]=useState(0);
  const [snapshotDate,setSnapshotDate]=useState("");
  const [idleDays,setIdleDays]=useState(60);
  const [assetReviewFilter,setAssetReviewFilter]=useState("all");
  const active=contracts.filter(c=>c.state==="active");
  const alerts=renewalAlerts(contracts);
  const current=contracts.find(c=>c.order_ref===selected);
  const prior=contracts.find(c=>c.order_ref===previous);
  const differences=current&&prior?compareLines(prior,current):[];
  const known=active.filter(c=>pretaxMonthly(c)!==null && (!c.starts_on||c.starts_on<=todayISO()) && (!c.renews_on||c.renews_on>todayISO()));
  const monthly=known.reduce((s,c)=>s+(pretaxMonthly(c)??0),0);
  const quoteMonthly=known.filter(c=>c.recurring_invoice!==null).reduce((s,c)=>s+Number(c.recurring_invoice),0);
  const review=useMemo(()=>deviceConnectionReview(assetList,idleDays),[assetList,idleDays]);
  const staleSet=useMemo(()=>new Set(review.stale.map(a=>a.serial)),[review]);
  const missingSet=useMemo(()=>new Set(review.missing.map(a=>a.serial)),[review]);
  const olderSet=useMemo(()=>new Set(review.older.map(a=>a.serial)),[review]);
  const assetMatches=useMemo(()=>assetList.filter(a=>(assetKind==="all"||a.category===assetKind)&&(assetReviewFilter==="all"||assetReviewFilter==="stale"&&staleSet.has(a.serial)||assetReviewFilter==="missing"&&missingSet.has(a.serial)||assetReviewFilter==="older"&&olderSet.has(a.serial))&&[a.serial,a.model,a.asset_name,a.order_ref].some(v=>String(v||"").toLowerCase().includes(assetSearch.toLowerCase().trim()))),[assetList,assetKind,assetSearch,assetReviewFilter,staleSet,missingSet,olderSet]);
  const reviewLabel=(a:SamsaraAsset)=>staleSet.has(a.serial)?idleDays+"+ days since reported connection":missingSet.has(a.serial)?"Missing / invalid connection date":olderSet.has(a.serial)?"Historical / not in latest dated observations":"Recent reported connection";
  const knownRate=(sku:string)=>{const rates=[...new Set(known.flatMap(c=>c.lines.filter(l=>l.sku===sku&&l.monthly_rate!==null).map(l=>Number(l.monthly_rate))))];return rates.length===1?rates[0]:null;};
  const camRate=knownRate("LIC-CM2-ENT"),vgRate=knownRate("LIC-VG-ENT");
  const staleCam=review.stale.filter(a=>a.category==="camera").length,staleVG=review.stale.filter(a=>a.category==="vehicle_gateway").length;
  const illustrative=review.fresh&&camRate!==null&&vgRate!==null?(staleCam*camRate+staleVG*vgRate)*12:null;
  function exportReview(){
    const quote=(v:unknown)=>{let str=String(v??"");if(/^[=+@-]/.test(str)||/^\s+[=+@-]/.test(str))str="'"+str;return '"'+str.replaceAll('"','""')+'"';};
    const rows=[["Serial","Model","Type","Asset","Last reported connection","Observation date","Order","Review reason"],...assetMatches.map(a=>[a.serial,a.model,a.category,a.asset_name,a.last_connected,a.observed_on,a.order_ref,reviewLabel(a)])];
    const blob=new Blob([rows.map(r=>r.map(quote).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="samsara-device-review-"+todayISO()+".csv";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const assetCounts=useMemo(()=>assetList.reduce((acc,a)=>({...acc,[a.category]:(acc[a.category]||0)+1}),{} as Record<string,number>),[assetList]);
  useEffect(()=>{if(view!=="assets")return;let mounted=true;async function load(){setAssetsLoading(true);const rows:SamsaraAsset[]=[];for(let offset=0;;offset+=500){const {data,error:e}=await supabase.from("tech_samsara_assets").select("*").order("serial").range(offset,offset+499);if(e){if(mounted){setError(e.message);setAssetsLoading(false);}return;}rows.push(...(data||[]) as SamsaraAsset[]);if(!data||data.length<500)break;}if(mounted){setAssetList(rows);setAssetsLoading(false);}}void load();return()=>{mounted=false;};},[view,message]);
  function choose(c:SamsaraContract){setSelected(c.order_ref);setPrevious(c.previous_order_ref||"");setView("renewals");}
  function edit(c:SamsaraContract){setDraft({...c,lines:c.lines.map(l=>({...l}))});setEditing(true);setError("");setMessage("");setView("renewals");}
  function updateLine(i:number,change:Partial<SamsaraLine>){setDraft(d=>d?{...d,lines:d.lines.map((l,k)=>k===i?{...l,...change}:l)}:null);}
  async function save(e:FormEvent){e.preventDefault();if(!draft)return;setError("");setMessage("");
    if(!draft.order_ref.trim()||!draft.label.trim()||!draft.lines.length||draft.lines.some(l=>!l.sku.trim()||!l.name.trim()||!Number.isInteger(l.quantity)||l.quantity<0||l.monthly_rate!==null&&(!Number.isFinite(l.monthly_rate)||l.monthly_rate<0))||new Set(draft.lines.map(l=>l.sku.trim().toUpperCase())).size!==draft.lines.length){setError("Enter a unique SKU, description and valid quantity/rate for every line.");return;}
    if(draft.state==="active"&&(!draft.starts_on||!draft.renews_on||!draft.term_months||draft.recurring_invoice===null||draft.lines.some(l=>l.monthly_rate===null))){setError("To include a contract in the estimate, enter its estimated or confirmed term dates, rates and recurring invoice amount. Otherwise keep it in Review.");return;}
    setBusy(true);
    const payload={...draft,order_ref:draft.order_ref.trim(),label:draft.label.trim(),lines:draft.lines.map(l=>({...l,sku:l.sku.trim().toUpperCase(),name:l.name.trim()})),updated_at:new Date().toISOString()};
    const result=editing?await supabase.from("tech_samsara_contracts").update(payload).eq("order_ref",draft.order_ref).select("order_ref"):await supabase.from("tech_samsara_contracts").insert(payload).select("order_ref");
    setBusy(false);if(result.error||!result.data?.length){setError(result.error?.message||"No contract was saved. Check access.");return;}
    setMessage("Contract saved.");setDraft(null);setSelected(payload.order_ref);setPrevious(payload.previous_order_ref||"");await onChanged();
  }
  async function importAssets(e:ChangeEvent<HTMLInputElement>){const file=e.target.files?.[0];e.target.value="";if(!file)return;setError("");setMessage("");setBusy(true);
    try{
      if(file.size>20*1024*1024)throw new Error("Choose an export smaller than 20 MB.");
      const xlsx=await import("xlsx");const wb=xlsx.read(await file.arrayBuffer(),{type:"array",cellDates:true});
      const rows=xlsx.utils.sheet_to_json<Record<string,unknown>>(wb.Sheets[wb.SheetNames[0]],{defval:""});
      if(!rows.length||!("Gateway Serial" in rows[0])||!("Camera Serial" in rows[0]))throw new Error("Choose a Samsara Dashboard Devices export with Gateway Serial and Camera Serial columns.");
      const date=(v:unknown)=>{if(v instanceof Date&&!isNaN(v.getTime()))return v.toISOString().slice(0,10);const s=String(v||"");const dt=new Date(s);return s&&!isNaN(dt.getTime())?dt.toISOString().slice(0,10):null;};
      if(!snapshotDate||snapshotDate>todayISO())throw new Error("Enter the actual dashboard export date (not the import date).");
      const records=new Map<string,SamsaraAsset>();const observed=snapshotDate;
      const existing=new Map(assetList.map(a=>[a.serial,a]));
      for(const r of rows){for(const isCamera of [false,true]){
        const serial=String(r[isCamera?"Camera Serial":"Gateway Serial"]||"").trim();const model=String(r[isCamera?"Camera":"Gateway"]||"").trim();
        if(!serial||!model||/^(n\/a|none|-)$/i.test(serial)||/^(n\/a|none|-)$/i.test(model))continue;
        const old=existing.get(serial);
        if(old?.activation_status==="Seen in dashboard export"&&old.observed_on&&old.observed_on>observed)continue;
        records.set(serial,{serial,model,category:isCamera?"camera":/^AG/i.test(model)?"asset_gateway":"vehicle_gateway",asset_name:String(r.Name||"")||null,activation_status:"Seen in dashboard export",last_connected:date(r["Last Connected"]),observed_on:observed,order_ref:old?.order_ref||null,source_file:file.name});
      }}
      if(!records.size)throw new Error("No device serials found.");
      if(!window.confirm("Import "+records.size+" device records dated "+observed+" from "+file.name+"? Existing serials will be refreshed; absent devices will remain as historical observations."))return;
      const list=[...records.values()];for(let i=0;i<list.length;i+=250){const {error:e}=await supabase.from("tech_samsara_assets").upsert(list.slice(i,i+250),{onConflict:"serial"});if(e)throw e;}
      setMessage("Imported "+list.length+" device observations. Check Last connected before treating a device as in use.");
    }catch(e){setError(e instanceof Error?e.message:String((e as {message?:string})?.message||e));}finally{setBusy(false);}
  }
  return <section className="invoice-tracker" aria-label="Samsara contracts and assets">
    {loadError&&<div className="alert alert-error">{loadError}</div>}
    {error&&<div className="alert alert-error" role="alert">{error}</div>}{message&&<div className="invoice-notice" role="status">{message}</div>}
    <div className="invoice-metrics">
      <article><span>Known monthly licensing</span><strong>{money(monthly)}</strong><small>Before tax · included, current contracts only</small></article>
      <article><span>Estimated recurring invoices</span><strong>{money(quoteMonthly)}</strong><small>Quoted monthly amounts including estimated tax</small></article>
      <article><span>Known annualized licensing</span><strong>{money(monthly*12)}</strong><small>Run rate, not actual invoices paid</small></article>
      <article className={alerts.length?"is-overdue":""}><span>Renewals needing attention</span><strong>{alerts.length}</strong><small>Within 90 days or past scheduled expiration</small></article>
    </div>
    <div className="invoice-actions"><div className="invoice-import-actions">{(["renewals","licenses","assets","documents"] as const).map(v=><button key={v} className={view===v?"primary-link":"secondary-link"} type="button" onClick={()=>{setView(v);setError("");}}>{v[0].toUpperCase()+v.slice(1)}</button>)}</div><button className="primary-link" onClick={()=>{setDraft(blank());setEditing(false);setView("renewals");setMessage("");setError("");}}>＋ Add contract</button></div>
    {alerts.length>0&&<section className="invoice-reminders"><h2>Renewals coming up</h2><ul className="invoice-reminder-list">{alerts.map(c=><li key={c.order_ref}><div><strong>{c.label}</strong><span>{c.order_ref} · {c.date_confirmed?"Confirmed expiration":"Estimated expiration"}</span></div><div><strong>{displayDate(c.renews_on)}</strong><span>{alertText(c)}</span></div><button className="text-button" onClick={()=>choose(c)}>View</button></li>)}</ul></section>}
    {view==="renewals"&&<>
      {draft&&<form className="invoice-form" onSubmit={save}><div className="invoice-form-heading"><h2>{editing?"Edit contract":"New contract"}</h2><button type="button" className="text-button" onClick={()=>setDraft(null)}>Cancel</button></div><div className="invoice-form-grid">
      <label>Order / contract reference<input required disabled={editing} value={draft.order_ref} onChange={e=>setDraft({...draft,order_ref:e.target.value})}/></label>
      <label>Label<input required value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}/></label>
      <label>Quote number<input value={draft.quote_number||""} onChange={e=>setDraft({...draft,quote_number:e.target.value||null})}/></label>
      <label>Type<select value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value as SamsaraContract["kind"]})}><option value="renewal">Renewal</option><option value="add_on">Add-on</option></select></label>
      <label>Estimate status<select value={draft.state} onChange={e=>setDraft({...draft,state:e.target.value as SamsaraContract["state"]})}>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
      <label>Issued date<input type="date" value={draft.issued_on||""} onChange={e=>setDraft({...draft,issued_on:e.target.value||null})}/></label>
      <label>Term begins<input type="date" value={draft.starts_on||""} onChange={e=>setDraft({...draft,starts_on:e.target.value||null})}/></label>
      <label>Next expiration / renewal<input type="date" value={draft.renews_on||""} onChange={e=>setDraft({...draft,renews_on:e.target.value||null})}/></label>
      <label>Date confidence<select value={draft.date_confirmed?"confirmed":"estimated"} onChange={e=>setDraft({...draft,date_confirmed:e.target.value==="confirmed"})}><option value="estimated">Estimated / verify</option><option value="confirmed">Confirmed expiration</option></select></label>
      <label>Term months<input type="number" min={1} max={120} value={draft.term_months??""} onChange={e=>setDraft({...draft,term_months:e.target.value?Number(e.target.value):null})}/></label>
      <label>Recurring invoice (quoted, tax incl.)<input type="number" min={0} step=".01" value={draft.recurring_invoice??""} onChange={e=>setDraft({...draft,recurring_invoice:e.target.value?Number(e.target.value):null})}/></label>
      <label>First invoice (quoted, tax incl.)<input type="number" min={0} step=".01" value={draft.first_invoice??""} onChange={e=>setDraft({...draft,first_invoice:e.target.value?Number(e.target.value):null})}/></label>
      <label>Previous comparable contract<select value={draft.previous_order_ref||""} onChange={e=>setDraft({...draft,previous_order_ref:e.target.value||null})}><option value="">Not yet matched</option>{contracts.filter(c=>c.order_ref!==draft.order_ref).map(c=><option key={c.order_ref} value={c.order_ref}>{c.label} ({c.order_ref})</option>)}</select></label>
      <label>Source document reference<input value={draft.source_file||""} onChange={e=>setDraft({...draft,source_file:e.target.value||null})}/></label>
      <label className="invoice-notes-field">Notes / reconciliation<textarea value={draft.notes||""} onChange={e=>setDraft({...draft,notes:e.target.value||null})}/></label></div>
      <h3>License lines</h3>{draft.lines.map((l,i)=><div className="invoice-form-grid" key={i}><label>SKU<input required value={l.sku} onChange={e=>updateLine(i,{sku:e.target.value})}/></label><label>License<input required value={l.name} onChange={e=>updateLine(i,{name:e.target.value})}/></label><label>Quantity<input required type="number" min={0} value={l.quantity} onChange={e=>updateLine(i,{quantity:Number(e.target.value)})}/></label><label>Monthly unit rate<input type="number" min={0} step=".01" value={l.monthly_rate??""} placeholder="Unknown if blank" onChange={e=>updateLine(i,{monthly_rate:e.target.value?Number(e.target.value):null})}/></label><button type="button" className="text-button" onClick={()=>setDraft({...draft,lines:draft.lines.filter((_,j)=>i!==j)})}>Remove line</button></div>)}<div className="invoice-form-footer"><button type="button" className="secondary-link" onClick={()=>setDraft({...draft,lines:[...draft.lines,newLine()]})}>＋ License line</button><button className="primary-link" disabled={busy}>{busy?"Saving…":"Save contract"}</button></div></form>}
      <section className="invoice-breakdown"><h2>Contract register</h2><div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th>Renewal / order</th><th>Expiration</th><th>Monthly licensing</th><th>Quoted invoice</th><th>Status</th><th>Actions</th></tr></thead><tbody>{contracts.map(c=><tr key={c.order_ref}><td><strong>{c.label}</strong><br/>{c.order_ref} {c.quote_number&&" · "+c.quote_number}</td><td>{displayDate(c.renews_on)}<br/>{c.renews_on&&(c.date_confirmed?"Confirmed":"Estimated / verify")}</td><td>{moneyOrUnknown(pretaxMonthly(c))}</td><td>{moneyOrUnknown(c.recurring_invoice)}</td><td>{labels[c.state]}</td><td><button className="text-button" onClick={()=>choose(c)}>Compare</button> <button className="text-button" onClick={()=>edit(c)}>Edit</button></td></tr>)}</tbody></table></div></section>
      {current&&<section className="invoice-breakdown"><div className="invoice-actions"><h2>Compare renewal</h2><SamsaraPrintSummary current={current} prior={prior}/></div><p>{current.label} · {current.order_ref}</p><label>Previous order<select value={previous} onChange={e=>setPrevious(e.target.value)}><option value="">Select comparable order</option>{contracts.filter(c=>c.order_ref!==selected).map(c=><option key={c.order_ref} value={c.order_ref}>{c.label} · {c.order_ref}</option>)}</select></label><p>{current.notes}</p>{prior?<><div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th>License</th><th>Old qty</th><th>New qty</th><th>Qty change</th><th>Old rate</th><th>New rate</th><th>Rate change</th><th>Monthly change</th></tr></thead><tbody>{differences.map(d=><tr key={d.sku}><td>{d.name}<br/>{d.sku}</td><td>{d.oldQuantity}</td><td>{d.newQuantity}</td><td>{d.quantityDelta>0?"+":""}{d.quantityDelta}</td><td>{moneyOrUnknown(d.oldRate)}</td><td>{moneyOrUnknown(d.newRate)}</td><td>{moneyOrUnknown(d.rateDelta)}</td><td>{moneyOrUnknown(d.monthlyDelta)}</td></tr>)}</tbody></table></div><p>Monthly quantity effect at the new known rates: {money(differences.reduce((s,d)=>s+(d.quantityEffect??0),0))}{differences.some(d=>d.quantityEffect===null)?" (partial; a missing rate prevents a full calculation)":""}. Full price changes are only shown when both rates are documented. An absent line means not listed on that order, not necessarily cancelled.</p></>:<p>Choose the matching prior contract or order to compare.</p>}</section>}
    </>}
    {view==="licenses"&&<section className="invoice-breakdown"><h2>License pricing history</h2><div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th>Order</th><th>Issued</th><th>SKU / license</th><th>Quantity</th><th>Monthly rate</th><th>Monthly subtotal</th><th>Status</th></tr></thead><tbody>{contracts.flatMap(c=>c.lines.map(l=><tr key={c.order_ref+l.sku}><td>{c.order_ref}</td><td>{displayDate(c.issued_on)}</td><td>{l.sku}<br/>{l.name}</td><td>{l.quantity}</td><td>{moneyOrUnknown(l.monthly_rate)}</td><td>{moneyOrUnknown(l.monthly_rate===null?null:l.quantity*Number(l.monthly_rate))}</td><td>{labels[c.state]}</td></tr>))}</tbody></table></div></section>}
    {view==="assets"&&<section className="invoice-breakdown"><h2>Device inventory &amp; license review</h2><p>These are historical observations, not a live Samsara connection. A device's existence or activation does not prove it currently consumes a license. Connection time may be reported for the vehicle rather than each device, particularly cameras.</p>
    <div className="invoice-reminders"><h2>Find devices to investigate before renewal</h2><p>{review.snapshot?"Latest explicitly dated dashboard observations: "+displayDate(review.snapshot)+(review.fresh?"":" — more than 30 days old; refresh before using for renewal decisions."):"Upload a current Dashboard Devices export with its actual snapshot date. The original historical files do not establish present device usage."}</p>
    <div className="invoice-form-grid"><label>Days without a reported connection<select value={idleDays} onChange={e=>{setIdleDays(Number(e.target.value));setAssetPage(0);}}>{[30,60,90].map(n=><option key={n} value={n}>{n} days</option>)}</select></label><label>Review filter<select value={assetReviewFilter} onChange={e=>{setAssetReviewFilter(e.target.value);setAssetPage(0);}}><option value="all">All recorded devices</option><option value="stale">No reported connection in {idleDays}+ days</option><option value="missing">Missing / invalid connection date</option><option value="older">Historical / absent from latest dated observations</option></select></label></div>
    <div className="invoice-metrics"><article><span>Latest dated observations</span><strong>{assetsLoading?"—":review.latest.length}</strong><small>Not a verified full fleet export</small></article><article><span>Review candidates</span><strong>{!review.snapshot||assetsLoading?"—":review.stale.length}</strong><small>{idleDays}+ days by reported connection date</small></article><article><span>Missing connection date</span><strong>{!review.snapshot||assetsLoading?"—":review.missing.length}</strong><small>Verify status separately</small></article><article><span>Illustrative annual cost</span><strong>{illustrative===null||assetsLoading?"—":money(illustrative)}</strong><small>Flagged cameras and gateways at known rates; not verified savings</small></article></div>
    <p>Confirm device/vehicle status, separately billed licenses, contract allocation and cancellation rights before counting savings. The scenario uses only cameras and vehicle gateways in recent dated observations, excludes add-ons and missing connection dates, and assumes each flagged device has one removable license at the known rate. No automatic cancellations or changes to invoice totals.</p>
    <div className="invoice-actions"><button className="secondary-link" type="button" onClick={exportReview} disabled={assetsLoading||!assetMatches.length}>Download filtered review CSV</button></div></div><div className="invoice-metrics">{Object.entries(assetCounts).map(([k,n])=><article key={k}><span>{k.replaceAll("_"," ")}</span><strong>{n}</strong><small>Unique recorded serials</small></article>)}</div><div className="invoice-filters"><input aria-label="Search serial, device, vehicle or order" placeholder="Search serial, asset, model, order" value={assetSearch} onChange={e=>{setAssetSearch(e.target.value);setAssetPage(0);}}/><select aria-label="Asset type" value={assetKind} onChange={e=>{setAssetKind(e.target.value);setAssetPage(0);}}><option value="all">All types</option><option value="camera">Cameras</option><option value="vehicle_gateway">Vehicle gateways</option><option value="asset_gateway">Asset gateways</option></select><label>Actual export date<input type="date" max={todayISO()} value={snapshotDate} onChange={e=>setSnapshotDate(e.target.value)}/></label><label>Refresh from Dashboard Devices export<input type="file" accept=".xlsx,.csv" disabled={busy||assetsLoading||!snapshotDate} onChange={importAssets}/></label></div>{assetsLoading?<p>Loading device records…</p>:<><div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th>Serial</th><th>Model</th><th>Asset</th><th>Status at observation</th><th>Last connected</th><th>Observed</th><th>Order</th><th>Review status</th></tr></thead><tbody>{assetMatches.slice(assetPage*50,assetPage*50+50).map(a=><tr key={a.serial}><td>{a.serial}</td><td>{a.model}</td><td>{a.asset_name||"—"}</td><td>{a.activation_status||"Unknown"}</td><td>{displayDate(a.last_connected)}</td><td>{displayDate(a.observed_on)}</td><td>{a.order_ref||"—"}</td><td>{reviewLabel(a)}</td></tr>)}</tbody></table></div><div className="invoice-actions"><button type="button" disabled={assetPage===0} onClick={()=>setAssetPage(p=>p-1)}>Previous</button><span>{assetMatches.length?assetPage*50+1:0}–{Math.min(assetMatches.length,(assetPage+1)*50)} of {assetMatches.length}</span><button type="button" disabled={(assetPage+1)*50>=assetMatches.length} onClick={()=>setAssetPage(p=>p+1)}>Next</button></div></>}</section>}
    {view==="documents"&&<section className="invoice-breakdown"><h2>Source document index</h2><p>Original file references are recorded with each order. Files themselves are not stored in this register.</p><div className="invoice-table-wrap"><table className="invoice-table"><thead><tr><th>Order</th><th>Source document(s)</th><th>Review notes</th></tr></thead><tbody>{contracts.map(c=><tr key={c.order_ref}><td>{c.order_ref}</td><td>{c.source_file||"Not available"}</td><td>{c.notes||"—"}</td></tr>)}</tbody></table></div></section>}
  </section>;
}
