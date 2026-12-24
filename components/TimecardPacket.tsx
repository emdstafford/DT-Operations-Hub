"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useUploadHandoff } from "@/components/UploadHandoff";
import TimecardComparisons, { type SavedReport, type TimecardDailyEntry, type TimecardDetailEntry, type TimecardSummaryEntry } from "@/components/TimecardComparisons";
import * as XLSX from "xlsx";
import { timecardSavedHours } from "@/lib/timecardSavedHours";
import { normalizeTimecardContract } from "@/lib/timecardContracts";

type Field = "last" | "first" | "contract" | "inTime" | "outTime" | "hours" | "payCode";
type Columns = Record<Field, number>;
type Source = { name: string; sheets: Record<string, string[][]>; sheet: string; headerRow: number; columns: Columns; dateColumn: number; noteColumn: number; employeeIdColumn: number; fileNumberColumn: number; companyCodeColumn: number; combinedNameColumn: number };
type Shift = { contract: string; last: string; first: string; employeeId: string; fileNumber: string; companyCode: string; date: string; note: string; inTime: string; outTime: string; payCode: string; hundredths: number };
type InvalidRow = { line: number; name: string; contract: string; date: string; hours: string; reason: string };
type DirectoryEmployee = { companyCode: string; fileNumber: string; employeeName: string; employeeId: string };
type Result = { rows: Shift[]; directoryRows: DirectoryEmployee[]; invalid: number; invalidRows: InvalidRow[]; pto: number; subtotals: number; unassigned: number };
type Assignment = { contract_number: string; supervisor: string; start_date: string; end_date: string | null };
type CurrentAssignment = { contract_number: string; supervisor: string };
const fields: Field[] = ["last", "first", "contract", "inTime", "outTime", "hours", "payCode"];
const fieldLabels: Record<Field, string> = { last: "Last name", first: "First name", contract: "Worked department / contract", inTime: "In time", outTime: "Out time", hours: "Hours", payCode: "Pay code / earnings code (exclude PTO)" };
const aliases: Record<Field, string[]> = {
  last: ["last name", "surname"], first: ["first name", "given name"], contract: ["worked department", "contract", "contract number"],
  inTime: ["in time", "time in", "in punch"], outTime: ["out time", "time out", "out punch"], hours: ["hours", "worked hours"], payCode: ["pay code", "paycode", "earnings code"],
};
const normalize = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const detect = (headings: string[], field: Field) => headings.findIndex((name) => aliases[field].includes(normalize(name)));
const detectDate = (headings: string[]) => headings.findIndex((name) => ["pay date", "work date", "worked date", "date", "shift date"].includes(normalize(name)));
const detectNotes = (headings: string[]) => headings.findIndex((name) => ["note", "notes", "comment", "comments", "remark", "remarks"].includes(normalize(name)));
const detectEmployeeId = (headings: string[]) => { const position = headings.findIndex((name) => ["position id", "adp position id"].includes(normalize(name))); return position >= 0 ? position : headings.findIndex((name) => ["employee id", "file number", "file"].includes(normalize(name))); };
const detectFileNumber = (headings: string[]) => headings.findIndex((name) => ["file number", "employee file number", "adp file number", "adp file", "adp file no", "file no", "file", "employee file", "employee file no"].includes(normalize(name)));
const detectCompanyCode = (headings: string[]) => headings.findIndex((name) => ["company code", "co code"].includes(normalize(name)));
const detectCombinedName = (headings: string[]) => headings.findIndex((name) => ["payroll name", "employee name", "driver name", "full name"].includes(normalize(name)));
const detectColumns = (headings: string[]): Columns => Object.fromEntries(fields.map((field) => [field, detect(headings, field)])) as Columns;
const validColumns = (source: Source) => {
  const width = source.sheets[source.sheet]?.[source.headerRow]?.length ?? 0;
  const used = fields.filter((field) => field !== "last" && field !== "first").map((field) => source.columns[field]);
  const namesSeparate = source.columns.last >= 0 && source.columns.first >= 0;
  if (namesSeparate) used.push(source.columns.last, source.columns.first);
  else used.push(source.combinedNameColumn);
  return used.every((index) => index >= 0 && index < width) && new Set(used).size === used.length && (source.dateColumn < 0 || source.dateColumn < width);
};
const unassignedDepartment = "UNASSIGNED_DEPARTMENT";
const hoursLabel = (hundredths: number) => (hundredths / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hoursChange = (current: number, earlier: number) => `${current - earlier > 0 ? "+" : ""}${hoursLabel(current - earlier)}`;
const timecardDateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const dateLabel = (iso: string) => timecardDateFormatter.format(new Date(`${iso}T12:00:00Z`));
const cleanTimecardNote = (value: string) => value.trim().replace(/^(?:(?:Row|In Time|Out Time) Reason:\s*.*?)?(?:Row|In Time|Out Time) Note:\s*/i, "").trim();
function workDate(value: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\s.*)?$/.exec(value.trim()) ?? /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(value.trim());
  if (!match) return null;
  const iso = match[1].length === 4;
  const yearText = iso ? match[1] : match[3];
  const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  const month = Number(iso ? match[2] : match[1]);
  const day = Number(iso ? match[3] : match[2]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
// ADP Position IDs in the HNE export are HNE followed by the six-digit File #.
// Keep leading zeroes. Never interpret an arbitrary employee ID as a file number.
function adpIdentity(fileNumber: string, companyCode: string, employeeId: string) {
  const company = companyCode.trim().toUpperCase() || "HNE";
  const explicit = fileNumber.trim();
  const explicitPosition = /^HNE([0-9]{6})$/i.exec(explicit);
  const position = /^HNE([0-9]{6})$/i.exec(employeeId.trim());
  return { companyCode: company, fileNumber: (company === "HNE" && explicitPosition ? explicitPosition[1] : explicit) || (company === "HNE" ? position?.[1] || "" : "") };
}
function parse(source: Source | null): Result {
  const rows: Shift[] = [];
  const directoryRows: DirectoryEmployee[] = [];
  const invalidRows: InvalidRow[] = [];
  let pto = 0, subtotals = 0, unassigned = 0;
  if (!source || !validColumns(source)) return { rows, directoryRows, invalid: 0, invalidRows, pto, subtotals, unassigned };
  const col = source.columns;
  for (const [index, cells] of source.sheets[source.sheet].slice(source.headerRow + 1).entries()) {
    if (!cells.some((cell) => cell.trim())) continue;
    const rawContract = (cells[col.contract] ?? "").trim();
    const rawName = source.combinedNameColumn >= 0 ? (cells[source.combinedNameColumn] ?? "").trim() : "";
    if (!rawName && !cells[col.last]?.trim() && !cells[col.first]?.trim() && !cells[col.inTime]?.trim() && !cells[col.outTime]?.trim() && / total$/i.test(rawContract)) { subtotals++; continue; }
    const date = workDate(cells[col.inTime] ?? "") ?? (source.dateColumn >= 0 ? workDate(cells[source.dateColumn] ?? "") : null);
    const note = source.noteColumn >= 0 ? cleanTimecardNote(cells[source.noteColumn] ?? "") : "";
    const hourText = (cells[col.hours] ?? "").trim().replaceAll(",", "");
    const hours = Number(hourText);
    const contract = rawContract ? normalizeTimecardContract(rawContract) : unassignedDepartment;
    const comma = rawName.indexOf(",");
    const separateNames = col.last >= 0 && col.first >= 0;
    const last = separateNames ? (cells[col.last] ?? "").trim() : comma >= 0 ? rawName.slice(0, comma).trim() : "";
    const first = separateNames ? (cells[col.first] ?? "").trim() : comma >= 0 ? rawName.slice(comma + 1).trim() : "";
    const employeeId = (cells[source.employeeIdColumn] ?? "").trim() || `name:${last.toLowerCase()}|${first.toLowerCase()}`;
    const identity = adpIdentity(cells[source.fileNumberColumn] ?? "", cells[source.companyCodeColumn] ?? "", employeeId);
    if (last && first) directoryRows.push({ ...identity, employeeId, employeeName: `${first} ${last}` });
    if ((cells[col.payCode] ?? "").trim().toUpperCase() === "PTO") { pto++; continue; }
    const reason = !last || !first ? "Name missing" : !date ? "Work date unreadable" : !hourText || !/^[-+]?\d+(?:\.\d{1,2})?$/.test(hourText) || !Number.isFinite(hours) ? "Hours unreadable" : "";
    if (reason) { invalidRows.push({ line: source.headerRow + index + 2, name: `${first} ${last}`.trim(), contract: rawContract, date: source.dateColumn >= 0 ? (cells[source.dateColumn] ?? "") : (cells[col.inTime] ?? ""), hours: hourText, reason }); continue; }
    if (!rawContract) unassigned++;
    rows.push({ contract, last, first, employeeId, ...identity, date: date!, note, inTime: (cells[col.inTime] ?? "").trim(), outTime: (cells[col.outTime] ?? "").trim(), payCode: (cells[col.payCode] ?? "").trim(), hundredths: Math.round(hours * 100) });
  }
  return { rows, directoryRows, invalid: invalidRows.length, invalidRows, pto, subtotals, unassigned };
}
const total = (rows: Shift[]) => rows.reduce((sum, row) => sum + row.hundredths, 0);
const approvedWithoutSupervisor = new Set(["01SHDR", "011VAN"]);
const omitFromTimecardPrint = (contract: string) => {
  const key = contract.trim().toUpperCase();
  return approvedWithoutSupervisor.has(key) || key.replace(/^0+(?=\d)/, "") === "30512";
};
async function sourceFromFile(upload: File): Promise<Source> {
  if (!/\.(csv|xlsx|xls)$/i.test(upload.name)) throw new Error("Choose an Excel or CSV timecard report.");
  const workbook = XLSX.read(await upload.arrayBuffer(), { type: "array", cellDates: false });
  const sheets: Record<string, string[][]> = {};
  for (const name of workbook.SheetNames) sheets[name] = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: "", raw: false }).map((row) => row.map((value) => String(value ?? "")));
  const choices = workbook.SheetNames.flatMap((sheet) => sheets[sheet].slice(0, 30).map((row, headerRow) => ({ sheet, headerRow, score: fields.filter((field) => detect(row, field) >= 0).length + (detectCombinedName(row) >= 0 ? 2 : 0) })));
  const best = choices.sort((a, b) => b.score - a.score)[0];
  if (!best) throw new Error("This report has no readable sheets or rows.");
  const headings = sheets[best.sheet][best.headerRow];
  return { name: upload.name, sheets, sheet: best.sheet, headerRow: best.headerRow, columns: detectColumns(headings), dateColumn: detectDate(headings), noteColumn: detectNotes(headings), employeeIdColumn: detectEmployeeId(headings), fileNumberColumn: detectFileNumber(headings), companyCodeColumn: detectCompanyCode(headings), combinedNameColumn: detectCombinedName(headings) };
}

