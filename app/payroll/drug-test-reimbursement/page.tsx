import Link from "next/link";
import PayrollAccessGate from "@/components/PayrollAccessGate";

export default function DrugTestReimbursementPage() {
  return <main className="page-shell payroll-page">
    <header className="hub-header">
      <div>
        <p className="eyebrow">Restricted payroll tools</p>
        <h1>Drug Test Reimbursement</h1>
        <p>Prepare a searchable employee list and an ADP import for drug test time.</p>
      </div>
      <div className="payroll-page-actions"><Link className="secondary-button" href="/payroll">All Payroll Tools</Link></div>
    </header>
    <PayrollAccessGate>
      <section className="panel payroll-instructions" style={{ marginTop: 20 }}>
        <div style={{ padding: 20 }}>
          <p className="eyebrow">Setup in progress</p>
          <h2 style={{ marginTop: 0 }}>ADP import details needed before payroll files can be generated</h2>
          <p>The planned workflow will let payroll search the employee directory, add employees to a reimbursement list, and set the paid time for each person. The starting amount will be <strong>1.00 hour per employee</strong>, with an editable amount.</p>
          <p>The final ADP file will include regular pay and fringe using the earning codes and import columns ADP confirms. Those codes and the fringe calculation need to be verified against your ADP setup before the Hub creates a file for upload.</p>
          <h3>When you contact ADP, ask for</h3>
          <ul>
            <li>The current import template or a sample accepted CSV for adding drug test reimbursement pay.</li>
            <li>The earning code to use for regular pay and the earning code or method for fringe.</li>
            <li>Whether each amount is entered as hours, dollars, or both, and how ADP expects the regular and fringe amounts to be calculated.</li>
            <li>Required company code, batch ID, employee identifier, file name, and any other required columns.</li>
          </ul>
          <p className="privacy-note" style={{ margin: "16px -20px -20px" }}><strong>Not ready for import:</strong> This page is a setup placeholder. It does not generate or upload payroll files. Once ADP provides its approved template and earning-code details, the import can be completed to match that format.</p>
        </div>
      </section>
    </PayrollAccessGate>
  </main>;
}
