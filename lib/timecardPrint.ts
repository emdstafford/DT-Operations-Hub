/**
 * Print an exact-sized Letter packet using the existing report markup and styles.
 * The browser's document-wide page counter cannot reliably reset at a section;
 * measured sheets carry their own contract-local numbers instead.
 */
const LETTER_CONTENT_HEIGHT = 10 * 96;
const PAGE_HEIGHT = LETTER_CONTENT_HEIGHT - 8; // allow a little rounding room

function resolveCssUrls(text: string, base: string) {
  return text.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]+))\s*\)/gi, (match, double, single, unquoted) => {
    const value = String(double ?? single ?? unquoted ?? "").trim();
    if (!value || value.startsWith("#") || /^(data:|blob:)/i.test(value)) return match;
    try { return `url(${JSON.stringify(new URL(value, base).href)})`; } catch { return match; }
  });
}

// Use print rules for BOTH measurement and printing. Keep ordinary responsive
// rules, but remove screen-only rules so measuring doesn't use mobile layouts.
function printStyles(rules: CSSRuleList, base: string): string {
  return Array.from(rules).map((rule) => {
    if (rule.type === CSSRule.IMPORT_RULE) {
      const imported = rule as CSSImportRule;
      try { return imported.styleSheet ? printStyles(imported.styleSheet.cssRules, imported.href) : ""; }
      catch { return ""; }
    }
    if (rule.type === CSSRule.MEDIA_RULE) {
      const media = rule as CSSMediaRule;
      const query = media.media.mediaText;
      if (/\bprint\b/i.test(query) && !/\bnot\s+print\b/i.test(query)) return printStyles(media.cssRules, base);
      if (/\bscreen\b/i.test(query) || /\bnot\s+print\b/i.test(query)) return "";
      return `@media ${query}{${printStyles(media.cssRules, base)}}`;
    }
    // Preserve cascade layers, supports blocks, etc. while flattening nested
    // print media. @page's own margin-box rules remain intact.
    if ("cssRules" in rule && !/^@page\b/i.test(rule.cssText) && /^@(?:layer|supports|container)\b/i.test(rule.cssText)) {
      const group = rule as CSSGroupingRule;
      return rule.cssText.slice(0, rule.cssText.indexOf("{") + 1) + printStyles(group.cssRules, base) + "}";
    }
    return resolveCssUrls(rule.cssText, base);
  }).join("\n");
}

const sheetCss = `
@page { size: letter portrait; margin: .5in; @top-left { content: none; } @top-right { content: none; } }
@page timecard { size: letter portrait; margin: .5in; @top-left { content: none; } @top-right { content: none; } }
html,body{margin:0!important;padding:0!important;background:white!important;min-height:0!important}
.timecard-page.numbered-print-document{width:7.5in!important;max-width:7.5in!important;margin:0!important;padding:0!important;display:block!important}
.numbered-print-document .timecard-stack,.numbered-print-document .timecard-packet{display:block!important;margin:0!important;padding:0!important;gap:0!important}
.numbered-print-document .contract-local-sheet{display:flow-root!important;position:relative;page:timecard;break-before:auto!important;page-break-before:auto!important;break-after:page!important;page-break-after:always!important;border:0!important;border-radius:0!important;box-shadow:none!important;margin:0!important;padding:0!important;overflow:visible!important;min-height:0!important}
.numbered-print-document .contract-local-sheet:last-child{break-after:auto!important;page-break-after:auto!important}
.numbered-print-document .contract-local-number{display:block;text-align:right;font:8pt/10pt Arial,sans-serif;color:#111;margin:0 0 3px;padding:0}
.numbered-print-document .timecard-person,.numbered-print-document .timecard-period{break-inside:auto;page-break-inside:auto;overflow:visible}
.numbered-print-document .timecard-detail-table tr{break-inside:avoid;page-break-inside:avoid}
`;

