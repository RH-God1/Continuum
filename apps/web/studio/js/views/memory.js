import { el } from '../dom.js';
import { formatClock } from '../format.js';
import { button } from '../components/button.js';
import { chip } from '../components/chip.js';
import { emptyState } from '../components/empty.js';

const option = (value, label) => el('option', { value, text: label });

const laneLabel = (lane, t) => (lane === '' ? t('memory.projectWide') : lane);

/** @param {{state:object, t:(key:string,params?:object)=>string, locale:string, onFilter:(patch:object)=>void, onProof:(ref:string,source:HTMLElement)=>void, onRefresh:()=>void, onHelp:()=>void}} options */
export const renderMemory = ({ state, t, locale, onFilter, onProof, onRefresh, onHelp }) => {
  const content = [el('header', { className: 'view-heading' }, [
    el('h1', { id: 'view-title', text: t('memory.title') }),
    el('p', { text: t('memory.intro') }),
  ])];
  if (state.error !== null || state.memories.length === 0) {
    content.push(emptyState({
      sentence: t(state.error === null ? 'memory.emptySentence' : 'memory.error'),
      actionLabel: t('memory.emptyAction'),
      helpLabel: t('memory.emptyHelp'),
      onAction: onRefresh,
      onHelp,
    }));
    return el('section', { 'aria-labelledby': 'view-title' }, content);
  }
  const projects = [...new Set(state.memories.map(({ project }) => project))];
  const lanes = [...new Set(state.memories.map(({ lane }) => lane))].sort();
  const project = el('select', {
    'aria-label': t('memory.projectFilter'),
    onChange: (event) => onFilter({ memoryProject: event.target.value }),
  }, [option('all', t('memory.allProjects')), ...projects.map((value) => option(value, value))]);
  project.value = state.memoryProject;
  const lane = el('select', {
    'aria-label': t('memory.laneFilter'),
    onChange: (event) => onFilter({ memoryLane: event.target.value }),
  }, [
    option('all', t('memory.allLanes')),
    ...lanes.map((value) => option(value === '' ? 'project' : value, laneLabel(value, t))),
  ]);
  lane.value = state.memoryLane;
  content.push(el('div', { className: 'memory-filters' }, [project, lane]));
  const filtered = state.memories.filter((memory) =>
    (state.memoryProject === 'all' || memory.project === state.memoryProject) &&
    (state.memoryLane === 'all' ||
      (state.memoryLane === 'project' ? memory.lane === '' : memory.lane === state.memoryLane)),
  );
  content.push(el('p', { className: 'secondary memory-count', text: t('memory.count', {
    shown: filtered.length,
    total: state.memories.length,
  }) }));
  content.push(el('div', { className: 'memory-list' }, filtered.map((memory) => {
    let proofButton;
    proofButton = button({
      label: t('common.openProof'),
      kind: 'quiet',
      onPress: () => onProof(memory.ref, proofButton),
    });
    return el('article', { className: 'memory-card' }, [
      el('div', { className: 'memory-card__heading' }, [
        el('h2', { text: memory.statement }),
        chip({ label: t('memory.protected') }),
      ]),
      el('div', { className: 'provenance' }, [
        chip({ label: t('memory.provenanceSource', {
          source: memory.sources[0]?.visible ?? t('common.unknown'),
        }) }),
        chip({ label: t('memory.provenanceWhen', {
          time: formatClock(memory.when, locale),
        }) }),
        chip({ label: t('memory.provenanceKind', { kind: memory.kind }) }),
        chip({ label: t('memory.provenanceLane', { lane: laneLabel(memory.lane, t) }) }),
      ]),
      el('details', {}, [
        el('summary', { text: t('memory.why') }),
        el('p', { text: t(memory.whyKey) }),
        el('p', { className: 'secondary', text: t('memory.whySince', {
          version: memory.version,
          time: formatClock(memory.since, locale),
        }) }),
      ]),
      proofButton,
    ]);
  })));
  return el('section', { 'aria-labelledby': 'view-title' }, content);
};
