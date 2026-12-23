// The few helpers every part of the roll uses.
const SVG = 'http://www.w3.org/2000/svg';

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/** An SVG element with these attributes, and this text when given. */
export function node(tag, attributes = {}, text) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  if (text !== undefined) element.textContent = text;
  return element;
}

/** A number as the roll writes it: five significant digits, without trailing zeros. */
export const fmt = number => Number(number.toPrecision(5)).toString();
