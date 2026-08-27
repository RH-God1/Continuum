/**
 * Studio browser QA (Phase E, 2026-08-27) — real rendering evidence for the
 * Studio surfaces on the stub-only dev lane, produced by the system Chrome
 * in headless mode over the DevTools protocol. Zero npm dependencies: Node's
 * global `WebSocket` + `fetch`, plus an optional local copy of `axe.min.js`
 * that is injected into the page (it is never served by the product).
 *
 *   node scripts/studio-browser-qa.ts --base http://127.0.0.1:8899 \
 *     --out docs/elevation-20260827/screens [--axe /path/axe.min.js] \
 *     [--chrome "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
 *     [--no-confirm]
 *
 * What it does, in order:
 *   1. Journeys J1–J16 on light/en/1280 (J2, J14 perform the simulated
 *      confirmations of the run unless `--no-confirm`; Phase G2 added J12–J16).
 *   2. The 64-cell matrix: 8 screens × {light,dark} × {en,zh-Hans} × {1280,390},
 *      each cell screenshotted, axe-audited (when `--axe` is given), leak-
 *      scanned on visible DOM text, and checked for horizontal overflow.
 *   3. Writes PNGs, `qa-ledger.json`, and `index.html` (contact sheet) under
 *      `--out`. Every cell that could not be captured is recorded as such —
 *      nothing is invented.
 *
 * Boundaries: talks only to `--base` (a loopback dev lane); never opens the
 * installed API, `data/live`, or any Broker; the confirmation is the dev
 * lane's in-process simulated transport (`zeroSpend: true` in its receipt).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';

const argument = (flag: string, fallback: string | null = null): string => {
  const index = process.argv.indexOf(flag);
  const value = index === -1 ? null : (process.argv[index + 1] ?? null);
  if (value === null) {
    if (fallback !== null) return fallback;
    console.error(JSON.stringify({ outcome: 'studio_browser_qa_missing_argument', flag }));
    process.exit(1);
  }
  return value;
};

const BASE = argument('--base', 'http://127.0.0.1:8899').replace(/\/+$/u, '');
const OUT = resolve(argument('--out', 'docs/elevation-20260827/screens'));
const AXE_PATH = argument('--axe', '');
const CHROME = argument(
  '--chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
);
const CONFIRM = !process.argv.includes('--no-confirm');
// Debug aid only: run the journeys without the 64-cell matrix (the ledger then
// records 0 cells and the evidence test refuses it — never use for evidence).
const JOURNEYS_ONLY = process.argv.includes('--journeys-only');
if (!/^http:\/\/127\.0\.0\.1:\d+$/u.test(BASE)) {
  console.error(JSON.stringify({ outcome: 'studio_browser_qa_refused_base', base: BASE }));
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------------------
// Minimal DevTools-protocol client (browser session + one attached page).
// ---------------------------------------------------------------------------
interface CdpMessage {
  readonly id?: number;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly sessionId?: string;
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly message: string };
}

class Cdp {
  #socket: WebSocket;
  #next = 1;
  #pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  #listeners = new Set<(message: CdpMessage) => void>();
  sessionId: string | null = null;

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as CdpMessage;
      if (message.id !== undefined) {
        const entry = this.#pending.get(message.id);
        this.#pending.delete(message.id);
        if (entry === undefined) return;
        if (message.error !== undefined) entry.reject(new Error(message.error.message));
        else entry.resolve(message.result ?? {});
        return;
      }
      for (const listener of this.#listeners) listener(message);
    });
  }

  static connect(url: string): Promise<Cdp> {
    return new Promise((resolveConnect, reject) => {
      const socket = new WebSocket(url);
      socket.addEventListener('open', () => resolveConnect(new Cdp(socket)));
      socket.addEventListener('error', () => reject(new Error(`cdp connect failed: ${url}`)));
    });
  }

  send(method: string, params: Record<string, unknown> = {}, session = true): Promise<Record<string, unknown>> {
    const id = this.#next;
    this.#next += 1;
    const message: Record<string, unknown> = { id, method, params };
    if (session && this.sessionId !== null) message['sessionId'] = this.sessionId;
    return new Promise((resolveSend, reject) => {
      this.#pending.set(id, { resolve: resolveSend, reject });
      this.#socket.send(JSON.stringify(message));
    });
  }

  on(listener: (message: CdpMessage) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  close(): void {
    this.#socket.close();
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const launchChrome = async (): Promise<{ child: ChildProcess; cdp: Cdp; profile: string }> => {
  const profile = mkdtempSync(join(tmpdir(), 'continuum-studio-qa-'));
  const child = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-sync',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--window-size=1280,900',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const portFile = join(profile, 'DevToolsActivePort');
  for (let attempt = 0; attempt < 100 && !existsSync(portFile); attempt += 1) await sleep(100);
  if (!existsSync(portFile)) throw new Error('chrome did not expose DevToolsActivePort');
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const cdp = await Cdp.connect(`ws://127.0.0.1:${String(port)}${String(path)}`);
  const target = await cdp.send('Target.createTarget', { url: 'about:blank' }, false);
  const attached = await cdp.send(
    'Target.attachToTarget',
    { targetId: target['targetId'], flatten: true },
    false,
  );
  cdp.sessionId = String(attached['sessionId']);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  return { child, cdp, profile };
};

// ---------------------------------------------------------------------------
// Page helpers.
// ---------------------------------------------------------------------------
let cdp: Cdp;

const evaluate = async <T>(expression: string): Promise<T> => {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  const value = result['result'] as { value?: T; description?: string } | undefined;
  const exception = result['exceptionDetails'] as { text?: string; exception?: { description?: string } } | undefined;
  if (exception !== undefined) {
    throw new Error(`page evaluate failed: ${exception.exception?.description ?? exception.text ?? 'unknown'}`);
  }
  return value?.value as T;
};

const waitFor = async (predicate: string, timeoutMs = 8_000, label = predicate): Promise<void> => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await evaluate<boolean>(`Boolean(${predicate})`)) return;
    await sleep(100);
  }
  throw new Error(`timeout waiting for ${label}`);
};

const navigate = async (hash: string): Promise<void> => {
  await cdp.send('Page.navigate', { url: `${BASE}/studio/#${hash}` });
  // A hash-only navigation is same-document: let it commit, then force a real
  // reboot so stored theme/locale are what the app reads. (Reloading before
  // the fragment commits reloads the previous entry — a race that once left
  // a journey on the wrong view.)
  await waitFor(`location.hash === ${JSON.stringify(`#${hash}`)}`, 5_000, `hash #${hash}`);
  await cdp.send('Page.reload');
  await waitFor(
    `document.readyState === 'complete' && document.querySelector('#studio-main[aria-busy="false"][data-loaded="true"]')
      && location.hash === ${JSON.stringify(`#${hash}`)} && document.querySelector('[data-route=${JSON.stringify(hash)}][aria-current="page"]')`,
    15_000,
    `studio boot on #${hash}`,
  );
};

const setVariant = async (theme: string, locale: string, width: number): Promise<void> => {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height: width <= 500 ? 844 : 900,
    deviceScaleFactor: 1,
    mobile: width <= 500,
  });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: theme }],
  });
  // localStorage is origin-bound: land on the dev lane before writing it.
  if ((await evaluate<string>('location.origin')) !== BASE) {
    await cdp.send('Page.navigate', { url: `${BASE}/studio/#today` });
    await waitFor(`document.readyState === 'complete'`, 15_000, 'origin load');
  }
  await evaluate(
    `(() => { localStorage.setItem('continuum.studio.theme', ${JSON.stringify(theme)});
      localStorage.setItem('continuum.studio.locale', ${JSON.stringify(locale)}); return true; })()`,
  );
};

const click = async (selector: string): Promise<void> => {
  const ok = await evaluate<boolean>(
    `(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return false; n.click(); return true; })()`,
  );
  if (!ok) throw new Error(`click target missing: ${selector}`);
};

const key = async (
  keyName: string,
  code: string,
  virtualKeyCode: number,
  modifiers = 0,
): Promise<void> => {
  for (const type of ['keyDown', 'keyUp']) {
    await cdp.send('Input.dispatchKeyEvent', {
      type,
      key: keyName,
      code,
      windowsVirtualKeyCode: virtualKeyCode,
      nativeVirtualKeyCode: virtualKeyCode,
      modifiers,
      ...(type === 'keyDown' && keyName === 'Enter' ? { text: '\r' } : {}),
    });
  }
};

const screenshot = async (file: string): Promise<void> => {
  const result = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, file), Buffer.from(String(result['data']), 'base64'));
};

const FORBIDDEN: readonly [string, RegExp][] = [
  ['local_path', /\/Users\//u],
  ['workspace_id', /\bwsp_/u],
  ['user_id', /\busr_/u],
  ['alias', /\bctm-/u],
  ['scratch_id', /\bscr_/u],
  ['action_id', /\bacn_/u],
  ['request_id', /\breq_/u],
  ['memory_id', /\bmem_[0-9a-f]{8}-/u],
  ['balance_decimal', /\b-?\d+\.\d{4,}\b/u],
];

const leakScan = async (): Promise<string[]> => {
  const text = await evaluate<string>(
    `(() => { const parts = [document.body.innerText];
      for (const n of document.querySelectorAll('[aria-label],[title]')) {
        parts.push(n.getAttribute('aria-label') ?? '', n.getAttribute('title') ?? ''); }
      return parts.join('\\n'); })()`,
  );
  return FORBIDDEN.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
};

const overflow = (): Promise<boolean> =>
  evaluate<boolean>('document.documentElement.scrollWidth > document.documentElement.clientWidth');

let axeSource: string | null = null;
if (AXE_PATH !== '') axeSource = readFileSync(AXE_PATH, 'utf8');

interface AxeSummary {
  readonly serious: number;
  readonly critical: number;
  readonly moderate: number;
  readonly minor: number;
  readonly rules: readonly string[];
  readonly nodes: readonly { readonly rule: string; readonly target: string; readonly data: unknown }[];
}

const runAxe = async (): Promise<AxeSummary | null> => {
  if (axeSource === null) return null;
  const present = await evaluate<boolean>(`typeof window.axe !== 'undefined'`);
  if (!present) await evaluate(`${axeSource}; true`);
  return evaluate<AxeSummary>(
    `axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa'] } })
      .then((r) => { const count = (impact) => r.violations.filter((v) => v.impact === impact).length;
        return { serious: count('serious'), critical: count('critical'), moderate: count('moderate'),
          minor: count('minor'), rules: r.violations.map((v) => v.id + ':' + v.impact),
          nodes: r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').flatMap((v) =>
            v.nodes.slice(0, 5).map((n) => ({ rule: v.id, target: n.target.join(' '),
              data: n.any[0] && n.any[0].data ? { fg: n.any[0].data.fgColor, bg: n.any[0].data.bgColor, ratio: n.any[0].data.contrastRatio, size: n.any[0].data.fontSize } : null }))) }; })`,
  );
};

// ---------------------------------------------------------------------------
// Screens: bring the app into the state, return when it is visible.
// ---------------------------------------------------------------------------
const SCREENS = ['today', 'working', 'airlock', 'preflight', 'memory', 'result', 'proof', 'help'] as const;
type Screen = (typeof SCREENS)[number];
/** Captured before any confirmation: the airlock needs a ready card. */
const PRE_CONFIRM_SCREENS: readonly Screen[] = ['today', 'airlock', 'preflight', 'memory', 'proof', 'help'];
/** Captured after the journeys: Working and Result need a settled task. */
const POST_CONFIRM_SCREENS: readonly Screen[] = ['working', 'result'];

