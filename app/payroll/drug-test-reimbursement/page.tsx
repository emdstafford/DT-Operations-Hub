import Link from "next/link";
import DrugTestReimbursement from "@/components/DrugTestReimbursement";
import PayrollAccessGate from "@/components/PayrollAccessGate";

export default function DrugTestReimbursementPage() {
  return <main className="page-shell payroll-page">
    <header className="hub-header">
      <div>
        <p className="eyebrow">Restricted payroll tools</p>
        <h1>Drug Test Reimbursement</h1>
        <p>Search the saved employee directory, add employees, and adjust reimbursable hours.</p>
      </div>
      <div className="payroll-page-actions"><Link className="secondary-button" href="/payroll">All Payroll Tools</Link></div>
    </header>
    <PayrollAccessGate><DrugTestReimbursement /></PayrollAccessGate>
  </main>;
}
