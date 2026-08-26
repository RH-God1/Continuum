import { replace } from './dom.js';

/** @param {Element} root */
export const createSurfaceHost = (root) => {
  let invoker = null;
  const close = () => {
    replace(root, []);
    invoker?.focus();
    invoker = null;
  };
  const mount = (surface, source) => {
    invoker = source;
    replace(root, [surface.node]);
    queueMicrotask(surface.activate);
  };
  return Object.freeze({ close, mount });
};
