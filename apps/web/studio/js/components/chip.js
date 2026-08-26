import { el } from '../dom.js';

/** @param {{label:string, hue?:string}} options */
export const chip = ({ label, hue = 'neutral' }) => el('span', {
  className: 'chip',
  'data-hue': hue,
  text: label,
});
