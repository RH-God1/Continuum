import { el } from '../dom.js';
import { formatClock } from '../format.js';
import { button } from '../components/button.js';
import { chip } from '../components/chip.js';
import { emptyState } from '../components/empty.js';

const option = (value, label) => el('option', { value, text: label });
const laneLabel = (lane, t) => (lane === '' ? t('memory.projectWide') : lane);
const sourceKey = { explicit_correction: 'memory.sourceExplicitCorrection', explicit_statement: 'memory.sourceExplicitStatement', decline_reason: 'memory.sourceDeclineReason', inferred: 'memory.sourceInferred' };

/** Phase G2 · D4 — "What Continuum remembers": boundaries with precedence, remember/replace/forget; never a permission (INV-3). */
/** The project scope = the common parent of the lane scopes (a lane is `<project>/tasks/<platform>`); never a fake lane, never null. */
const projectScopeOf = (laneScopes) => {
  const segments = laneScopes.map((scope) => String(scope ?? '').split('/').filter(Boolean)).filter((entry) => entry.length > 0);
  if (segments.length === 0) return null;
  let common = segments[0];
  for (const entry of segments.slice(1)) {
    let index = 0;
    while (index < common.length && index < entry.length && common[index] === entry[index]) index += 1;
    common = common.slice(0, index);
  }
  if (segments.length === 1 && common.length >= 2 && common[common.length - 2] === 'tasks') common = common.slice(0, -2);
  else if (common[common.length - 1] === 'tasks') common = common.slice(0, -1);
  return common.length > 0 ? `/${common.join('/')}` : null;
};

const constraintsSection = ({ state, t, locale, onRemember, onRetract, onSupersede }) => {
  const continuity = state.continuity;
  // rc7.2 (4d): the API contract is a scope *path*; the previous `null` for "This whole project" was refused (400) — the on-camera Remember beat.
  const project = projectScopeOf([...(continuity?.resolutions ?? []).map((r) => r.scope), ...state.cards.map((card) => card.scopePath)]) ?? '/';
  const form = () => {
    const statement = el('textarea', { rows: 2, 'aria-label': t('memory.rememberStatement'), required: true });
    const cls = el('select', { 'aria-label': t('memory.rememberHard') }, [option('soft', t('memory.rememberSoft')), option('hard', t('memory.rememberHard'))]);
    const scope = el('select', { 'aria-label': t('memory.rememberScope') }, [
      option('project', t('memory.rememberScopeProject')),
      // One option per lane: the snapshot resolves every lane, so this is the lane list.
      ...new Map((state.continuity?.resolutions ?? []).map((r) => [r.scope, r.lane])).entries().map(([value, lane]) => option(value, lane)),
    ]);
    let submit;
    submit = button({ label: t('memory.rememberSubmit'), kind: 'primary', onPress: () => {
      if (statement.value.trim().length < 3) { statement.focus(); return; }
      onRemember({ statement: statement.value.trim(), class: cls.value, scopePath: scope.value === 'project' ? project : scope.value, source: 'explicit_correction' }, submit);
    } });
    return el('section', { className: 'remember' }, [
      el('h3', { text: t('memory.rememberTitle') }),
      el('p', { className: 'secondary', text: t('memory.rememberIntro') }),
      el('label', { className: 'field' }, [el('span', { text: t('memory.rememberStatement') }), statement]),
      el('div', { className: 'remember__row' }, [cls, scope]),
      submit,
    ]);
  };
  const constraints = (continuity?.constraints ?? []).filter((c) => c.status === 'active');
  const governsByLane = new Map();
  const suppressedByLane = new Map();
  for (const r of continuity?.resolutions ?? []) {
    for (const a of r.applied) governsByLane.set(a.id, [...(governsByLane.get(a.id) ?? []), r.lane]);
    for (const x of r.suppressed) suppressedByLane.set(x.id, [...(suppressedByLane.get(x.id) ?? []), `${r.lane}: ${x.reason}`]);
  }
  const list = constraints.length === 0
    ? el('p', { className: 'secondary', text: t('memory.noConstraints') })
    : el('div', { className: 'memory-list' }, constraints.map((c) => {
      let forget;
      let replace;
      forget = button({ label: t('memory.retract'), kind: 'quiet', onPress: () => onRetract(c, forget) });
      replace = button({ label: t('memory.supersede'), kind: 'quiet', onPress: () => onSupersede(c, replace) });
      return el('article', { className: 'memory-card constraint-card', 'data-class': c.class }, [
        el('div', { className: 'memory-card__heading' }, [
          el('h2', { text: c.statement }),
          chip({ label: c.class === 'hard' ? t('memory.classHard') : t('memory.classSoft'), hue: c.class === 'hard' ? 'refused' : 'waiting' }),
        ]),
        el('div', { className: 'provenance' }, [
          ...(c.ordinal === null ? [] : [chip({ label: t('memory.ordinal', { ordinal: c.ordinal }) })]),
          chip({ label: t(sourceKey[c.source] ?? 'memory.sourceExplicitStatement') }),
          chip({ label: t('memory.provenanceLane', { lane: laneLabel(c.lane, t) }) }),
          chip({ label: t('memory.provenanceWhen', { time: formatClock(c.since, locale) }) }),
          ...(governsByLane.get(c.id) ?? []).map((lane) => chip({ label: t('memory.governs', { lane }), hue: 'settled' })),
          ...(suppressedByLane.get(c.id) ?? []).map((detail) => chip({ label: t('memory.suppressedIn', { lane: detail.split(': ')[0], reason: detail.split(': ')[1] }), hue: 'neutral' })),
        ]),
        el('div', { className: 'working-actions' }, [replace, forget]),
      ]);
    }));
  return el('section', { className: 'constraints', 'aria-label': t('memory.constraintsTitle') }, [
    el('h2', { text: t('memory.constraintsTitle') }),
    el('p', { className: 'secondary', text: t('memory.constraintsIntro') }),
    list,
    form(),
    ...(project === '' ? [] : []),
  ]);
};

