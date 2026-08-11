import type {
  CandidateCapabilityDelta,
  CandidateCapabilityReport,
  CapabilitySignal,
  ExposureLevel,
} from './types.js';

const display = (value: string): string => value.replaceAll('_', ' ').toUpperCase();

const metadataValue = (value: string | number | null): string =>
  value === null ? 'NOT OBSERVED' : String(value);

const catalogIssueText = (issue: string): string => {
  const toolCountMismatch = /^declared_tool_count_mismatch:(\d+):(\d+)$/u.exec(
    issue,
  );
  if (toolCountMismatch !== null) {
    return `List/detail contradiction: the catalog declared ${toolCountMismatch[1]} tools while detail returned ${toolCountMismatch[2]} usable entries.`;
  }
  return `Catalog normalization issue: ${issue.replaceAll('_', ' ')}.`;
};

export const renderTextReport = (
  report: CandidateCapabilityReport,
): string => {
  const lines: string[] = [
    'BAZAAR TRUST LENS / CANDIDATE CAPABILITY REPORT',
    '',
    `${report.candidate.name} (${report.candidate.kind})`,
    `ID: ${report.candidate.id}`,
    `Provider label: ${metadataValue(report.candidate.provider)}`,
    `Bazaar tier: ${metadataValue(report.candidate.tier)} (catalog field; not a Continuum safety finding)`,
    `Version: ${metadataValue(report.candidate.version)}`,
    `Equipped count: ${metadataValue(report.candidate.equippedCount)} (platform popularity only)`,
    `Declared tool count: ${metadataValue(report.candidate.declaredToolCount)} (catalog field)`,
    `Returned usable tool entries: ${String(report.candidate.tools.length)} (${display(report.candidate.toolSurface)})`,
    `Observed at: ${report.candidate.observedAt}`,
    `Observable surface: ${report.observableSurfaceFingerprint}`,
    `Evidence completeness: ${display(report.evidenceCompleteness)}`,
  ];
  if (report.candidate.description !== null) {
    lines.push('', 'LISTING DESCRIPTION', report.candidate.description);
  }
  lines.push('', 'CATALOG CONSISTENCY');
  if (report.candidate.normalizationIssues.length === 0) {
    lines.push('- No normalization contradiction was recorded in this observation.');
  } else {
    lines.push(
      ...report.candidate.normalizationIssues.map(
        (issue) => `- ${catalogIssueText(issue)}`,
      ),
    );
  }
  lines.push('', 'CAPABILITY EXPOSURE');
  for (const entry of report.capabilityExposure) {
    lines.push(
      `${entry.dimension.toUpperCase().padEnd(14)} ${display(entry.level).padEnd(18)} ${entry.summary}`,
    );
  }
  lines.push('', 'CANDIDATE BLAST RADIUS');
  for (const finding of report.blastRadius) {
    lines.push(`- ${display(finding.radius)} — ${finding.summary}`);
  }
  lines.push('', 'SIGNALS');
  for (const signal of report.signals) {
    lines.push(
      `- ${display(signal.finding)} / ${display(signal.type)} — ${signal.summary}`,
    );
  }
  lines.push('', 'TRANSPARENCY');
  for (const finding of report.transparency) {
    lines.push(
      `- ${display(finding.field)}: ${display(finding.state)} — ${finding.summary}`,
    );
  }
  lines.push(
    '',
    'ASSESSMENT',
    report.assessment.label,
    report.assessment.summary,
    '',
    `EVIDENCE COUNTS: observed=${String(report.evidence.observed.length)} inferred=${String(report.evidence.inferred.length)} unknown=${String(report.evidence.unknown.length)}`,
    '',
    ...report.disclaimers.map((item) => `! ${item}`),
  );
  return `${lines.join('\n')}\n`;
};

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const htmlValue = (value: string | number | null): string =>
  escapeHtml(metadataValue(value));

const levelClass = (level: ExposureLevel): string => `level-${level.replaceAll('_', '-')}`;

const signalMark = (signal: CapabilitySignal): string => {
  switch (signal.finding) {
    case 'detected':
      return '◆';
    case 'indeterminate':
      return '?';
    case 'not_detected':
      return '○';
  }
};

/**
 * A self-contained, script-free report. All catalog text is HTML-escaped and
 * no external asset, font, tracker, or network request is referenced.
 */
