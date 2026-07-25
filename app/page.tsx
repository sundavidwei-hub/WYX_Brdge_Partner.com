"use client";

import { useState } from "react";

const products = [
  { code: "EDC", name: "Electronic Data Capture", line: "Clean data, controlled change, faster review.", items: ["Study build & edit checks", "Query and review workflow", "Role-based oversight"] },
  { code: "eTMF", name: "Trial Master File", line: "Inspection-ready documentation from day one.", items: ["Artifact plans & filing", "Completeness oversight", "Quality review & traceability"] },
  { code: "IWRS", name: "Randomization & Supply", line: "Put the right treatment at the right site, on time.", items: ["Randomization workflows", "Inventory visibility", "Shipment & resupply controls"] },
  { code: "PV", name: "Pharmacovigilance", line: "Connect safety intake to action and evidence.", items: ["AE / SAE case workflow", "Medical review & deadlines", "Submission and archive linkage"] },
  { code: "CTMS", name: "Clinical Trial Management", line: "One operational view of sites, milestones, and risk.", items: ["Study and site oversight", "Tasks, milestones & issues", "Vendor and performance views"] },
];

const journey = [
  ["01", "Design", "Protocol, regulatory path, operating model"],
  ["02", "Set up", "Study, sites, roles, documents, supply"],
  ["03", "Run", "Capture, monitor, randomize, reconcile"],
  ["04", "Protect", "Safety review, reporting, quality signals"],
  ["05", "Decide", "Trusted evidence for regulators and investors"],
];

