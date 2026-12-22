/**
 * The sizes the Railing app will work with, in inches. A link to the app
 * carries its inputs, so whoever writes one chooses them: without these a
 * tiny station spacing or a huge `along` asks for billions of table rows and
 * freezes the page. The ranges are far wider than a handrail on a stair
 * needs.
 */
export const LIMITS = {
  across: [1, 120], // up to a 10 ft half turn
  along: [0, 240], // up to 20 ft of level lead-in
  up: [0.1, 120], // up to a storey
  rise: [1, 24], // building codes stop a stair near 8
  run: [1, 36],
  width: [0.25, 12],
  depth: [0.25, 12],
  spacing: [0.25, 120], // 1/4" is finer than a mark can usefully be set out
}


/**
 * @param {object} input the form's values by field name
 * @return {object} `{input, limited}`: the values brought into range, and
 *   the names of those that were changed. Zero, negative and non-numbers are
 *   left as they are, for the app to refuse with its own reason.
 */
export function limitInputs(input) {
  const result = {...input}
  const limited = []
  for (const [name, [min, max]] of Object.entries(LIMITS)) {
    const value = input[name]
    if (value > 0) {
      result[name] = Math.min(Math.max(value, min), max)
      if (result[name] !== value) {
        limited.push(name)
      }
    }
  }
  return {input: result, limited}
}
