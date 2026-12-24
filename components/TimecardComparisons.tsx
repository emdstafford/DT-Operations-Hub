"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { normalizeTimecardContract } from "@/lib/timecardContracts";

export type TimecardSummaryEntry = { contract: string; employeeId: string; name: string; hundredths: number };
export type TimecardDailyEntry = { date: string; contract: string; hundredths: number };
export type TimecardDetailEntry = { contract: string; last: string; first: string; employeeId: string; fileNumber?: string; companyCode?: string; date: string; note?: string; inTime: string; outTime: string; hundredths: number };
export type SavedReport = { id: string; payroll_name: string; pay_date: string; period_start: string; period_end: string; source_file: string; saved_at: string; summary: TimecardSummaryEntry[] };
export type Comparison = { key: string; label: string; previous: number; current: number; delta: number; kind: "changed" | "new" | "missing" };
const fmt = (hundredths: number) => (hundredths / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (date: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

export function compare(before: Map<string, { label: string; hours: number }>, after: Map<string, { label: string; hours: number }>): Comparison[] {
  return [...new Set([...before.keys(), ...after.keys()])].map((key) => { const old = before.get(key), now = after.get(key); const previous = old?.hours ?? 0, current = now?.hours ?? 0; return { key, label: now?.label || old?.label || key, previous, current, delta: current - previous, kind: !old ? "new" as const : !now ? "missing" as const : "changed" as const }; }).filter((row) => row.kind !== "changed" || row.delta !== 0).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.label.localeCompare(b.label));
}
export function totals(rows: TimecardSummaryEntry[], kind: "driver" | "contract") { const map = new Map<string, { label: string; hours: number }>(); for (const row of rows) { const contract = normalizeTimecardContract(row.contract); const key = kind === "contract" ? contract : row.employeeId; const current = map.get(key); map.set(key, { label: kind === "contract" ? contract : row.name, hours: (current?.hours || 0) + row.hundredths }); } return map; }

type DirectoryEmployee = { companyCode: string; fileNumber: string; employeeName: string; employeeId: string };
export default function TimecardComparisons({ entries, dailyEntries, detailRows, directoryRows, start, end, sourceName, payrollName, onSaved }: { entries: TimecardSummaryEntry[]; dailyEntries: TimecardDailyEntry[]; detailRows: TimecardDetailEntry[]; directoryRows: DirectoryEmployee[]; start: string; end: string; sourceName: string; payrollName: string; onSaved: () => Promise<void> }) {
  const [previous, setPrevious] = useState<SavedReport | null>(null), [status, setStatus] = useState(""), [error, setError] = useState(""), [showAll, setShowAll] = useState(false), [saving, setSaving] = useState(false);
  const [directoryStatus, setDirectoryStatus] = useState("");
  const [directoryError, setDirectoryError] = useState("");
  const [retry, setRetry] = useState(0);
  const signature = useMemo(() => JSON.stringify({ start, end, entries: [...entries].sort((a,b)=>`${a.contract}|${a.employeeId}`.localeCompare(`${b.contract}|${b.employeeId}`)), dailyEntries: [...dailyEntries].sort((a,b)=>`${a.date}|${a.contract}`.localeCompare(`${b.date}|${b.contract}`)) }), [start,end,entries,dailyEntries]);
  const current = useMemo(() => JSON.parse(signature).entries as TimecardSummaryEntry[], [signature]);

  useEffect(() => {
    if (!start || !end || !current.length || !payrollName.trim()) return;
    let active = true;
    void (async () => {
      setStatus("Saving this report’s hour totals…"); setError(""); setDirectoryStatus(""); setDirectoryError(""); setPrevious(null); setSaving(true);
      try {
        const bytes = new TextEncoder().encode(signature), digest = await crypto.subtle.digest("SHA-256", bytes), hash = [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
        const { data: user } = await supabase.auth.getUser(); if (!user.user) throw new Error("Sign in again to save this timecard summary.");
        const normalizedName = payrollName.trim();
        const { data: samePayroll, error: lookupError } = await supabase.from("timecard_summary_history").select("id,payroll_name,summary_hash,archived_at").ilike("payroll_name", normalizedName).eq("period_start", start).eq("period_end", end).order("saved_at",{ascending:false}).limit(1).maybeSingle();
        if (lookupError) throw lookupError;
        const payload = { payroll_name: normalizedName, pay_date: end, period_start: start, period_end: end, source_file: sourceName, summary_hash: hash, employee_count: new Set(current.map(e=>e.employeeId)).size, contract_count: new Set(current.map(e=>e.contract)).size, total_hundredths: current.reduce((sum,row)=>sum+row.hundredths,0), summary: current, daily_summary: dailyEntries, detail_rows: detailRows, saved_by: user.user.id, archived_at: null, archived_by: null };
        let message = "Hour totals saved for future comparisons.";
        if (samePayroll) {
          if (samePayroll.summary_hash === hash && !samePayroll.archived_at) {
            const { error: detailError } = await supabase.from("timecard_summary_history").update({ detail_rows: detailRows }).eq("id", samePayroll.id);
            if (detailError) throw detailError;
            message = `Totals and detailed timecards are saved as ${samePayroll.payroll_name}, ready to reopen anytime.`;
          }
          else { const { error: updateError } = await supabase.from("timecard_summary_history").update(payload).eq("id", samePayroll.id); if (updateError) throw updateError; message = `Corrected ${normalizedName} replaced the previously saved totals for these same dates.`; }
        } else {
          const { data: duplicateHash, error: hashError } = await supabase.from("timecard_summary_history").select("id,payroll_name,archived_at").eq("summary_hash",hash).maybeSingle(); if (hashError) throw hashError;
          if (duplicateHash) { const { error: detailError } = await supabase.from("timecard_summary_history").update({ detail_rows: detailRows, payroll_name: normalizedName }).eq("id", duplicateHash.id); if (detailError) throw detailError; if (duplicateHash.archived_at) { const { error: restoreError } = await supabase.from("timecard_summary_history").update({archived_at:null,archived_by:null}).eq("id",duplicateHash.id); if (restoreError) throw restoreError; } message = `Totals and detailed timecards are saved as ${normalizedName}, ready to reopen anytime.`; }
          else { const { error: insertError } = await supabase.from("timecard_summary_history").insert(payload); if (insertError) throw insertError; }
        }
        if (active) { setStatus(message); setDirectoryStatus("Refreshing Drug Test Reimbursement employee list…"); }
        void onSaved();
        const known = new Set(directoryRows.filter((row) => row.fileNumber).map((row) => `${row.companyCode}\u0000${row.employeeId}`));
        const missing = new Set(directoryRows.filter((row) => !row.fileNumber && !known.has(`${row.companyCode}\u0000${row.employeeId}`)).map((row) => `${row.companyCode}\u0000${row.employeeId}`)).size;
        const directoryEmployees = [...new Map(directoryRows.filter((row) => row.fileNumber && row.employeeName).map((row) => [`${row.companyCode}\u0000${row.fileNumber}`, row] as const)).values()];
        try {
          if (!directoryEmployees.length) throw new Error("No ADP File Numbers were recognized. Map the ADP File Number or HNE Position ID column above, then retry.");
          const directoryUpdatedAt = new Date().toISOString();
          const { error: refreshError } = await supabase.from("payroll_employee_directory").upsert(directoryEmployees.map((row) => ({
            company_code: row.companyCode,
            file_number: row.fileNumber,
            employee_name: row.employeeName,
            last_seen_at: directoryUpdatedAt,
            source: "timecard_upload",
            source_file: sourceName,
            updated_at: directoryUpdatedAt,
          })), { onConflict: "company_code,file_number" });
          if (refreshError) throw refreshError;
          if (active) {
            setDirectoryStatus(`Drug Test Reimbursement employee list refreshed: ${directoryEmployees.length} employee${directoryEmployees.length === 1 ? "" : "s"}.`);
            if (missing) setDirectoryError(`${missing} employee${missing === 1 ? "" : "s"} could not be matched to an ADP file number. Correct the column mapping to finish the refresh.`);
          }
        } catch (cause) {
          if (active) {
            setDirectoryStatus("");
            setDirectoryError(`Payroll saved, but employee list refresh failed: ${cause instanceof Error ? cause.message : (cause as {message?: string})?.message || "Unknown error"}`);
          }
        }
        const { data, error: historyError } = await supabase.from("timecard_summary_history").select("id,payroll_name,pay_date,period_start,period_end,source_file,saved_at,summary").is("archived_at",null).lt("period_end",start).order("period_end",{ascending:false}).order("saved_at",{ascending:false}).limit(1).maybeSingle(); if (!active) return; if (!historyError) setPrevious((data as SavedReport|null)??null);
      } catch (cause) { if (active) { const msg = cause instanceof Error ? cause.message : (cause as {message?: string})?.message || "Could not save timecard totals."; setError(msg.includes("timecard_summary_history") || msg.includes("permission denied") ? "Timecard comparison storage needs the latest setup. Run supabase/timecard_summary_history.sql in Supabase once. Printing still works." : msg); setStatus(""); } }
      finally { if (active) setSaving(false); }
    })(); return()=>{active=false};
  }, [signature,start,end,sourceName,payrollName,current,dailyEntries,detailRows,directoryRows,retry,onSaved]);

  const drivers=useMemo(()=>compare(totals(previous?.summary??[],"driver"),totals(current,"driver")),[previous,current]);
  const contracts=useMemo(()=>compare(totals(previous?.summary??[],"contract"),totals(current,"contract")).sort((a,b)=>a.label.localeCompare(b.label,"en",{numeric:true,sensitivity:"base"})),[previous,current]);
  return <section className="panel timecard-comparisons no-print"><div className="panel-heading"><div><h2>Payroll save status</h2><span>{previous?`${previous.payroll_name} (${day(previous.period_start)}–${day(previous.period_end)}) → ${payrollName} (${day(start)}–${day(end)})`:`${payrollName} · Timecards ${day(start)}–${day(end)}`}</span></div></div>{saving&&!directoryStatus&&!directoryError&&<p role="status">Saving payroll…</p>}{status&&<p className="fuel-success timecard-history-message" role="status">{status}</p>}{error&&<p className="alert alert-error" role="alert">{error}</p>}{directoryStatus&&<p className="timecard-history-message" role="status">{directoryStatus}</p>}{directoryError&&<p className="alert alert-error" role="alert">{directoryError}</p>}{(error||directoryError)&&<button type="button" className="hub-secondary-link" disabled={saving} onClick={()=>setRetry(n=>n+1)}>Retry save and employee refresh</button>}{!previous&&!saving&&!error&&<p>No earlier, non-overlapping timecard report is saved yet. The next upload will show changes here.</p>}{previous&&<details className="timecard-inclusion-note"><summary>Compare hours with previous pay period</summary><p className="timecard-comparison-note">Hours can change because assignments or schedules change. “New” and “missing” mean a person or contract appears in only one of these two reports; check the source before treating a difference as an error.</p><ComparisonTable title="Driver hours" rows={drivers} showAll={showAll}/><ComparisonTable title="Contract hours" rows={contracts} showAll={showAll}/>{(drivers.length>25||contracts.length>25)&&<button type="button" className="hub-secondary-link" onClick={()=>setShowAll(v=>!v)}>{showAll?"Show first 25":"Show all changes"}</button>}</details>}</section>;
}
export function ComparisonTable({title,rows,showAll}:{title:string;rows:Comparison[];showAll:boolean}){return <div className="timecard-comparison-table"><h3>{title} · {rows.length} {title.startsWith("Driver")?"drivers":"contracts"} with changed hours</h3><div className="table-scroll"><table className="data-table"><thead><tr><th>{title.startsWith("Driver")?"Driver":"Contract"}</th><th>Previous hours</th><th>Current hours</th><th>Direction</th><th>Hours difference</th></tr></thead><tbody>{(showAll?rows:rows.slice(0,25)).map(row=><tr key={row.key}><td>{row.label}</td><td>{fmt(row.previous)}</td><td>{fmt(row.current)}</td><td>{row.kind==="new"?"New":row.kind==="missing"?"Missing":row.delta<0?"Down":"Up"}</td><td className={row.delta<0?"timecard-hours-down":"timecard-hours-up"}>{row.delta>0?"+":""}{fmt(row.delta)}</td></tr>)}</tbody></table></div>{!rows.length&&<p>No hours changed between these reports.</p>}</div>}
