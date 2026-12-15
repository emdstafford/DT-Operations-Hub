"use client";

import { useMemo, useRef, useState } from "react";
import { parsePayrollEmployeeRoster, type PayrollEmployeeRosterRow } from "@/lib/holidayHoursImport";

type SelectedEmployee = PayrollEmployeeRosterRow & { hours: string };

const employeeKey = (employee: PayrollEmployeeRosterRow) => `${employee.companyCode}\u0000${employee.fileNumber}`;

export default function DrugTestReimbursement() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [roster, setRoster] = useState<PayrollEmployeeRosterRow[]>([]);
  const [rosterName, setRosterName] = useState("");
  const [selected, setSelected] = useState<Record<string, SelectedEmployee>>({});
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [batchId, setBatchId] = useState("Drug Test");
  const [hoursCode, setHoursCode] = useState("DRG");

  const matches = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return roster.filter((employee) => !selected[employeeKey(employee)] && (!query || `${employee.employeeName} ${employee.fileNumber}`.toLocaleLowerCase().includes(query))).slice(0, 40);
  }, [roster, search, selected]);
  const selectedRows = Object.values(selected).sort((a, b) => a.employeeName.localeCompare(b.employeeName, undefined, { sensitivity: "base" }));
  const totalHours = selectedRows.reduce((total, employee) => total + (Number(employee.hours) || 0), 0);
  const validAmounts = selectedRows.every((employee) => employee.hours.trim() !== "" && Number.isFinite(Number(employee.hours)) && Number(employee.hours) >= 0);

  async function loadRoster(file?: File) {
    if (!file) return;
    setError("");
    try {
      if (!file.name.toLocaleLowerCase().endsWith(".csv")) throw new Error("Choose an employee roster saved as a CSV file.");
      const employees = parsePayrollEmployeeRoster(await file.text());
      setRoster(employees);
      setRosterName(file.name);
      setSelected({});
      setSearch("");
    } catch (cause) {
      setRoster([]);
      setRosterName("");
      setSelected({});
      setError(cause instanceof Error ? cause.message : "The employee file could not be read.");
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function addEmployee(employee: PayrollEmployeeRosterRow) {
    const key = employeeKey(employee);
    setSelected((current) => current[key] ? current : { ...current, [key]: { ...employee, hours: "1.00" } });
  }

  function downloadImport() {
    if (!selectedRows.length || !batchId.trim() || !hoursCode.trim() || !validAmounts) return;
    const quote = (value: string) => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
    const csv = [
      ["Co Code", "Batch ID", "File #", "Hours 3 Code", "Hours 3 Amount"],
      ...selectedRows.map((employee) => [employee.companyCode, batchId.trim(), employee.fileNumber, hoursCode.trim(), Number(employee.hours).toFixed(2)]),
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

  return <div className="payroll-tool-stack">
    <section className="panel payroll-upload-panel">
      <div><h2>Load employees for this reimbursement</h2><p>Use the employee-hours CSV from Holiday Hours or another ADP roster CSV with Company Code, File Number, and employee name. New timecard uploads do not refresh this list automatically.</p></div>
      <div className="payroll-upload-actions">
        <label className="upload-button payroll-file-button">{rosterName ? "Choose a different roster" : "Choose employee CSV"}<input ref={fileInput} type="file" accept=".csv,text/csv" onChange={(event) => void loadRoster(event.target.files?.[0])} /></label>
        {rosterName && <span>{rosterName} · {roster.length.toLocaleString()} employees</span>}
      </div>
    </section>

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
        {selectedRows.length ? <div className="table-scroll"><table className="data-table payroll-preview-table"><thead><tr><th>Employee</th><th>File #</th><th>Company code</th><th>Hours 3 Amount</th><th></th></tr></thead><tbody>
          {selectedRows.map((employee) => {
            const key = employeeKey(employee);
            return <tr key={key}><td>{employee.employeeName}</td><td>{employee.fileNumber}</td><td>{employee.companyCode}</td><td><input className="holiday-hours-edit" aria-label={`Hours for ${employee.employeeName}`} type="number" min="0" step="0.01" value={employee.hours} onChange={(event) => setSelected((current) => ({ ...current, [key]: { ...current[key], hours: event.target.value } }))} /></td><td><button type="button" className="archive-button" onClick={() => setSelected((current) => { const next = { ...current }; delete next[key]; return next; })}>Remove</button></td></tr>;
          })}
        </tbody></table></div> : <p className="payroll-preview-note">Search the roster above and add the employees who completed a drug test.</p>}
        <p className="payroll-preview-note">Each employee starts at 1.00 hour. Adjust the amount for each person as needed. This list stays in the browser and is not saved to payroll history.</p>
        <div className="holiday-preupload-fields" style={{ padding: 18 }}>
          <div>
            <label>Batch ID<input type="text" value={batchId} onChange={(event) => setBatchId(event.target.value)} /></label>
            <label>Hours 3 Code<input type="text" value={hoursCode} onChange={(event) => setHoursCode(event.target.value)} placeholder="Enter the ADP code confirmed for regular pay + fringe" /></label>
          </div>
          <p className="payroll-preview-note">DRG is set as the Hours 3 Code. The Hub cannot validate earning-code behavior against ADP; this uses the same file columns as Holiday Hours.</p>
          <button type="button" className="upload-button" disabled={!selectedRows.length || !batchId.trim() || !hoursCode.trim() || !validAmounts} onClick={downloadImport}>Download for ADP</button>
        </div>
      </section>
    </>}

    <section className="panel payroll-instructions">
      <div style={{ padding: 20 }}>
        <p className="eyebrow">ADP format</p>
        <h2 style={{ marginTop: 0 }}>Same five-column CSV structure as Holiday Hours</h2>
        <p><code>Co Code, Batch ID, File #, Hours 3 Code, Hours 3 Amount</code></p>
        <p>The employee search and adjustable hours are ready to use after loading a roster. The Hours 3 Code defaults to DRG, and the hours amount is exported as entered. The Hub does not determine a dollar amount for regular pay or fringe.</p>
      </div>
    </section>
  </div>;
}