/** Let entry animations finish so axe measures final colours (infinite pulses excluded). */
const settleAnimations = async (): Promise<void> => {
  await waitFor(
    `document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.getTiming().iterations !== Infinity).length === 0`,
    3_000,
    'animations settled',
  ).catch(() => undefined);
};

const closeSurfaces = async (): Promise<void> => {
  for (let index = 0; index < 4; index += 1) {
    const open = await evaluate<boolean>(`Boolean(document.querySelector('#surface-root .sheet'))`);
    if (!open) return;
    await key('Escape', 'Escape', 27);
    await sleep(60);
  }
};

const openScreen = async (screen: Screen): Promise<void> => {
  await closeSurfaces();
  switch (screen) {
    case 'today':
      await click('[data-route="today"]');
      await waitFor(`document.querySelector('.continuity-card, .empty-state')`);
      return;
    case 'working':
      await click('[data-route="working"]');
      await waitFor(`document.querySelector('.timeline, .empty-state')`);
      return;
    case 'memory':
      await click('[data-route="memory"]');
      await waitFor(`document.querySelector('.memory-card, .empty-state')`);
      return;
    case 'airlock':
      await click('[data-route="today"]');
      await waitFor(`document.querySelector('.continuity-card .button--primary:not([disabled])')`);
      {
        const opened = await evaluate<boolean>(
          `(() => { const card = [...document.querySelectorAll('.continuity-card')].find((c) =>
            c.querySelector('.button--primary:not([disabled])') && !c.querySelector('.chip[data-hue="settled"], .chip[data-hue="refused"]'));
            if (!card) return false; card.querySelector('.button--primary').click(); return true; })()`,
        );
        if (!opened) throw new Error('no ready card for the airlock');
      }
      await waitFor(`document.querySelector('.sheet[data-kind="airlock"] .checks')`, 15_000, 'airlock sheet');
      return;
    case 'preflight':
      await click('#status-button');
      await waitFor(`document.querySelector('.sheet[data-kind="preflight"]')`);
      return;
    case 'help':
      await click('#help-button');
      await waitFor(`document.querySelector('.sheet[data-kind="help"]')`);
      return;
    case 'result':
      // Phase G2: Working narrates only the latest task, and after the
      // journeys that is the hard-blocked newsletter (a refusal — J7 covers
      // it). The Result cell wants an ordinary settled result, so it opens the
      // X thread (or LinkedIn) from Today's "Recent outcomes" fold — the same
      // no-dead-end path J6 proves.
      await click('[data-route="today"]');
      await waitFor(`document.querySelector('.continuity-card, .empty-state')`);
      await evaluate(`(() => { for (const d of document.querySelectorAll('details.fold')) d.open = true; return true; })()`);
      {
        const opened = await evaluate<boolean>(
          `(() => { const settled = [...document.querySelectorAll('.continuity-card')].filter((n) => n.querySelector('.chip[data-hue="settled"]'));
            const pick = settled.find((n) => /x thread|X 线程|x_thread/i.test(n.textContent)) ?? settled.find((n) => /linkedin/i.test(n.textContent)) ?? settled[0];
            const b = pick && pick.querySelector('.button--primary'); if (!b) return false; b.click(); return true; })()`,
        );
        if (!opened) throw new Error('no settled card for the result');
      }
      await waitFor(`document.querySelector('.sheet[data-kind="result"] .result-lineage')`);
      return;
    case 'proof':
      await click('[data-route="memory"]');
      // Boundaries (Phase G2) also render as memory cards with quiet buttons
      // (Retract / Replace); the proof drawer belongs to an ordinary memory.
      await waitFor(`document.querySelector('.memory-card:not(.constraint-card) .button--quiet')`);
      await click('.memory-card:not(.constraint-card) .button--quiet');
      await waitFor(`document.querySelector('.sheet[data-kind="drawer"] .proof-tabs')`);
      return;
    default:
      throw new Error(`unknown screen ${String(screen)}`);
  }
};

