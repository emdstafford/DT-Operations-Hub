"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { PayrollEmployeeRosterRow } from "@/lib/holidayHoursImport";
import { supabase } from "@/lib/supabase";

type SelectedEmployee = PayrollEmployeeRosterRow & { hours: string };
type SavedReimbursementEmployee = PayrollEmployeeRosterRow & { hours: number };
type SavedReimbursement = {
  id: string;
  saved_at: string;
  source_file: string | null;
  period_start: string | null;
  period_end: string | null;
  pay_code: string;
  employee_count: number;
  total_hours: number;
  employee_details: SavedReimbursementEmployee[];
};

type PeriodEntryRow = { company_code: string; file_number: string; employee_name: string; hours: number | string };
type PeriodSettings = { period_start: string; period_end: string; pay_code: string };

const employeeKey = (employee: PayrollEmployeeRosterRow) => `${employee.companyCode}\u0000${employee.fileNumber}`;
const ADP_BATCH_ID = "Drug Test";
const isDateRangeValid = (start: string, end: string) => Boolean(start && end && start <= end);
const dayLabel = (value: string | null) => value ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`)) : "Not set";

export default function DrugTestReimbursement() {
  const [roster, setRoster] = useState<PayrollEmployeeRosterRow[]>([]);
  const [sharedRows, setSharedRows] = useState<SelectedEmployee[]>([]);
  const [search, setSearch] = useState("");
  const [payrollSearch, setPayrollSearch] = useState("");
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState("");
  const [directoryCount, setDirectoryCount] = useState(0);
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [draftPeriodStart, setDraftPeriodStart] = useState("");
  const [draftPeriodEnd, setDraftPeriodEnd] = useState("");
  const [payCode, setPayCode] = useState("DRG");
  const [periodLoading, setPeriodLoading] = useState(true);
  const [periodSaving, setPeriodSaving] = useState(false);
  const [periodError, setPeriodError] = useState("");
  const [periodMessage, setPeriodMessage] = useState("");
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [listMessage, setListMessage] = useState("");
  const [manualAddOpen, setManualAddOpen] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualCompanyCode, setManualCompanyCode] = useState("HNE");
  const [manualSaving, setManualSaving] = useState(false);
  const [history, setHistory] = useState<SavedReimbursement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyMessage, setHistoryMessage] = useState("");
  const [savingHistory, setSavingHistory] = useState(false);
  const [savedSignature, setSavedSignature] = useState("");
  const [printRecordId, setPrintRecordId] = useState("");

  const matches = useMemo(() => {
    const nameQuery = search.trim().toLocaleLowerCase();
    const numberQuery = payrollSearch.trim().toLocaleLowerCase().replace(/^#/, "");
    if (!nameQuery && !numberQuery) return [];
    const alreadyAdded = new Set(sharedRows.map(employeeKey));
    return roster.filter((employee) => !alreadyAdded.has(employeeKey(employee))
      && (!nameQuery || employee.employeeName.toLocaleLowerCase().includes(nameQuery))
      && (!numberQuery || employee.fileNumber.toLocaleLowerCase().replace(/^#/, "").includes(numberQuery))).slice(0, 40);
  }, [roster, search, payrollSearch, sharedRows]);
  const employeeAlreadyInDirectory = useMemo(() => {
    const nameQuery = search.trim().toLocaleLowerCase();
    const numberQuery = payrollSearch.trim().toLocaleLowerCase().replace(/^#/, "");
    return roster.some((employee) => (!nameQuery || employee.employeeName.toLocaleLowerCase().includes(nameQuery))
      && (!numberQuery || employee.fileNumber.toLocaleLowerCase().replace(/^#/, "").includes(numberQuery)));
  }, [roster, search, payrollSearch]);
  const selectedRows = [...sharedRows].sort((a, b) => a.employeeName.localeCompare(b.employeeName, undefined, { sensitivity: "base" }));
  const totalHours = selectedRows.reduce((total, employee) => total + (Number(employee.hours) || 0), 0);
  const validAmounts = selectedRows.every((employee) => employee.hours.trim() !== "" && Number.isFinite(Number(employee.hours)) && Number(employee.hours) >= 0);
  const currentSignature = JSON.stringify({ periodStart, periodEnd, payCode: payCode.trim(), employees: selectedRows.map((row) => ({ companyCode: row.companyCode, fileNumber: row.fileNumber, employeeName: row.employeeName, hours: row.hours })) });
  const printRecord = history.find((record) => record.id === printRecordId) ?? null;

  const refreshDirectory = useCallback(async () => {
    setDirectoryLoading(true);
    setDirectoryError("");
    const { data, error: directoryLoadError } = await supabase.from("payroll_employee_directory").select("company_code,file_number,employee_name").order("employee_name", { ascending: true }).limit(5000);
    setDirectoryLoading(false);
    if (directoryLoadError) {
      setDirectoryError("The employee directory could not be refreshed.");
      return;
    }
    const employees = (data ?? []).map((row) => ({ companyCode: String(row.company_code), fileNumber: String(row.file_number), employeeName: String(row.employee_name) }));
    setRoster(employees);
    setDirectoryCount(employees.length);
  }, []);

  const refreshEntries = useCallback(async (start: string, end: string) => {
    if (!isDateRangeValid(start, end)) {
      setSharedRows([]);
      return;
    }
    setListLoading(true);
    setListError("");
    const { data, error: entriesError } = await supabase.from("drug_test_reimbursement_period_entries")
      .select("company_code,file_number,employee_name,hours")
      .eq("period_start", start).eq("period_end", end)
      .order("employee_name", { ascending: true });
    setListLoading(false);
    if (entriesError) {
      setListError("The shared list could not be refreshed.");
      return;
    }
    setSharedRows(((data ?? []) as PeriodEntryRow[]).map((row) => ({
      companyCode: row.company_code,
      fileNumber: row.file_number,
      employeeName: row.employee_name,
      hours: Number(row.hours).toFixed(2),
    })));
  }, []);

  const refreshSettings = useCallback(async () => {
    setPeriodError("");
    const { data, error: settingsError } = await supabase.from("drug_test_reimbursement_period_settings")
      .select("period_start,period_end,pay_code").eq("singleton", true).maybeSingle();
    setPeriodLoading(false);
    if (settingsError) {
      setPeriodError("The shared payroll period could not be loaded.");
      return null;
    }
    if (!data) {
      setPeriodStart("");
      setPeriodEnd("");
      setDraftPeriodStart("");
      setDraftPeriodEnd("");
      setPayCode("DRG");
      return null;
    }
    const settings = data as PeriodSettings;
    setPeriodStart(settings.period_start);
    setPeriodEnd(settings.period_end);
    setDraftPeriodStart(settings.period_start);
    setDraftPeriodEnd(settings.period_end);
    setPayCode(settings.pay_code || "DRG");
    return settings;
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    const { data, error: loadError } = await supabase.from("drug_test_reimbursement_history")
      .select("id,saved_at,source_file,period_start,period_end,pay_code,employee_count,total_hours,employee_details")
      .order("saved_at", { ascending: false }).limit(100);
    setHistoryLoading(false);
    if (loadError) {
      setHistoryError("Saved reimbursement history could not be loaded.");
      return;
    }
    setHistory((data ?? []) as SavedReimbursement[]);
  }, []);

  useEffect(() => {
    void refreshDirectory();
    void refreshHistory();
    void refreshSettings();
    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshDirectory();
    }, 15000);
    const refreshOnFocus = () => { if (document.visibilityState === "visible") void refreshDirectory(); };
    document.addEventListener("visibilitychange", refreshOnFocus);
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      window.clearInterval(refreshTimer);
      document.removeEventListener("visibilitychange", refreshOnFocus);
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, [refreshDirectory, refreshHistory, refreshSettings]);

  useEffect(() => {
    if (periodStart && periodEnd) void refreshEntries(periodStart, periodEnd);
    else setSharedRows([]);
  }, [periodStart, periodEnd, refreshEntries]);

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

  async function setSharedPeriod() {
    if (!isDateRangeValid(draftPeriodStart, draftPeriodEnd)) {
      setPeriodError("Enter a valid start date and end date for the pay period.");
      return;
    }
    setPeriodSaving(true);
    setPeriodError("");
    setPeriodMessage("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Your payroll session expired. Sign in again, then set the period.");
      const { error: saveError } = await supabase.from("drug_test_reimbursement_period_settings").upsert({
        singleton: true,
        period_start: draftPeriodStart,
        period_end: draftPeriodEnd,
        pay_code: payCode.trim() || "DRG",
        updated_by: authData.user.id,
        updated_at: new Date().toISOString(),
      }, { onConflict: "singleton" });
      if (saveError) throw saveError;
      setPeriodStart(draftPeriodStart);
      setPeriodEnd(draftPeriodEnd);
      setPeriodMessage(`Shared list set to ${dayLabel(draftPeriodStart)}–${dayLabel(draftPeriodEnd)}.`);
      setHistoryMessage("");
      await refreshEntries(draftPeriodStart, draftPeriodEnd);
    } catch (cause) {
      setPeriodError(cause instanceof Error ? cause.message : "The pay period could not be saved.");
    } finally {
      setPeriodSaving(false);
    }
  }

  async function refreshSharedList() {
    const settings = await refreshSettings();
    if (settings) await refreshEntries(settings.period_start, settings.period_end);
    else if (periodStart && periodEnd) await refreshEntries(periodStart, periodEnd);
    await refreshDirectory();
  }

  async function addEmployeeToSharedList(employee: PayrollEmployeeRosterRow) {
    if (!isDateRangeValid(periodStart, periodEnd)) {
      setListError("Set the pay period before adding employees.");
      return;
    }
    setListError("");
    setListMessage("");
    const { data: userData, error: authError } = await supabase.auth.getUser();
    if (authError || !userData.user) {
      setListError("Your payroll session expired. Sign in again to add an employee.");
      return;
    }
    const { error: addError } = await supabase.from("drug_test_reimbursement_period_entries").insert({
      period_start: periodStart,
      period_end: periodEnd,
      company_code: employee.companyCode,
      file_number: employee.fileNumber,
      employee_name: employee.employeeName,
      hours: 1,
      added_by: userData.user.id,
      updated_by: userData.user.id,
    });
    if (addError?.code === "23505") {
      setListMessage(`${employee.employeeName} is already on the shared list for this period.`);
      await refreshEntries(periodStart, periodEnd);
      return;
    }
    if (addError) {
      setListError("The employee could not be added to the shared list.");
      return;
    }
    setListMessage(`${employee.employeeName} was added to the shared list.`);
    setHistoryMessage("");
    await refreshEntries(periodStart, periodEnd);
  }

  async function addManualEmployee(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const employee = {
      companyCode: manualCompanyCode.trim().toUpperCase(),
      fileNumber: payrollSearch.trim(),
      employeeName: manualName.trim(),
    };
    if (!employee.companyCode || !employee.fileNumber || !employee.employeeName) return;
    const { data: userData, error: authError } = await supabase.auth.getUser();
    if (authError || !userData.user) {
      setDirectoryError("Your payroll session expired. Sign in again to add an employee.");
      return;
    }
    setManualSaving(true);
    setDirectoryError("");
    const now = new Date().toISOString();
    const { error: directorySaveError } = await supabase.from("payroll_employee_directory").insert({
      company_code: employee.companyCode,
      file_number: employee.fileNumber,
      employee_name: employee.employeeName,
      last_seen_at: now,
      source: "manual_payroll_entry",
      source_file: null,
      updated_at: now,
    });
    if (directorySaveError?.code === "23505") {
      setDirectoryError("That payroll number is already in the employee directory. Search by the number to find it.");
      setManualSaving(false);
      await refreshDirectory();
      return;
    }
    if (directorySaveError) {
      setDirectoryError("The employee could not be added to the saved directory.");
      setManualSaving(false);
      return;
    }
    await refreshDirectory();
    setManualAddOpen(false);
    setManualName("");
    setManualCompanyCode("HNE");
    setManualSaving(false);
    await addEmployeeToSharedList(employee);
    setSearch("");
    setPayrollSearch("");
  }

  async function updateEmployeeHours(employee: SelectedEmployee, rawHours: string) {
    const amount = Number(rawHours);
    if (!rawHours.trim() || !Number.isFinite(amount) || amount < 0) {
      setListError(`Enter a valid hour amount for ${employee.employeeName}.`);
      return;
    }
    const { data: userData, error: authError } = await supabase.auth.getUser();
    if (authError || !userData.user) {
      setListError("Your payroll session expired. Sign in again to save the hours.");
      return;
    }
    const { error: updateError } = await supabase.from("drug_test_reimbursement_period_entries").update({
      hours: amount,
      updated_by: userData.user.id,
      updated_at: new Date().toISOString(),
    }).eq("period_start", periodStart).eq("period_end", periodEnd).eq("company_code", employee.companyCode).eq("file_number", employee.fileNumber);
    if (updateError) {
      setListError(`Hours for ${employee.employeeName} could not be saved.`);
      await refreshEntries(periodStart, periodEnd);
      return;
    }
    setListError("");
    setHistoryMessage("");
  }

  async function removeEmployee(employee: SelectedEmployee) {
    const { error: removeError } = await supabase.from("drug_test_reimbursement_period_entries").delete()
      .eq("period_start", periodStart).eq("period_end", periodEnd)
      .eq("company_code", employee.companyCode).eq("file_number", employee.fileNumber);
    if (removeError) {
      setListError(`Could not remove ${employee.employeeName} from the shared list.`);
      return;
    }
    setSharedRows((rows) => rows.filter((row) => employeeKey(row) !== employeeKey(employee)));
    setListError("");
    setListMessage(`${employee.employeeName} was removed from the shared list.`);
    setHistoryMessage("");
  }

  async function saveReimbursement() {
    if (!selectedRows.length || !validAmounts || !payCode.trim() || !isDateRangeValid(periodStart, periodEnd) || currentSignature === savedSignature) return;
    setSavingHistory(true);
    setHistoryError("");
    setHistoryMessage("");
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Your payroll session expired. Sign in again, then save this history record.");
      const details = selectedRows.map((employee) => ({ companyCode: employee.companyCode, fileNumber: employee.fileNumber, employeeName: employee.employeeName, hours: Number(employee.hours) }));
      const { error: saveError } = await supabase.from("drug_test_reimbursement_history").insert({
        saved_by: authData.user.id,
        period_start: periodStart,
        period_end: periodEnd,
        pay_code: payCode.trim(),
        employee_count: details.length,
        total_hours: Number(totalHours.toFixed(2)),
        employee_details: details,
      });
      if (saveError) throw saveError;
      setSavedSignature(currentSignature);
      setHistoryMessage(`${details.length} employee${details.length === 1 ? "" : "s"} saved to history for ${dayLabel(periodStart)}–${dayLabel(periodEnd)}.`);
      await refreshHistory();
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : "The reimbursement could not be saved to history.");
    } finally {
      setSavingHistory(false);
    }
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

  const unmatchedSearch = Boolean((search.trim() || payrollSearch.trim()) && !employeeAlreadyInDirectory);

  return <div className="payroll-tool-stack drug-test-tool">
    <section className="panel payroll-results">
      <div className="panel-heading payroll-result-heading">
        <div><p className="eyebrow">Shared pay period</p><h2>Choose reimbursement period</h2><span>Changes here apply to the shared list for payroll users.</span></div>
        <button type="button" className="secondary-button" disabled={periodLoading || periodSaving} onClick={() => void refreshSharedList()}>{periodLoading ? "Loading…" : periodSaving ? "Saving…" : "Refresh shared list"}</button>
      </div>
      <div className="drug-test-period-fields">
        <label>Period start<input type="date" value={draftPeriodStart} onChange={(event) => setDraftPeriodStart(event.target.value)} /></label>
        <label>Period end<input type="date" value={draftPeriodEnd} onChange={(event) => setDraftPeriodEnd(event.target.value)} /></label>
        <label>Payroll number<input type="search" value={payrollSearch} onChange={(event) => setPayrollSearch(event.target.value)} placeholder="Example: #49" /></label>
        <button type="button" className="upload-button" disabled={periodSaving || !isDateRangeValid(draftPeriodStart, draftPeriodEnd) || !payCode.trim()} onClick={() => void setSharedPeriod()}>{periodSaving ? "Saving…" : "Use this period"}</button>
      </div>
      {periodError && <p className="drug-test-history-error" role="alert">{periodError}</p>}
      {periodMessage && <p className="drug-test-history-message" role="status">{periodMessage}</p>}
    </section>

    <section className="panel payroll-results">
      <div className="panel-heading payroll-result-heading"><div><p className="eyebrow">Step 1</p><h2>Find and add employees</h2><span>Search by name or payroll number.</span></div><span>{directoryCount.toLocaleString()} employees</span></div>
      <label className="holiday-employee-search">Employee name<input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setManualName(event.target.value); }} placeholder="Start typing a name" /></label>
      {directoryError && <p className="drug-test-history-error" role="alert">{directoryError}</p>}
      {directoryLoading && !roster.length && <p className="payroll-preview-note" role="status">Refreshing employee directory…</p>}
      {(search.trim() || payrollSearch.trim()) && <div className="table-scroll"><table className="data-table payroll-preview-table"><thead><tr><th>Employee</th><th>Payroll #</th><th>Company code</th><th></th></tr></thead><tbody>
        {matches.map((employee) => <tr key={employeeKey(employee)}><td>{employee.employeeName}</td><td>{employee.fileNumber}</td><td>{employee.companyCode}</td><td><button type="button" className="secondary-button" disabled={!isDateRangeValid(periodStart, periodEnd)} onClick={() => void addEmployeeToSharedList(employee)}>Add employee</button></td></tr>)}
        {matches.length === 0 && <tr><td colSpan={4}>{roster.length ? "No new employees match that search. They may already be on the shared list." : "No employees are in the saved directory yet."}</td></tr>}
      </tbody></table></div>}
      {(search.trim() || payrollSearch.trim()) && matches.length === 40 && <p className="payroll-preview-note">Showing 40 matches. Type more characters to narrow the list.</p>}
      {unmatchedSearch && payrollSearch.trim() && <details className="drug-test-manual-add" open={manualAddOpen} onToggle={(event) => setManualAddOpen(event.currentTarget.open)}>
        <summary>Add an employee with this payroll number</summary>
        <form onSubmit={(event) => void addManualEmployee(event)}>
          <label>Employee name<input required value={manualName} onChange={(event) => setManualName(event.target.value)} /></label>
          <label>Company code<input required value={manualCompanyCode} onChange={(event) => setManualCompanyCode(event.target.value.toUpperCase())} maxLength={20} /></label>
          <button type="submit" className="upload-button" disabled={manualSaving || !isDateRangeValid(periodStart, periodEnd)}>{manualSaving ? "Adding…" : "Save employee and add to period"}</button>
        </form>
      </details>}
      {listError && <p className="drug-test-history-error" role="alert">{listError}</p>}
      {listMessage && <p className="drug-test-history-message" role="status">{listMessage}</p>}
    </section>

    <section className="panel payroll-results">
      <div className="panel-heading payroll-result-heading"><div><p className="eyebrow">Step 2</p><h2>Shared reimbursement list</h2><span>{dayLabel(periodStart)}–{dayLabel(periodEnd)} · {selectedRows.length} employee{selectedRows.length === 1 ? "" : "s"} · {totalHours.toFixed(2)} hours</span></div><button type="button" className="secondary-button" disabled={listLoading || !periodStart || !periodEnd} onClick={() => void refreshEntries(periodStart, periodEnd)}>{listLoading ? "Refreshing…" : "Refresh list"}</button></div>
      {listLoading && !selectedRows.length ? <p className="payroll-preview-note" role="status">Loading the shared reimbursement list…</p> : selectedRows.length ? <div className="table-scroll"><table className="data-table payroll-preview-table"><thead><tr><th>Employee</th><th>Payroll #</th><th>Company code</th><th>Hours</th><th></th></tr></thead><tbody>
        {selectedRows.map((employee) => <tr key={employeeKey(employee)}><td>{employee.employeeName}</td><td>{employee.fileNumber}</td><td>{employee.companyCode}</td><td><input className="holiday-hours-edit" aria-label={`Hours for ${employee.employeeName}`} type="number" min="0" step="0.01" value={employee.hours} onChange={(event) => setSharedRows((rows) => rows.map((row) => employeeKey(row) === employeeKey(employee) ? { ...row, hours: event.target.value } : row))} onBlur={(event) => void updateEmployeeHours(employee, event.target.value)} /></td><td><button type="button" className="archive-button" onClick={() => void removeEmployee(employee)}>Remove</button></td></tr>)}
      </tbody></table></div> : <p className="drug-test-history-empty">No employees have been added for this period yet.</p>}
      {listError && <p className="drug-test-history-error" role="alert">{listError}</p>}
      {listMessage && <p className="drug-test-history-message" role="status">{listMessage}</p>}
      <div className="drug-test-actions">
        <button type="button" className="secondary-button" disabled={!selectedRows.length || !validAmounts || !payCode.trim() || savingHistory || currentSignature === savedSignature} onClick={() => void saveReimbursement()}>{savingHistory ? "Saving…" : currentSignature === savedSignature ? "Saved to history" : "Save to history"}</button>
        <button type="button" className="upload-button" disabled={!selectedRows.length || !payCode.trim() || !validAmounts} onClick={downloadImport}>Download for ADP</button>
      </div>
      {historyMessage && <p className="drug-test-history-message" role="status">{historyMessage}</p>}
      {historyError && <p className="drug-test-history-error" role="alert">{historyError}</p>}
    </section>

    <section className="panel drug-test-history" id="drug-test-reimbursement-history">
      <div className="panel-heading payroll-result-heading"><div><p className="eyebrow">Saved records</p><h2>Drug Test Reimbursement History</h2><span>Saved reimbursement snapshots for payroll users.</span></div><button className="secondary-button" type="button" disabled={historyLoading} onClick={() => void refreshHistory()}>{historyLoading ? "Refreshing…" : "Refresh history"}</button></div>
      {historyError && <p className="drug-test-history-error" role="alert">{historyError}</p>}
      {history.length ? <div className="drug-test-history-list">{history.map((record) => <details className="drug-test-history-record" key={record.id}>
        <summary><span><strong>{dayLabel(record.period_start)}–{dayLabel(record.period_end)}</strong><small>Saved {new Date(record.saved_at).toLocaleString()} · {record.employee_count} employee{record.employee_count === 1 ? "" : "s"} · {Number(record.total_hours).toFixed(2)} hours · Pay Code {record.pay_code}</small></span><button type="button" className="secondary-button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setPrintRecordId(record.id); }}>Print</button></summary>
        <div className="table-scroll"><table className="data-table payroll-preview-table"><thead><tr><th>Employee</th><th>Payroll #</th><th>Company code</th><th>Hours</th></tr></thead><tbody>
          {record.employee_details.map((employee, index) => <tr key={`${record.id}-${employee.companyCode}-${employee.fileNumber}-${index}`}><td>{employee.employeeName}</td><td>{employee.fileNumber}</td><td>{employee.companyCode}</td><td>{Number(employee.hours).toFixed(2)}</td></tr>)}
        </tbody></table></div>
      </details>)}</div> : <p className="drug-test-history-empty">{historyLoading ? "Loading saved reimbursement records…" : "No reimbursement records have been saved yet."}</p>}
    </section>

    {printRecord && <section id="drug-test-history-print" aria-hidden="true">
      <h1>Drug Test Reimbursement</h1>
      <p className="drug-test-print-meta">Pay Period: {dayLabel(printRecord.period_start)}–{dayLabel(printRecord.period_end)}</p>
      <p className="drug-test-print-meta">Saved {new Date(printRecord.saved_at).toLocaleString()}</p>
      <p className="drug-test-print-meta">Pay Code: {printRecord.pay_code} · {printRecord.employee_count} employee{printRecord.employee_count === 1 ? "" : "s"} · {Number(printRecord.total_hours).toFixed(2)} total hours</p>
      <table><thead><tr><th>Employee</th><th>Payroll #</th><th>Company code</th><th>Hours</th></tr></thead><tbody>
        {printRecord.employee_details.map((employee, index) => <tr key={`${employee.companyCode}-${employee.fileNumber}-${index}`}><td>{employee.employeeName}</td><td>{employee.fileNumber}</td><td>{employee.companyCode}</td><td>{Number(employee.hours).toFixed(2)}</td></tr>)}
      </tbody></table>
    </section>}
  </div>;
}