export default function Home() {
  const [zh, setZh] = useState(false);
  return (
    <main>
      <header className="nav-wrap">
        <a className="brand" href="#top" aria-label="WYX home">
          <span className="brand-mark">W</span>
          <span><strong>{zh ? "悟优欣" : "WYX"}</strong><small>Bridge Partners</small></span>
        </a>
        <nav aria-label="Primary navigation">
          <a href="#platform">Platform</a><a href="#services">Services</a><a href="#experience">Experience</a><a href="#team">Team</a>
        </nav>
        <button className="nav-cta" onClick={() => setZh(!zh)}>{zh ? "EN" : "中文"}</button>
      </header>

      <section className="hero" id="top">
        <div className="hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">{zh ? "悟优欣桥梁伙伴" : "WYX Bridge Partners"}</p>
            <h1>{zh ? "从卓越科学" : "From great science"}<br/><em>{zh ? "到市场价值" : "to market value"}</em></h1>
            <p className="lede">{zh ? "悟优欣整合临床开发战略、全球法规专长、运营执行和投资洞察，并通过一体化平台连接 EDC、eTMF、IWRS、PV 和 CTMS。" : "WYX integrates clinical development strategy, global regulatory expertise, operational execution, and investor insight, supported by one connected platform for EDC, eTMF, IWRS, PV, and CTMS."}</p>
            <div className="hero-actions"><a className="button primary" href="/platform">{zh ? "悟优欣一体化平台" : "WYX One Platform"}</a></div>
          </div>
          <div className="platform-orbit" aria-label="Five connected clinical systems">
            <div className="orbit-ring ring-one"></div><div className="orbit-ring ring-two"></div>
            <div className="orbit-core"><span>{zh ? "悟优欣" : "WYX"}</span><small>Unified clinical<br/>data layer</small></div>
            <span className="orbit-node n1">EDC</span><span className="orbit-node n2">eTMF</span><span className="orbit-node n3">IWRS</span><span className="orbit-node n4">PV</span><span className="orbit-node n5">CTMS</span>
          </div>
        </div>
        <div className="trust-strip"><span>Built for global development</span><b>FDA</b><b>CDE</b><b>ICH-GCP</b><b>US · China · Europe</b><span className="cn">连接科学价值与资本市场</span></div>
      </section>

      <section className="section thesis" id="platform">
        <div className="section-intro"><p className="eyebrow">The connected platform</p><h2>Five systems.<br/>No operational blind spots.</h2></div>
        <div className="thesis-copy"><p>Trials rarely fail because of one missing system. They struggle when data, documents, supply, safety, and operations tell different stories.</p><p>WYX creates a connected operating layer around the protocol—so every team works from aligned study context, controlled workflows, and traceable decisions.</p></div>
        <div className="product-grid">
          {products.map((p, i) => <article className="product" key={p.code}><div className="product-top"><span>0{i+1}</span><b>{p.code}</b></div><h3>{p.name}</h3><p>{p.line}</p><ul>{p.items.map(x => <li key={x}>{x}</li>)}</ul></article>)}
        </div>
        <p className="qualification-note">Platform capabilities shown are the WYX product direction. Production use requires study-specific configuration, validation, security controls, and regulatory qualification.</p>
      </section>

      <section className="section journey" id="services">
        <div className="section-intro light"><p className="eyebrow">Strategy + execution + technology</p><h2>From scientific promise<br/>to investable evidence.</h2></div>
        <p className="journey-lede">WYX is more than software. Our team brings clinical strategy, global regulatory insight, and hands-on operations to the moments that shape asset value.</p>
        <div className="journey-line">{journey.map(j => <div className="journey-step" key={j[0]}><span>{j[0]}</span><h3>{j[1]}</h3><p>{j[2]}</p></div>)}</div>
        <div className="service-columns">
          <article><p className="eyebrow">For sponsors</p><h3>De-risk the path from Pre-IND to NDA/BLA.</h3><p>Global development strategy, protocol design, regulatory engagement, CRO and vendor oversight, TMF quality, trial rescue, and execution support.</p></article>
          <article><p className="eyebrow">For investors</p><h3>See the asset behind the story.</h3><p>Independent scientific and clinical diligence, regulatory risk analysis, milestone tracking, data-room readiness, and credible IPO or transaction narratives.</p></article>
        </div>
      </section>

      <section className="section experience" id="experience">
        <div className="section-intro"><p className="eyebrow">Selected leadership experience</p><h2>Speed matters.<br/>So does what it proves.</h2></div>
        <div className="case-grid">
          <article className="case feature"><div className="case-metric"><strong>4 + 2</strong><span>months</span></div><p className="case-label">China / US IND to first patient in</p><h3>Parallel global execution in a highly competitive ES-SCLC program.</h3><p>Cross-border regulatory planning and coordinated operational leadership accelerated enrollment and protected first-mover potential.</p></article>
          <article className="case"><div className="case-metric"><strong>9</strong><span>months</span></div><p className="case-label">Accelerated development cycle</p><h3>A differentiated regulatory story for a rare MSI-H population.</h3><p>Risk-based site selection, focused response assessment, and proactive CDE engagement supported a first-in-category China approval.</p></article>
        </div>
        <p className="source-note">These examples reflect the founders’ prior leadership experience and are presented as experience credentials, not as guarantees of future outcomes.</p>
      </section>

      <section className="section team" id="team">
        <div className="team-heading"><p className="eyebrow">Leadership</p><h2>45+ years of combined clinical strategy and operations experience.</h2><p>Experience across the United States and China—connecting regulatory strategy, operational quality, and an investor-ready clinical narrative.</p></div>
        <div className="people">
          <article><div className="portrait monogram">DS</div><div><h3>David Sun, MD, PhD</h3><p className="role">Global Clinical Strategy</p><p>Former biotech SVP / CMO with 30+ years of leadership across global registration trials, FDA and CDE engagement, and NDA/BLA pathways.</p><div className="tags"><span>Clinical strategy</span><span>Regulatory</span><span>Capital narrative</span></div></div></article>
          <article><div className="portrait monogram coral">VZ</div><div><h3>Vivien Zhang, MSc</h3><p className="role">Chief Executive Officer</p><p>15 years of clinical operations leadership, including building teams from zero, delivering breakthrough and orphan-drug programs, and preparing organizations for approval and IPO readiness.</p><div className="tags"><span>Operations</span><span>Team building</span><span>Inspection readiness</span></div></div></article>
        </div>
      </section>

      <section className="closing" id="contact">
        <div><p className="eyebrow">Build the bridge</p><h2>Your science deserves<br/>a clear path forward.</h2></div>
        <div className="contact-card"><p>Tell us where your asset is today. We’ll help frame the clinical, operational, and technology path to its next value inflection point.</p><a className="button inverse" href="mailto:contact@wyxbridge.com?subject=WYX%20clinical%20platform%20discussion">Start a conversation <span>↗</span></a><small>Boston · San Francisco · Shanghai · Guangzhou</small></div>
      </section>

      <footer><a className="brand footer-brand" href="#top"><span className="brand-mark">W</span><span><strong>{zh ? "悟优欣" : "WYX"}</strong><small>Bridge Partners</small></span></a><p>Clinical development. Connected.</p><p>© 2026 {zh ? "悟优欣" : "WYX"} Bridge Partners</p></footer>
    </main>
  );
}