function clock(value: string) {
  const match = /(?:^|\s)(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i.exec(value.trim());
  if (match) return `${Number(match[1])}:${match[2]} ${match[3].toUpperCase()}`;
  return value.trim() || "—";
}
function TimecardRows({ rows }: { rows: Shift[] }) {
  return <section className="timecard-period"><table className="data-table timecard-detail-table"><colgroup><col className="timecard-date-col" /><col className="timecard-note-col" /><col className="timecard-in-col" /><col className="timecard-out-col" /><col className="timecard-hours-col" /></colgroup><thead><tr><th>Date</th><th>Notes</th><th>Time In</th><th>Time Out</th><th>Hours</th></tr></thead><tbody>{rows.map((row, index) => <tr key={`${row.inTime}-${index}`}><td>{dateLabel(row.date)}</td><td className="timecard-note-cell" title={cleanTimecardNote(row.note || "") || undefined}>{cleanTimecardNote(row.note || "")}</td><td>{clock(row.inTime)}</td><td>{clock(row.outTime)}</td><td>{hoursLabel(row.hundredths)}</td></tr>)}</tbody></table></section>;
}
type TimecardPerson = {name:string;employeeId:string;rows:Shift[]};
type PrintPersonPart = {person:TimecardPerson;rows:Shift[];continued:boolean};

/** Contract-local printed sheets. Browser page counters cannot reliably reset per contract.
 * On Letter paper, 0.5-inch margins leave 720pt of printable height. Compact
 * 8pt rows cost about 13pt each; reserve roughly 110pt for the contract header,
 * totals, page number, footer, and layout variations.
 */
function paginateContractPeople(people: TimecardPerson[]): PrintPersonPart[][] {
  const pages: PrintPersonPart[][] = [];
  let page: PrintPersonPart[] = [];
  let used = 0;
  const capacity = 44;
  const driverHeadingCost = 3;
  // Notes have extra line height when wrapped; allow for that without dropping
  // or truncating the note. Account for explicit newlines as well.
  const costOfRow = (row: Shift) => Math.max(1, (row.note || "").split(/\r?\n/).reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 54)), 0));
  const nextPage = () => {
    if (page.length) { pages.push(page); page = []; used = 0; }
  };
  for (const person of people) {
    let offset = 0;
    const costs = person.rows.map(costOfRow);
    while (offset < person.rows.length) {
      const available = capacity - used - driverHeadingCost;
      // Don't start a new driver with only one or two rows at the foot of a sheet.
      if (page.length && (available < 1 || (available < 3 && person.rows.length - offset > available))) {
        nextPage();
        continue;
      }
      let take = 0, rowCost = 0;
      while (offset + take < person.rows.length) {
        const cost = costs[offset + take];
        if (rowCost + cost > available && (take > 0 || page.length > 0)) break;
        rowCost += cost;
        take++;
      }
      if (!take) { nextPage(); continue; }
      page.push({ person, rows: person.rows.slice(offset, offset + take), continued: offset > 0 });
      used += driverHeadingCost + rowCost;
      offset += take;
      if (offset < person.rows.length) nextPage();
    }
  }
  nextPage();
  return pages;
}
function HoursInline({ current, previous, currentName }: { current: number; previous: { name: string; hours: number | null } | null; currentName: string }) {
  return <span className="timecard-compare-inline">{previous && <span>Previous {previous.name}: <b>{previous.hours === null ? "Not matched" : hoursLabel(previous.hours)}</b></span>}<span>Current {currentName}: <b>{hoursLabel(current)}</b></span>{previous && previous.hours !== null && <span className={current < previous.hours ? "timecard-hours-down" : current > previous.hours ? "timecard-hours-up" : ""}>Change from last payroll: <b>{hoursChange(current, previous.hours)}</b></span>}</span>;
}
export default function TimecardPacket({ reprintMode = false }: { reprintMode?: boolean }) {
  const handoff = useUploadHandoff();
  const [file, setFile] = useState<Source | null>(null);
  const [payrollName, setPayrollName] = useState("");
  const [confirmedPayrollName, setConfirmedPayrollName] = useState("");
  const [error, setError] = useState("");
  const [excludeUnreadable, setExcludeUnreadable] = useState(false);
  const [savedReports, setSavedReports] = useState<SavedReport[]>([]);
  const [savedId, setSavedId] = useState("");
  const [savedReportSearch, setSavedReportSearch] = useState("");
  const [comparisonId, setComparisonId] = useState("");
  const [selectedSupervisor, setSelectedSupervisor] = useState("");
  const [selectedContract, setSelectedContract] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSavedId(params.get("payroll") || "");
    setComparisonId(params.get("previous") || "");
  }, []);
  const [savedPacket, setSavedPacket] = useState<(SavedReport & { rows: Shift[] }) | null>(null);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [savedError, setSavedError] = useState("");
  const matchingSavedReports = useMemo(() => {
    const term = normalize(savedReportSearch);
    return savedReports.filter((report) => report.id === savedId || !term || normalize(`${report.payroll_name} ${report.period_start} ${report.period_end} ${dateLabel(report.period_start)} ${dateLabel(report.period_end)} ${report.source_file} ${new Date(report.saved_at).toLocaleDateString("en-US")}`).includes(term));
  }, [savedReports, savedReportSearch, savedId]);
  const result = useMemo<Result>(() => savedPacket ? { rows: savedPacket.rows, directoryRows: [], invalid: 0, invalidRows: [], pto: 0, subtotals: 0, unassigned: 0 } : parse(file), [file, savedPacket]);
  const directoryMissing = useMemo(() => {
    const known = new Set(result.directoryRows.filter((row) => row.fileNumber).map((row) => `${row.companyCode}\u0000${row.employeeId}`));
    return new Set(result.directoryRows.filter((row) => !row.fileNumber && !known.has(`${row.companyCode}\u0000${row.employeeId}`)).map((row) => `${row.companyCode}\u0000${row.employeeId}`)).size;
  }, [result.directoryRows]);
  const ready = !loadingSaved && (!!savedPacket || (!!file && validColumns(file) && (result.invalid === 0 || excludeUnreadable))) && result.rows.length > 0;
  useEffect(() => {
    if (!file || savedPacket || !ready || !payrollName.trim()) {
      setConfirmedPayrollName("");
      return;
    }
    // Save ready uploads automatically; debounce payroll-number typing.
    const timer = window.setTimeout(() => setConfirmedPayrollName(payrollName.trim()), 600);
    return () => window.clearTimeout(timer);
  }, [file, savedPacket, ready, payrollName]);
  useEffect(() => {
    let active = true;
    void (async () => {
      const { data, error } = await supabase.from("timecard_summary_history").select("id,payroll_name,pay_date,period_start,period_end,source_file,saved_at").is("archived_at", null).order("period_end", { ascending: false }).order("saved_at", { ascending: false }).limit(250);
      if (!active) return;
      if (error) setSavedError(`Could not load saved payrolls: ${error.message}`);
      else {
        const reports = (data ?? []) as SavedReport[];
        setSavedReports(reports);
        if (new URLSearchParams(window.location.search).get("reprint") === "latest" && reports.length) setSavedId(reports[0].id);
      }
    })();
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!savedId) { setLoadingSaved(false); return; }
    let active = true;
    setLoadingSaved(true); setSavedError(""); setSavedPacket(null); setFile(null);
    void (async () => {
      try {
        const { data, error } = await supabase.from("timecard_summary_history").select("id,payroll_name,pay_date,period_start,period_end,source_file,saved_at,summary,detail_rows").eq("id", savedId).is("archived_at", null).single();
        if (error) throw error;
        const details = data.detail_rows as TimecardDetailEntry[];
        if (!Array.isArray(details) || !details.length) throw new Error("This older payroll has totals only; its time punches were not saved. Upload its original file once to enable reprinting.");
        if (active) {
          setSavedPacket({ ...data, rows: details.map((row) => ({ ...row, payCode: "" })) } as SavedReport & { rows: Shift[] });
          setPayrollName(data.payroll_name); setConfirmedPayrollName("");
        }
      } catch (cause) { if (active) setSavedError(cause instanceof Error ? cause.message : (cause as { message?: string }).message || "Could not open this saved payroll."); }
      finally { if (active) setLoadingSaved(false); }
    })();
    return () => { active = false; };
  }, [savedId]);
  useEffect(() => { setExcludeUnreadable(false); }, [file]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [currentAssignments, setCurrentAssignments] = useState<CurrentAssignment[]>([]);
  const [supervisorStatus, setSupervisorStatus] = useState<"loading" | "ready" | "error">("loading");
  const [assignmentName, setAssignmentName] = useState<Record<string, string>>({});
  const [assignmentSaving, setAssignmentSaving] = useState("");
  const [assignmentErrors, setAssignmentErrors] = useState<Record<string, string>>({});
  const [supervisorChoices, setSupervisorChoices] = useState<string[]>([]);
  const [previousPayroll, setPreviousPayroll] = useState<SavedReport | null>(null);
  const [firstPayroll, setFirstPayroll] = useState<SavedReport | null>(null);
  const [comparisonStatus, setComparisonStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const contracts = useMemo(() => {
    const groups = new Map<string, Map<string, Shift[]>>();
    for (const row of result.rows) {
      const contract = normalizeTimecardContract(row.contract);
      if (!groups.has(contract)) groups.set(contract, new Map());
      const people = groups.get(contract)!;
      const person = `${row.employeeId}\u0000${row.last}\u0000${row.first}`;
      if (!people.has(person)) people.set(person, []);
      people.get(person)!.push(row);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([contract, people]) => ({
      contract,
      people: [...people].sort(([, rowsA], [, rowsB]) => rowsA[0].last.localeCompare(rowsB[0].last, undefined, { sensitivity: "base" }) || rowsA[0].first.localeCompare(rowsB[0].first, undefined, { sensitivity: "base" }) || rowsA[0].employeeId.localeCompare(rowsB[0].employeeId)).map(([, rows]) => ({ name: `${rows[0].last}, ${rows[0].first}`, employeeId: rows[0].employeeId, rows: rows.sort((a, b) => a.date.localeCompare(b.date) || a.inTime.localeCompare(b.inTime)) })),
    }));
  }, [result.rows]);
  const eligibleContracts = contracts.filter(({ contract }) => !omitFromTimecardPrint(contract));
  const packetSupervisors = [...new Set(eligibleContracts.flatMap(({ contract, people }) => supervisorsFor(contract, people.flatMap((person) => person.rows))))].sort((a, b) => a.localeCompare(b));
  const printContracts = eligibleContracts.filter(({ contract, people }) =>
    (!selectedContract || contract === selectedContract) &&
    (!selectedSupervisor || supervisorsFor(contract, people.flatMap((person) => person.rows)).includes(selectedSupervisor)));
  const excludedRows = result.rows.filter((row) => omitFromTimecardPrint(row.contract)).sort((a, b) =>
    a.contract.localeCompare(b.contract, undefined, { numeric: true }) ||
    a.last.localeCompare(b.last, undefined, { sensitivity: "base" }) ||
    a.first.localeCompare(b.first, undefined, { sensitivity: "base" }) ||
    a.date.localeCompare(b.date) || a.inTime.localeCompare(b.inTime));
  function downloadExcludedRows() {
    if (!excludedRows.length) return;
    const worksheet = XLSX.utils.json_to_sheet(excludedRows.map((row) => ({
      "Work Date": row.date,
      Driver: `${row.first} ${row.last}`.trim(),
      Contract: row.contract,
      "Time In": row.inTime,
      "Time Out": row.outTime,
      Hours: row.hundredths / 100,
    })));
    worksheet["!cols"] = [{ wch: 14 }, { wch: 28 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 10 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Excluded Timecards");
    const safeName = (payrollName.trim() || "timecards").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "");
    XLSX.writeFile(workbook, `${safeName}-excluded-shuttle-van.xlsx`);
  }

  async function readFile(upload?: File) {
    if (!upload) return;
    setError("");
    setExcludeUnreadable(false);
    try {
      const source = await sourceFromFile(upload);
      setConfirmedPayrollName(""); setSavedId(""); setSavedPacket(null); setSavedError(""); setFile(source);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to read this report."); }
  }
  useEffect(() => {
    const file = handoff.take("timecards");
    if (file) void readFile(file);
  // Consume the in-memory file once when this page opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    let active = true;
    void (async () => {
      const [dated, current] = await Promise.all([
        supabase.from("contract_assignment_periods").select("contract_number,supervisor,start_date,end_date"),
        supabase.from("contract_supervisors").select("contract_number,supervisor"),
      ]);
      if (!active) return;
      if (dated.error || current.error) { setSupervisorStatus("error"); return; }
      setAssignments((dated.data ?? []) as Assignment[]);
      setCurrentAssignments((current.data ?? []) as CurrentAssignment[]);
      setSupervisorStatus("ready");
    })();
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void supabase.rpc("supervisor_options").then(({ data }) => {
      if (active) setSupervisorChoices((data ?? []).map((row: { supervisor: string }) => row.supervisor));
    });
    return () => { active = false; };
  }, []);
  function supervisorsFor(contract: string, rows: Shift[]) {
    const contractKey = normalizeTimecardContract(contract);
    const datedForContract = assignments.filter((item) => normalizeTimecardContract(item.contract_number) === contractKey);
    const datedNames = datedForContract.filter((item) => rows.some((row) => item.start_date <= row.date && (!item.end_date || row.date <= item.end_date))).map((item) => item.supervisor);
    // Fall back only when there is no dated history for the contract at all.
    const names = datedNames.length ? datedNames : datedForContract.length ? [] : currentAssignments.filter((item) => normalizeTimecardContract(item.contract_number) === contractKey).map((item) => item.supervisor);
    return [...new Set(names.map((name) => name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }
  const allDates = result.rows.map((row) => row.date).sort();
  const periodStart = savedPacket?.period_start || allDates[0] || "";
  const periodEnd = savedPacket?.period_end || allDates[allDates.length - 1] || "";
  useEffect(() => {
    if (!periodStart || !periodEnd) { return; }
    let active = true;
    setComparisonStatus("loading"); setPreviousPayroll(null); setFirstPayroll(null);
    void (async () => {
      const fields = "id,payroll_name,pay_date,period_start,period_end,source_file,saved_at,summary";
      const query = supabase.from("timecard_summary_history").select(fields).is("archived_at", null);
      const [history, baseline] = await Promise.all([
        comparisonId ? query.eq("id", comparisonId).maybeSingle() : query.lt("period_end", periodStart).order("period_end", { ascending: false }).order("saved_at", { ascending: false }).limit(1).maybeSingle(),
        supabase.from("timecard_comparison_baseline").select("report_id").eq("id", true).maybeSingle(),
      ]);
      if (!active) return;
      if (history.error) { setComparisonStatus("error"); return; }
      setPreviousPayroll((history.data as SavedReport | null) ?? null);
      setComparisonStatus("ready");
      // Baseline trouble must not block the prior-payroll comparison or printing.
      if (baseline.data?.report_id) {
        const original = await supabase.from("timecard_summary_history").select(fields).eq("id", baseline.data.report_id).is("archived_at", null).maybeSingle();
        if (!active) return;
        setFirstPayroll((original.data as SavedReport | null) ?? null);
      }
    })();
    return () => { active = false; };
  }, [periodStart, periodEnd, comparisonId]);
  function savedHours(report: SavedReport | null, contract: string, employeeId?: string, name?: string) {
    if (!report) return null;
    return timecardSavedHours(report.summary, contract, employeeId, name, historyEntries);
  }
  const historyEntries = useMemo<TimecardSummaryEntry[]>(() => contracts.flatMap(({ contract, people }) => people.map((person) => ({
    contract, employeeId: person.employeeId, name: person.name, hundredths: total(person.rows),
  })).filter((entry) => entry.hundredths > 0)), [contracts]);
  const dailyEntries = useMemo<TimecardDailyEntry[]>(() => {
    const totals = new Map<string, TimecardDailyEntry>();
    for (const row of result.rows) {
      const contract = normalizeTimecardContract(row.contract);
      const key = `${row.date}\u0000${contract}`;
      const current = totals.get(key);
      totals.set(key, { date: row.date, contract, hundredths: (current?.hundredths ?? 0) + row.hundredths });
    }
    return [...totals.values()].filter((entry) => entry.hundredths > 0);
  }, [result.rows]);
  const detailRows = useMemo<TimecardDetailEntry[]>(() => result.rows.map((row) => ({ contract: row.contract, last: row.last, first: row.first, employeeId: row.employeeId, fileNumber: row.fileNumber, companyCode: row.companyCode, date: row.date, note: row.note, inTime: row.inTime, outTime: row.outTime, hundredths: row.hundredths })), [result.rows]);
  const unassigned = supervisorStatus === "ready" ? printContracts.filter(({ contract, people }) => contract !== unassignedDepartment && !approvedWithoutSupervisor.has(contract.trim().toUpperCase()) && !supervisorsFor(contract, people.flatMap((person) => person.rows)).length) : [];
  const knownSupervisors = [...new Set([...supervisorChoices, ...assignments.map((item) => item.supervisor), ...currentAssignments.map((item) => item.supervisor)].map((name) => name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  async function assignSupervisor(contract: string, rows: Shift[]) {
    const supervisor = (assignmentName[contract] || "").trim();
    const dates = rows.map((row) => row.date).sort();
    if (!knownSupervisors.includes(supervisor) || !dates.length) { setAssignmentErrors((current) => ({ ...current, [contract]: "Choose a supervisor from the list." })); return; }
    setAssignmentSaving(contract); setAssignmentErrors((current) => ({ ...current, [contract]: "" }));
    try {
      const result = await supabase.rpc("assign_timecard_contract_supervisor", { p_contract: contract, p_supervisor: supervisor, p_start: dates[0], p_end: dates[dates.length - 1] });
      if (result.error) setAssignmentErrors((current) => ({ ...current, [contract]: result.error.code === "42501" ? "Payroll access for historical assignments must be enabled in Supabase." : result.error.message }));
      else {
        setAssignments((current) => [...current, { contract_number: contract, supervisor, start_date: dates[0], end_date: dates[dates.length - 1] }]);
        setAssignmentName((current) => ({ ...current, [contract]: "" }));
      }
    } catch (reason) { setAssignmentErrors((current) => ({ ...current, [contract]: reason instanceof Error ? reason.message : "Could not save this assignment." })); }
    finally { setAssignmentSaving(""); }
  }
  const refreshSavedReports = useCallback(async () => {
    const { data, error } = await supabase.from("timecard_summary_history").select("id,payroll_name,pay_date,period_start,period_end,source_file,saved_at").is("archived_at", null).order("period_end", { ascending: false }).order("saved_at", { ascending: false }).limit(250);
    if (!error) setSavedReports((data ?? []) as SavedReport[]);
  }, []);
  const uploadControls = <details className="panel timecard-settings no-print" open={!reprintMode || (!!file && !savedPacket)}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>Upload a new or corrected payroll</summary>
      <div className="timecard-payroll-fields"><label>Payroll number<input type="text" value={payrollName} maxLength={100} placeholder="Example: #49" onChange={(event) => setPayrollName(event.target.value)} /></label><div className="timecard-report-picker"><label className="primary-link timecard-file-button">Upload report<input type="file" accept=".csv,.xlsx,.xls" onChange={(event) => void readFile(event.target.files?.[0])} /></label><span title={file?.name || undefined}>{file?.name || "CSV or Excel file"}</span></div><p>Automatically saves when the report is readable and the payroll number is entered. Reuse the same number for corrected reports.</p></div>
      {file && <details className="timecard-column-options" open={!validColumns(file) || directoryMissing > 0} key={`${file.name}-${file.sheet}-${file.headerRow}`}><summary>Match file columns {validColumns(file) ? "(review or change)" : "— action needed"}</summary><p>Select the sheet and header row, then match each required field to its column. The file stays in this browser tab.</p><div className="timecard-fields"><label>Sheet<select value={file.sheet} onChange={(event) => setFile((current) => { if (!current) return current; const sheet = event.target.value; const headerRow = 0; const headings = current.sheets[sheet]?.[headerRow] ?? []; return { ...current, sheet, headerRow, columns: detectColumns(headings), dateColumn: detectDate(headings), noteColumn: detectNotes(headings), employeeIdColumn: detectEmployeeId(headings), fileNumberColumn: detectFileNumber(headings), companyCodeColumn: detectCompanyCode(headings), combinedNameColumn: detectCombinedName(headings) }; })}>{Object.keys(file.sheets).map((sheet) => <option key={sheet} value={sheet}>{sheet}</option>)}</select></label><label>Header row<select value={file.headerRow} onChange={(event) => setFile((current) => { if (!current) return current; const headerRow = Number(event.target.value); const headings = current.sheets[current.sheet][headerRow] ?? []; return { ...current, headerRow, columns: detectColumns(headings), dateColumn: detectDate(headings), noteColumn: detectNotes(headings), employeeIdColumn: detectEmployeeId(headings), fileNumberColumn: detectFileNumber(headings), companyCodeColumn: detectCompanyCode(headings), combinedNameColumn: detectCombinedName(headings) }; })}>{file.sheets[file.sheet].slice(0, 30).map((row, index) => <option key={index} value={index}>Row {index + 1}: {row.filter(Boolean).slice(0, 3).join(" · ").slice(0, 90) || "(blank)"}</option>)}</select></label><label>Combined name (Last, First; if separate names are missing)<select value={file.combinedNameColumn} onChange={(event) => setFile((current) => current && ({ ...current, combinedNameColumn: Number(event.target.value) }))}><option value={-1}>Use Last name and First name</option>{(file.sheets[file.sheet][file.headerRow] ?? []).map((heading, index) => <option key={index} value={index}>{heading.trim() || `(unnamed column ${index + 1})`}</option>)}</select></label><label>Work date (if separate from In time)<select value={file.dateColumn} onChange={(event) => setFile((current) => current && ({ ...current, dateColumn: Number(event.target.value) }))}><option value={-1}>Date is included in In time</option>{(file.sheets[file.sheet][file.headerRow] ?? []).map((heading, index) => <option key={index} value={index}>{heading.trim() || `(unnamed column ${index + 1})`} · {String.fromCharCode(65 + index)}</option>)}</select></label><label>Employee ID (optional)<select value={file.employeeIdColumn} onChange={(event) => setFile((current) => current && ({ ...current, employeeIdColumn: Number(event.target.value) }))}><option value={-1}>Match by name</option>{(file.sheets[file.sheet][file.headerRow] ?? []).map((heading, index) => <option key={index} value={index}>{heading.trim() || `(unnamed column ${index + 1})`} · {String.fromCharCode(65 + index)}</option>)}</select></label><label>ADP File Number (or HNE Position ID)<select value={file.fileNumberColumn} onChange={(event) => setFile((current) => current && ({ ...current, fileNumberColumn: Number(event.target.value) }))}><option value={-1}>Use HNE Position ID if available</option>{(file.sheets[file.sheet][file.headerRow] ?? []).map((heading, index) => <option key={index} value={index}>{heading.trim() || `(unnamed column ${index + 1})`} · {String.fromCharCode(65 + index)}</option>)}</select></label><label>Company Code (optional)<select value={file.companyCodeColumn} onChange={(event) => setFile((current) => current && ({ ...current, companyCodeColumn: Number(event.target.value) }))}><option value={-1}>Use HNE</option>{(file.sheets[file.sheet][file.headerRow] ?? []).map((heading, index) => <option key={index} value={index}>{heading.trim() || `(unnamed column ${index + 1})`} · {String.fromCharCode(65 + index)}</option>)}</select></label>{fields.map((field) => <label key={field}>{fieldLabels[field]}<select value={file.columns[field]} onChange={(event) => setFile((current) => current && ({ ...current, columns: { ...current.columns, [field]: Number(event.target.value) } }))}><option value={-1}>Choose column</option>{(file.sheets[file.sheet][file.headerRow] ?? []).map((heading, index) => <option key={index} value={index}>{heading.trim() || `(unnamed column ${index + 1})`} · {String.fromCharCode(65 + index)}</option>)}</select></label>)}</div>{!validColumns(file) && <p role="alert">Match the date, time, hours, department, earnings code, and either both name columns or a combined Payroll Name column.</p>}{validColumns(file) && result.rows.length === 0 && <p role="alert">No timecard rows were found. Check the sheet, Payroll Name or separate name columns, Work date, and Hours columns.</p>}{validColumns(file) && result.invalid > 0 && <p role="alert">{result.invalid} rows could not be read. Check the mapping and data before saving or printing.</p>}</details>}
      {file && <div className="timecard-status"><span>{result.rows.length.toLocaleString()} rows · {hoursLabel(total(result.rows))} hours</span><span>{result.pto} PTO rows excluded</span><span>{result.subtotals} subtotal lines skipped</span>{result.unassigned > 0 && <strong>{result.unassigned} work entries have no department and are included under Unassigned department.</strong>}{comparisonStatus === "loading" && <span>Looking up previous payroll hours…</span>}{comparisonStatus === "ready" && !firstPayroll && previousPayroll && <strong>To show the first ADP payroll, select it under “First payroll in the new system” on Timecard Comparisons.</strong>}{comparisonStatus === "error" && <strong>Saved payroll comparisons are unavailable. The time entries can still print.</strong>}{file.employeeIdColumn < 0 && <strong>No employee ID column found. Comparisons will match drivers by name.</strong>}{directoryMissing > 0 ? <strong role="alert">{directoryMissing} employee{directoryMissing === 1 ? "" : "s"} lack an ADP File Number or recognized HNE Position ID. Correct the column mapping to refresh everyone in Drug Test Reimbursement.</strong> : result.directoryRows.length > 0 && <span>ADP employee IDs recognized for Drug Test Reimbursement.</span>}{result.invalid > 0 && <strong>{result.invalid} rows need review before they can be included.</strong>}{supervisorStatus === "error" && <strong>Supervisor assignments could not be loaded; contract headings will show “Supervisor unavailable.”</strong>}{unassigned.length > 0 && <details className="timecard-unassigned"><summary>{unassigned.length} historical contract{unassigned.length === 1 ? " has" : "s have"} no supervisor assignment for these dates. Review contracts →</summary><p>These contracts may be completed now. Choose who supervised them during the dates in this file. This is separate from reviewing unreadable rows.</p>{unassigned.map(({contract,people}) => { const rows = people.flatMap((person) => person.rows); const dates = rows.map((row) => row.date).sort(); return <div className="timecard-unassigned-row" key={contract}><strong>{contract} · {dateLabel(dates[0])} – {dateLabel(dates[dates.length-1])}</strong><select aria-label={`Supervisor for ${contract}`} value={assignmentName[contract] || ""} onChange={(event) => { setAssignmentName((current) => ({ ...current, [contract]: event.target.value })); setAssignmentErrors((current) => ({ ...current, [contract]: "" })); }}><option value="">Choose supervisor</option>{knownSupervisors.map((name) => <option key={name} value={name}>{name}</option>)}</select><button type="button" disabled={!!assignmentSaving} onClick={() => void assignSupervisor(contract, rows)}>{assignmentSaving === contract ? "Saving…" : "Save assignment"}</button>{assignmentErrors[contract] && <span className="timecard-assignment-error" role="alert">{assignmentErrors[contract]}</span>}</div>; })}</details>}</div>}
      {file && result.invalid > 0 && <details className="timecard-invalid-review"><summary>Review {result.invalid} unreadable rows before saving →</summary><p>These rows are separate from the supervisor assignments. Subtotal lines are skipped automatically; these rows still need review. Excluding them removes their hours from this report and its saved comparison.</p><div className="table-scroll"><table className="data-table"><thead><tr><th>File row</th><th>Reason</th><th>Employee</th><th>Contract</th><th>Work date</th><th>Hours</th></tr></thead><tbody>{result.invalidRows.slice(0, 100).map((row) => <tr key={row.line}><td>{row.line}</td><td>{row.reason}</td><td>{row.name || "—"}</td><td>{row.contract || "—"}</td><td>{row.date || "—"}</td><td>{row.hours || "—"}</td></tr>)}</tbody></table></div>{result.invalid > 100 && <p>Showing the first 100 rows. Correct the source file to review the rest.</p>}<label className="timecard-exclude-confirm"><input type="checkbox" checked={excludeUnreadable} onChange={(event) => setExcludeUnreadable(event.target.checked)} /> I reviewed these rows and want to exclude all {result.invalid} unreadable rows from this payroll packet and saved totals.</label></details>}
    </details>;
  return <div className="report-stack timecard-stack" id="saved-payroll">
    <details className="panel timecard-intro no-print"><summary style={{ cursor: "pointer", fontWeight: 700 }}>What is included and excluded</summary><p>Choose the timecard report for this pay period. The uploaded file is not changed. After you name and save a payroll, its timecard entries are available here to reopen and print anytime.</p><div className="timecard-inclusion-note"><p><strong>Included:</strong> readable timecard work rows, including holiday-coded hours. These hours appear in the packet and saved comparisons.</p><p><strong>Excluded:</strong> rows with the pay code <strong>PTO</strong> and subtotal lines. The printed packet also leaves out contracts <strong>030512, 01SHDR, and 011VAN</strong>; those contracts can still appear in saved comparison totals.</p></div></details>

    {error && <div className="alert alert-error no-print">{error}</div>}
    {!reprintMode && uploadControls}
    <div className="no-print">{loadingSaved && <p role="status">Opening saved timecards…</p>}{savedError && <p className="alert alert-error" role="alert">{savedError}</p>}</div>

    {!savedPacket && ready && confirmedPayrollName ? <TimecardComparisons entries={historyEntries} dailyEntries={dailyEntries} detailRows={detailRows} directoryRows={result.directoryRows} start={periodStart} end={periodEnd} sourceName={file?.name || "Timecard report"} payrollName={confirmedPayrollName} onSaved={refreshSavedReports} /> : !savedPacket && ready && <section className="panel no-print timecard-comparisons"><h2>Save and compare payrolls</h2><p>Enter the payroll name or number above, such as #47. The uploaded timecards will save automatically; wait for the saved confirmation before closing this page.</p></section>}
    {ready && <section className="panel no-print">
      <h2>Pull the original payroll report</h2>
      <p>The same timecard layout as the first payroll run, with previous hours, current hours, and the difference for each driver and contract.</p>
      <div className="timecard-payroll-fields">
        <label>Compare with<select value={comparisonId} onChange={(event) => setComparisonId(event.target.value)}><option value="">Previous pay period (automatic)</option>{savedReports.filter((report) => report.id !== savedId).map((report) => <option key={report.id} value={report.id}>{report.payroll_name} · {dateLabel(report.period_start)} – {dateLabel(report.period_end)}</option>)}</select></label>
        <label>Supervisor<select value={selectedSupervisor} disabled={supervisorStatus !== "ready"} onChange={(event) => { setSelectedSupervisor(event.target.value); setSelectedContract(""); }}><option value="">All supervisors</option>{packetSupervisors.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        <label>Contract<select value={selectedContract} onChange={(event) => setSelectedContract(event.target.value)}><option value="">All contracts</option>{eligibleContracts.filter(({ contract, people }) => !selectedSupervisor || supervisorsFor(contract, people.flatMap((person) => person.rows)).includes(selectedSupervisor)).map(({ contract }) => <option key={contract} value={contract}>{contract === unassignedDepartment ? "Unassigned department" : contract}</option>)}</select></label>
      </div>
      {comparisonStatus === "loading" && <p role="status">Loading previous hours… Wait for the comparison if you need previous totals; current timecards can print now.</p>}
      {comparisonStatus === "error" && <p role="alert">Comparison hours could not be loaded. You can still print the current timecards; previous hours will be omitted.</p>}
      {comparisonStatus === "ready" && !previousPayroll && <p>No previous payroll is available. Choose a saved comparison payroll above, or print the current timecards.</p>}
      {!printContracts.length && <p>No contracts match this selection.</p>}
    </section>}
    {ready && excludedRows.length > 0 && <details className="panel no-print timecard-excluded-rows">
      <summary>Excluded Shuttle and Van timecards · {excludedRows.length} shifts · {hoursLabel(total(excludedRows))} hours</summary>
      <p>These entries are kept out of the printed payroll packet. Download them as an Excel spreadsheet to add to the separate tracking sheet.</p>
      <button type="button" className="primary-link" onClick={downloadExcludedRows}>Download excluded timecards (.xlsx)</button>
      <div className="table-scroll"><table className="data-table"><thead><tr><th>Work date</th><th>Driver</th><th>Contract</th><th>Time in</th><th>Time out</th><th>Hours</th></tr></thead><tbody>{excludedRows.map((row, index) => <tr key={`${row.contract}-${row.employeeId}-${row.date}-${row.inTime}-${index}`}><td>{dateLabel(row.date)}</td><td>{row.first} {row.last}</td><td>{row.contract}</td><td>{clock(row.inTime)}</td><td>{clock(row.outTime)}</td><td>{hoursLabel(row.hundredths)}</td></tr>)}</tbody></table></div>
    </details>}
    <section className="panel timecard-actions no-print"><button className="primary-link" disabled={!ready || !printContracts.length} onClick={() => window.print()}>Print payroll report with timecards</button><span>{ready ? `${printContracts.length} contracts. Each starts on a new page. 030512, 01SHDR, and 011VAN are omitted from this packet.` : "Choose one report. All rows must be readable before printing."}</span></section>

    {ready && <div className="timecard-packet"><div className="timecard-screen-heading no-print"><h2>Packet preview</h2><p>Check hours and contract assignments before printing. “Not matched” means no unambiguous previous total was found.</p></div>{printContracts.flatMap(({ contract, people })=>{
      const contractRows = people.flatMap(person=>person.rows);
      const supervisors = supervisorsFor(contract,contractRows);
      const contractPages = paginateContractPeople(people);
      return contractPages.map((parts,pageIndex)=><section className="timecard-contract timecard-numbered-sheet" key={`${contract}-page-${pageIndex}`}>
        <div className="timecard-sheet-page-number">Page {pageIndex+1}</div>
        <header><div><h2>{contract === unassignedDepartment ? "Unassigned department" : `Contract ${contract}`}{pageIndex>0?" (continued)":""}</h2><span>{payrollName.trim() ? `${payrollName.trim()} · ` : ""}{dateLabel(periodStart)} – {dateLabel(periodEnd)}</span></div><div className="timecard-supervisor-heading"><span>{approvedWithoutSupervisor.has(contract.trim().toUpperCase()) && !supervisors.length ? "No supervisor required" : `Supervisor${supervisors.length===1?"":"s"}`}</span><strong>{supervisors.length?supervisors.join(", "):approvedWithoutSupervisor.has(contract.trim().toUpperCase())?"Approved":supervisorStatus==="loading"?"Loading…":supervisorStatus==="error"?"Unavailable":"Not assigned"}</strong><small>{people.length} employees</small></div></header>
        {pageIndex===0&&<div className="timecard-contract-totals"><div className="timecard-contract-hours"><strong>Contract hours</strong><HoursInline current={total(contractRows)} currentName={payrollName.trim()||"this report"} previous={previousPayroll?{name:previousPayroll.payroll_name,hours:savedHours(previousPayroll,contract)}:null}/></div></div>}
        {parts.map((part,index)=><div className="timecard-person" key={`${part.person.employeeId}-${index}`}><h3><span className="timecard-driver-name">{part.person.name}{part.continued?" (continued)":""}</span><HoursInline current={total(part.person.rows)} currentName={payrollName.trim()||"this report"} previous={previousPayroll?{name:previousPayroll.payroll_name,hours:savedHours(previousPayroll,contract,part.person.employeeId,part.person.name)}:null}/></h3><TimecardRows rows={part.rows}/></div>)}
        {pageIndex===contractPages.length-1&&<footer><span>Reviewed by: ____________________ &nbsp; Date: ______________</span></footer>}
      </section>);
    })}</div>}
    <details className="panel no-print timecard-reprint-panel">
      <summary>Reprint a saved payroll</summary>
      <p className="timecard-reprint-help">Search by payroll number, pay period, or saved date, then choose the saved report to reopen.</p>
      <div className="timecard-reprint-fields">
        <label>Find payroll<input type="search" value={savedReportSearch} placeholder="Example: #49 or Nov 2026" onChange={(event) => setSavedReportSearch(event.target.value)} /></label>
        <label>Saved payroll<select value={savedId} onChange={(event) => { setSavedId(event.target.value); setSavedPacket(null); setSelectedContract(""); setSelectedSupervisor(""); }}><option value="">{matchingSavedReports.length ? "Choose a saved payroll" : "No matching payrolls"}</option>{matchingSavedReports.map((report) => <option key={report.id} value={report.id}>{report.payroll_name} · {dateLabel(report.period_start)} – {dateLabel(report.period_end)} · saved {new Date(report.saved_at).toLocaleDateString("en-US")}</option>)}</select></label>
      </div>
      {savedPacket && <p role="status" className="timecard-reprint-status">Opened {savedPacket.payroll_name} · {savedPacket.rows.length.toLocaleString()} saved time entries. Review the preview below, then choose a contract or supervisor and print the report.</p>}
    </details>

    {reprintMode && uploadControls}



  </div>;
}
