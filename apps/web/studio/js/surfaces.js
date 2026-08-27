import { replace } from './dom.js';

/** @param {Element} root */
export const createSurfaceHost = (root) => {
  const stack = [];
  const show = (entry) => {
    replace(root, [entry.surface.node]);
    queueMicrotask(entry.surface.activate);
  };
  const close = () => {
    const removed = stack.pop();
    const prior = stack.at(-1);
    if (prior === undefined) replace(root, []);
    else show(prior);
    removed?.invoker?.focus();
  };
  const mount = (surface, source) => {
    stack.splice(0, stack.length, { surface, invoker: source });
    show(stack[0]);
  };
  const replaceTop = (surface, source) => {
    if (stack.length === 0) return mount(surface, source);
    stack[stack.length - 1] = { surface, invoker: source };
    show(stack.at(-1));
  };
  const push = (surface, source) => {
    stack.push({ surface, invoker: source });
    show(stack.at(-1));
  };
  return Object.freeze({ close, mount, push, replaceTop });
};