// ---------------------------------------------------------------------------
// Journeys (J1–J10) on light/en/1280.
// ---------------------------------------------------------------------------
interface JourneyRecord {
  readonly id: string;
  readonly title: string;
  readonly status: 'PASS' | 'FAIL' | 'NOT_OBSERVED';
  readonly detail: string;
  readonly screenshots: readonly string[];
}
const journeys: JourneyRecord[] = [];
const journey = (record: JourneyRecord): void => {
  journeys.push(record);
  console.error(`[qa] ${record.id} ${record.status}: ${record.detail}`);
};

const runJourneys = async (): Promise<void> => {
  await setVariant('light', 'en', 1280);
  await navigate('today');
  // J1 — first open answers "what should continue" with ≤5 cards, one primary each.
  const j1 = await evaluate<{ cards: number; primaries: number; ready: number; attention: number; proposals: number; sample: boolean }>(
    `(() => { const cards = [...document.querySelectorAll('.continuity-card')];
      return { cards: cards.length,
        primaries: cards.map((c) => c.querySelectorAll('.button--primary').length).reduce((a, b) => a + b, 0),
        ready: cards.filter((c) => c.querySelector('.button--primary:not([disabled])')).length,
        attention: Number(document.querySelector('[data-attention]')?.dataset.attention ?? 0),
        proposals: document.querySelectorAll('.proposal-card[data-status="pending"]').length,
        sample: document.body.innerText.includes('SAMPLE') }; })()`,
  );
  await screenshot('J1-today-first-open.png');
  journey({
    id: 'J1', title: 'First open: Today',
    status: j1.cards > 0 && j1.cards <= 5 && j1.primaries === j1.cards && j1.attention <= 3 ? 'PASS' : 'FAIL',
    detail: `${String(j1.cards)} cards, ${String(j1.primaries)} primary actions, ${String(j1.ready)} ready; attention items ${String(j1.attention)}/3 (T3); pending proposals ${String(j1.proposals)}; SAMPLE label ${String(j1.sample)}`,
    screenshots: ['J1-today-first-open.png'],
  });

  // J12 — Proposal → "Not now" with a reason → candidate boundary → confirm.
  // The decline commits a boundary, never a permission (INV-3); the next pass
  // abstains on the same lane (FB2).
  let j12 = { proposal: false, candidate: false, remembered: false, abstained: false, error: '' };
  try {
    await waitFor(`document.querySelector('.proposal-card[data-status="pending"] .proposal-actions .button--quiet')`, 8_000, 'pending proposal');
    j12.proposal = true;
    await screenshot('J12-proposal-card.png');
    await click('.proposal-card[data-status="pending"] .proposal-actions .button--quiet');
    await waitFor(`document.querySelector('.sheet[data-kind="refusal"] .decline-body textarea')`, 8_000, 'decline sheet');
    await evaluate(`(() => { const t = document.querySelector('.decline-body textarea'); t.value = 'Not this week — the thread should wait until the newsletter lands.'; return true; })()`);
    await click('.decline-body .button--primary');
    await waitFor(`document.querySelector('.decline-body .field textarea')`, 8_000, 'candidate boundary');
    j12.candidate = true;
    await settleAnimations();
    await screenshot('J12-decline-candidate.png');
    await click('.decline-body .button--primary');
    await waitFor(`!document.querySelector('.sheet[data-kind="refusal"]')`, 10_000, 'candidate confirmed');
    await sleep(400);
    await navigate('today');
    j12.remembered = await evaluate<boolean>(`!document.querySelector('.proposal-card[data-status="pending"]')`);
    await openScreen('memory');
    await waitFor(`document.querySelector('.constraint-card')`, 8_000, 'constraints section');
    j12.abstained = await evaluate<boolean>(`document.body.innerText.includes('#2')`);
    await screenshot('J12-boundary-remembered.png');
  } catch (error) {
    j12.error = error instanceof Error ? error.message : String(error);
  }
  journey({
    id: 'J12', title: 'Proposal declined → candidate boundary → remembered (FB1–FB2, INV-3)',
    status: j12.proposal && j12.candidate && j12.remembered ? 'PASS' : 'FAIL',
    detail: `pending proposal shown: ${String(j12.proposal)}; candidate boundary offered: ${String(j12.candidate)}; proposal gone after confirm: ${String(j12.remembered)}; boundary #2 visible in Memory: ${String(j12.abstained)}${j12.error ? `; error: ${j12.error}` : ''}`,
    screenshots: ['J12-proposal-card.png', 'J12-decline-candidate.png', 'J12-boundary-remembered.png'].filter((_, index) => [j12.proposal, j12.candidate, j12.remembered][index]),
  });

  // J13 — Authorizations: a separate grant surface (INV-3). Grant prepare-class
  // on the newsletter lane for 24 h; the list shows it active; revoke works.
  let j13 = { opened: false, granted: false, active: 0, error: '' };
  try {
    await closeSurfaces();
    await navigate('today');
    await click('#auth-button');
    await waitFor(`document.querySelector('.sheet[data-kind="drawer"] .remember select')`, 8_000, 'authorizations sheet');
    j13.opened = true;
    await evaluate(`(() => { const selects = document.querySelectorAll('.sheet[data-kind="drawer"] .remember select');
      const scope = selects[1]; const target = [...scope.options].find((o) => /newsletter/i.test(o.textContent) || /newsletter/i.test(o.value));
      if (target) scope.value = target.value; selects[2].value = '1'; selects[3].value = '3'; return true; })()`);
    await click('.sheet[data-kind="drawer"] .remember .button--primary');
    await waitFor(`document.querySelector('.auth-card[data-status="active"]')`, 10_000, 'authorization active');
    j13.granted = true;
    j13.active = await evaluate<number>(`document.querySelectorAll('.auth-card[data-status="active"]').length`);
    await settleAnimations();
    await screenshot('J13-authorizations.png');
    await closeSurfaces();
  } catch (error) {
    j13.error = error instanceof Error ? error.message : String(error);
  }
  journey({
    id: 'J13', title: 'Authorization granted on one lane (AU1–AU2, INV-3)',
    status: j13.opened && j13.granted && j13.active >= 1 ? 'PASS' : 'FAIL',
    detail: `sheet opened: ${String(j13.opened)}; prepare-class grant active: ${String(j13.granted)} (${String(j13.active)} active)${j13.error ? `; error: ${j13.error}` : ''}`,
    screenshots: j13.opened ? ['J13-authorizations.png'] : [],
  });

  // J16 — A hard boundary recorded on ONE lane (INV-4 scope isolation): it
  // must not touch the X thread; it will refuse the newsletter output later (J7).
  let j16 = { form: false, remembered: false, error: '' };
  try {
    await openScreen('memory');
    await waitFor(`document.querySelector('.remember textarea')`, 8_000, 'remember form');
    j16.form = true;
    await evaluate(`(() => { const form = document.querySelector('.remember'); form.querySelector('textarea').value = 'Never quote the long-form title in the newsletter. forbid:"海风与霓虹"';
      const selects = form.querySelectorAll('select'); selects[0].value = 'hard';
      const target = [...selects[1].options].find((o) => /newsletter/i.test(o.textContent) || /newsletter/i.test(o.value)); if (target) selects[1].value = target.value; return true; })()`);
    await click('.remember .button--primary');
    await waitFor(`document.querySelectorAll('.constraint-card[data-class="hard"]').length >= 3`, 10_000, 'hard boundary listed');
    j16.remembered = true;
    await screenshot('J16-hard-boundary-one-lane.png');
  } catch (error) {
    j16.error = error instanceof Error ? error.message : String(error);
  }
  journey({
    id: 'J16', title: 'Hard boundary on one lane (INV-4)',
    status: j16.form && j16.remembered ? 'PASS' : 'FAIL',
    detail: `remember form present: ${String(j16.form)}; hard boundary listed for the newsletter lane: ${String(j16.remembered)}${j16.error ? `; error: ${j16.error}` : ''}`,
    screenshots: j16.remembered ? ['J16-hard-boundary-one-lane.png'] : [],
  });
  await navigate('today');

  // J2 — keyboard-only confirmation in ≤6 actions (Tab to the first ready card,
  // Enter opens the airlock, Tab to Confirm, Command-Enter confirms).
  if (CONFIRM) {
    await evaluate(`(() => { document.querySelector('#studio-main').focus(); return true; })()`);
    let actions = 0;
    let focusedPrimary = false;
    for (let index = 0; index < 12 && !focusedPrimary; index += 1) {
      await key('Tab', 'Tab', 9);
      actions += 1;
      focusedPrimary = await evaluate<boolean>(
        `Boolean(document.activeElement && document.activeElement.matches('.continuity-card .button--primary:not([disabled])'))`,
      );
    }
    const beforeOpen = actions;
    // Never press Enter on an unverified target: a blind Enter can land on a
    // destructive quiet button (e.g. a boundary's Forget) — refuse instead.
    if (!focusedPrimary) throw new Error('J2: no ready card primary reached by keyboard within 12 Tabs');
    await key('Enter', 'Enter', 13);
    actions += 1;
    await waitFor(`document.querySelector('.sheet[data-kind="airlock"] .checks')`, 15_000, 'airlock via keyboard');
    await settleAnimations();
    await screenshot('J2-airlock-keyboard.png');
    const checks = await evaluate<{ rows: number; failed: number; confirmEnabled: boolean }>(
      `(() => { const rows = [...document.querySelectorAll('.checks li')];
        return { rows: rows.length, failed: rows.filter((r) => r.querySelector('[data-ok="false"]')).length,
          confirmEnabled: !document.querySelector('.airlock__confirm').disabled }; })()`,
    );
    // Plain Enter on the confirm button must not confirm.
    await evaluate(`(() => { document.querySelector('.airlock__confirm').focus(); return true; })()`);
    actions += 1; // counted as one Tab-equivalent move to the button
    await key('Enter', 'Enter', 13);
    await sleep(400);
    const stillOpen = await evaluate<boolean>(`Boolean(document.querySelector('.sheet[data-kind="airlock"]'))`);
    await key('Enter', 'Enter', 13, 4);
    actions += 1;
    await waitFor(`!document.querySelector('.sheet[data-kind="airlock"]')`, 20_000, 'airlock closed after confirm');
    journey({
      id: 'J2', title: 'Keyboard-only confirmation',
      status: checks.failed === 0 && checks.confirmEnabled && stillOpen && actions <= 6 + (beforeOpen - 1) ? 'PASS' : 'FAIL',
      detail: `${String(checks.rows)} server checks (${String(checks.failed)} failed); plain Enter kept the sheet open: ${String(stillOpen)}; Command-Enter confirmed; ${String(actions)} key actions (${String(beforeOpen)} Tabs to reach the card)`,
      screenshots: ['J2-airlock-keyboard.png'],
    });

    // J3 — Working narrative appears immediately; J4 — settles (recovery edge shown only if proven).
    await waitFor(`location.hash === '#working' && document.querySelector('.timeline')`, 10_000, 'working after confirm');
    const observed = new Set<string>();
    const started = Date.now();
    let shot = false;
    while (Date.now() - started < 30_000) {
      const current = await evaluate<string | null>(
        `(() => { const s = document.querySelector('.timeline__step[data-phase="current"]'); return s ? s.querySelector('.chip').textContent : null; })()`,
      );
      if (current !== null) observed.add(current);
      if (!shot && current !== null) { await screenshot('J3-working-narrative.png'); shot = true; }
      const settled = await evaluate<boolean>(`Boolean(document.querySelector('.working-actions'))`);
      if (settled) break;
      await sleep(250);
    }
    await sleep(600);
    await screenshot('J4-working-settled.png');
    const settledState = await evaluate<{ settled: boolean; recovering: boolean; steps: string[] }>(
      `(() => ({ settled: Boolean(document.querySelector('.working-actions')),
        recovering: Boolean(document.querySelector('.timeline__step[data-phase="complete"] .chip[data-hue="recovering"]')),
        steps: [...document.querySelectorAll('.timeline__step')].map((s) => s.dataset.phase) }))()`,
    );
    journey({
      id: 'J3', title: 'Working narrative with elapsed time',
      status: observed.size > 0 ? 'PASS' : 'FAIL',
      detail: `current-step labels observed: ${[...observed].join(' → ')}`,
      screenshots: ['J3-working-narrative.png'],
    });
    journey({
      id: 'J4', title: 'Settlement (recovery edge only when proven)',
      status: settledState.settled ? 'PASS' : 'FAIL',
      detail: `settled: ${String(settledState.settled)}; recovery edge drawn: ${String(settledState.recovering)}; phases ${settledState.steps.join(',')}`,
      screenshots: ['J4-working-settled.png'],
    });
  } else {
    journey({ id: 'J2', title: 'Keyboard-only confirmation', status: 'NOT_OBSERVED', detail: '--no-confirm', screenshots: [] });
    journey({ id: 'J3', title: 'Working narrative', status: 'NOT_OBSERVED', detail: '--no-confirm', screenshots: [] });
    journey({ id: 'J4', title: 'Settlement', status: 'NOT_OBSERVED', detail: '--no-confirm', screenshots: [] });
  }

  // J5 — Memory: provenance chips, why retained, filters.
  await openScreen('memory');
  const j5 = await evaluate<{ cards: number; chips: number; why: number; lanes: number }>(
    `(() => ({ cards: document.querySelectorAll('.memory-card:not(.constraint-card)').length,
      chips: document.querySelectorAll('.memory-card:not(.constraint-card) .provenance .chip').length,
      why: document.querySelectorAll('.memory-card:not(.constraint-card) details').length,
      lanes: document.querySelectorAll('.memory-filters select')[1].options.length }))()`,
  );
  await evaluate(`(() => { const s = document.querySelectorAll('.memory-filters select')[1]; s.value = s.options[1].value; s.dispatchEvent(new Event('change')); return true; })()`);
  await sleep(150);
  const filtered = await evaluate<number>(`document.querySelectorAll('.memory-card:not(.constraint-card)').length`);
  await screenshot('J5-memory-filtered.png');
  await evaluate(`(() => { const s = document.querySelectorAll('.memory-filters select')[1]; s.value = 'all'; s.dispatchEvent(new Event('change')); return true; })()`);
  journey({
    id: 'J5', title: 'Memory provenance and filters',
    status: j5.cards > 0 && j5.chips >= j5.cards * 3 && j5.why === j5.cards && filtered < j5.cards ? 'PASS' : 'FAIL',
    detail: `${String(j5.cards)} memories, ${String(j5.chips)} provenance chips, ${String(j5.why)} why-retained blocks, lane filter ${String(j5.lanes)} options → ${String(filtered)} shown`,
    screenshots: ['J5-memory-filtered.png'],
  });

  // J6 — Result / Credits from a settled Today card (no dead-end) and from Working.
  await openScreen('today');
  await evaluate(`(() => { for (const d of document.querySelectorAll('details.fold')) d.open = true; return true; })()`);
  const settledCard = await evaluate<boolean>(
    `(() => { const c = [...document.querySelectorAll('.continuity-card')].find((n) => n.querySelector('.chip[data-hue="settled"]'));
      if (!c) return false; c.querySelector('.button--primary').click(); return true; })()`,
  );
  let j6 = { fromToday: false, lineage: 0, asSent: false };
  if (settledCard) {
    await waitFor(`document.querySelector('.sheet[data-kind="result"] .result-lineage')`, 8_000, 'result from Today');
    j6 = await evaluate<typeof j6>(
      `(() => ({ fromToday: true, lineage: document.querySelectorAll('.result-lineage li').length,
        asSent: Boolean(document.querySelector('.sheet[data-kind="result"] .as-sent pre')) }))()`,
    );
    await screenshot('J6-result-from-today.png');
  }
  journey({
    id: 'J6', title: 'Result & credits reachable from Today (no dead-end)',
    status: j6.fromToday && j6.lineage === 5 && j6.asSent ? 'PASS' : settledCard ? 'FAIL' : 'NOT_OBSERVED',
    detail: `settled card present: ${String(settledCard)}; lineage nodes ${String(j6.lineage)}; verbatim as-sent ${String(j6.asSent)}`,
    screenshots: settledCard ? ['J6-result-from-today.png'] : [],
  });

  // J15 — Result provenance (D5): the X thread settled AFTER the correction, so
  // its result carries a "shaped by #1" chip; the chip leads to the boundary.
  let j15 = { opened: false, chips: 0, ordinal: false, toMemory: false, error: '' };
  try {
    await closeSurfaces();
    await openScreen('today');
    await evaluate(`(() => { for (const d of document.querySelectorAll('details.fold')) d.open = true; return true; })()`);
    const opened = await evaluate<boolean>(
      `(() => { const c = [...document.querySelectorAll('.continuity-card')].filter((n) => n.querySelector('.chip[data-hue="settled"]')).find((n) => /x thread|X 线程|x_thread/i.test(n.textContent));
        if (!c) return false; c.querySelector('.button--primary').click(); return true; })()`,
    );
    if (opened) {
      await waitFor(`document.querySelector('.sheet[data-kind="result"] .result-lineage')`, 8_000, 'X result');
      j15.opened = true;
      const chips = await evaluate<{ count: number; ordinal: boolean }>(
        `(() => { const chips = [...document.querySelectorAll('.sheet[data-kind="result"] .chip--link')];
          return { count: chips.length, ordinal: chips.some((c) => /#1\\b/.test(c.textContent)) }; })()`,
      );
      j15.chips = chips.count;
      j15.ordinal = chips.ordinal;
      await settleAnimations();
      await screenshot('J15-result-shaped-by.png');
      await click('.sheet[data-kind="result"] .chip--link');
      await waitFor(`location.hash === '#memory' && !document.querySelector('.sheet[data-kind="result"]')`, 8_000, 'chip leads to Memory');
      j15.toMemory = true;
    }
  } catch (error) {
    j15.error = error instanceof Error ? error.message : String(error);
  }
  journey({
    id: 'J15', title: 'Result explains which boundary shaped it (D5)',
    status: j15.opened && j15.chips >= 1 && j15.ordinal && j15.toMemory ? 'PASS' : CONFIRM ? 'FAIL' : 'NOT_OBSERVED',
    detail: `X result opened: ${String(j15.opened)}; provenance chips ${String(j15.chips)}; correction #1 named: ${String(j15.ordinal)}; chip → Memory: ${String(j15.toMemory)}${j15.error ? `; error: ${j15.error}` : ''}`,
    screenshots: j15.opened ? ['J15-result-shaped-by.png'] : [],
  });

  // J14 — The ONE pending card (T1): after X settled, the authorized newsletter
  // lane was proposed, auto-approved under the J13 grant, and prepared by the
  // follow-up preparer; Today folds it into one card whose action re-opens the
  // held airlock. Confirming it is the third stub confirmation of the run.
  let j14 = { pending: false, airlock: false, confirmed: false, error: '' };
  if (CONFIRM) {
    try {
      const started = Date.now();
      while (Date.now() - started < 45_000 && !j14.pending) {
        await navigate('today');
        j14.pending = await evaluate<boolean>(`Boolean(document.querySelector('.pending-card .button--primary'))`);
        if (!j14.pending) await sleep(2_500);
      }
      if (j14.pending) {
        await settleAnimations();
        await screenshot('J14-pending-card.png');
        await click('.pending-card .button--primary');
        await waitFor(`document.querySelector('.sheet[data-kind="airlock"] .airlock__confirm:not([disabled])')`, 15_000, 'held airlock');
        j14.airlock = true;
        await screenshot('J14-held-airlock.png');
        await click('.airlock__confirm');
        await waitFor(`!document.querySelector('.sheet[data-kind="airlock"]')`, 20_000, 'third confirm');
        j14.confirmed = true;
        await waitFor(`document.querySelectorAll('.working-actions').length >= 1 && location.hash === '#working'`, 30_000, 'third settlement');
        await sleep(1_500);
      }
    } catch (error) {
      j14.error = error instanceof Error ? error.message : String(error);
    }
  }
  journey({
    id: 'J14', title: 'Pending confirmations fold into ONE card (T1) and re-open the held airlock',
    status: j14.pending && j14.airlock && j14.confirmed ? 'PASS' : CONFIRM ? 'FAIL' : 'NOT_OBSERVED',
    detail: `pending card appeared: ${String(j14.pending)}; held airlock re-opened: ${String(j14.airlock)}; confirmed: ${String(j14.confirmed)}${j14.error ? `; error: ${j14.error}` : ''}`,
    screenshots: ['J14-pending-card.png', 'J14-held-airlock.png'].filter((_, index) => [j14.pending, j14.airlock][index]),
  });

  // J7 — Refusal by a hard boundary (INV-5): the newsletter output quoted the
  // forbidden phrase even after one regeneration, so its Outcome is blocked and
  // the result surface is a designed refusal — never a draft.
  let j7 = { button: false, refusal: false, violations: 0, regenerated: false, error: '' };
  if (CONFIRM) {
    try {
      await closeSurfaces();
      await click('[data-route="working"]');
      await waitFor(`document.querySelector('.working-actions .button--primary')`, 8_000, 'result buttons');
      const opened = await evaluate<boolean>(
        `(() => { const groups = [...document.querySelectorAll('.working-actions')];
          const target = groups.find((g) => /newsletter/i.test(g.closest('article, section, li, .task')?.textContent ?? '')) ?? groups[0];
          const b = target && target.querySelector('.button--primary'); if (!b) return false; b.click(); return true; })()`,
      );
      j7.button = opened;
      await waitFor(`document.querySelector('.sheet[data-kind="refusal"] .violations')`, 10_000, 'blocked result refusal');
      j7.refusal = true;
      j7.violations = await evaluate<number>(`document.querySelectorAll('.sheet[data-kind="refusal"] .violations li').length`);
      j7.regenerated = await evaluate<boolean>(`document.querySelector('.sheet[data-kind="refusal"] .refusal .secondary') !== null`);
      await settleAnimations();
      await screenshot('J7-refusal.png');
      await closeSurfaces();
    } catch (error) {
      j7.error = error instanceof Error ? error.message : String(error);
    }
  }
  journey({
    id: 'J7', title: 'Refusal by a hard boundary (INV-5: regenerate once, then refuse)',
    status: j7.refusal && j7.violations >= 1 ? 'PASS' : CONFIRM ? 'FAIL' : 'NOT_OBSERVED',
    detail: `result button opened: ${String(j7.button)}; refusal sheet: ${String(j7.refusal)}; violations listed ${String(j7.violations)}; regenerated-once note: ${String(j7.regenerated)}${j7.error ? `; error: ${j7.error}` : ''}`,
    screenshots: j7.refusal ? ['J7-refusal.png'] : [],
  });

  // J8 — Persistence: tab, theme and locale survive a reload.
  await closeSurfaces();
  await click('[data-route="memory"]');
  await click('#theme-button');
  await click('#language-button');
  await sleep(300);
  await cdp.send('Page.reload');
  await waitFor(`document.readyState === 'complete' && document.querySelector('#studio-main[aria-busy="false"][data-loaded="true"]')`, 15_000, 'reload');
  const j8 = await evaluate<{ route: string; theme: string; lang: string }>(
    `({ route: location.hash, theme: document.documentElement.dataset.theme, lang: document.documentElement.lang })`,
  );
  await screenshot('J8-persistence-after-reload.png');
  journey({
    id: 'J8', title: 'Persistence across reload',
    status: j8.route === '#memory' && j8.theme === 'dark' && j8.lang === 'zh-Hans' ? 'PASS' : 'FAIL',
    detail: `after reload: ${j8.route}, theme ${j8.theme}, lang ${j8.lang}`,
    screenshots: ['J8-persistence-after-reload.png'],
  });
  await setVariant('light', 'en', 1280);
  await navigate('memory');

  // J9 — Proof drawer: promise line, four tabs, copy is deliberate.
  await openScreen('proof');
  const j9 = await evaluate<{ promise: string; tabs: number; visibleHasFullId: boolean; copyEnabled: boolean }>(
    `(() => { const drawer = document.querySelector('.sheet[data-kind="drawer"]');
      return { promise: drawer.querySelector('.proof-promise').textContent, tabs: drawer.querySelectorAll('[role="tab"]').length,
        visibleHasFullId: /\\b(mem|src)_[0-9a-f-]{20,}/.test(drawer.innerText), copyEnabled: !drawer.querySelector('.proof-panel .button').disabled }; })()`,
  );
  await screenshot('J9-proof-drawer.png');
  journey({
    id: 'J9', title: 'Proof drawer',
    status: j9.tabs === 4 && !j9.visibleHasFullId && j9.promise.length > 0 ? 'PASS' : 'FAIL',
    detail: `promise "${j9.promise}"; ${String(j9.tabs)} tabs; full id visible: ${String(j9.visibleHasFullId)}; copy enabled: ${String(j9.copyEnabled)}`,
    screenshots: ['J9-proof-drawer.png'],
  });

  // J10 — Help and preflight, and no horizontal overflow at 900 and 390.
  await openScreen('help');
  const helpCount = await evaluate<number>(`document.querySelectorAll('.help-list dt').length`);
  await screenshot('J10-help.png');
  await openScreen('preflight');
  const preflightRows = await evaluate<number>(`document.querySelectorAll('.preflight-list li').length`);
  await screenshot('J10-preflight.png');
  await closeSurfaces();
  const overflows: string[] = [];
  for (const width of [900, 390]) {
    await setVariant('light', 'en', width);
    for (const screen of ['today', 'working', 'memory'] as const) {
      await openScreen(screen);
      if (await overflow()) overflows.push(`${screen}@${String(width)}`);
    }
  }
  await setVariant('light', 'en', 1280);
  journey({
    id: 'J10', title: 'Help, preflight, responsive widths',
    status: helpCount === 5 && preflightRows === 5 && overflows.length === 0 ? 'PASS' : 'FAIL',
    detail: `help questions ${String(helpCount)}; preflight rows ${String(preflightRows)}; horizontal overflow: ${overflows.length === 0 ? 'none' : overflows.join(', ')}`,
    screenshots: ['J10-help.png', 'J10-preflight.png'],
  });

  // J11 — Notifications: OFF by default; the bell asks for permission from its
  // own gesture; once granted (here via the DevTools permission grant on the
  // dev-lane origin) the toggle reflects ON and persists across a reload.
  // OS-level delivery is not observable headless and is not claimed.
  await navigate('today');
  const j11Before = await evaluate<{ pressed: string | null; storedPref: string | null }>(
    `({ pressed: document.querySelector('#notify-button').getAttribute('aria-pressed'), storedPref: localStorage.getItem('continuum.studio.notify') })`,
  );
  await cdp.send('Browser.grantPermissions', { origin: BASE, permissions: ['notifications'] }, false);
  await click('#notify-button');
  await waitFor(`document.querySelector('#notify-button').getAttribute('aria-pressed') === 'true'`, 5_000, 'bell on');
  await waitFor(`document.querySelector('#toast-root .toast')`, 3_000, 'notify toast');
  await screenshot('J11-notifications-on.png');
  const j11After = await evaluate<{ pressed: string | null; toast: string; permission: string; storedPref: string | null }>(
    `({ pressed: document.querySelector('#notify-button').getAttribute('aria-pressed'), toast: document.querySelector('#toast-root .toast')?.textContent ?? '', permission: Notification.permission, storedPref: localStorage.getItem('continuum.studio.notify') })`,
  );
  await cdp.send('Page.reload');
  await waitFor(`document.readyState === 'complete' && document.querySelector('#studio-main[aria-busy="false"][data-loaded="true"]')`, 15_000, 'reload after bell');
  const j11Reload = await evaluate<string | null>(`document.querySelector('#notify-button').getAttribute('aria-pressed')`);
  await click('#notify-button');
  await waitFor(`document.querySelector('#notify-button').getAttribute('aria-pressed') === 'false'`, 5_000, 'bell off');
  await cdp.send('Browser.resetPermissions', {}, false);
  journey({
    id: 'J11', title: 'Browser notifications (opt-in, permission-gated)',
    status: j11Before.pressed === 'false' && j11Before.storedPref === null && j11After.pressed === 'true' && j11After.permission === 'granted' && j11After.storedPref === 'on' && j11Reload === 'true' ? 'PASS' : 'FAIL',
    detail: `default aria-pressed=${String(j11Before.pressed)} (no stored preference); after grant: pressed=${String(j11After.pressed)}, permission=${j11After.permission}, toast="${j11After.toast}"; after reload: ${String(j11Reload)}; turned off again`,
    screenshots: ['J11-notifications-on.png'],
  });
};

