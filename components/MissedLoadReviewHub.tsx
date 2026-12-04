"use client";
import {Fragment,useCallback,useEffect,useMemo,useRef,useState} from "react";
import Link from "next/link";
import {supabase} from "@/lib/supabase";
import {useAccessRole} from "@/components/AccessRole";
import {normalizeTripContract} from "@/components/WeeklyUnassignedTrips";
import type {OperationalNote} from "@/components/ContractOperationalNotes";

type Load={operating_date:string;contract_number:string|null;trip_number:string|null;load_number:string;supervisors:string[]|null;incomplete_stops:number};
export type MissedLoadReview={id:string;operating_date:string;contract_number:string;trip_number:string;load_number:string;reason:string;explanation:string;source:string;reported_by:string;recorded_by_email:string;review_status:string;ticket_status:string;updated_at:string};
const reasons=["Driver late","Mechanical breakdown","USPS delay","Waiting on USPS","Traffic or weather","Missed stop / route issue","Other","Driver Name Change","Incorrect Times","Incorrect Frequency","Incorrect NASS Code","Incorrect Contract/Trip Assignment"];
const corrections=new Set(["Driver Name Change","Incorrect Times","Incorrect Frequency","Incorrect NASS Code","Incorrect Contract/Trip Assignment"]);
const key=(x:Load|MissedLoadReview)=>[x.operating_date,normalizeTripContract(x.contract_number||""),(x.trip_number||"").trim(),x.load_number.trim()].join("|");
const labels:Record<string,string>={needs_review:"Not reviewed",reviewed:"IT Reviewed",follow_up:"Needs follow-up",not_needed:"Not needed",needs_ticket:"Ticket needed",ticket_sent:"Ticket sent",resolved:"Correction resolved"};
const sources:Record<string,string>={phone:"Phone",text:"Text",email:"Email",in_person:"In person",other:"Other",supervisor_portal:"Supervisor portal"};
type Draft={reason:string;explanation:string;source:string;reported_by:string;review_status:string;ticket_status:string};
const fresh=(r?:MissedLoadReview):Draft=>({reason:r?.reason||"Driver late",explanation:r?.explanation||"",source:r?.source||"phone",reported_by:r?.reported_by||"",review_status:r?.review_status||"needs_review",ticket_status:r?.ticket_status||"not_needed"});
export default function MissedLoadReviewHub(){
 const role=useAccessRole(),canEdit=role==="admin"||role==="uploader",canView=canEdit||role==="viewer";
 const [start,setStart]=useState(()=>{const d=new Date();d.setDate(d.getDate()-6);return d.toISOString().slice(0,10)}),[end,setEnd]=useState(()=>new Date().toISOString().slice(0,10));
 const [loads,setLoads]=useState<Load[]>([]),[reviews,setReviews]=useState<MissedLoadReview[]>([]),[existingNotes,setExistingNotes]=useState<OperationalNote[]>([]);
 const [error,setError]=useState(""),[notice,setNotice]=useState(""),[loading,setLoading]=useState(false),[saving,setSaving]=useState(false);
 const [contract,setContract]=useState(""),[supervisor,setSupervisor]=useState(""),[reasonFilter,setReasonFilter]=useState(""),[status,setStatus]=useState(""),[sort,setSort]=useState("date");
 const [tripFilter,setTripFilter]=useState("");
 useEffect(()=>{
   const params=new URLSearchParams(window.location.search);
   const linkedContract=params.get("contract")||"";
   const linkedTrip=params.get("trip")||"";
   const linkedStart=params.get("start")||"";
   const linkedEnd=params.get("end")||"";
   if(linkedContract)setContract(normalizeTripContract(linkedContract));
   if(linkedTrip)setTripFilter(linkedTrip);
   if(/^\d{4}-\d{2}-\d{2}$/.test(linkedStart))setStart(linkedStart);
   if(/^\d{4}-\d{2}-\d{2}$/.test(linkedEnd))setEnd(linkedEnd);
 },[]);
 const [selected,setSelected]=useState(""),[draft,setDraft]=useState<Draft>(fresh()),[events,setEvents]=useState<{changed_at:string;changed_by_email:string;event_type:string}[]>([]);
 const [saveStatus,setSaveStatus]=useState<"idle"|"unsaved"|"saving"|"saved"|"error">("idle");
 const [prefilledFromTrip,setPrefilledFromTrip]=useState(false);
 const lastSaved=useRef("");
 const saveTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const loadData=useCallback(async()=>{
  if(!canView)return;
  if(start>end){setError("The start date must be before the end date.");return;}
  setLoading(true);setError("");
  try{
   const all:Load[]=[];
   for(let offset=0;offset<10000;offset+=1000){
    const res=await supabase.from("usps_loads").select("operating_date,contract_number,trip_number,load_number,supervisors,incomplete_stops").gte("operating_date",start).lte("operating_date",end).gt("incomplete_stops",0).order("operating_date",{ascending:false}).order("load_number").range(offset,offset+999);
    if(res.error)throw res.error;
    all.push(...(res.data||[]) as Load[]);
    if((res.data||[]).length<1000)break;
    if(offset===9000)throw Error("Too many missed loads. Select a shorter date range.");
   }
   const result=await supabase.from("missed_load_reviews").select("*").gte("operating_date",start).lte("operating_date",end).limit(10000);
   if(result.error)throw result.error;
   setLoads(all.filter(l=>!(normalizeTripContract(l.contract_number||"")==="3773G"&&l.operating_date>"2026-11-13")));
   setReviews((result.data||[]) as MissedLoadReview[]);
   const notes:OperationalNote[]=[];
   for(let offset=0;offset<10000;offset+=1000){
     const q=await supabase.from("operational_notes")
       .select("id,contract_number,trip_number,status,note,requested_on,effective_start,effective_end,created_at")
       .or(`effective_end.is.null,effective_end.gte.${start}`)
       .order("effective_start",{ascending:false}).range(offset,offset+999);
     if(q.error)throw q.error;
     notes.push(...(q.data||[]) as OperationalNote[]);
     if((q.data||[]).length<1000)break;
     if(offset===9000)throw Error("Select a shorter date range to load existing trip comments.");
   }
   setExistingNotes(notes);
  }catch(e){setError(e instanceof Error?e.message:String(e))}
  setLoading(false);
 },[start,end,canView]);
 useEffect(()=>{void loadData()},[loadData]);
 const byKey=useMemo(()=>new Map(reviews.map(r=>[key(r),r])),[reviews]);
 const contextNotes=useCallback((l:Load)=>existingNotes.filter(n=>
   normalizeTripContract(n.contract_number)===normalizeTripContract(l.contract_number||"")
   &&(!n.trip_number?.trim()||n.trip_number.trim()===(l.trip_number||"").trim())
   &&(!n.effective_end||n.effective_end>=l.operating_date)
 ),[existingNotes]);
 const matchingNotes=useCallback((l:Load)=>contextNotes(l).filter(n=>n.effective_start<=l.operating_date),[contextNotes]);
 const grouped=useMemo(()=>{const map=new Map<string,Load>();loads.forEach(l=>{const id=key(l),old=map.get(id);if(old)old.incomplete_stops+=Number(l.incomplete_stops||0);else map.set(id,{...l,contract_number:normalizeTripContract(l.contract_number||""),supervisors:l.supervisors||[]})});return [...map.values()]},[loads]);
 const allContracts=[...new Set(grouped.map(l=>l.contract_number||""))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
 const allSupervisors=[...new Set(grouped.flatMap(l=>l.supervisors||[]))].sort();
 const waitingOnUsps=(l:Load)=>{
    const saved=byKey.get(key(l));
    if(saved)return saved.reason==="Waiting on USPS";
    return matchingNotes(l).some(n=>Boolean(n.trip_number?.trim())&&n.status==="waiting_on_usps");
 };
 const needsExplanation=(l:Load)=>!byKey.has(key(l))&&!waitingOnUsps(l);
 const shown=grouped.filter(l=>{const r=byKey.get(key(l));return (!contract||l.contract_number===contract)&&(!supervisor||(l.supervisors||[]).includes(supervisor))&&(!tripFilter||(l.trip_number||"").trim()===tripFilter.trim())&&(!reasonFilter||(reasonFilter==="unexplained"?needsExplanation(l):r?.reason===reasonFilter))&&(!status||(status==="unexplained"?needsExplanation(l):status==="existing_note"?contextNotes(l).length>0:status==="waiting_usps"?waitingOnUsps(l):status.startsWith("ticket:")?r?.ticket_status===status.slice(7):r?.review_status===status))}).sort((a,b)=>sort==="missed"?b.incomplete_stops-a.incomplete_stops:sort==="contract"?(a.contract_number||"").localeCompare(b.contract_number||"",undefined,{numeric:true}):b.operating_date.localeCompare(a.operating_date));
 const waitingCount=shown.filter(waitingOnUsps).length;
 const waitingMissed=shown.filter(waitingOnUsps).reduce((sum,l)=>sum+l.incomplete_stops,0);
 const current=grouped.find(l=>key(l)===selected),review=current?byKey.get(key(current)):undefined;
 const relatedNotes=current?contextNotes(current):[];
 async function choose(l:Load){
  if(saving)return;
  if(saveTimer.current){clearTimeout(saveTimer.current);saveTimer.current=null;}
  if(current&&draft.explanation.trim()&&JSON.stringify(draft)!==lastSaved.current){const ok=await persist(current,review,draft);if(!ok)return;}
  if(selected===key(l)){setSelected("");setSaveStatus("idle");setPrefilledFromTrip(false);return;}
  const next=byKey.get(key(l)),initial=fresh(next);
  const note=!next?matchingNotes(l).find(n=>Boolean(n.trip_number?.trim())&&n.status==="waiting_on_usps"&&n.note.trim()):undefined;
  if(note){
    initial.reason="Waiting on USPS";
    initial.explanation=note.note.trim();
    initial.source="other";
    initial.reported_by="Existing contract/trip note";
  }
  // Show the existing explanation without claiming that a load-specific review
  // has been submitted. Supervisors can confirm it or enter a different cause.
  lastSaved.current=JSON.stringify(initial);
  setPrefilledFromTrip(Boolean(note));
  setSelected(key(l));setDraft(initial);setNotice("");setEvents([]);setSaveStatus("idle");
 }
 useEffect(()=>{if(!review)return;let alive=true;void supabase.from("missed_load_review_events").select("changed_at,changed_by_email,event_type").eq("review_id",review.id).order("changed_at",{ascending:false}).limit(30).then(res=>{if(alive&&!res.error)setEvents(res.data||[])});return()=>{alive=false}},[review?.id,review?.updated_at]);
 async function persist(target:Load,existing:MissedLoadReview|undefined,values:Draft){
   if(!canEdit||!values.explanation.trim())return false;
   if(saveTimer.current){clearTimeout(saveTimer.current);saveTimer.current=null;}
   setSaving(true);setSaveStatus("saving");setError("");
   const changes={...values,reported_by:values.reported_by.trim(),explanation:values.explanation.trim(),ticket_status:corrections.has(values.reason)?values.ticket_status==="not_needed"?"needs_ticket":values.ticket_status:"not_needed"};
   const result=existing?await supabase.from("missed_load_reviews").update(changes).eq("id",existing.id).select("*").single()
    :await supabase.from("missed_load_reviews").insert({...changes,operating_date:target.operating_date,contract_number:target.contract_number,trip_number:(target.trip_number||"").trim(),load_number:target.load_number.trim(),supervisors:target.supervisors||[]}).select("*").single();
   if(result.error){setError(result.error.message);setSaveStatus("error");setSaving(false);return false;}
   const saved=result.data as MissedLoadReview;
   setPrefilledFromTrip(false);
   setReviews(prev=>[saved,...prev.filter(r=>r.id!==saved.id)]);
   lastSaved.current=JSON.stringify(fresh(saved));
   setSaveStatus("saved");setSaving(false);
   return true;
 }
 useEffect(()=>{
   if(saveTimer.current){clearTimeout(saveTimer.current);saveTimer.current=null;}
   if(!canEdit||!current||!draft.explanation.trim()||JSON.stringify(draft)===lastSaved.current)return;
   setSaveStatus("unsaved");
   const target=current,existing=review,values={...draft};
   saveTimer.current=setTimeout(()=>{void persist(target,existing,values)},850);
   return()=>{if(saveTimer.current){clearTimeout(saveTimer.current);saveTimer.current=null;}};
   // Keep the timer tied to the form fields; persisted reviews are synced independently.
   // eslint-disable-next-line react-hooks/exhaustive-deps
 },[selected,draft,canEdit]);
 async function markReviewed(value:"needs_review"|"reviewed"|"follow_up"){
  if(!review||!canView)return;
  if(canEdit&&current&&draft.explanation.trim()&&JSON.stringify(draft)!==lastSaved.current){const ok=await persist(current,review,draft);if(!ok)return;}
  setSaving(true);setError("");setNotice("");
  const res=await supabase.rpc("set_missed_load_review_status",{p_review_id:review.id,p_status:value});
  if(res.error)setError(res.error.message);
  else{setReviews(prev=>prev.map(r=>r.id===review.id?{...r,review_status:value,updated_at:new Date().toISOString()}:r));setDraft(d=>({...d,review_status:value}));setNotice("Management review status saved.");}
  setSaving(false);
 }
 function ticket(){
  if(!current)return;
  const lines=["DT Hub correction request","Reason: "+draft.reason,"Contract: "+current.contract_number,"Trip: "+(current.trip_number||"Not supplied"),"Load: "+current.load_number,"Date: "+current.operating_date,"Missed stops: "+current.incomplete_stops,"Reported by: "+(draft.reported_by||"Not specified"),"","Details: "+draft.explanation,"","Correction requested:"];
  window.location.href="mailto:itsupport@dtexpress.net?subject="+encodeURIComponent("DT Hub correction | "+draft.reason+" | "+current.contract_number)+"&body="+encodeURIComponent(lines.join("\n"));
 }
 if(!canView)return <main className="page-shell"><h1>Missed-load reviews</h1><p>Access is restricted to authorized operations reviewers.</p></main>;
 return <main className="page-shell dashboard-page operations-polish">
  <header className="hub-header"><div><p className="eyebrow">DT Intelligence Hub</p><h1>Missed Load Reviews</h1><p>Review and document missed loads.</p></div><div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><a className="hub-secondary-link" href="https://fast.usps.com/fast/fastApp/facility/profile/facilityCreateState.action" target="_blank" rel="noopener noreferrer" title="Look up USPS facility NASS codes (opens in a new tab)">NASS Code Lookup</a><Link href="/" className="hub-secondary-link">Dashboard</Link></div></header>
  <section className="panel"><div className="panel-heading"><div><h2>Missed Loads</h2></div><button className="hub-secondary-link" onClick={()=>void loadData()} disabled={loading}>{loading?"Loading…":"Refresh"}</button></div>
   <div className="ops-filter-grid">
    <label>From <input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
    <label>Through <input type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label>
    <label>Supervisor <select value={supervisor} onChange={e=>setSupervisor(e.target.value)}><option value="">All</option>{allSupervisors.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Contract <select value={contract} onChange={e=>setContract(e.target.value)}><option value="">All</option>{allContracts.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Trip <input value={tripFilter} onChange={e=>setTripFilter(e.target.value)} placeholder="All trips"/></label>\n    <label>Reason <select value={reasonFilter} onChange={e=>setReasonFilter(e.target.value)}><option value="">All</option><option value="unexplained">Awaiting explanation</option>{reasons.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Status <select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All</option><option value="unexplained">Awaiting explanation</option><option value="existing_note">Existing operational note</option><option value="waiting_usps">Waiting on USPS</option>{Object.entries(labels).filter(([id])=>!["not_needed"].includes(id)).map(([id,text])=><option key={id} value={["needs_ticket","ticket_sent","resolved"].includes(id)?"ticket:"+id:id}>{text}</option>)}</select></label>
    <label>Sort by <select value={sort} onChange={e=>setSort(e.target.value)}><option value="date">Newest</option><option value="contract">Contract</option><option value="missed">Most missed stops</option></select></label>
   </div>
   {tripFilter&&<p className="ops-summary">Showing trip <strong>{tripFilter}</strong>. <button type="button" className="hub-secondary-link" onClick={()=>setTripFilter("")}>Clear trip filter</button></p>}\n   {error&&<div className="alert alert-error">{error}</div>}{notice&&<div className="alert">{notice}</div>}
   <p className="ops-summary"><strong>{shown.length}</strong> missed loads · <strong>{shown.filter(l=>!needsExplanation(l)).length}</strong> explained · <strong>{shown.filter(needsExplanation).length}</strong> awaiting explanation · <strong>{waitingCount}</strong> waiting on USPS ({waitingMissed.toLocaleString()} missed stops)</p>
   <div className="table-scroll"><table className="data-table"><thead><tr><th>Date</th><th>Contract</th><th>Supervisor</th><th>Trip</th><th>Load</th><th>Missed</th><th>Status</th></tr></thead><tbody>{shown.map(l=>{
      const r=byKey.get(key(l)),notes=contextNotes(l),expanded=selected===key(l);
      return <Fragment key={key(l)}>
       <tr className={expanded?"ops-selected-row":""}>
        <td>{l.operating_date}</td><td>{l.contract_number}</td><td>{(l.supervisors||[]).join(", ")||"Unassigned"}</td>
        <td>{l.trip_number||"—"}</td>
        <td><button className="ops-inline-open" type="button" aria-expanded={expanded} onClick={()=>void choose(l)}>{l.load_number} <span aria-hidden="true">{expanded?"▴":"▾"}</span></button></td>
        <td>{l.incomplete_stops}</td>
        <td>{r?labels[r.review_status]:waitingOnUsps(l)?"Waiting on USPS":"Awaiting explanation"}{r&&corrections.has(r.reason)?" · "+labels[r.ticket_status]:""}{r&&waitingOnUsps(l)&&<span className="ops-trip-note-tag">Waiting on USPS</span>}{notes.length>0&&<span className="ops-trip-note-tag" title="Existing explanation from contract and trip notes">{notes.some(n=>n.effective_start<=l.operating_date)?"Operational note on file":"Later operational note"}</span>}</td>
       </tr>
       {expanded&&<tr className="ops-inline-detail-row"><td colSpan={7}>{current&&<section className="ops-inline-editor" id="load-review"><div className="panel-heading"><div><h2>Load {current.load_number}</h2><span>{current.operating_date} · Contract {current.contract_number} · Trip {current.trip_number||"—"} · {current.incomplete_stops} missed stops</span></div><button className="hub-secondary-link" disabled={saving} onClick={()=>void choose(current)}>Close</button></div>
    {relatedNotes.length>0&&<div className="ops-existing-notes"><strong>Saved operational context</strong>
      <p className="ops-inline-note">Contract and trip notes are shown here for reference. Confirm whether a note explains this individual load, especially when it starts after the load date.</p>
      {relatedNotes.map(note=><div className="ops-existing-note" key={note.id}>
        <strong>{note.trip_number?.trim()?`Trip ${note.trip_number}`:"Entire contract"}</strong>
        <p>{note.note}</p>
        {note.effective_start>current.operating_date&&<p className="ops-inline-note">Note begins after this load date — reference only until confirmed.</p>}
        <small>{note.status.replaceAll("_"," ")} · From {note.effective_start}{note.effective_end?" through "+note.effective_end:" onward"}{note.requested_on?" · USPS requested "+note.requested_on:""}</small>
        {canEdit&&!review&&<button type="button" className="hub-secondary-link" onClick={()=>setDraft(d=>({...d,reason:note.status==="waiting_on_usps"?"Waiting on USPS":"Other",explanation:note.note,source:"other",reported_by:"Existing contract/trip note"}))}>Use for this load</button>}
      </div>)}
    </div>}
    <div className="ops-filter-grid">
     <label>Reason <select disabled={!canEdit} value={draft.reason} onChange={e=>{const reason=e.target.value;setDraft(d=>({...d,reason,ticket_status:corrections.has(reason)?d.ticket_status==="not_needed"?"needs_ticket":d.ticket_status:"not_needed"}))}}>{reasons.map(s=><option key={s}>{s}</option>)}</select></label>
     <label>Source <select disabled={!canEdit} value={draft.source} onChange={e=>setDraft(d=>({...d,source:e.target.value}))}>{Object.entries(sources).map(([id,text])=><option key={id} value={id}>{text}</option>)}</select></label>
     <label>Provided by <input disabled={!canEdit} value={draft.reported_by} onChange={e=>setDraft(d=>({...d,reported_by:e.target.value}))} placeholder="Supervisor name"/></label>
     {corrections.has(draft.reason)&&<label>Ticket status <select disabled={!canEdit} value={draft.ticket_status} onChange={e=>setDraft(d=>({...d,ticket_status:e.target.value}))}>{["needs_ticket","ticket_sent","resolved"].map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></label>}
    </div>
    <label className="ops-field" style={{display:"grid",gap:6,padding:"0 18px"}}>Explanation<textarea rows={3} disabled={!canEdit} value={draft.explanation} onChange={e=>setDraft(d=>({...d,explanation:e.target.value}))} placeholder="Explain this individual missed load and any follow-up required."/></label>
    {prefilledFromTrip&&!review&&<div className="ops-existing-notes"><p className="ops-inline-note">Waiting on USPS explanation populated from the existing trip note. Confirm it applies to this load.</p><button type="button" className="hub-secondary-link" disabled={saving||!canEdit} onClick={()=>void persist(current,undefined,draft)}>Confirm for this load</button></div>}
    <p className={"ops-save-status ops-save-"+saveStatus} aria-live="polite">{saveStatus==="saving"?"Saving…":saveStatus==="saved"?"Saved automatically":saveStatus==="unsaved"?"Saving shortly…":saveStatus==="error"?"Save failed — check the error above":prefilledFromTrip?"Prefilled from trip note":!draft.explanation.trim()?"Enter an explanation to start autosaving":""}</p>
    {review&&<p className="text-muted">Entered by {review.recorded_by_email} · Last updated {new Date(review.updated_at).toLocaleString()}</p>}
    <div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:12}}>{corrections.has(draft.reason)&&<button className="hub-secondary-link" onClick={ticket}>Open Outlook support ticket</button>}</div>
    {review&&<div style={{display:"flex",gap:10,marginTop:12,flexWrap:"wrap"}}><button className="hub-secondary-link" disabled={saving} onClick={()=>void markReviewed("reviewed")}>Mark IT Reviewed</button><button className="hub-secondary-link" disabled={saving} onClick={()=>void markReviewed("follow_up")}>Needs Follow-up</button></div>}
    {corrections.has(draft.reason)&&<p className="ops-inline-note">Outlook opens a draft. Update ticket status after sending.</p>}
    {events.length>0&&<details><summary>Recorded change history ({events.length})</summary>{events.map((e,i)=><p key={i}>{new Date(e.changed_at).toLocaleString()} · {e.event_type} · {e.changed_by_email}</p>)}</details>}
  </section>}</td></tr>}
      </Fragment>;
    })}</tbody></table></div>{!loading&&!shown.length&&<p>No missed loads match these filters.</p>}
  </section>

 </main>;
}
