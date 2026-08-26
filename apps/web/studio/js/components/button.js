import { el } from '../dom.js';

/** @param {{label:string, kind?:string, disabled?:boolean, onPress?:()=>void, type?:string}} options */
export const button = ({
  label,
  kind = 'secondary',
  disabled = false,
  onPress,
  type = 'button',
}) => el('button', {
  type,
  className: `button button--${kind}`,
  disabled,
  onClick: onPress,
  text: label,
});
