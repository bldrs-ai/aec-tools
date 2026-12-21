/**
 * The Railing app's state as link text: its inputs, as `name=value` pairs
 * joined by `_`, in inches (`across=6.5_along=6_up=9`). What it hands the
 * host to keep in the page's link (kit/bldrs-app.js#setState), and what it
 * reads back when the page starts from one.
 *
 * Names, not positions, so a link written before a field was added or
 * dropped still fills the fields it names.
 */

const PAIR_SEP = '_'
const VALUE_SEP = '='


/**
 * @param {object} input the form's values by field name
 * @return {string} the fields that hold a number; '' for none
 */
export function formatInputs(input) {
  return Object.entries(input)
    .filter(([, value]) => Number.isFinite(value))
    .map(([name, value]) => `${name}${VALUE_SEP}${value}`)
    .join(PAIR_SEP)
}


/**
 * @param {string} state link text, possibly written by hand
 * @param {Array<string>} names the fields this app has
 * @return {object} the numbers the text gives for those fields; a pair it
 *   can't read, or for another field, is left out
 */
export function parseInputs(state, names) {
  const input = {}
  for (const pair of String(state).split(PAIR_SEP)) {
    const at = pair.indexOf(VALUE_SEP)
    const name = pair.substring(0, at)
    const text = pair.substring(at + 1)
    const value = Number(text)
    if (at > 0 && names.includes(name) && text !== '' && Number.isFinite(value)) {
      input[name] = value
    }
  }
  return input
}
