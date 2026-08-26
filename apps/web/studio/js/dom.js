/** @param {Node | string | number | null | undefined} child */
const nodeFor = (child) =>
  child instanceof Node ? child : document.createTextNode(String(child ?? ''));

/**
 * @param {keyof HTMLElementTagNameMap} tag
 * @param {Record<string, unknown>} attributes
 * @param {readonly (Node | string | number | null | undefined)[]} children
 */
export const el = (tag, attributes = {}, children = []) => {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'className') element.className = String(value);
    else if (name === 'text') element.textContent = String(value);
    else if (name.startsWith('on') && typeof value === 'function') {
      element.addEventListener(name.slice(2).toLowerCase(), value);
    } else if (name in element && !name.startsWith('aria-')) {
      element[name] = value;
    } else {
      element.setAttribute(name, value === true ? '' : String(value));
    }
  }
  element.append(...children.map(nodeFor));
  return element;
};

/** @param {Element} target @param {readonly Node[]} children */
export const replace = (target, children) => target.replaceChildren(...children);

/** @param {ParentNode} root @param {string} selector */
export const required = (root, selector) => {
  const value = root.querySelector(selector);
  if (value === null) throw new Error(`Missing Studio mount: ${selector}`);
  return value;
};

