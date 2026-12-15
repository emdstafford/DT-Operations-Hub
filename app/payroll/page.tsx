import Link from "next/link";
import PayrollAccessGate from "@/components/PayrollAccessGate";

export default function PayrollPage() {
  return <main className="page-shell payroll-page">
    <header className="hub-header"><div><p className="eyebrow">Restricted tools</p><h1>Payroll</h1><p>Choose the report you need to prepare.</p></div></header>
    <PayrollAccessGate><div className="payroll-tools-grid">
      <article className="panel payroll-tool-card"><span>Timecard review</span><h2>Timecard Report</h2><p>Print timecards by contract and save hour summaries to compare payrolls.</p><p><Link className="primary-link" href="/payroll/timecards?reprint=latest#saved-payroll">Reprint Last Payroll Sheets</Link></p><div className="payroll-tool-links"><Link href="/payroll/timecards">Open import →</Link><Link href="/payroll/timecard-trends">Timecard comparisons →</Link><Link href="/payroll/timecard-backfill">Backfill daily hours →</Link></div></article>
      <article className="panel payroll-tool-card"><span>Holiday hours</span><h2>Holiday Hours Import</h2><p>Calculate holiday hours and create the ADP import file. Review saved holiday totals in Holiday Hours History.</p><div className="payroll-tool-links"><Link href="/payroll/holiday-hours">Open import →</Link><Link href="/payroll/holiday-trends">Holiday Hours History →</Link></div></article>
      <article className="panel payroll-tool-card"><span>Employee reimbursement</span><h2>Drug Test Reimbursement</h2><p>Search employees, maintain the shared pay-period list, and prepare the ADP file.</p><div className="payroll-tool-links"><Link href="/payroll/drug-test-reimbursement">Open reimbursement →</Link><Link href="/payroll/drug-test-reimbursement#drug-test-reimbursement-history">Drug Test Reimbursement History →</Link></div></article>
    </div></PayrollAccessGate>
  </main>;
}