export async function prepareTimecardPrintPacket(packet: HTMLElement) {
  const contracts = Array.from(packet.querySelectorAll<HTMLElement>(":scope > .timecard-contract"));
  if (!contracts.length) throw new Error("There are no timecards to print.");
  const originalRowCount = contracts.reduce((sum, section) => sum + section.querySelectorAll(".timecard-person tbody tr").length, 0);
  const frame = document.createElement("iframe");
  frame.title = "Numbered payroll print packet";
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", left: "-12000px", top: "0", width: "8.5in", height: "11in", border: "0", pointerEvents: "none" });
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  if (!win || !doc) { frame.remove(); throw new Error("The print window could not be created."); }
  try {
    doc.open();
    doc.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Payroll timecard report</title></head><body></body></html>');
    doc.close();
    const style = doc.createElement("style");
    let css = "";
    for (const source of Array.from(document.styleSheets)) {
      if (source.disabled) continue;
      try { css += printStyles(source.cssRules, source.href || document.baseURI) + "\n"; }
      catch { /* Only same-origin report styles are needed. */ }
    }
    if (!css.includes(".timecard-page") || !css.includes(".timecard-detail-table")) throw new Error("The payroll print styles were not loaded. Refresh the page and try again.");
    style.textContent = css + "\n" + sheetCss;
    doc.head.appendChild(style);
    const main = doc.createElement("main");
    main.className = "page-shell payroll-page timecard-page numbered-print-document";
    const stack = doc.createElement("div"); stack.className = "report-stack timecard-stack";
    const output = doc.createElement("div"); output.className = "timecard-packet";
    stack.appendChild(output); main.appendChild(stack); doc.body.appendChild(main);
    // Trigger loading of the exact existing report font using representative
    // report content, then measure after font metrics are ready.
    const sample = doc.importNode(contracts[0], true) as HTMLElement;
    const sampleDrivers = sample.querySelectorAll(".timecard-person");
    for (let i = 1; i < sampleDrivers.length; i++) sampleDrivers[i].remove();
    output.appendChild(sample);
    await Promise.race([doc.fonts.ready, new Promise<void>((resolve) => window.setTimeout(resolve, 3000))]);
    sample.remove();
    const finished = doc.createDocumentFragment();
    let printedRows = 0;
    let totalPages = 0;
    for (const contract of contracts) {
      const header = contract.querySelector(":scope > header");
      const totals = contract.querySelector(":scope > .timecard-contract-totals");
      const footer = contract.querySelector(":scope > footer");
      const people = Array.from(contract.querySelectorAll<HTMLElement>(":scope > .timecard-person"));
      if (!people.length) continue;
      let localPage = 0;
      let page: HTMLElement;
      let countOnPage = 0;
      const newPage = () => {
        localPage++;
        countOnPage = 0;
        const section = doc.createElement("section");
        section.className = "timecard-contract contract-local-sheet";
        const number = doc.createElement("div");
        number.className = "contract-local-number";
        number.textContent = `Page ${localPage}`;
        section.appendChild(number);
        if (localPage === 1) {
          if (header) section.appendChild(doc.importNode(header, true));
          if (totals) section.appendChild(doc.importNode(totals, true));
        }
        output.appendChild(section);
        page = section;
        return section;
      };
      page = newPage();
      const finishPage = () => {
        finished.appendChild(page); totalPages++;
      };
      for (let personIndex = 0; personIndex < people.length; personIndex++) {
        const person = people[personIndex];
        const rows = Array.from(person.querySelectorAll<HTMLTableRowElement>("tbody tr"));
        let offset = 0;
        while (offset < rows.length) {
          const chunk = doc.importNode(person, true) as HTMLElement;
          const body = chunk.querySelector("tbody");
          if (!body) throw new Error("A driver timecard table could not be read.");
          if (offset > 0) {
            const name = chunk.querySelector(".timecard-driver-name");
            if (name) name.append(" (continued)");
          }
          page.appendChild(chunk);
          const remaining = rows.length - offset;
          const placeRows = (count: number) => {
            body.replaceChildren(...rows.slice(offset, offset + count).map((row) => doc.importNode(row, true)));
          };
          const fits = (count: number) => {
            placeRows(count);
            // The review/signature footer belongs with the final time entries.
            const probe = personIndex === people.length - 1 && count === remaining && footer ? doc.importNode(footer, true) : null;
            if (probe) page.appendChild(probe);
            const height = page.getBoundingClientRect().height;
            probe?.remove();
            return height <= PAGE_HEIGHT;
          };
          let take = remaining;
          if (!fits(take)) {
            let low = 0, high = remaining - 1;
            while (low < high) {
              const middle = Math.ceil((low + high) / 2);
              if (fits(middle)) low = middle; else high = middle - 1;
            }
            take = low;
          }
          if (!take) {
            chunk.remove();
            if (!countOnPage) throw new Error("A timecard entry is taller than a Letter print page. Check the print layout before continuing.");
            finishPage();
            newPage();
            continue;
          }
          placeRows(take);
          countOnPage += take;
          printedRows += take;
          offset += take;
          if (offset < rows.length) { finishPage(); newPage(); }
        }
      }
      if (footer) page.appendChild(doc.importNode(footer, true));
      if (page.getBoundingClientRect().height > PAGE_HEIGHT) throw new Error("A contract footer did not fit on its print sheet. No pages were sent to the printer.");
      finishPage();
    }
    output.appendChild(finished);
    if (printedRows !== originalRowCount || output.querySelectorAll(".timecard-person tbody tr").length !== originalRowCount) throw new Error("The numbered print packet did not contain every time entry. No pages were sent to the printer.");
    if (!totalPages) throw new Error("There are no numbered pages to print.");
    if (Array.from(output.children).some((sheet) => sheet.getBoundingClientRect().height > LETTER_CONTENT_HEIGHT - 2)) throw new Error("A page did not fit in the Letter print area. No pages were sent to the printer.");
    return { frame, win, totalPages };
  } catch (cause) {
    frame.remove();
    throw cause;
  }
}

export async function printTimecardPacket(packet: HTMLElement) {
  const { frame, win, totalPages } = await prepareTimecardPrintPacket(packet);
  // Page labels are ordinary text, independent of the browser page counter.
  // The iframe is local to this page; no payroll data leaves the browser.
  const cleanup = () => frame.remove();
  win.addEventListener("afterprint", cleanup, { once: true });
  try {
    win.focus();
    win.print();
    window.setTimeout(cleanup, 5 * 60 * 1000);
    return totalPages;
  } catch (cause) {
    cleanup();
    throw cause;
  }
}