/** @param {{state:object, t:(key:string,params?:object)=>string, locale:string, onFilter:(patch:object)=>void, onProof:(ref:string,source:HTMLElement)=>void, onRefresh:()=>void, onHelp:()=>void, onRemember:(body:object,source:HTMLElement)=>void, onRetract:(constraint:object,source:HTMLElement)=>void, onSupersede:(constraint:object,source:HTMLElement)=>void}} options */
export const renderMemory = ({ state, t, locale, onFilter, onProof, onRefresh, onHelp, onRemember, onRetract, onSupersede }) => {
  const content = [el('header', { className: 'view-heading' }, [
    el('h1', { id: 'view-title', text: t('memory.title') }),
    el('p', { text: t('memory.intro') }),
  ])];
  if (state.continuity) content.push(constraintsSection({ state, t, locale, onRemember, onRetract, onSupersede }));
  if (state.error !== null || state.memories.length === 0) {
    content.push(emptyState({
      sentence: t(state.error === null ? 'memory.emptySentence' : 'memory.error'), actionLabel: t('memory.emptyAction'), helpLabel: t('memory.emptyHelp'), onAction: onRefresh, onHelp,
    }));
    return el('section', { 'aria-labelledby': 'view-title' }, content);
  }
  const projects = [...new Set(state.memories.map(({ project }) => project))];
  const lanes = [...new Set(state.memories.map(({ lane }) => lane))].sort();
  const project = el('select', { 'aria-label': t('memory.projectFilter'), onChange: (event) => onFilter({ memoryProject: event.target.value }) },
    [option('all', t('memory.allProjects')), ...projects.map((value) => option(value, value))]);
  project.value = state.memoryProject;
  const lane = el('select', { 'aria-label': t('memory.laneFilter'), onChange: (event) => onFilter({ memoryLane: event.target.value }) },
    [option('all', t('memory.allLanes')), ...lanes.map((value) => option(value === '' ? 'project' : value, laneLabel(value, t)))]);
  lane.value = state.memoryLane;
  content.push(el('div', { className: 'memory-filters' }, [project, lane]));
  const filtered = state.memories.filter((memory) =>
    (state.memoryProject === 'all' || memory.project === state.memoryProject) &&
    (state.memoryLane === 'all' || (state.memoryLane === 'project' ? memory.lane === '' : memory.lane === state.memoryLane)));
  content.push(el('p', { className: 'secondary memory-count', text: t('memory.count', { shown: filtered.length, total: state.memories.length }) }));
  content.push(el('div', { className: 'memory-list' }, filtered.map((memory) => {
    let proofButton;
    proofButton = button({ label: t('common.openProof'), kind: 'quiet', onPress: () => onProof(memory.ref, proofButton) });
    return el('article', { className: 'memory-card' }, [
      el('div', { className: 'memory-card__heading' }, [el('h2', { text: memory.statement }), chip({ label: t('memory.protected') })]),
      el('div', { className: 'provenance' }, [
        chip({ label: t('memory.provenanceSource', { source: memory.sources[0]?.visible ?? t('common.unknown') }) }),
        chip({ label: t('memory.provenanceWhen', { time: formatClock(memory.when, locale) }) }),
        chip({ label: t('memory.provenanceKind', { kind: memory.kind }) }),
        chip({ label: t('memory.provenanceLane', { lane: laneLabel(memory.lane, t) }) }),
      ]),
      el('details', {}, [
        el('summary', { text: t('memory.why') }),
        el('p', { text: t(memory.whyKey) }),
        el('p', { className: 'secondary', text: t('memory.whySince', { version: memory.version, time: formatClock(memory.since, locale) }) }),
      ]),
      proofButton,
    ]);
  })));
  return el('section', { 'aria-labelledby': 'view-title' }, content);
};
