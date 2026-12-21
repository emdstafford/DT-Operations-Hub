# Daily email data-quality hold

Company-wide safety floor is 90% (unrounded). Supervisor/contract review threshold stays separately configured (normally 95%). A report is held if the selected daily snapshot has no valid positive stop/load total, inconsistent stop counts, company completion below 90%, or available FourKites workbook tracking below 90%. Workbook-level tracking is checked when the DVPT row is present; older imports may not have it. New automated imports reject blank/missing/invalid required stop counts; otherwise preserve imported data even when held.

Both daily-report-ready and daily-performance-report return `ready: false`, `status: "data_quality_hold"` and a human-readable `reason` for held data. The performance endpoint does not emit a delivery plan and the claim endpoint independently refuses to reserve any email on a held date. Existing claim and recipient authorization rules remain intact. The admin Daily Email Reports page displays the hold.

## Power Automate alert branch

In the daily flow, after the Hub readiness HTTP response, check `body('HTTP_Readiness')?['status']` equals `data_quality_hold` (replace action name with the actual one). On true, use the existing approved Outlook/Teams admin notification, not the supervisor distribution:
- Subject: DT Hub — DAILY PERFORMANCE REPORT HELD
- Body: operating date, reason from response, and https://dt-intelligence-hub.vercel.app/daily-reports.
- Terminate the distribution branch without sending supervisor or company performance emails. Do not automatically retry or clear existing delivery claims. For a corrected workbook, verify the source and actual delivery history before any controlled resend.
Missing/unverified imports remain a separate hold path. Never label a held report as successfully delivered.

This document describes the needed Power Automate change; the Hub cannot itself modify the external flow.
