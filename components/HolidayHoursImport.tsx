"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useUploadHandoff } from "@/components/UploadHandoff";
import {
  createHolidayHoursImport,
  getHolidayPayGroup,
  holidaySourceFingerprint,
  holidayHoursImportCsv,
  type HolidayHoursImportResult,
  type HolidayPayGroup,
} from "@/lib/holidayHoursImport";
import { supabase } from "@/lib/supabase";

type HolidayDraft = { name: string; date: string; payGroups: HolidayPayGroup[] };
type SortKey = "employeeName" | "fileNumber" | "payClass" | "payGroup" | "totalHours" | "sourceRows" | "holidayHours";
const PAY_GROUPS: HolidayPayGroup[] = ["Pay Group 1", "Pay Group 2"];

function number(value: number, digits = 2) {
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export default function HolidayHoursImport() {
  const handoff = useUploadHandoff();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [sourceCsv, setSourceCsv] = useState("");
  const [holidayCount, setHolidayCount] = useState<1 | 2>(1);
  const [fileName, setFileName] = useState("");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("employeeName");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [editedHolidayHours, setEditedHolidayHours] = useState<Record<string, string>>({});
  const [sortHolidayHours, setSortHolidayHours] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const [historyMessage, setHistoryMessage] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [holidays, setHolidays] = useState<HolidayDraft[]>([{ name: "", date: "", payGroups: [...PAY_GROUPS] }]);
  const result = useMemo<HolidayHoursImportResult | null>(() => sourceCsv
    ? createHolidayHoursImport(sourceCsv, holidayCount)
    : null, [sourceCsv, holidayCount]);
  const effectiveRows = useMemo(() => result?.rows.flatMap((row) => {
    const payGroup = getHolidayPayGroup(row.payClass);
    const assignedHolidays = holidays.filter((holiday) => holiday.payGroups.includes(payGroup)).length;
    if (!assignedHolidays) return [];
    const oneHolidayAmount = row.holidayHours / holidayCount;
    const key = `${row.companyCode}\\u0000${row.fileNumber}`;
    const editedValue = editedHolidayHours[key];
    const calculatedAmount = Number((oneHolidayAmount * assignedHolidays).toFixed(2));
    const editedAmount = editedValue === undefined || editedValue.trim() === "" ? calculatedAmount : Number(editedValue);
    return [{ ...row, payGroup, holidayHours: Number.isFinite(editedAmount) && editedAmount >= 0 ? editedAmount : calculatedAmount }];
  }) ?? [], [result, holidayCount, holidays, editedHolidayHours]);
  const matchingRows = useMemo(() => {
    const query = employeeSearch.trim().toLocaleLowerCase();
    return query
      ? effectiveRows.filter((row) => row.employeeName.toLocaleLowerCase().includes(query) || row.fileNumber.toLocaleLowerCase().includes(query))
      : effectiveRows;
  }, [effectiveRows, employeeSearch]);
  const sortedRows = useMemo(() => [...matchingRows].sort((a, b) => {
    const left = a[sortKey];
    const right = b[sortKey];
    const comparison = sortKey === "holidayHours"
      ? (sortHolidayHours[`${a.companyCode}-${a.fileNumber}`] ?? a.holidayHours) - (sortHolidayHours[`${b.companyCode}-${b.fileNumber}`] ?? b.holidayHours)
      : typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left ?? "").localeCompare(String(right ?? ""), undefined, { numeric: true, sensitivity: "base" });
    return sortDirection === "asc" ? comparison : -comparison;
  }), [matchingRows, sortKey, sortDirection, sortHolidayHours]);
  const previewRows = useMemo(() => sortedRows.slice(0, 50), [sortedRows]);

  function toggleSort(key: SortKey) {
    setSortHolidayHours(Object.fromEntries(effectiveRows.map((row) => [
      `${row.companyCode}-${row.fileNumber}`,
      row.holidayHours,
    ])));
    if (sortKey === key) setSortDirection((current) => current === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      setSortDirection("asc");
    }
  }

  function sortLabel(key: SortKey, label: string) {
    return <button type="button" className="holiday-sort-button" onClick={() => toggleSort(key)}>
      {label}{sortKey === key ? (sortDirection === "asc" ? " ↑" : " ↓") : ""}
    </button>;
  }

  function printReview() {
    window.print();
  }
  useEffect(() => {
    const file = handoff.take("holiday");
    if (file) setPendingFile(file);
  // Consume the in-memory file once when this page opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function processFile(file: File) {
    setError("");
    setHistoryMessage("");
    setHistoryError("");
    setPendingFile(null);
    setSourceCsv("");
    setEmployeeSearch("");
    setEditedHolidayHours({});
    setSortHolidayHours({});
    setFileName(file.name);
    try {
      if (holidays.some((holiday) => !holiday.name.trim() || !holiday.date || holiday.payGroups.length === 0)) {
        throw new Error("Enter each holiday name and date, and select at least one pay group.");
      }
      if (!file.name.toLowerCase().endsWith(".csv")) {
        throw new Error("Select the source report saved as a CSV file.");
      }
      const csv = await file.text();
      const processed = createHolidayHoursImport(csv, holidayCount);
      const holidayKeys = holidays.map((holiday) => `${holiday.date}\u0000${holiday.name.trim().toLowerCase()}`);
      if (new Set(holidayKeys).size !== holidayKeys.length) {
        throw new Error("Each holiday in this import must have a different name or date.");
      }
      const replacementKeys = new Set(holidayKeys);
      const sourceFingerprint = await holidaySourceFingerprint(csv);
      const { data: duplicates, error: duplicateError } = await supabase
        .from("holiday_import_history")
        .select("id, holiday_name, holiday_date")
        .eq("source_fingerprint", sourceFingerprint)
        .is("archived_at", null);
      if (duplicateError) {
        setSourceCsv(csv);
        setHistoryError("The payroll file was calculated, but its history could not be checked or saved. Try again or contact an administrator.");
        return;
      }
      const sameHoliday = (row: { holiday_name: string; holiday_date: string }) => replacementKeys.has(`${row.holiday_date}\u0000${row.holiday_name.trim().toLowerCase()}`);
      if (duplicates?.length && !duplicates.some(sameHoliday)) {
        const savedAs = duplicates.map((row) => `${row.holiday_name} (${row.holiday_date})`).join(", ");
        throw new Error(`Duplicate source file: it is already saved as ${savedAs}.`);
      }
      const holidayDates = [...new Set(holidays.map((holiday) => holiday.date))];
      const { data: sameHolidays, error: sameHolidayError } = await supabase
        .from("holiday_import_history")
        .select("id, holiday_name, holiday_date")
        .in("holiday_date", holidayDates)
        .is("archived_at", null);
      if (sameHolidayError) {
        setSourceCsv(csv);
        setHistoryError("The payroll file was calculated, but existing holiday history could not be checked for replacement.");
        return;
      }
      const previousRecords = (sameHolidays ?? []).filter(sameHoliday);
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setSourceCsv(csv);
        setHistoryError("The payroll file was calculated, but your session expired before its history could be saved.");
        return;
      }
      setSourceCsv(csv);
      const savedAt = new Date().toISOString();
      if (previousRecords.length) {
        const { error: archiveError } = await supabase.from("holiday_import_history").update({
          archived_at: savedAt,
          archived_by: userData.user.id,
          archived_by_email: userData.user.email?.toLowerCase(),
          updated_at: savedAt,
        }).in("id", previousRecords.map((row) => row.id)).is("archived_at", null);
        if (archiveError) {
          setHistoryError("The payroll file was calculated, but the previous matching holiday could not be archived, so no new history was saved.");
          return;
        }
      }
      const oneHolidayRows = processed.rows.map((row) => ({
        ...row,
        payGroup: getHolidayPayGroup(row.payClass),
        holidayHours: Number((row.holidayHours / holidayCount).toFixed(2)),
      }));
      const { error: saveError } = await supabase.from("holiday_import_history").insert(holidays.map((holiday) => {
        const holidayRows = oneHolidayRows.filter((row) => holiday.payGroups.includes(row.payGroup));
        return {
          holiday_name: holiday.name.trim(),
          holiday_date: holiday.date,
          source_file: file.name,
          source_fingerprint: sourceFingerprint,
          source_rows: processed.sourceRowCount,
          unique_employees: holidayRows.length,
          combined_source_hours: processed.totalSourceHours,
          capped_at_eight: holidayRows.filter((row) => row.holidayHours === 8).length,
          total_holiday_hours: holidayRows.reduce((total, row) => total + row.holidayHours, 0),
          employee_details: holidayRows.map((row) => ({
            companyCode: row.companyCode,
            fileNumber: row.fileNumber,
            employeeName: row.employeeName,
            payClass: row.payClass,
            payGroup: row.payGroup,
            totalHours: row.totalHours,
            holidayHours: row.holidayHours,
            sourceRows: row.sourceRows,
          })),
          processed_by: userData.user.id,
          processed_by_email: userData.user.email?.toLowerCase(),
        };
      }));
      if (saveError) {
        if (previousRecords.length) {
          const { error: restoreError } = await supabase.from("holiday_import_history").update({
            archived_at: null,
            archived_by: null,
            archived_by_email: null,
            updated_at: new Date().toISOString(),
          }).in("id", previousRecords.map((row) => row.id));
          setHistoryError(restoreError
            ? "The new holiday summary could not be saved, and the previous matching record could not be restored. Contact an administrator."
            : "The new holiday summary could not be saved. The previous matching record was restored.");
        } else {
          setHistoryError(saveError.code === "42703"
            ? "Run supabase/holiday_employee_details.sql once to enable employee reports, then retry this import."
            : "The payroll file was calculated, but its summary could not be saved to shared history.");
        }
      } else {
        setHistoryMessage(`${holidays.length === 1 ? holidays[0].name : "Both holidays"} automatically saved to Holiday Hours History.${previousRecords.length ? " The previous matching record was archived." : ""}`);
      }
    } catch (caught) {
      setFileName("");
      if (inputRef.current) inputRef.current.value = "";
      setError(caught instanceof Error ? caught.message : "The file could not be processed.");
    }
  }

  function changeHolidayCount(count: 1 | 2) {
    setHolidayCount(count);
    setHolidays(Array.from({ length: count }, () => ({ name: "", date: "", payGroups: [...PAY_GROUPS] })));
    setSourceCsv("");
    setFileName("");
    setEmployeeSearch("");
    setEditedHolidayHours({});
    setSortHolidayHours({});
    setError("");
    setHistoryMessage("");
    setHistoryError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  function updateHoliday(index: number, field: keyof HolidayDraft, value: string) {
    setHolidays((current) => current.map((holiday, holidayIndex) => holidayIndex === index
      ? { ...holiday, [field]: value }
      : holiday));
  }

  function toggleHolidayPayGroup(index: number, payGroup: HolidayPayGroup, checked: boolean) {
    setHolidays((current) => current.map((holiday, holidayIndex) => {
      if (holidayIndex !== index) return holiday;
      const payGroups = checked
        ? [...new Set([...holiday.payGroups, payGroup])]
        : holiday.payGroups.filter((group) => group !== payGroup);
      return { ...holiday, payGroups };
    }));
  }

  function downloadImport() {
    if (!result) return;
    const blob = new Blob([holidayHoursImportCsv(effectiveRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "epihne23.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function reset() {
    setSourceCsv("");
    setFileName("");
    setEmployeeSearch("");
    setEditedHolidayHours({});
    setSortHolidayHours({});
    setError("");
    setHistoryMessage("");
    setHistoryError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  return <div className="payroll-tool-stack">
    <section className="panel payroll-upload-panel">
      <div>
        <h2>Upload employee hours</h2>
        <p>Select the unmodified CSV exported from the employee-hours report.</p>
      </div>
      <div className="payroll-upload-actions">
        {pendingFile && <div className="holiday-pending-file"><strong>{pendingFile.name}</strong><span>Enter the holiday date and name, then process this file.</span><button type="button" className="hub-secondary-link" disabled={holidays.some((holiday) => !holiday.name.trim() || !holiday.date)} onClick={() => void processFile(pendingFile)}>Process selected file</button></div>}
        <fieldset className="holiday-count-selector">
          <legend>Number of holidays</legend>
          <div>
            <button type="button" className={holidayCount === 1 ? "active" : ""} onClick={() => changeHolidayCount(1)}>1 Holiday</button>
            <button type="button" className={holidayCount === 2 ? "active" : ""} onClick={() => changeHolidayCount(2)}>2 Holidays</button>
          </div>
        </fieldset>
        <div className="holiday-preupload-fields">{holidays.map((holiday, index) => <div key={index}>
          <label>{holidayCount === 1 ? "Holiday name" : `Holiday ${index + 1} name`}<input type="text" disabled={Boolean(sourceCsv)} value={holiday.name} placeholder={index === 0 ? "Christmas" : "New Year’s Day"} onChange={(event) => updateHoliday(index, "name", event.target.value)} /></label>
          <label>Date<input type="date" disabled={Boolean(sourceCsv)} value={holiday.date} onChange={(event) => updateHoliday(index, "date", event.target.value)} /></label>
          <fieldset className="holiday-pay-group-selector" disabled={Boolean(sourceCsv)}>
            <legend>Include for</legend>
            {PAY_GROUPS.map((payGroup) => <label key={payGroup}><input type="checkbox" checked={holiday.payGroups.includes(payGroup)} onChange={(event) => toggleHolidayPayGroup(index, payGroup, event.target.checked)} />{payGroup}</label>)}
          </fieldset>
        </div>)}</div>
        <label className={`upload-button payroll-file-button ${holidays.some((holiday) => !holiday.name.trim() || !holiday.date || holiday.payGroups.length === 0) ? "disabled" : ""}`}>
          {fileName ? "Choose a different file" : "Choose source CSV"}
          <input ref={inputRef} type="file" accept=".csv,text/csv" disabled={holidays.some((holiday) => !holiday.name.trim() || !holiday.date || holiday.payGroups.length === 0)} onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void processFile(file);
          }} />
        </label>
      </div>
    </section>

    <details key={result ? "processed" : "preparing"} className="panel payroll-instructions" open={!result}>
      <summary>Written instructions</summary>
      <ol>
        <li><strong>Go to Reports &amp; Analytics.</strong></li>
        <li><strong>Open All Standard Reports.</strong></li>
        <li><strong>Select Employee Hours for Holiday Import File.</strong></li>
        <li><strong>Set Employee Information Effective Date As of.</strong> Choose the specific date needed for this holiday-hours calculation.</li>
        <li><strong>Select Run and download the report as a CSV.</strong> Keep the Employee Name, Company Code, File Number, Hours, and Pay Class columns. First Name and Last Name columns are also accepted.</li>
        <li><strong>Select one or two holidays, enter each holiday name and date, and choose Pay Group 1, Pay Group 2, or both for each holiday.</strong> Both groups are selected by default. The file chooser becomes available after each holiday has a name, date, and at least one selected pay group.</li>
        <li><strong>Upload the downloaded CSV above.</strong> The Hub adds every Hours row for the same employee, including PTO, applies the employee’s Pay Class rule, checks for duplicates, and automatically saves the summary and searchable employee calculations to Holiday Hours History.</li>
        <li><strong>Review the results.</strong> Check the employees in the import, excluded salary employees, source hours across all classes, employees capped at 8.00, and several individual employees.</li>
        <li><strong>Download the import file named exactly epihne23.csv.</strong> Keep the filename unchanged. It contains Co Code, Batch ID, File #, Hours 3 Code, and Hours 3 Amount.</li>
        <li><strong>In ADP, go to Payroll Dashboard.</strong> Select Manage Payroll, then go to Worksheets.</li>
        <li><strong>Select Import File and choose the downloaded CSV.</strong> Review the ADP import preview and any warnings before completing the import.</li>
      </ol>
      <div className="calculation-note">
        <strong>Calculation used</strong>
        <span><strong>Pay Group 1 — {holidays.filter((holiday) => holiday.payGroups.includes("Pay Group 1")).map((holiday) => holiday.name.trim()).filter(Boolean).join(" + ") || "No holidays assigned"}:</strong> BIRM Supervisor, Drivers Salary Clocking, Offsite Mechanics FT, Office Staff FT, and Manager Salary receive 8.00 hours per holiday.</span>
        <span><strong>Pay Group 2 — {holidays.filter((holiday) => holiday.payGroups.includes("Pay Group 2")).map((holiday) => holiday.name.trim()).filter(Boolean).join(" + ") || "No holidays assigned"}:</strong> Office FT, Mechanics FT, and Salary Manager receive 8.00 hours per holiday.</span>
        <span>Drivers FT, Drivers PT, and other applicable pay classes use PTO-inclusive timecard hours ÷ 2 ÷ 40 × 8, rounded to two decimals and capped at 8.00 hours per holiday.</span>
      </div>
      <p className="privacy-note"><strong>Private processing:</strong> The source file and generated import CSV remain in this browser. Holiday totals and included employee calculation details are saved in payroll-restricted history.</p>
    </details>

    {error && <section className="panel payroll-error"><strong>File not processed</strong><span>{error}</span></section>}
    {(historyMessage || historyError) && <section className={`panel ${historyError ? "payroll-error" : "holiday-history-success"}`}><strong>{historyError ? "History not saved" : "History saved"}</strong><span>{historyError || historyMessage}</span></section>}

    {result && <>
      <section className="payroll-summary-grid" aria-label="Import summary">
        <article><span>Source rows (all classes)</span><strong>{result.sourceRowCount.toLocaleString()}</strong></article>
        <article><span>Employees in import</span><strong>{effectiveRows.length.toLocaleString()}</strong></article>
        <article><span>Source hours (all classes)</span><strong>{number(result.totalSourceHours)}</strong></article>
        <article><span>Employees at holiday cap</span><strong>{effectiveRows.filter((row) => row.holidayHours === 8 * holidays.filter((holiday) => holiday.payGroups.includes(row.payGroup)).length).length.toLocaleString()}</strong></article>
        <article><span>Total holiday hours</span><strong>{number(effectiveRows.reduce((total, row) => total + row.holidayHours, 0))}</strong></article>
      </section>

      <section id="holiday-review-print" className="panel payroll-results">
        <div className="holiday-print-title">
          <p>Holiday hours review</p>
          <h1>{holidays.map((holiday) => holiday.name.trim()).filter(Boolean).join(" + ")}</h1>
          <span>{holidays.map((holiday) => holiday.date).filter(Boolean).join(" · ")}</span>
          <span>{fileName} · {holidayCount} {holidayCount === 1 ? "holiday" : "holidays"} · {matchingRows.length.toLocaleString()} employees</span>
          {employeeSearch.trim() && <span>Filtered to: {employeeSearch.trim()}</span>}
        </div>
        <div className="panel-heading payroll-result-heading">
          <div><p className="eyebrow">Step 2</p><h2>Review calculated hours</h2><span>{fileName} · {holidayCount} {holidayCount === 1 ? "holiday" : "holidays"}</span><span>Employee names appear in this review. The ADP import CSV keeps its required columns.</span></div>
          <div className="payroll-result-actions"><button type="button" className="secondary-button" onClick={printReview}>Print review</button><button type="button" className="secondary-button" onClick={reset}>Start over</button><button type="button" className="upload-button" onClick={downloadImport}>Download epihne23.csv</button></div>
        </div>
        <label className="holiday-employee-search">Find employee by name or file number<input type="search" value={employeeSearch} onChange={(event) => setEmployeeSearch(event.target.value)} placeholder="Name or file number" /></label><p className="holiday-edit-note">You can adjust Hours 3 Amount here. The total and downloaded import CSV use your edited amounts.</p>
        <div className="table-scroll">
          <table className="data-table payroll-preview-table">
            <thead><tr><th>Co Code</th><th>Batch ID</th><th>{sortLabel("employeeName", "Employee Name")}</th><th>{sortLabel("fileNumber", "File #")}</th><th>{sortLabel("payClass", "Pay Class")}</th><th>{sortLabel("payGroup", "Pay Group")}</th><th>Hours 3 Code</th><th>{sortLabel("totalHours", "Combined source hours")}</th><th>{sortLabel("sourceRows", "Source rows")}</th><th>{sortLabel("holidayHours", "Hours 3 Amount")}</th></tr></thead>
            <tbody>{previewRows.map((row) => <tr key={`${row.companyCode}-${row.fileNumber}`}>
              <td>HNE</td><td>Holiday</td><td>{row.employeeName}</td><td>{row.fileNumber}</td><td>{row.payClass}</td><td>{row.payGroup}</td><td>HOL</td><td>{number(row.totalHours)}</td><td>{row.sourceRows}</td><td><input className="holiday-hours-edit" type="number" min="0" max={8 * holidayCount} step="0.01" aria-label={`Hours 3 Amount for ${row.employeeName}`} value={editedHolidayHours[`${row.companyCode}\\u0000${row.fileNumber}`] ?? row.holidayHours.toFixed(2)} onChange={(event) => setEditedHolidayHours((current) => ({ ...current, [`${row.companyCode}\\u0000${row.fileNumber}`]: event.target.value }))} onBlur={(event) => { if (event.target.value.trim() === "") setEditedHolidayHours((current) => { const next = { ...current }; delete next[`${row.companyCode}\\u0000${row.fileNumber}`]; return next; }); }} /><span className="holiday-hours-print-value">{number(row.holidayHours)}</span></td>
            </tr>)}{previewRows.length === 0 && <tr><td colSpan={10}>No employees match that name or file number.</td></tr>}</tbody>
          </table>
        </div>
        <div className="holiday-print-all">
          <table className="data-table payroll-preview-table">
            <thead><tr><th>Employee Name</th><th>File #</th><th>Pay Class</th><th>Pay Group</th><th>Combined source hours</th><th>Hours 3 Amount</th></tr></thead>
            <tbody>{sortedRows.map((row) => <tr key={`print-${row.companyCode}-${row.fileNumber}`}>
              <td>{row.employeeName}</td><td>{row.fileNumber}</td><td>{row.payClass}</td><td>{row.payGroup}</td><td>{number(row.totalHours)}</td><td><strong>{number(row.holidayHours)}</strong></td>
            </tr>)}{sortedRows.length === 0 && <tr><td colSpan={6}>No employees match that name or file number.</td></tr>}</tbody>
          </table>
        </div>
        {matchingRows.length > previewRows.length && <p className="payroll-preview-note">Showing {previewRows.length} of {matchingRows.length.toLocaleString()} matching employees. The downloaded CSV includes all {effectiveRows.length.toLocaleString()} applicable employees.</p>}
      </section>
    </>}
  </div>;
}
