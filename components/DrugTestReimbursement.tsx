"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parsePayrollEmployeeRoster, type PayrollEmployeeRosterRow } from "@/lib/holidayHoursImport";
import { supabase } from "@/lib/supabase";

type SelectedEmployee = PayrollEmployeeRosterRow & { hours: string };
type SavedReimbursementEmployee = PayrollEmployeeRosterRow & { hours: number };
type SavedReimbursement = {
  id: string;
  saved_at: string;
  source_file: string | null;
  pay_code: string;
  employee_count: number;
  total_hours: number;
  employee_details: SavedReimbursementEmployee[];
};

const employeeKey = (employee: PayrollEmployeeRosterRow) => `${employee.companyCode}\u0000${employee.fileNumber}`;
const ADP_BATCH_ID = "Drug Test";

export default function DrugTestReimbursement() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [roster, setRoster] = useState<PayrollEmployeeRosterRow[]>([]);
  const [rosterName, setRosterName] = useState("");
  const [selected, setSelected] = useState<Record<string, SelectedEmployee>>({});
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [directoryMessage, setDirectoryMessage] = useState("Loading the saved payroll employee directory…");
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [payCode, setPayCode] = useState("DRG");
  const [history, setHistory] = useState<SavedReimbursement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyMessage, setHistoryMessage] = useState("");
  const [savingHistory, setSavingHistory] = useState(false);
  const [savedSignature, setSavedSignature] = useState("");
  const [printRecordId, setPrintRecordId] = useState("");

  const matches = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return roster.filter((employee) => !selected[employeeKey(employee)] && (!query || `${employee.employeeName} ${employee.fileNumber}`.toLocaleLowerCase().includes(query))).slice(0, 40);
  }, [roster, search, selected]);
  const selectedRows = Object.values(selected).sort((a, b) => a.employeeName.localeCompare(b.employeeName, undefined, { sensitivity: "base" }));
  const totalHours = selectedRows.reduce((total, employee) => total + (Number(employee.hours) || 0), 0);
  const validAmounts = selectedRows.every((employee) => employee.hours.trim() !== "" && Number.isFinite(Number(employee.hours)) && Number(employee.hours) >= 0);
  const currentSignature = JSON.stringify({ payCode: payCode.trim(), employees: selectedRows.map((row) => ({ companyCode: row.companyCode, fileNumber: row.fileNumber, employeeName: row.employeeName, hours: row.hours })) });
  const printRecord = history.find((record) => record.id === printRecordId) ?? null;

  const refreshDirectory = useCallback(async () => {
    setDirectoryLoading(true);
    setDirectoryMessage("");
    const { data, error: directoryError } = await supabase.from("payroll_employee_directory").select("company_code,file_number,employee_name").order("employee_name", { ascending: true }).limit(5000);
    setDirectoryLoading(false);
    if (directoryError) {
      setDirectoryMessage("The shared employee directory could not be loaded. You can still choose an employee roster CSV and retry saving it.");
      return;
    }
    const employees = (data ?? []).map((row) => ({ companyCode: row.company_code, fileNumber: row.file_number, employeeName: row.employee_name }));
    setRoster(employees);
    setRosterName(employees.length ? "Saved employee directory" : "");
    setDirectoryMessage(employees.length
      ? `${employees.length.toLocaleString()} employees are saved and searchable. Roster uploads and timecards with File Number mapped will add or update these records.`
      : "No employees are saved yet. Upload an employee roster CSV or save timecards with ADP File Number mapped.");
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    const { data, error: loadError } = await supabase.from("drug_test_reimbursement_history")
      .select("id,saved_at,source_file,pay_code,employee_count,total_hours,employee_details")
      .order("saved_at", { ascending: false }).limit(100);
    setHistoryLoading(false);
    if (loadError) {
      setHistoryError("Saved reimbursement history could not be loaded.");
      return;
    }
    setHistory((data ?? []) as SavedReimbursement[]);
  }, []);

  useEffect(() => { void refreshDirectory(); void refreshHistory(); }, [refreshDirectory, refreshHistory]);

  useEffect(() => {
    if (!printRecordId || !printRecord) return;
    const cleanup = () => {
      document.body.classList.remove("drug-test-print-mode");
      setPrintRecordId("");
    };
    document.body.classList.add("drug-test-print-mode");
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
    return () => {
      window.removeEventListener("afterprint", cleanup);
      document.body.classList.remove("drug-test-print-mode");
    };
  }, [printRecordId, printRecord]);

  async function loadRoster(file?: File) {
    if (!file) return;
    setError("");
    try {
      if (!file.name.toLocaleLowerCase().endsWith(".csv")) throw new Error("Choose an employee roster saved as a CSV file.");
      const employees = parsePayrollEmployeeRoster(await file.text());
      const savedAt = new Date().toISOString();
      const { error: saveError } = await supabase.from("payroll_employee_directory").upsert(employees.map((employee) => ({
        company_code: employee.companyCode,
        file_number: employee.fileNumber,
        employee_name: employee.employeeName,
        last_seen_at: savedAt,
        source: "roster_upload",
        source_file: file.name,
        updated_at: savedAt,
      })), { onConflict: "company_code,file_number" });
      if (saveError) throw new Error(`Employees were read, but could not be saved to the shared directory: ${saveError.message}`);
      setSelected({});
      setSearch("");
      setRosterName(file.name);
      await refreshDirectory();
      setDirectoryMessage(`${employees.length.toLocaleString()} employees from ${file.name} were saved to the shared directory. They will remain available and matching records will update on later uploads.`);
    } catch (cause) {
      setRoster([]);
      setRosterName("");
      setSelected({});
      setError(cause instanceof Error ? cause.message : "The employee file could not be read.");
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function saveReimbursement() {
    if (!selectedRows.length || !validAmounts || !payCode.trim() || currentSignature === savedSignature) return;
    setSavingHistory(true);
    setHistoryError("");
    setHistoryMessage("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Your payroll session expired. Sign in again, then save this reimbursement.");
      const details = selectedRows.map((employee) => ({
        companyCode: employee.companyCode,
        fileNumber: employee.fileNumber,
        employeeName: employee.employeeName,
        hours: Number(employee.hours),
      }));
      const { error: saveError } = await supabase.from("drug_test_reimbursement_history").insert({
        saved_by: authData.user.id,
        source_file: rosterName || null,
        pay_code: payCode.trim(),
        employee_count: details.length,
        total_hours: Number(totalHours.toFixed(2)),
        employee_details: details,
      });
      if (saveError) throw new Error(saveError.message);
      setSavedSignature(currentSignature);
      setHistoryMessage(`${details.length} employee${details.length === 1 ? "" : "s"} saved to reimbursement history.`);
      await refreshHistory();
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : "The reimbursement could not be saved.");
    } finally {
      setSavingHistory(false);
    }
  }

  function addEmployee(employee: PayrollEmployeeRosterRow) {
    const key = employeeKey(employee);
    setSelected((current) => current[key] ? current : { ...current, [key]: { ...employee, hours: "1.00" } });
    setHistoryMessage("");
  }

  function downloadImport() {
    if (!selectedRows.length || !payCode.trim() || !validAmounts) return;
    const quote = (value: string) => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
    const csv = [
      ["Co Code", "Batch ID", "File #", "Hours 3 Code", "Hours 3 Amount"],
      ...selectedRows.map((employee) => [employee.companyCode, ADP_BATCH_ID, employee.fileNumber, payCode.trim(), Number(employee.hours).toFixed(2)]),
    ].map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "epihne23.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return <div className="payroll-tool-stack drug-test-tool">
    <section className="panel payroll-upload-panel">
      <div><h2>Load employees for this reimbursement</h2><p>The saved directory is available here automatically. Upload an employee-hours CSV from Holiday Hours or another ADP roster to add or update names and file numbers.</p></div>
      <div className="payroll-upload-actions">
        <label className="upload-button payroll-file-button">{rosterName ? "Choose a different roster" : "Choose employee CSV"}<input ref={fileInput} type="file" accept=".csv,text/csv" onChange={(event) => void loadRoster(event.target.files?.[0])} /></label>
        {rosterName && <span>{rosterName} · {roster.length.toLocaleString()} employees</span>}
        <button type="button" className="secondary-button" disabled={directoryLoading} onClick={() => void refreshDirectory()}>{directoryLoading ? "Refreshing…" : "Refresh employee directory"}</button>
      </div>
    </section>

    {directoryMessage && <p className="payroll-preview-note" role="status">{directoryMessage}</p>}
    {error && <section className="panel payroll-error"><strong>Employee file not loaded</strong><span>{error}</span></section>}

    {roster.length > 0 && <>
      <section className="panel payroll-results">
        <div className="panel-heading payroll-result-heading"><div><p className="eyebrow">Step 1</p><h2>Find and add employees</h2><span>Search by employee name or file number.</span></div></div>
        <label className="holiday-employee-search">Search employee roster<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Employee name or file number" /></label>
        <div className="table-scroll"><table className="data-table payroll-preview-table"><thead><tr><th>Employee</th><th>File #</th><th>Company code</th><th></th></tr></thead><tbody>
          {matches.map((employee) => <tr key={employeeKey(employee)}><td>{employee.employeeName}</td><td>{employee.fileNumber}</td><td>{employee.companyCode}</td><td><button type="button" className="secondary-button" onClick={() => addEmployee(employee)}>Add employee</button></td></tr>)}
          {matches.length === 0 && <tr><td colSpan={4}>{search.trim() ? "No employees match that search, or they are already added." : "All matching employees have been added. Search by name or file number to find another."}</td></tr>}
        </tbody></table></div>
        {roster.length > 40 && <p className="payroll-preview-note">Showing up to 40 matching employees. Narrow the search to find someone farther down the roster.</p>}
      </section>

      <section className="panel payroll-results">
        <div className="panel-heading payroll-result-heading"><div><p className="eyebrow">Step 2</p><h2>Review reimbursement hours</h2><span>{selectedRows.length} employee{selectedRows.length === 1 ? "" : "s"} · {totalHours.toFixed(2)} total hours</span></div></div>
        {selectedRows.length ? <div className="table-scroll"><table className="data-table payroll-preview-table"><thead><tr><th>Employee</th><th>File #</th><th>Company code</th><th>Hours</th><th></th></tr></thead><tbody>
          {selectedRows.map((employee) => {
            const key = employeeKey(employee);
            return <tr key={key}><td>{employee.employeeName}</td><td>{employee.fileNumber}</td><td>{employee.companyCode}</td><td><input className="holiday-hours-edit" aria-label={`Hours for ${employee.employeeName}`} type="number" min="0" step="0.01" value={employee.hours} onChange={(event) => { setHistoryMessage(""); setSelected((current) => ({ ...current, [key]: { ...current[key], hours: event.target.value } })); }} /></td><td><button type="button" className="archive-button" onClick={() => { setHistoryMessage(""); setSelected((current) => { const next = { ...current }; delete next[key]; return next; }); }}>Remove</button></td></tr>;
          })}
        </tbody></table></div> : <p className="payroll-preview-note">Search the roster above and add the employees who completed a drug test.</p>}
        <p className="payroll-preview-note">Each employee starts at 1.00 hour. Adjust the hours as needed. The employee directory is saved for future timecard uploads.</p>
        <div className="drug-test-pay-fields">
          <label>Pay Code<input type="text" value={payCode} onChange={(event) => { setPayCode(event.target.value); setHistoryMessage(""); }} maxLength={20} /></label>
          <span>Pay Code is sent to ADP with the hours entered for each employee.</span>
        </div>
        <div className="drug-test-actions">
          <button type="button" className="secondary-button" disabled={!selectedRows.length || !validAmounts || !payCode.trim() || savingHistory || currentSignature === savedSignature} onClick={() => void saveReimbursement()}>{savingHistory ? "Saving…" : currentSignature === savedSignature ? "Saved to history" : "Save to history"}</button>
          <button type="button" className="upload-button" disabled={!selectedRows.length || !payCode.trim() || !validAmounts} onClick={downloadImport}>Download for ADP</button>
        </div>
        {historyMessage && <p className="drug-test-history-message" role="status">{historyMessage}</p>}
        {historyError && <p className="drug-test-history-error" role="alert">{historyError}</p>}
      </section>
    </>}

    <section className="panel drug-test-history">
      <div className="panel-heading payroll-result-heading"><div><p className="eyebrow">Saved records</p><h2>Drug Test Reimbursement History</h2><span>Saved employee hours and Pay Code are available to payroll users.</span></div><button className="secondary-button" type="button" disabled={historyLoading} onClick={() => void refreshHistory()}>{historyLoading ? "Refreshing…" : "Refresh history"}</button></div>
      {historyError && <p className="drug-test-history-error" role="alert">{historyError}</p>}
      {history.length ? <div className="drug-test-history-list">{history.map((record) => <details className="drug-test-history-record" key={record.id}>
        <summary><span><strong>{new Date(record.saved_at).toLocaleString()}</strong><small>{record.employee_count} employee{record.employee_count === 1 ? "" : "s"} · {Number(record.total_hours).toFixed(2)} hours · Pay Code {record.pay_code}</small></span><button type="button" className="secondary-button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setPrintRecordId(record.id); }}>Print</button></summary>
        <div className="table-scroll"><table className="data-table payroll-preview-table"><thead><tr><th>Employee</th><th>File #</th><th>Company code</th><th>Hours</th></tr></thead><tbody>
          {record.employee_details.map((employee, index) => <tr key={`${record.id}-${employee.companyCode}-${employee.fileNumber}-${index}`}><td>{employee.employeeName}</td><td>{employee.fileNumber}</td><td>{employee.companyCode}</td><td>{Number(employee.hours).toFixed(2)}</td></tr>)}
        </tbody></table></div>
      </details>)}</div> : <p className="drug-test-history-empty">{historyLoading ? "Loading saved reimbursement records…" : "No reimbursement records have been saved yet."}</p>}
    </section>

    {printRecord && <section id="drug-test-history-print" aria-hidden="true">
      <h1>Drug Test Reimbursement</h1>
      <p className="drug-test-print-meta">Saved {new Date(printRecord.saved_at).toLocaleString()}</p>
      <p className="drug-test-print-meta">Pay Code: {printRecord.pay_code} · {printRecord.employee_count} employee{printRecord.employee_count === 1 ? "" : "s"} · {Number(printRecord.total_hours).toFixed(2)} total hours</p>
      <table><thead><tr><th>Employee</th><th>File #</th><th>Company code</th><th>Hours</th></tr></thead><tbody>
        {printRecord.employee_details.map((employee, index) => <tr key={`${employee.companyCode}-${employee.fileNumber}-${index}`}><td>{employee.employeeName}</td><td>{employee.fileNumber}</td><td>{employee.companyCode}</td><td>{Number(employee.hours).toFixed(2)}</td></tr>)}
      </tbody></table>
    </section>}
  </div>;
}
