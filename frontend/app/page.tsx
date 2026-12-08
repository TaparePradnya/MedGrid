import Link from 'next/link'

export default function Home() {
  return (
    <main className="landing">
      <header>
        <strong className="brand">
          <span className="brand-mark">✚</span>
          <span>MedGrid</span>
        </strong>
        <nav>
          <a href="#workflow">How it works</a>
          <Link href="/app">Dashboard ↗</Link>
        </nav>
      </header>
      <section className="hero">
        <div>
          <small>SMART MEDICINE INVENTORY INTELLIGENCE</small>
          <h1>
            See shortages
            <br />
            before they <em>happen.</em>
          </h1>
          <p>
            Real-time stock monitoring, ML-powered demand forecasting, expiry tracking, and
            automated Brevo email alerts across your medical facilities.
          </p>
          <Link className="cta" href="/app">
            Launch dashboard ↗
          </Link>
        </div>
        <div className="network">
          <div className="diagram">
            <svg viewBox="0 0 420 310" aria-label="Five connected medical facilities" role="img">
              <defs>
                <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
                  <circle cx="2" cy="2" r="1" fill="#CBD5E1" />
                </pattern>
              </defs>
              <rect width="420" height="310" fill="#F8FAFC" />
              <rect width="420" height="310" fill="url(#grid)" />
              {[
                [75, 74],
                [316, 50],
                [360, 206],
                [77, 240],
              ].map(([x, y], i) => (
                <g key={x}>
                  <path d={`M210 150 L${x} ${y}`} stroke="#3B82F6" strokeDasharray="5 5" />
                  <circle cx={x} cy={y} r="10" fill="#3B82F6" />
                  <text x={x - 18} y={y + 29} fill="#1E50A0" fontSize="12" fontWeight="700">
                    F00{i + 2}
                  </text>
                </g>
              ))}
              <circle cx="210" cy="150" r="33" fill="#1E50A0" stroke="#93C5FD" strokeWidth="3" />
              <text x="195" y="161" fill="#FFFFFF" fontSize="33">
                ✚
              </text>
            </svg>
          </div>
          <div className="caption">
            <span>Facility network</span>
            <span>Real-time · ML · Brevo</span>
          </div>
        </div>
      </section>
      <section id="workflow">
        <small>HOW IT WORKS</small>
        <h2>Four focused views. Zero clutter.</h2>
        <div className="cards">
          {[
            ['01', 'Dashboard & Monitoring', 'Live KPIs, interactive stock charts, and instant low-stock visibility via Supabase Realtime.'],
            ['02', 'Inventory Control', 'Add, edit, delete, search, and filter medicine batches with stock levels and expiry dates.'],
            ['03', 'ML Forecasting', 'Colab-trained LightGBM model predicts future demand, stock trajectory, and upcoming shortages.'],
            ['04', 'Automated Alerts', 'Instant toast notifications, alert history, and deduplicated Brevo email alerts.'],
          ].map(([step, title, body]) => (
            <article key={title}>
              <span className="card-step">{step}</span>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
      </section>
      <footer className="site-footer">
        <span>MedGrid · Smart Medicine Inventory Management</span>
      </footer>
    </main>
  )
}
