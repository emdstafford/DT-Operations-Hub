const services = [
  {
    name: "ADP",
    detail: "Official ADP portal maintenance notices.",
    note: "This page may show scheduled maintenance rather than every product incident.",
    href: "https://portal.adp.com/public/Downtime_6AM.htm",
    action: "Open ADP notices",
  },
  {
    name: "Samsara",
    detail: "Official service status and incident updates.",
    note: "Use this page for current Samsara service incidents.",
    href: "https://www.samsarastatus.com",
    action: "Open Samsara status",
  },
  {
    name: "LoadTrek",
    detail: "Official LoadTrek support contact.",
    note: "I could not find a public live status board for LoadTrek.",
    href: "https://loadtrek.net/contact/",
    action: "Contact LoadTrek",
  },
  {
    name: "Microsoft 365 and Outlook",
    detail: "Official Microsoft 365 service health.",
    note: "Outlook and Exchange Online incidents are included. Tenant-specific details may require Microsoft 365 admin access.",
    href: "https://status.cloud.microsoft/Office",
    action: "Open Microsoft status",
  },
  {
    name: "DT Hub hosting",
    detail: "Official Vercel platform status.",
    note: "Use this for incidents affecting the platform that hosts DT Intelligence Hub.",
    href: "https://www.vercel-status.com/",
    action: "Open Vercel status",
  },
];

export default function SystemStatusPage() {
  return (
    <main className="page-shell">
      <header className="hub-header">
        <div>
          <p className="eyebrow">DT Intelligence Hub</p>
          <h1>System Status</h1>
          <p>Check official service information for the systems Davenport Transportation uses.</p>
        </div>
      </header>
      <section aria-label="Official service status sources" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
        {services.map((service) => (
          <article className="panel" key={service.name} style={{ display: "flex", flexDirection: "column", gap: 10, margin: 0 }}>
            <div>
              <p className="eyebrow">Official source</p>
              <h2 style={{ marginTop: 0 }}>{service.name}</h2>
              <p>{service.detail}</p>
              <p style={{ fontSize: ".9rem", opacity: .82 }}>{service.note}</p>
            </div>
            <a href={service.href} target="_blank" rel="noopener noreferrer" className="primary-link" style={{ alignSelf: "flex-start", marginTop: "auto" }}>
              {service.action} ↗
            </a>
          </article>
        ))}
      </section>
      <p style={{ marginTop: 18, fontSize: ".9rem", opacity: .8 }}>
        Status information is shown by each provider on its official page. For providers without a public live status page, use their official support channel.
      </p>
    </main>
  );
}
