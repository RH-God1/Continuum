import { el } from '../dom.js';

/** @param {{message:string}} options */
export const toast = ({ message }) => el('div', {
  className: 'toast',
  role: 'status',
  text: message,
});