export const renderHtmlReport = (
  report: CandidateCapabilityReport,
): string => {
  const capabilityCards = report.capabilityExposure
    .map(
      (entry) => `<article class="capability-card ${levelClass(entry.level)}">
          <div class="capability-head">
            <h3>${escapeHtml(entry.dimension.toUpperCase())}</h3>
            <span>${escapeHtml(display(entry.level))}</span>
          </div>
          <p>${escapeHtml(entry.summary)}</p>
          <div class="tool-line">${
            entry.matchedTools.length === 0
              ? 'No matched tool names to display'
              : `${escapeHtml(entry.matchedTools.slice(0, 6).join(' · '))}${
                  entry.matchedTools.length > 6
                    ? ` · +${String(entry.matchedTools.length - 6)} more in JSON`
                    : ''
                }`
          }</div>
        </article>`,
    )
    .join('\n');
  const radii = report.blastRadius
    .map(
      (finding) => `<li><strong>${escapeHtml(display(finding.radius))}</strong><span>${escapeHtml(finding.summary)}</span></li>`,
    )
    .join('\n');
  const signals = report.signals
    .map(
      (signal) => `<li class="finding-${signal.finding}">
          <span class="signal-mark" aria-hidden="true">${signalMark(signal)}</span>
          <div><strong>${escapeHtml(display(signal.type))}</strong>
          <small>${escapeHtml(display(signal.finding))}</small>
          <p>${escapeHtml(signal.summary)}</p></div>
        </li>`,
    )
    .join('\n');
  const transparency = report.transparency
    .map(
      (finding) => `<tr>
          <th scope="row">${escapeHtml(display(finding.field))}</th>
          <td><span class="state">${escapeHtml(display(finding.state))}</span></td>
          <td>${escapeHtml(finding.summary)}</td>
        </tr>`,
    )
    .join('\n');
  const unknowns = report.evidence.unknown
    .map((entry) => `<li>${escapeHtml(entry.statement)}</li>`)
    .join('\n');
  const consistency =
    report.candidate.normalizationIssues.length === 0
      ? ''
      : `<aside class="consistency" aria-label="Catalog consistency notices">
        <strong>Catalog consistency notice</strong>
        <ul>${report.candidate.normalizationIssues
          .map((issue) => `<li>${escapeHtml(catalogIssueText(issue))}</li>`)
          .join('\n')}</ul>
      </aside>`;
  const disclaimer = report.disclaimers
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('\n');
  const description =
    report.candidate.description === null
      ? 'No listing description was observed.'
      : escapeHtml(report.candidate.description);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(report.candidate.name)} — Bazaar Trust Lens</title>
  <style>
    :root {
      --paper: #f1e9dc;
      --paper-deep: #e2d4c1;
      --ink: #171b1a;
      --muted: #69665f;
      --line: rgba(23, 27, 26, .22);
      --oxide: #c7442c;
      --petrol: #155864;
      --amber: #ba7517;
      --chalk: #fffaf0;
    }
    * { box-sizing: border-box; }
    .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
    html { background: var(--ink); }
    body {
      margin: 0;
      color: var(--ink);
      background:
        radial-gradient(circle at 12% 8%, rgba(199, 68, 44, .12), transparent 28rem),
        repeating-linear-gradient(92deg, transparent 0 23px, rgba(23, 27, 26, .018) 24px 25px),
        var(--paper);
      font-family: "Avenir Next", "Gill Sans", sans-serif;
      line-height: 1.45;
    }
    body::before {
      content: "";
      position: fixed;
      inset: 0;
      pointer-events: none;
      opacity: .16;
      background-image: radial-gradient(rgba(23, 27, 26, .28) .45px, transparent .55px);
      background-size: 5px 5px;
      mix-blend-mode: multiply;
    }
    .shell {
      width: min(1180px, calc(100% - 32px));
      margin: 0 auto;
      padding: 38px 0 72px;
      display: grid;
      grid-template-columns: 72px minmax(0, 1fr);
      gap: 24px;
    }
    .rail {
      border-right: 1px solid var(--line);
      min-height: 100vh;
      color: var(--muted);
      font-size: 11px;
      letter-spacing: .18em;
      writing-mode: vertical-rl;
      text-transform: uppercase;
      padding-right: 18px;
    }
    main { min-width: 0; }
    .hero {
      position: relative;
      padding: 12px 0 42px;
      border-bottom: 3px solid var(--ink);
      animation: reveal .55s ease-out both;
    }
    .kicker { margin: 0 0 18px; color: var(--oxide); font-size: 12px; font-weight: 800; letter-spacing: .19em; text-transform: uppercase; }
    h1, h2 { font-family: Baskerville, "Iowan Old Style", Georgia, serif; font-weight: 500; }
    h1 { margin: 0; max-width: 850px; font-size: clamp(48px, 8.2vw, 104px); line-height: .88; letter-spacing: -.045em; }
    .kind { font-size: .26em; vertical-align: top; letter-spacing: .08em; color: var(--muted); text-transform: uppercase; }
    .stamp {
      position: absolute;
      right: 0;
      top: 12px;
      transform: rotate(4deg);
      border: 3px double var(--oxide);
      color: var(--oxide);
      padding: 9px 12px 7px;
      font: 800 11px/1 "Avenir Next", sans-serif;
      letter-spacing: .15em;
      text-transform: uppercase;
    }
    .assessment {
      margin: 28px 0 0;
      display: grid;
      grid-template-columns: minmax(240px, .7fr) 1fr;
      gap: 28px;
      align-items: end;
    }
    .assessment strong { display: block; color: var(--petrol); font-size: clamp(18px, 2.4vw, 30px); letter-spacing: -.02em; }
    .assessment p { margin: 0; color: var(--muted); max-width: 680px; }
    .meta {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      border-bottom: 1px solid var(--line);
    }
    .meta div { padding: 18px 16px 20px 0; border-right: 1px solid var(--line); }
    .meta div + div { padding-left: 16px; }
    .meta div:last-child { border-right: 0; }
    .meta dt { color: var(--muted); font-size: 10px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
    .meta dd { margin: 7px 0 0; overflow-wrap: anywhere; font-weight: 700; }
    .consistency {
      margin: 22px 0 0;
      border: 1px solid var(--oxide);
      border-left-width: 7px;
      background: rgba(199, 68, 44, .06);
      padding: 15px 18px;
      font-size: 13px;
    }
    .consistency strong { color: var(--oxide); letter-spacing: .07em; text-transform: uppercase; }
    .consistency ul { margin: 8px 0 0; padding-left: 20px; }
    section { padding: 42px 0; border-bottom: 1px solid var(--line); }
    .section-head { display: flex; gap: 16px; align-items: baseline; justify-content: space-between; margin-bottom: 24px; }
    h2 { margin: 0; font-size: clamp(32px, 4.4vw, 58px); letter-spacing: -.035em; }
    .index { color: var(--oxide); font-size: 11px; letter-spacing: .2em; font-weight: 800; }
    .listing { max-width: 920px; font-family: Baskerville, "Iowan Old Style", Georgia, serif; font-size: clamp(20px, 2.5vw, 30px); line-height: 1.35; }
    .capability-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .capability-card {
      min-height: 190px;
      border: 1px solid var(--line);
      background: rgba(255, 250, 240, .58);
      padding: 20px;
      display: flex;
      flex-direction: column;
      animation: reveal .45s ease-out both;
    }
    .capability-card:nth-child(2) { animation-delay: .05s; }
    .capability-card:nth-child(3) { animation-delay: .10s; }
    .capability-card:nth-child(4) { animation-delay: .15s; }
    .capability-card:nth-child(5) { animation-delay: .20s; }
    .capability-card:nth-child(6) { animation-delay: .25s; }
    .capability-head { display: flex; justify-content: space-between; align-items: start; gap: 12px; border-top: 8px solid var(--petrol); padding-top: 12px; }
    .level-high .capability-head { border-color: var(--oxide); }
    .level-medium .capability-head { border-color: var(--amber); }
    .level-unknown .capability-head { border-color: var(--muted); border-top-style: dotted; }
    .level-none-observed .capability-head { border-color: var(--paper-deep); }
    .capability-head h3 { margin: 0; font-size: 13px; letter-spacing: .13em; }
    .capability-head span { color: var(--muted); font-size: 10px; text-align: right; }
    .capability-card p { margin: 18px 0; font-size: 13px; }
    .tool-line { margin-top: auto; color: var(--muted); font-size: 10px; overflow-wrap: anywhere; }
    .split { display: grid; grid-template-columns: .78fr 1.22fr; gap: 42px; }
    .radius-list, .signal-list, .unknown-list, .disclaimer-list { list-style: none; padding: 0; margin: 0; }
    .radius-list li { display: grid; grid-template-columns: 130px 1fr; gap: 14px; padding: 13px 0; border-top: 1px solid var(--line); }
    .radius-list strong { color: var(--petrol); font-size: 11px; letter-spacing: .1em; }
    .radius-list span { color: var(--muted); font-size: 13px; }
    .signal-list li { display: grid; grid-template-columns: 30px 1fr; gap: 12px; padding: 13px 0; border-top: 1px solid var(--line); }
    .signal-mark { color: var(--oxide); font-size: 18px; line-height: 1; }
    .finding-not_detected .signal-mark { color: var(--petrol); }
    .finding-indeterminate .signal-mark { color: var(--amber); }
    .signal-list strong { font-size: 12px; letter-spacing: .08em; }
    .signal-list small { margin-left: 9px; color: var(--muted); font-size: 9px; }
    .signal-list p { margin: 5px 0 0; color: var(--muted); font-size: 13px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 13px 12px 13px 0; border-top: 1px solid var(--line); text-align: left; vertical-align: top; }
    th { width: 22%; font-size: 10px; letter-spacing: .09em; }
    td:nth-child(2) { width: 16%; }
    .state { color: var(--petrol); font-size: 10px; font-weight: 800; letter-spacing: .08em; }
    .evidence-grid { display: grid; grid-template-columns: 240px 1fr; gap: 42px; }
    .counts { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--line); }
    .counts div { text-align: center; padding: 18px 8px; border-right: 1px solid var(--line); }
    .counts div:last-child { border-right: 0; }
    .counts strong { display: block; font-family: Baskerville, Georgia, serif; font-size: 36px; font-weight: 400; }
    .counts span { color: var(--muted); font-size: 9px; letter-spacing: .12em; }
    .unknown-list li { padding: 8px 0; color: var(--muted); font-size: 12px; border-top: 1px dotted var(--line); }
    footer { padding: 36px 0 0; display: grid; grid-template-columns: 1fr minmax(280px, .8fr); gap: 42px; }
    .fingerprint { font-family: "SFMono-Regular", Consolas, monospace; font-size: 10px; overflow-wrap: anywhere; color: var(--muted); }
    .disclaimer-list { border-left: 5px solid var(--oxide); padding-left: 18px; }
    .disclaimer-list li { font-weight: 800; font-size: 12px; margin-bottom: 5px; }
    @keyframes reveal { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
    @media (max-width: 820px) {
      .shell { grid-template-columns: 1fr; }
      .rail { min-height: 0; writing-mode: horizontal-tb; border-right: 0; border-bottom: 1px solid var(--line); padding: 0 0 12px; }
      .stamp { position: static; display: inline-block; margin-top: 22px; }
      .assessment, .split, .evidence-grid, footer { grid-template-columns: 1fr; }
      .meta { grid-template-columns: repeat(2, 1fr); }
      .capability-grid { grid-template-columns: repeat(2, 1fr); }
    }
    @media (max-width: 520px) {
      .shell { width: min(100% - 20px, 1180px); padding-top: 18px; }
      h1 { font-size: 48px; }
      .meta, .capability-grid { grid-template-columns: 1fr; }
      .meta div { border-right: 0; border-top: 1px solid var(--line); padding-left: 0 !important; }
      .radius-list li { grid-template-columns: 1fr; gap: 4px; }
      table, tbody, tr, th, td { display: block; width: 100%; }
      tr { padding: 10px 0; border-top: 1px solid var(--line); }
      th, td, td:nth-child(2) { width: 100%; border: 0; padding: 2px 0; }
      td:nth-child(2) { margin: 3px 0; }
    }
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; } }
    @media print {
      html, body { background: white; }
      body::before { display: none; }
      .shell { width: 100%; padding: 0; }
      .capability-card { break-inside: avoid; background: white; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <aside class="rail">Continuum · Bazaar Trust Lens · v0.1 · public catalog observation</aside>
    <main>
      <header class="hero">
        <p class="kicker">Capability due diligence / pre-equip preview</p>
        <h1>${escapeHtml(report.candidate.name)} <span class="kind">${escapeHtml(report.candidate.kind)}</span></h1>
        <div class="stamp">Candidate<br>Not certified</div>
        <div class="assessment">
          <strong>${escapeHtml(display(report.assessment.label))}</strong>
          <p>${escapeHtml(report.assessment.summary)}</p>
        </div>
      </header>

      <dl class="meta">
        <div><dt>Provider label</dt><dd>${htmlValue(report.candidate.provider)}</dd></div>
        <div><dt>Bazaar tier</dt><dd>${htmlValue(report.candidate.tier)}</dd></div>
        <div><dt>Version</dt><dd>${htmlValue(report.candidate.version)}</dd></div>
        <div><dt>Platform equips</dt><dd>${htmlValue(report.candidate.equippedCount)}</dd></div>
        <div><dt>Declared tools</dt><dd>${htmlValue(report.candidate.declaredToolCount)}</dd></div>
        <div><dt>Returned tools</dt><dd>${String(report.candidate.tools.length)}</dd></div>
        <div><dt>Evidence</dt><dd>${escapeHtml(display(report.evidenceCompleteness))}</dd></div>
      </dl>
      ${consistency}

      <section>
        <div class="section-head"><h2>Listing, as observed</h2><span class="index">01 / INPUT</span></div>
        <p class="listing">${description}</p>
      </section>

      <section>
        <div class="section-head"><h2>Capability surface</h2><span class="index">02 / INFERENCE</span></div>
        <div class="capability-grid">${capabilityCards}</div>
      </section>

      <section class="split">
        <div>
          <div class="section-head"><h2>Radius</h2><span class="index">03</span></div>
          <ul class="radius-list">${radii}</ul>
        </div>
        <div>
          <div class="section-head"><h2>Signals</h2><span class="index">04</span></div>
          <ul class="signal-list">${signals}</ul>
        </div>
      </section>

      <section>
        <div class="section-head"><h2>Transparency ledger</h2><span class="index">05 / GAPS INCLUDED</span></div>
        <table><caption class="sr-only">Observed transparency fields and evidence state</caption><tbody>${transparency}</tbody></table>
      </section>

      <section class="evidence-grid">
        <div>
          <div class="counts" aria-label="Evidence counts">
            <div><strong>${String(report.evidence.observed.length)}</strong><span>OBSERVED</span></div>
            <div><strong>${String(report.evidence.inferred.length)}</strong><span>INFERRED</span></div>
            <div><strong>${String(report.evidence.unknown.length)}</strong><span>UNKNOWN</span></div>
          </div>
        </div>
        <div>
          <div class="section-head"><h2>Known unknowns</h2><span class="index">06</span></div>
          <ul class="unknown-list">${unknowns}</ul>
        </div>
      </section>

      <footer>
        <div>
          <p class="kicker">Observable surface fingerprint</p>
          <p class="fingerprint">${escapeHtml(report.observableSurfaceFingerprint)}</p>
          <p class="fingerprint">Observed ${escapeHtml(report.candidate.observedAt)} · ${escapeHtml(report.candidate.sourceEndpoint)}</p>
        </div>
        <ul class="disclaimer-list">${disclaimer}</ul>
      </footer>
    </main>
  </div>
</body>
</html>`;
};

export const renderDeltaText = (delta: CandidateCapabilityDelta): string => {
  const lines = [
    'BAZAAR TRUST LENS / CAPABILITY DELTA',
    '',
    `${delta.candidate.nameBefore} → ${delta.candidate.nameAfter}`,
    `ID: ${delta.candidate.id}`,
    `Changed: ${delta.changed ? 'YES' : 'NO'}`,
    `Version: ${metadataValue(delta.version.before)} → ${metadataValue(delta.version.after)}`,
    `Surface: ${delta.beforeFingerprint} → ${delta.afterFingerprint}`,
    '',
    'TOOL CHANGES',
    ...(delta.tools.length === 0
      ? ['- No tool metadata change detected.']
      : delta.tools.map((item) => `- ${display(item.change)}: ${item.identity}`)),
    '',
    'CAPABILITY LEVEL CHANGES',
    ...delta.capabilityLevels.map(
      (item) =>
        `- ${item.dimension.toUpperCase()}: ${display(item.before)} → ${display(item.after)}${item.changed ? ' (changed)' : ''}`,
    ),
    '',
    ...delta.limitations.map((item) => `! ${item}`),
  ];
  return `${lines.join('\n')}\n`;
};