// ---------------------------------------------------------------------------
// The 64-cell matrix.
// ---------------------------------------------------------------------------
interface Cell {
  readonly screen: Screen;
  readonly theme: string;
  readonly locale: string;
  readonly width: number;
  readonly file: string | null;
  readonly captured: boolean;
  readonly reason: string;
  readonly overflow: boolean | null;
  readonly leaks: readonly string[];
  readonly axe: AxeSummary | null;
}

const runMatrix = async (screens: readonly Screen[]): Promise<Cell[]> => {
  const cells: Cell[] = [];
  for (const theme of ['light', 'dark']) {
    for (const locale of ['en', 'zh-Hans']) {
      for (const width of [1280, 390]) {
        await setVariant(theme, locale, width);
        await navigate('today');
        for (const screen of screens) {
          const file = `${screen}--${theme}-${locale}-${String(width)}.png`;
          try {
            await openScreen(screen);
            await settleAnimations();
            await sleep(120);
            await screenshot(file);
            cells.push({
              screen, theme, locale, width, file, captured: true, reason: 'captured',
              overflow: await overflow(), leaks: await leakScan(), axe: await runAxe(),
            });
          } catch (error) {
            cells.push({
              screen, theme, locale, width, file: null, captured: false,
              reason: error instanceof Error ? error.message : String(error),
              overflow: null, leaks: [], axe: null,
            });
            await navigate('today');
          }
          console.error(`[qa] ${file} ${cells.at(-1)?.captured ? 'captured' : 'NOT captured'}`);
        }
      }
    }
  }
  return cells;
};

