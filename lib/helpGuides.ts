export type Audience = "all" | "payroll" | "operations" | "admin" | "fuel";
export type Guide = {
  id: string; category: string; title: string; summary: string; audience: Audience;
  steps: string[]; verify: string; stop: string; keywords: string[];
  source: string; sourceUrl?: string; toolPath?: string;
  status: "reference" | "review-needed" | "approved"; allowAI: boolean;
};
export type HelpAccess = { role: string; payroll: boolean; fuel: boolean; approved: boolean };
export const categories = ["IT & computers", "ADP Workforce Now", "DT Intelligence Hub", "Company procedures"];
export function canReadGuide(g: Pick<Guide, "audience">, a: HelpAccess) {
  if (!a.approved) return false;
  if (g.audience === "all") return true;
  if (g.audience === "admin") return a.role === "admin";
  if (g.audience === "payroll") return a.payroll && a.role !== "dashboard_contracts_fuel_viewer";
  if (g.audience === "fuel") return a.fuel;
  return ["admin", "uploader", "viewer"].includes(a.role);
}
const it = "IT & computers", adp = "ADP Workforce Now", hub = "DT Intelligence Hub";
const adpSource = "ADP reporting overview and Workforce Now walkthrough; exact Davenport menus require confirmation.";
const adpUrl = "https://www.adp.com/what-we-offer/products/adp-workforce-now/insights";
const hubSource = "DT Operations Hub application source, reviewed December 31, 2026.";
const add = (g: Omit<Guide,"allowAI">): Guide => ({...g, allowAI: true});
export const starterGuides: Guide[] = [
add({id:"new-laptop",category:it,title:"Set up a replacement Windows laptop",summary:"A checklist from unboxing to handing the computer to the employee.",audience:"all",status:"review-needed",keywords:["new computer","laptop","onboarding","replacement","setup","windows","install"],source:"General Windows setup; company enrollment and software checklist must be confirmed by IT.",steps:[
"Get IT approval and confirm which employee, location, and existing computer the replacement is for. Record its asset tag, serial number and computer name.",
"Connect power and approved company internet. Turn on the computer. Follow the company-approved Windows setup and enrollment instructions; do not create a personal Microsoft account or bypass a required work sign-in.",
"Open Start → Settings → Windows Update. Check for updates, apply approved updates and restart as requested. Check again after restarting.",
"Ask the authorized IT administrator to verify device enrollment, antivirus, encryption and the NinjaOne agent. Use only the approved installer and correct device/location profile.",
"Install approved applications from the company checklist. Sign in as the employee using their own credentials and MFA; never ask for their password.",
"Move approved work files and browser bookmarks using the separate guides. Confirm Outlook and printers work.",
"Test required apps and a print job with the employee. Update the asset record and keep the old laptop secure until IT approves its return or wipe."
],verify:"The employee can sign in, open required applications, find files and bookmarks, print, and IT confirms the device is managed.",stop:"Stop if setup asks for administrator credentials, recovery keys, an unknown company enrollment, or software you have not been authorized to install."}),
add({id:"chrome-bookmarks",category:it,title:"Move Google Chrome bookmarks to a new computer",summary:"Export a bookmarks file from the old PC and import it on the new one.",audience:"all",status:"reference",keywords:["favorites","bookmark","chrome","browser","transfer","saved websites","new laptop"],source:"Google Chrome Help",sourceUrl:"https://support.google.com/chrome/answer/96816?hl=en-001",steps:[
"On the old PC, open Chrome in the employee's work profile. Press Ctrl + Shift + O to open Bookmark Manager, or open the three-dot menu and find Bookmarks and lists.",
"In Bookmark Manager, open its own three-dot menu and choose Export bookmarks. Save the HTML file in an approved temporary company location.",
"Move the HTML file to the new computer through approved company storage. Do not email it to a personal account or export passwords.",
"Open Chrome on the new computer in the employee's work profile. From the three-dot menu choose Bookmarks and lists → Import bookmarks and settings.",
"Choose the bookmarks HTML file, then complete the import. Press Ctrl + Shift + O and check the Imported or Other bookmarks folder.",
"Visit a few important saved sites. After verification, remove the temporary export according to IT policy."
],verify:"The employee's work bookmark folders and expected website links are present.",stop:"If the work profile is locked, missing or controlled by a company policy, contact IT instead of changing the policy."}),
add({id:"edge-favorites",category:it,title:"Move Microsoft Edge favorites",summary:"Bring bookmarks from Edge or a saved HTML file.",audience:"all",status:"reference",keywords:["edge","favorites","bookmarks","browser","move","transfer"],source:"Microsoft Edge Support",sourceUrl:"https://support.microsoft.com/en-us/edge/import-your-favorites-and-passwords-in-microsoft-edge",steps:[
"On the old computer, open the employee's Microsoft Edge work profile.",
"Open Favorites (Ctrl + Shift + O), open the Favorites menu and choose Export favorites when available. Save the HTML file in company-approved storage.",
"On the new PC, open Edge with the approved work profile. Go to the three-dot menu → Settings → Profiles → Import browser data.",
"Choose the option to import from a favorites/bookmarks HTML file and select the saved file. If importing from another browser on the same PC, select only Favorites or bookmarks.",
"Check the favorites list and open a few expected sites. Remove the temporary file once IT authorizes cleanup."
],verify:"Favorites open on the new computer without transferring passwords or personal browser data.",stop:"If import is blocked by policy or a profile belongs to another employee, ask IT."}),
add({id:"move-work-files",category:it,title:"Move work files safely",summary:"Transfer Desktop, Documents and other approved work folders without losing data.",audience:"all",status:"review-needed",keywords:["backup","onedrive","files","documents","desktop","downloads","transfer"],source:"General work-file migration checklist; verify the company-approved storage method.",steps:[
"Ask the employee which work files they need and identify the approved company storage location. Keep the old computer until the transfer is verified.",
"Open File Explorer on the old computer. Review Desktop, Documents, Downloads and any approved work folders with the employee.",
"Copy only approved files into company-approved storage or the managed work OneDrive account. Do not copy passwords, private personal files, or unapproved payroll records.",
"On the new PC, sign in to the approved work storage account and confirm sync has finished. Open several transferred files from their intended locations.",
"Compare folders and check with the employee that important work is present; have IT approve the old device's retirement."
],verify:"Representative files open and the employee confirms the needed folders are available.",stop:"Do not wipe or reassign the old device without IT approval and verified backup."}),
add({id:"windows-printer",category:it,title:"Add a printer and print a test page",summary:"Connect a company printer in Windows 11.",audience:"all",status:"reference",keywords:["printer","print","scanner","default","test page","windows"],source:"Microsoft Windows Support",sourceUrl:"https://support.microsoft.com/en-us/windows/hardware/printer/add-or-install-a-printer-in-windows",steps:[
"Identify the correct company printer by name/location. Confirm it has power and is connected by approved network or USB.",
"Click Start → Settings → Bluetooth & devices → Printers & scanners.",
"Choose Add device. Wait for Windows to find printers, then select Add device beside the correct printer.",
"Open the printer from Printers & scanners and choose Print test page. If needed, select the intended printer as default according to IT policy.",
"If no printer appears, check that the PC is on the approved network, then ask IT for the authorized driver, printer name or address."
],verify:"A test page prints on the correct device.",stop:"Do not download random drivers, change network settings, or enter an administrator password without approval."}),
add({id:"outlook-setup",category:it,title:"Set up Outlook on a replacement computer",summary:"Connect an existing company mailbox and verify email.",audience:"all",status:"review-needed",keywords:["email","outlook","mailbox","office","microsoft 365","teams","sign in","mfa"],source:"General Microsoft 365 setup; exact Davenport account provisioning is managed by IT.",steps:[
"Confirm the employee's existing work email address and that the approved Outlook application is installed.",
"Open Outlook. Select the option to add an account and enter the employee's work email address.",
"Have the employee complete their own sign-in and MFA. Do not collect their password or MFA code.",
"Wait for mailbox folders and calendar to load. Check Inbox, Sent Items and calendar.",
"Send a harmless test message to an authorized colleague and confirm receipt and reply. Ask IT to grant shared mailbox access if needed."
],verify:"The user can receive and send a test message and view their calendar.",stop:"Contact IT if a certificate warning, unexpected sign-in prompt, or access-denied message appears. Do not bypass warnings."}),
add({id:"ninja-check",category:it,title:"Check a computer in NinjaOne and request help",summary:"Confirm whether a device is online, then document a support issue.",audience:"all",status:"review-needed",keywords:["ninja","ninjaone","ticket","computer offline","remote support","agent"],source:"General device verification protocol; confirm exact Davenport NinjaOne views and ticket workflow.",steps:[
"If authorized for NinjaOne, open your company portal and sign in with your own account.",
"Find the device using its confirmed computer name or asset tag. Verify that it belongs to the correct organization and location.",
"Look at the device's last check-in or online status. Confirm the computer is powered on and connected to approved internet.",
"Record the exact symptom, device name, and when it started. If a ticket already exists, add the new information rather than duplicating it.",
"Use Davenport's existing approved IT ticket process for help. Keep passwords, payroll records, and security keys out of the ticket."
],verify:"The correct device is identified and IT has enough information to assist.",stop:"Do not run scripts, reset a device, open a remote session without authorization, or change policies unless specifically authorized."}),
add({id:"adp-run",category:adp,title:"Run an existing ADP report",summary:"Find a saved report and download results without changing the template.",audience:"payroll",status:"review-needed",keywords:["run report","adp","saved","standard","custom","download","export","excel","pay period"],source:adpSource,sourceUrl:adpUrl,steps:[
"Sign in to ADP Workforce Now with your authorized payroll account.",
"Open Reports & Analytics (some menus say Reports). Find the saved report in Favorites, Recently Run, or the Custom Reports area.",
"Check its exact name. Open the run action rather than editing or replacing its definition.",
"Enter the requested company, date or pay period and employee scope. For payroll, distinguish work dates, pay-period dates and check dates.",
"Run the report. If it processes in the background, wait for completion and open the result in the report results/output area.",
"Check the headings, date range, employee scope and totals. Download the originally requested file format, such as CSV or Excel, to the approved secure folder."
],verify:"Correct report, dates, company, columns, employee scope and totals; file opens correctly.",stop:"If the report is missing or numbers are unexpected, check filters and permission with payroll support. Do not share employee data or change an existing template."}),
add({id:"adp-custom",category:adp,title:"Create a new custom ADP report",summary:"Choose the information, columns and filters for a new report.",audience:"payroll",status:"review-needed",keywords:["create report","make report","custom report","fields","columns","adp","select fields","add","build"],source:"ADP reporting overview; Workforce Now custom report walkthrough (third-party).",sourceUrl:"https://help.contactmonkey.com/hc/en-us/articles/44945849338381-ADP-Workforce-Now-How-Do-I-Send-HRIS-Data-via-SFTP",steps:[
"Write down the purpose of the report, the dates and employee population, and each column requested. Use a saved report instead if one is suitable.",
"Open Reports & Analytics → Custom Reports. Look for Set Up New or Create New Report; labels depend on your ADP configuration.",
"Give the report a descriptive name and select the appropriate report category, if prompted.",
"Choose Select Fields. Search for each approved field and add it to the report. Arrange columns in the desired order. Only include the information needed.",
"Open the filters or run criteria. Select the correct company, dates and employee population. For a payroll report, confirm the date type.",
"Review the settings and use Save + Run or the equivalent. If prompted, choose the run date and output format, then run.",
"Open the completed output; check representative rows and totals. Keep the report private until its owner approves any sharing."
],verify:"A saved report can be rerun and contains exactly the requested fields and scope.",stop:"Do not include Social Security numbers, banking details, sensitive personal data, or scheduling/delivery settings unless explicitly authorized. Ask payroll support if the menu differs."}),
add({id:"adp-check",category:adp,title:"Check and export ADP report results",summary:"Verify filters, employee scope, dates and file format before using a report.",audience:"payroll",status:"review-needed",keywords:["filters","date","wrong data","blank","export","csv","xlsx","excel","file number","adp"],source:adpSource,sourceUrl:adpUrl,steps:[
"Open the completed ADP result. Check the report name and which date type was used.",
"Confirm company, date range, requested employee status and any other filters. If empty or too large, return to the run criteria rather than changing the report definition.",
"Confirm every required heading is present. Employee IDs, file numbers and contract codes may need leading zeros; keep the original export unchanged.",
"Use the download/export option in the completed result and choose the requested format: CSV or Excel when available.",
"Save to the approved secure company folder with the report name and period in the filename. Open the file and verify a sample and totals before using it elsewhere."
],verify:"An untouched source export is saved securely and matches the requested report.",stop:"If data is missing, totals disagree, or a user receives a report they should not see, stop and escalate."}),
add({id:"hub-timecard",category:hub,title:"Upload and print a payroll timecard report",summary:"Take the ADP timecard export into the Hub and print contract packets.",audience:"payroll",status:"reference",keywords:["payroll","ADP","timecard","upload","match columns","print contract","payroll number"],source:hubSource,toolPath:"/payroll/timecards",steps:[
"Get the authorized timecard report for the correct pay period from ADP. Keep the original file; the Hub accepts CSV, XLSX or XLS.",
"Open Payroll → Timecard Report → Open import. Enter the correct payroll number. The Hub automatically saves readable reports when the payroll number is entered, so verify it before uploading.",
"Click Upload report and select the original file. If Match file columns opens, select the correct worksheet, header row and map the fields.",
"Confirm the employee name (separate or combined), work date/In time, Out time, Hours, department and earnings code. Match the employee ID or ADP File Number if available; preserve leading zeros.",
"Review row count, total hours, PTO/subtotal exclusions, unreadable rows and unassigned departments. Correct source/mapping problems before saving; do not exclude unreadable rows casually.",
"Wait for the saved confirmation. Choose supervisor and contract as needed, review the packet preview, then click Print payroll report with timecards.",
"Check the actual print preview, page breaks and selected payroll before printing. Download excluded timecards separately when applicable."
],verify:"Saved confirmation, correct payroll number, dates, hours, contracts and readable print preview.",stop:"Stop for mismatched totals, unreadable rows or unknown assignment. Do not overwrite another payroll number or approve exclusions without payroll authorization."}),
add({id:"hub-reprint",category:hub,title:"Reprint an already saved payroll",summary:"Print original saved sheets without uploading the ADP file again.",audience:"payroll",status:"reference",keywords:["reprint","last payroll","saved","timecard","print","history"],source:hubSource,toolPath:"/payroll/timecards?reprint=latest#saved-payroll",steps:[
"Open Payroll and select Reprint Last Payroll Sheets.",
"Use Find payroll to locate the payroll number or period. Select the correct entry in Saved payroll.",
"Confirm the pay-period dates and payroll number, then choose supervisor and contract, or leave the filters on All if authorized.",
"Review the packet. Select Print payroll report with timecards and verify the print preview."
],verify:"The original saved report and selected contracts match the request.",stop:"If the saved packet is missing or doesn't match the period, contact payroll support. Do not upload a replacement under a different number just to reprint."}),
add({id:"hub-reports",category:hub,title:"Open, filter and print an operations report",summary:"Find reports, select the reporting period and check the print preview.",audience:"operations",status:"reference",keywords:["reports","usps completion","load reconciliation","contract","filter","print","operations"],source:hubSource,toolPath:"/reports",steps:[
"Sign in to the Hub and select Reports → All Reports.",
"Choose the report that matches your task, such as USPS Completion Report, Load Reconciliation or Contract Report.",
"Select the appropriate date range or month, contract and any supervisor or driver filter shown.",
"Wait for the results and check the report title, dates, selected filters and totals.",
"Use the report's Print or export control if available. Verify the preview and approved destination before printing or sharing."
],verify:"The displayed report matches the period and filters requested.",stop:"If the report or dates are missing, don't change data or import another file until the authorized owner checks the source."}),
add({id:"hub-daily-email",category:hub,title:"Check why a daily email report did not arrive",summary:"Read the daily preview and delivery history without resending.",audience:"admin",status:"reference",keywords:["daily email","failed","held","fourkites","automation","no report","power automate"],source:"Current Daily Email Reports screen and existing daily-report-quality-hold handoff.",toolPath:"/daily-reports",steps:[
"Open Reports → Daily Email Reports as an authorized administrator.",
"Set Operating day to the date the missing report describes (usually the previous day), then select Refresh.",
"Look at Automation status and any data-quality hold reason. Check whether a saved snapshot exists for that operating day.",
"Scroll to Actual email delivery history and check whether recipient sends succeeded, failed or are absent. A preview is not proof of a send.",
"If data is held or missing, notify the designated IT/report owner with the date and sanitized reason. Do not clear claims or rerun the flow yourself.",
"Use the existing approved incident process; a corrected workbook or deliberate resend must be verified by the owner first."
],verify:"The operating day, source readiness and actual delivery status are recorded accurately.",stop:"Do not clear a quality hold, change recipient settings, retry a delivery claim or send a report without authorization."}),
add({id:"hub-fuel-report",category:hub,title:"Print a driver fuel report",summary:"Find fuel reporting and check the month, driver and contract.",audience:"fuel",status:"reference",keywords:["fuel","driver","mileage","report","month","print"],source:hubSource,toolPath:"/reports/driver-fuel",steps:[
"Sign into the Hub with approved Fuel access. Open Reports → Driver Fuel Report, or use the Fuel workspace if the Reports menu is unavailable.",
"Select the reporting month, driver and contract filters that you need.",
"Wait for the report to finish loading. Verify the date and driver, then compare the displayed totals with the intended source.",
"Use the print option and check the preview before printing or saving."
],verify:"Correct driver, contract, month and totals.",stop:"If a month is missing or fuel data looks incorrect, contact the fuel report owner. Do not enter replacement data merely to fill the report."})
];
const ignored = new Set(["a","an","the","i","we","how","do","can","to","on","in","of","for","my","is","what","with","it","and","please","need","want","me","help","this","that","from"]);
const normalize = (s:string) => s.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
function terms(s:string){return [...new Set(normalize(s).split(" ").filter(w=>w.length>1&&!ignored.has(w)).map(w=>w.length>4?w.replace(/s$/,""):w))]}
export function rankGuides(guides:Guide[], query:string){
  const q=terms(query); if(!q.length)return [];
  return guides.map(g=>{
    const title=new Set(terms(g.title+" "+g.keywords.join(" "))), body=new Set(terms([g.category,g.summary,...g.steps,g.verify,g.stop].join(" ")));
    const termScore=q.reduce((n,w)=>n+(title.has(w)?5:body.has(w)?1:0),0);
    const phrase=normalize(query); return {guide:g,score:termScore+(phrase.length>3&&normalize(g.title+" "+g.keywords.join(" ")).includes(phrase)?9:0)};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).map(x=>x.guide);
}
