"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { categories, rankGuides, type Guide, type Audience } from "@/lib/helpGuides";
import { supabase } from "@/lib/supabase";

type Doc={id:string,title:string,category:string,audience:Audience,body:string,source:string,published:boolean,allow_ai:boolean,updated_at:string};
type Catalog={guides:Guide[],admin:boolean,libraryReady:boolean,documents:Doc[],aiEnabled:boolean};
type Answer={mode:"ai"|"search",answer:string,sources:string[]};
const emptyDoc:Doc={id:"",title:"",category:categories[0],audience:"all",body:"",source:"",published:false,allow_ai:false,updated_at:""};
const exampleQuestions=["How do I move Chrome bookmarks?","How do I add a printer?","How do I create an ADP report?","How do I reprint payroll sheets?"];
const labels:Record<Audience,string>={all:"All approved Hub users",payroll:"Payroll access",operations:"Operations access",admin:"Administrators",fuel:"Fuel access"};
async function callHelp(method:"GET"|"POST",body?:object){
  const {data:{session}}=await supabase.auth.getSession();
  if(!session)throw new Error("Sign in again to use Help.");
  const response=await fetch("/api/help",{method,headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{}),cache:"no-store"});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||"Help is unavailable.");
  return result;
}
function forPath(path:string){if(path.startsWith("/payroll/timecards"))return "timecard payroll";if(path.startsWith("/payroll"))return "payroll";if(path.startsWith("/daily-reports")||path.startsWith("/admin/daily-email"))return "daily email";if(path.startsWith("/fuel"))return "fuel";if(path.startsWith("/reports")||path.startsWith("/contracts"))return "operations report";return ""}
export default function HelpCenter(){
  const [catalog,setCatalog]=useState<Catalog|null>(null),[error,setError]=useState(""),[query,setQuery]=useState(""),[category,setCategory]=useState("All guides"),[selected,setSelected]=useState<string|null>(null),[done,setDone]=useState<Record<string,boolean>>({});
  const [question,setQuestion]=useState(""),[answer,setAnswer]=useState<Answer|null>(null),[asking,setAsking]=useState(false),[askError,setAskError]=useState("");
  const [manager,setManager]=useState(false),[doc,setDoc]=useState<Doc>(emptyDoc),[reviewed,setReviewed]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
  const [request,setRequest]=useState(""),[copied,setCopied]=useState(false),[copyError,setCopyError]=useState("");
  const generation=useRef(0);
  const refresh=useCallback(async()=>{const current=++generation.current;try{setError("");const data=await callHelp("GET");if(current===generation.current)setCatalog(data);}catch(e){if(current!==generation.current)return;setCatalog(null);setError(e instanceof Error?e.message:"Couldn't load help.")}},[]);
  useEffect(()=>{
    const timer=window.setTimeout(()=>{void refresh();const params=new URLSearchParams(window.location.search);setQuery(forPath(params.get("from")||""))},0);
    const {data}=supabase.auth.onAuthStateChange((event)=>{
      if(event==="SIGNED_OUT"){generation.current++;setCatalog(null);setAnswer(null);setQuestion("");setSelected(null);setDoc(emptyDoc);setDone({});setManager(false)}
      else if(event==="SIGNED_IN"||event==="TOKEN_REFRESHED"){window.setTimeout(()=>void refresh(),0)}
    });
    return()=>{window.clearTimeout(timer);
      // Invalidate the current request intentionally on cleanup, not a captured generation.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      generation.current++;data.subscription.unsubscribe()};
  },[refresh]);
  const guides=useMemo(()=>catalog?.guides||[],[catalog]);
  const visible=useMemo(()=>{const group=category==="All guides"?guides:guides.filter(g=>g.category===category);return query.trim()?rankGuides(group,query):group},[guides,category,query]);
  const guide=guides.find(g=>g.id===selected);
  function openGuide(id:string){setSelected(id);setDone({});window.setTimeout(()=>document.getElementById("help-article")?.scrollIntoView({behavior:"smooth",block:"start"}),20)}
  async function ask(q:string){const asked=q.trim();if(!asked||asking)return;setQuestion(asked);setAnswer(null);setAskError("");setAsking(true);try{setAnswer(await callHelp("POST",{action:"ask",question:asked}));}catch(e){setAskError(e instanceof Error?e.message:"Could not search guides.")}finally{setAsking(false)}}
  async function save(published:boolean){setBusy(true);setNotice("");try{await callHelp("POST",{action:"save",id:doc.id,title:doc.title,category:doc.category,audience:doc.audience,body:doc.body,source:doc.source,published,allowAI:doc.allow_ai,reviewed});setNotice(published?"Guide published to the selected audience.":"Draft saved privately.");setDoc(emptyDoc);setReviewed(false);await refresh()}catch(e){setNotice(e instanceof Error?e.message:"Save failed.")}finally{setBusy(false)}}
  async function archive(id:string){if(!window.confirm("Unpublish this guide? It will no longer be available to staff or the assistant."))return;setBusy(true);setNotice("");try{await callHelp("POST",{action:"archive",id});setNotice("Guide unpublished.");await refresh()}catch(e){setNotice(e instanceof Error?e.message:"Unable to unpublish.")}finally{setBusy(false)}}
  return <main className="page-shell dt-help">
    <header className="help-heading no-print"><div><p className="eyebrow">Davenport Transportation</p><h1>Help & Knowledge Center</h1><p>Find a task, follow the steps, and know when to ask for help.</p></div>{catalog?.admin&&<button className="help-outline" onClick={()=>setManager(v=>!v)}>{manager?"Close guide manager":"Manage guides"}</button>}</header>
    {error?<section className="panel help-state"><p role="alert">{error}</p><button className="help-button" onClick={()=>void refresh()}>Try again</button></section>:!catalog?<section className="panel help-state" role="status">Loading your available guides…</section>:<>
      <section className="help-ask no-print">
        <div className="help-ask-title"><span className="help-spark" aria-hidden="true">✦</span><div><h2>Ask DT Help</h2><p>{catalog.aiEnabled?"Ask a question about the guides you can access.":"Search the documentation in your own words. AI answers are not configured yet."}</p></div></div>
        <form className="help-search-line" onSubmit={e=>{e.preventDefault();void ask(question)}}><label className="help-sr" htmlFor="help-question">What do you need help with?</label><input id="help-question" maxLength={600} value={question} onChange={e=>setQuestion(e.target.value)} placeholder="How do I move bookmarks to a new laptop?" /><button className="help-button" disabled={asking||!question.trim()}>{asking?"Searching…":catalog.aiEnabled?"Ask":"Find answer"}</button></form>
        <p className="help-muted">Do not enter employee details, payroll amounts, passwords or other confidential information.</p>
        <div className="help-examples">{exampleQuestions.filter(q=>rankGuides(guides,q).some(g=>q.includes("ADP")?g.category==="ADP Workforce Now":q.includes("payroll")?g.audience==="payroll":g.category==="IT & computers")).map(q=><button key={q} disabled={asking} onClick={()=>void ask(q)}>{q}</button>)}</div>
        {askError&&<p role="alert" className="help-warning">{askError}</p>}
        {answer&&<div className="help-answer" aria-live="polite"><strong>{answer.mode==="ai"?"Guide-based AI answer":"Document search result"}</strong><div className="help-answer-text">{answer.answer}</div>{answer.sources.length>0&&<div className="help-source-links"><span>Open source guides:</span>{answer.sources.map(id=>{const g=guides.find(item=>item.id===id);return g?<button key={id} onClick={()=>openGuide(id)}>{g.title} →</button>:null})}</div>}</div>}
      </section>
      {manager&&catalog.admin&&<section className="panel help-manager no-print"><h2>Private document library</h2>{!catalog.libraryReady?<p className="help-warning">Private document storage has not been initialized. The starter guides and search still work; an administrator must apply the reviewed library setup first.</p>:<>
      <p>Paste an existing procedure or import a plain-text / Markdown file. PDFs and Word documents can be copied as text after removing confidential data. Drafts remain administrator-only.</p>
      <div className="help-editor-grid">
        <label>Title<input value={doc.title} maxLength={160} onChange={e=>{setDoc({...doc,title:e.target.value});setReviewed(false)}}/></label>
        <label>Category<select value={doc.category} onChange={e=>{setDoc({...doc,category:e.target.value});setReviewed(false)}}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Who can access it?<select value={doc.audience} onChange={e=>{setDoc({...doc,audience:e.target.value as Audience});setReviewed(false)}}>{Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label>Source / original document<input value={doc.source} maxLength={240} placeholder="Original filename and revision" onChange={e=>{setDoc({...doc,source:e.target.value});setReviewed(false)}}/></label>
      </div>
      <label className="help-file">Import plain text<input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>80000){setNotice("File is too large; split it into shorter guides.");return}const body=await f.text();if(body.length>20000){setNotice("Text is too long; split it into shorter guides.");return}setDoc(d=>({...d,body,source:f.name,title:d.title||f.name.replace(/\.[^.]+$/,"")}));setReviewed(false);e.target.value=""}}/></label>
      <label>Instructions (one step per line)<textarea rows={8} value={doc.body} maxLength={20000} onChange={e=>{setDoc({...doc,body:e.target.value});setReviewed(false)}}/></label>
      <label className="help-check"><input type="checkbox" checked={doc.allow_ai} onChange={e=>{setDoc({...doc,allow_ai:e.target.checked});setReviewed(false)}}/> Allow this document&apos;s relevant text to be sent to the configured AI provider for answers.</label>
      <label className="help-check"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> I reviewed the contents and audience, and removed passwords, personal data and sensitive records.</label>
      <div className="help-actions"><button className="help-outline" disabled={busy||!reviewed} onClick={()=>void save(false)}>Save draft</button><button className="help-button" disabled={busy||!reviewed} onClick={()=>void save(true)}>Publish reviewed guide</button><button className="help-outline" onClick={()=>{setDoc(emptyDoc);setReviewed(false)}}>New guide</button></div>
      {notice&&<p role="status">{notice}</p>}
      <h3>Saved documents</h3>{catalog.documents.length===0?<p>No private documents have been added yet.</p>:catalog.documents.map(d=><div className="help-doc-row" key={d.id}><div><strong>{d.title}</strong><p>{d.published?"Published":"Draft"} · {labels[d.audience]} · {d.allow_ai?"AI eligible":"Local search only"}</p></div><button className="help-outline" onClick={()=>{setDoc(d);setReviewed(false)}}>Edit</button>{d.published&&<button className="help-outline" disabled={busy} onClick={()=>void archive(d.id)}>Unpublish</button>}</div>)}</>}
      </section>}
      <section className="help-browse no-print"><div className="help-browse-head"><div><h2>Browse how-to guides</h2><p>{visible.length} {visible.length===1?"guide":"guides"} available</p></div><label className="help-search-label"><span className="help-sr">Search guides</span><input type="search" placeholder="Search all guide text…" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
      <div className="help-tabs" aria-label="Guide categories">{["All guides",...categories.filter(c=>guides.some(g=>g.category===c))].map(c=><button className={c===category?"chosen":""} aria-pressed={c===category} key={c} onClick={()=>{setCategory(c);setSelected(null)}}>{c}</button>)}</div>
      <div className="help-layout"><div className="help-list">{visible.length===0?<div className="panel help-state">No matching guides. Try a different word or request a guide.</div>:visible.map(g=><button key={g.id} onClick={()=>openGuide(g.id)} aria-pressed={selected===g.id} className={"help-guide-card "+(selected===g.id?"selected":"")}><span className="help-icon" aria-hidden="true">{g.category==="IT & computers"?"⌘":g.category==="ADP Workforce Now"?"▤":"▧"}</span><span><small>{g.category}{g.status==="review-needed"?" · Review needed":""}</small><strong>{g.title}</strong><span>{g.summary}</span></span><span className="help-chevron" aria-hidden="true">›</span></button>)}</div>
      {guide?<article id="help-article" className="panel help-article"><div className="help-article-top"><div><span className="help-tag">{guide.category}</span><h2>{guide.title}</h2></div><button className="help-outline no-print" onClick={()=>window.print()}>Print guide</button></div><p>{guide.summary}</p>
      {guide.status==="review-needed"&&<p className="help-warning"><strong>Davenport review needed.</strong> These are reference instructions, not a confirmed company-specific procedure. Menus and permissions may differ.</p>}
      {guide.toolPath&&<Link className="help-tool-link" href={guide.toolPath}>Open this Hub tool →</Link>}
      <div className="help-progress no-print"><span>{Object.values(done).filter(Boolean).length} of {guide.steps.length} steps checked</span><button className="help-text-btn" onClick={()=>setDone({})}>Reset</button><progress max={guide.steps.length} value={Object.values(done).filter(Boolean).length}/></div>
      <ol className="help-steps">{guide.steps.map((step,i)=><li key={i}><label><input className="no-print" type="checkbox" checked={!!done[i]} onChange={e=>setDone(old=>({...old,[i]:e.target.checked}))}/><span>{step}</span></label></li>)}</ol>
      <div className="help-verify"><h3>How to know it worked</h3><p>{guide.verify}</p></div><div className="help-stop"><h3>When to stop and ask for help</h3><p>{guide.stop}</p></div><p className="help-source">Source: {guide.sourceUrl?<a href={guide.sourceUrl} target="_blank" rel="noreferrer">{guide.source}</a>:guide.source}</p></article>:<div className="help-empty panel"><span aria-hidden="true">▧</span><h3>Choose a guide</h3><p>Each guide has a checklist, a way to verify your work, and a clear stopping point if something goes wrong.</p></div>}</div></section>
      {guide&&<article className="help-print-only"><h1>{guide.title}</h1><p>{guide.summary}</p>{guide.status==="review-needed"&&<p>Review needed: confirm company-specific settings before proceeding.</p>}<ol>{guide.steps.map((s,i)=><li key={i}>{s}</li>)}</ol><h2>Check your work</h2><p>{guide.verify}</p><h2>When to stop</h2><p>{guide.stop}</p><p>Source: {guide.source} {guide.sourceUrl}</p></article>}
      <section className="panel help-request no-print"><div><h2>Can&apos;t find what you need?</h2><p>Describe the task, then copy the request into the existing IT ticket process. Never include private employee information.</p></div><textarea aria-label="Missing guide request" rows={3} maxLength={800} placeholder="I need instructions for…" value={request} onChange={e=>{setRequest(e.target.value);setCopied(false);setCopyError("")}}/><button className="help-outline" disabled={!request.trim()} onClick={async()=>{try{await navigator.clipboard.writeText("Knowledge Center guide request\n\n"+request.trim());setCopied(true)}catch{setCopied(false);setCopyError("Clipboard unavailable. Copy the text manually.")}}}>{copied?"Copied — paste into IT ticket":"Copy guide request"}</button>{copyError&&<p role="alert">{copyError}</p>}</section>
    </>}
  </main>
}