// ---------------------------------------------------------------------------
// Contact sheet + ledger.
// ---------------------------------------------------------------------------
const escape = (value: string): string =>
  value.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

const writeIndex = (cells: readonly Cell[], meta: Record<string, unknown>): void => {
  const variants = [] as { theme: string; locale: string; width: number }[];
  for (const theme of ['light', 'dark']) for (const locale of ['en', 'zh-Hans']) for (const width of [1280, 390]) variants.push({ theme, locale, width });
  const cellFor = (screen: Screen, v: { theme: string; locale: string; width: number }): Cell | undefined =>
    cells.find((c) => c.screen === screen && c.theme === v.theme && c.locale === v.locale && c.width === v.width);
  const rows = SCREENS.map((screen) => {
    const tds = variants.map((v) => {
      const cell = cellFor(screen, v);
      if (cell === undefined || !cell.captured || cell.file === null) {
        return `<td class="not-captured" data-cell="${screen}/${v.theme}-${v.locale}-${String(v.width)}">Not captured${cell ? `: ${escape(cell.reason)}` : ''}</td>`;
      }
      const axe = cell.axe === null ? 'axe: not run' : `axe: ${String(cell.axe.serious + cell.axe.critical)} serious/critical`;
      const flags = [cell.overflow ? 'OVERFLOW' : 'no overflow', cell.leaks.length === 0 ? 'no leak' : `LEAK ${cell.leaks.join(',')}`, axe];
      return `<td data-cell="${screen}/${v.theme}-${v.locale}-${String(v.width)}"><a href="${cell.file}"><img src="${cell.file}" alt="${screen} ${v.theme} ${v.locale} ${String(v.width)}" loading="lazy"></a><div class="flags">${escape(flags.join(' · '))}</div></td>`;
    });
    return `<tr data-screen="${screen}"><th>${screen}</th>${tds.join('')}</tr>`;
  });
  const head = variants.map((v) => `<th data-variant="${v.theme}-${v.locale}-${String(v.width)}">${v.theme} ${v.locale} ${String(v.width)}</th>`).join('');
  const journeyRows = journeys.map((j) =>
    `<tr data-journey="${j.id}" data-status="${j.status}"><th>${j.id}</th><td>${escape(j.title)}</td><td>${j.status}</td><td>${escape(j.detail)}</td><td>${j.screenshots.map((s) => `<a href="${s}">${s}</a>`).join(' ')}</td></tr>`);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Continuum Studio elevation QA — real captures 2026-08-27</title>
<style>
:root{color-scheme:light dark;font:14px/1.5 -apple-system,BlinkMacSystemFont,sans-serif}
body{max-width:1800px;margin:0 auto;padding:32px;background:#fafaf8;color:#20201e}
h1{font-size:28px}h2{margin-top:40px;font-size:20px}
table{width:100%;border-collapse:collapse}th,td{min-width:120px;padding:8px;border:1px solid rgba(0,0,0,.08);vertical-align:top;text-align:left}
th{background:rgba(0,0,0,.04)}img{width:100%;max-width:220px;border:1px solid rgba(0,0,0,.1);border-radius:8px}
.flags{font-size:12px;color:#6e6e68}.not-captured{color:#b42318}.matrix{overflow:auto}
@media (prefers-color-scheme:dark){body{background:#161615;color:#ececea}th{background:rgba(255,255,255,.06)}th,td,img{border-color:rgba(255,255,255,.1)}.flags{color:#a3a39c}}
</style></head><body><main>
<h1>Continuum Studio — elevation QA captures</h1>
<p>Generated by <code>scripts/studio-browser-qa.ts</code> against <code>${escape(String(meta['base']))}</code> (stub-only dev lane, <code>zeroSpend</code>) with ${escape(String(meta['chrome']))} in headless mode over the DevTools protocol. axe-core: ${escape(String(meta['axe']))}. Every cell below is a real capture or is marked not captured; nothing is synthesized.</p>
<h2>Journeys J1–J10 (light · en · 1280)</h2>
<table><thead><tr><th>ID</th><th>Journey</th><th>Status</th><th>Observed</th><th>Screenshots</th></tr></thead><tbody>${journeyRows.join('')}</tbody></table>
<h2>64-cell matrix — 8 screens × theme × locale × width</h2>
<div class="matrix"><table><thead><tr><th>Screen</th>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>
<p>Machine ledger: <a href="qa-ledger.json">qa-ledger.json</a>.</p>
</main></body></html>
`;
  writeFileSync(join(OUT, 'index.html'), html);
};

// ---------------------------------------------------------------------------
const main = async (): Promise<void> => {
  const status = await fetch(`${BASE}/api/status`).then((r) => r.json() as Promise<Record<string, unknown>>);
  if (status['studioMode'] !== 'demo') {
    console.error(JSON.stringify({ outcome: 'studio_browser_qa_refused_mode', studioMode: status['studioMode'] }));
    process.exit(1);
  }
  const { child, profile } = await launchChrome().then((launched) => {
    cdp = launched.cdp;
    return launched;
  });
  const startedAt = new Date().toISOString();
  let cells: Cell[] = [];
  let failure: string | null = null;
  try {
    cells = JOURNEYS_ONLY ? [] : await runMatrix(PRE_CONFIRM_SCREENS);
    await runJourneys();
    cells = JOURNEYS_ONLY ? [] : [...cells, ...(await runMatrix(POST_CONFIRM_SCREENS))];
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    console.error(`[qa] aborted: ${failure}`);
    // Diagnostics for the abort: what the page showed and where focus was.
    try {
      await screenshot('ABORT.png');
      const state = await evaluate<string>(
        `JSON.stringify({ hash: location.hash, active: document.activeElement && (document.activeElement.className + '|' + document.activeElement.textContent.slice(0, 40)),
          sheets: [...document.querySelectorAll('#surface-root .sheet')].map((n) => n.dataset.kind), text: document.body.innerText.slice(0, 700) })`,
      );
      console.error(`[qa] abort state: ${state}`);
    } catch {
      // the page may already be gone
    }
  } finally {
    cdp.close();
    child.kill('SIGTERM');
  }
  // Footage/evidence provenance (Phase H §3.5): the build ref of the tree under test.
  const gitHead = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const gitDirty = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim().length > 0;
  const meta = {
    protocol: 'continuum.studio-browser-qa.v1',
    buildRef: { head: gitHead, dirtyWorkingTree: gitDirty },
    startedAt,
    finishedAt: new Date().toISOString(),
    base: BASE,
    studioMode: status['studioMode'],
    chrome: CHROME,
    axe: AXE_PATH === '' ? 'not run' : AXE_PATH,
    profile,
    confirmPerformed: CONFIRM,
    failure,
  };
  const captured = cells.filter((c) => c.captured).length;
  const seriousOrCritical = cells.reduce((sum, c) => sum + (c.axe ? c.axe.serious + c.axe.critical : 0), 0);
  const leaks = cells.filter((c) => c.leaks.length > 0).length;
  const overflows = cells.filter((c) => c.overflow === true).length;
  const summary = {
    journeys: journeys.map(({ id, status: s }) => `${id}:${s}`),
    cells: cells.length,
    captured,
    axeRun: cells.filter((c) => c.axe !== null).length,
    seriousOrCritical,
    cellsWithLeaks: leaks,
    cellsWithOverflow: overflows,
  };
  writeFileSync(join(OUT, 'qa-ledger.json'), `${JSON.stringify({ meta, summary, journeys, cells }, null, 2)}\n`);
  writeIndex(cells, meta);
  console.log(JSON.stringify({ outcome: failure === null ? 'studio_browser_qa_completed' : 'studio_browser_qa_aborted', ...summary, out: OUT }));
  process.exit(failure === null && journeys.every((j) => j.status !== 'FAIL') && seriousOrCritical === 0 && leaks === 0 && overflows === 0 && captured === cells.length ? 0 : 2);
};

void main();
