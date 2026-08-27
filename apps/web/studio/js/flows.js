import { renderAirlock } from './views/airlock.js';
import { renderPreflight } from './views/preflight.js';
import { renderResult } from './views/result.js';
import { renderRefusal } from './views/refusal.js';

/** @param {{api:object,store:object,t:(key:string,params?:object)=>string,locale:()=>string,surfaceHost:object,refresh:()=>Promise<void>,navigate:(route:string)=>void,openProof:(data:object,source:Element)=>void}} options */
export const createStudioFlows = (options) => {
  // Cancel releases the live challenge (never a send, never a write) so a
  // creator can open and close the airlock freely without hitting capacity.
  const cancelAirlock = (preparation) => {
    options.surfaceHost.close();
    void options.api.discard(preparation.ref).catch(() => undefined);
  };
  const showAirlock = (preparation, invoker, busy = false) => {
    const surface = renderAirlock({
      preparation,
      t: options.t,
      locale: options.locale(),
      busy,
      onClose: () => (busy ? options.surfaceHost.close() : cancelAirlock(preparation)),
      onConfirm: () => void confirm(preparation, invoker),
      onProof: () => options.openProof(
        { proof: preparation.proof, raw: preparation.raw },
        document.activeElement,
      ),
    });
    if (busy) options.surfaceHost.replaceTop(surface, invoker);
    else options.surfaceHost.mount(surface, invoker);
  };
  const confirm = async (preparation, invoker) => {
    showAirlock(preparation, invoker, true);
    try {
      await options.api.confirm(preparation.ref);
      options.surfaceHost.close();
      await options.refresh();
      options.navigate('working');
    } catch (error) {
      options.surfaceHost.close();
      options.store.setState({ error });
    }
  };
  const openCard = async (ref, source) => {
    source.disabled = true;
    source.setAttribute('aria-busy', 'true');
    try {
      showAirlock(await options.api.prepareCard(ref), source);
    } catch (error) {
      options.store.setState({ error });
    } finally {
      source.disabled = false;
      source.removeAttribute('aria-busy');
    }
  };
  // T1: a held confirmation (prepared by Continuum) re-enters the airlock.
  const openPrepared = async (ref, source) => {
    source.disabled = true;
    try {
      showAirlock(await options.api.preparedChallenge(ref), source);
    } catch (error) {
      options.store.setState({ error });
    } finally {
      source.disabled = false;
    }
  };
  const openPreflight = (invoker) => options.surfaceHost.mount(
    renderPreflight({
      status: options.store.getState().status,
      t: options.t,
      onClose: options.surfaceHost.close,
    }),
    invoker,
  );
  const openResult = async (task, source) => {
    source.disabled = true;
    try {
      const fetched = await options.api.result(task.ref);
      // D5: which boundary shaped this output — read from the settled Outcome.
      const outcome = (options.store.getState().continuity?.outcomes ?? [])
        .find((entry) => entry.actionKey.copy === task.key.copy);
      const result = fetched.blocked || outcome === undefined ? fetched : { ...fetched, shapedBy: outcome.shapedBy };
      options.surfaceHost.mount(renderResult({
        result,
        onBoundary: () => { options.surfaceHost.close(); options.navigate('memory'); },
        t: options.t,
        locale: options.locale(),
        onClose: options.surfaceHost.close,
        onProof: (invoker) => options.openProof(
          { proof: result.proof, raw: result.raw },
          invoker,
        ),
      }), source);
    } catch (error) {
      options.store.setState({ error });
    } finally {
      source.disabled = false;
    }
  };
  const openRefusal = (card, source) => options.surfaceHost.mount(
    renderRefusal({
      refusal: card.refusal,
      t: options.t,
      onClose: options.surfaceHost.close,
      onProof: (invoker) => options.openProof(card.refusal, invoker),
    }),
    source,
  );
  return Object.freeze({ openCard, openPrepared, openPreflight, openRefusal, openResult });
};
