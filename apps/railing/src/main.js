/**
 * The Railing app's page script. It runs as a Bldrs Share app, inside the
 * Apps drawer's iframe, or on its own as a plain page: measurements in, the
 * solved curve out. Inside Share a switch puts the piece in the viewer, as
 * an OBJ that follows the inputs (kit `liveModel`; needs the `openModel`
 * permission in app.json). By itself it links to Share on the same inputs.
 * The connection to Share and the page's theme are the kit's
 * (kit/bldrs-app.js).
 *
 * All the geometry is in wreathGeometry.js; this file only reads the form
 * and draws.
 */
import {
  blockSize,
  gentlestAlong,
  invalidReason,
  railProfile,
  solveWreath,
  MAX_STATIONS,
  stationSpacing,
  stations,
  sweepMesh,
  toObj,
} from './wreathGeometry'
import {formatInputs, parseInputs} from './inputState'
import {alongWithinLimits, LIMITS, limitInputs} from './limits'
import {liveModel, onState, setState} from '../../../kit/bldrs-app.js'


// The turn this app was first made for, as measured on site.
const DEFAULTS = {across: 6.5, along: 6, up: 9, rise: 7.75, run: 9.75, width: 3.5, depth: 2, spacing: 2}
const OBJ_NAME = 'railing-wreath.obj'
// Where the piece lives in Share: the app's model address, with this app
// open on the same inputs (Share's `#apps:<id>~<state>`).
const SHARE_MODEL_URL = `https://bldrs.ai/share/v/app/railing/${OBJ_NAME}`
const LIVE = 'live'
const STATUS_TEXT = {
  off: '',
  updating: 'Updating the viewer…',
  live: 'Live: the viewer shows this piece.',
  invalid: 'The viewer keeps the last piece until the measurements solve.',
}
// A page in a frame is an app in a host; by itself it has no viewer.
const isFramed = window.parent !== window
const SIXTEENTHS = 16
const PX_PER_INCH = 10
const PAD = 24
const DRAW_SAMPLES = 120
const ONE_DECIMAL = 1

const form = document.getElementById('inputs')
const problem = document.getElementById('problem')
const results = document.getElementById('results')
const status = document.getElementById('status')
const note = document.getElementById('limited')
const gentlestValue = document.getElementById('gentlest-value')
const liveSwitch = document.getElementById('live')
const openInShare = document.getElementById('open-share')


/**
 * @param {number} inches
 * @return {string} as a tape reads, to the nearest 1/16
 */
function frac(inches) {
  const total = Math.round(Math.abs(inches) * SIXTEENTHS)
  const whole = Math.floor(total / SIXTEENTHS)
  let num = total % SIXTEENTHS
  let den = SIXTEENTHS
  while (num && num % 2 === 0) {
    num /= 2
    den /= 2
  }
  const sign = inches < 0 && total ? '-' : ''
  if (!num) {
    return `${sign}${whole}"`
  }
  return whole ? `${sign}${whole}-${num}/${den}"` : `${sign}${num}/${den}"`
}


/** @return {object} the form's values as numbers, as typed */
function readForm() {
  const input = {}
  for (const name of Object.keys(DEFAULTS)) {
    input[name] = form.elements[name].valueAsNumber
  }
  return input
}


/** @return {object} the form's values brought into range (limits.js); all the app works from */
function readInput() {
  return limitInputs(readForm()).input
}


/** Put into the fields the values the app is using for them. */
function commitLimits() {
  const {input, limited} = limitInputs(readForm())
  for (const name of limited) {
    form.elements[name].value = input[name]
  }
}


/** Say which values are not being used as written, if any. */
function showLimits() {
  const {input, limited} = limitInputs(readForm())
  const notes = limited.map((name) => `${name} is limited to ${LIMITS[name][0]}–${LIMITS[name][1]}", using ${input[name]}"`)
  if (!reasonFor(input)) {
    const {length} = solveWreath(input)
    const spacing = stationSpacing(length, input.spacing)
    if (spacing > input.spacing) {
      notes.push(`stations are every ${frac(spacing)}, to keep the table to ${MAX_STATIONS} rows`)
    }
  }
  const text = notes.join('; ')
  note.textContent = text && `${text[0].toUpperCase()}${text.substring(1)}.`
  note.hidden = !text
}


/**
 * @param {object} input
 * @return {string|null} why nothing can be drawn
 */
function reasonFor(input) {
  const reason = invalidReason(input)
  if (reason) {
    return reason
  }
  if (!(input.width > 0) || !(input.depth > 0) || !(input.spacing > 0)) {
    return 'Rail width, rail depth and station spacing must be more than zero.'
  }
  if (input.width >= input.across) {
    return 'The rail is as wide as the turn: across must be more than the rail width.'
  }
  return null
}


/**
 * @param {string} tag
 * @param {string} [text]
 * @return {HTMLElement}
 */
function el(tag, text) {
  const node = document.createElement(tag)
  if (text !== undefined) {
    node.textContent = text
  }
  return node
}


/**
 * @param {object} input
 * @param {object} solved
 * @param {object} mesh
 */
function drawSummary(input, solved, mesh) {
  const size = blockSize(mesh)
  const rows = [
    ['Stair pitch', `${solved.pitchDeg.toFixed(ONE_DECIMAL)}°`],
    ['Steepest pitch in the piece', `${solved.peakPitchDeg.toFixed(ONE_DECIMAL)}°`],
    ['Centreline length in plan', frac(solved.length)],
    ['Inside radius of the turn', frac((input.across - input.width) / 2)],
    // Non-breaking hyphens: in a narrow drawer the line wraps between sizes, not inside one.
    ['Block that contains it', `${frac(size.x)} × ${frac(size.y)} × ${frac(size.z)} high`.replaceAll('-', '\u2011')],
  ]
  const list = document.getElementById('summary')
  list.replaceChildren()
  for (const [term, value] of rows) {
    list.append(el('dt', term), el('dd', value))
  }
}


/**
 * @param {object} solved
 * @param {number} spacing
 */
function drawStations(solved, spacing) {
  const table = document.getElementById('stations')
  table.replaceChildren()
  const head = el('tr')
  // Short headings so seven columns fit a 320px drawer; the full name is the tooltip.
  for (const [title, full] of [['#'], ['Along'], ['x'], ['y'], ['Top', 'Rail top'], ['Pitch'], ['Hdg', 'Heading']]) {
    const cell = el('th', title)
    if (full) {
      cell.title = full
    }
    head.append(cell)
  }
  table.append(head)
  stations(solved, spacing).forEach((mark, index) => {
    const row = el('tr')
    const cells = [
      String(index), frac(mark.along), frac(mark.x), frac(mark.y), frac(mark.z),
      `${mark.pitchDeg.toFixed(ONE_DECIMAL)}°`, `${mark.headingDeg.toFixed(0)}°`,
    ]
    for (const cell of cells) {
      row.append(el('td', cell))
    }
    table.append(row)
  })
}


/**
 * Plan on the left, the unrolled falling line on the right, to one scale.
 *
 * @param {object} input
 * @param {object} solved
 */
function drawDrawing(input, solved) {
  const points = []
  for (let i = 0; i <= DRAW_SAMPLES; i++) {
    const s = solved.length * i / DRAW_SAMPLES
    points.push({s, ...solved.at(s)})
  }
  const planWidth = (input.along + (input.across / 2)) * PX_PER_INCH
  const planHeight = input.across * PX_PER_INCH
  const fallWidth = solved.length * PX_PER_INCH
  const fallHeight = input.up * PX_PER_INCH
  const fallLeft = planWidth + (PAD * 2)
  const width = fallLeft + fallWidth + PAD
  const height = Math.max(planHeight, fallHeight) + (PAD * 2)
  const base = height - PAD
  const plan = points.map((p) => `${PAD + (p.x * PX_PER_INCH)},${base - (p.y * PX_PER_INCH)}`).join(' ')
  const fall = points.map((p) => `${fallLeft + (p.s * PX_PER_INCH)},${base - (p.z * PX_PER_INCH)}`).join(' ')
  const turnAt = fallLeft + (input.along * PX_PER_INCH)
  // Built as a string: every value above is a number this script computed.
  document.getElementById('drawing').innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Plan and falling line of the curved piece">
      <polyline class="piece" points="${plan}"/>
      <polyline class="piece" points="${fall}"/>
      <g class="guide">
        <line x1="${fallLeft}" y1="${base}" x2="${fallLeft + fallWidth}" y2="${base}"/>
        <line x1="${turnAt}" y1="${base}" x2="${turnAt}" y2="${PAD}"/>
      </g>
      <g>
        <text x="${PAD}" y="14">Plan</text>
        <text x="${fallLeft}" y="14">Falling line</text>
        <text x="${turnAt + 3}" y="${PAD + 10}">turn starts</text>
      </g>
    </svg>`
}


/** @return {object|null} `{input, solved, mesh}` when the form solves */
function solveForm() {
  const input = readInput()
  const reason = reasonFor(input)
  problem.hidden = !reason
  problem.textContent = reason || ''
  results.hidden = Boolean(reason)
  if (reason) {
    return null
  }
  const solved = solveWreath(input)
  if (solved.dips) {
    problem.hidden = false
    problem.textContent = 'The rail dips below level before it rises. Shorten along.'
  }
  return {input, solved, mesh: sweepMesh(solved, railProfile(input.width, input.depth))}
}


/**
 * @param {object} input
 * @return {string} what "Use it" will put in `along`
 */
function gentlestText(input) {
  if (invalidReason({...input, along: 0})) {
    return 'not known yet'
  }
  const {along, isLimited} = alongWithinLimits(gentlestAlong(input))
  return isLimited ? `${frac(along)}, the limit` : frac(along)
}


/** Redraw everything from the form. */
function render() {
  showLimits()
  const input = readInput()
  gentlestValue.textContent = gentlestText(input)
  const result = solveForm()
  if (!result) {
    return
  }
  drawSummary(result.input, result.solved, result.mesh)
  drawDrawing(result.input, result.solved)
  drawStations(result.solved, result.input.spacing)
}


/** @return {object|null} the piece as the viewer takes it; null while the form doesn't solve */
function makeModel() {
  const result = solveForm()
  return result && {name: OBJ_NAME, type: 'obj', text: toObj(result.mesh)}
}


/**
 * @param {string} state `live`'s status (kit/liveSync.js)
 * @param {string} [error] why, for 'failed'
 */
function showStatus(state, error) {
  // The host can turn it on by itself, for a link to the piece.
  isLive = state !== 'off'
  liveSwitch.checked = isLive
  status.dataset.status = state
  status.textContent = state === 'failed' ? `Could not show it: ${error}` : STATUS_TEXT[state]
}


// Whether the viewer follows the inputs, as `live` last reported it.
let isLive = false


/** @return {string} this app's state: its inputs, and whether the viewer follows them */
function currentState() {
  return formatInputs({...readInput(), ...(isLive ? {[LIVE]: 1} : {})})
}


/** Point the link to Share at these inputs, with the viewer following them. */
function updateShareLink() {
  // As Share writes it: percent-encoded but for `=`.
  const inLink = encodeURIComponent(formatInputs({...readInput(), [LIVE]: 1})).replaceAll('%3D', '=')
  openInShare.href = `${SHARE_MODEL_URL}#apps:railing~${inLink}`
}


/** Report the state, so a link to this app carries it. */
function reportState() {
  setState(currentState())
  updateShareLink()
}


/** @param {object} input values by field name; a field it lacks keeps its value */
function fillForm(input) {
  for (const [name, value] of Object.entries(input)) {
    form.elements[name].value = value
  }
}


/** Redraw, report the inputs so a link to this app carries them, and update the viewer. */
function onEdit() {
  render()
  reportState()
  live.changed()
}


const live = liveModel(makeModel, (state, error) => {
  showStatus(state, error)
  // On by the host's asking, not the switch: the link should say so too.
  if (state === 'updating') {
    reportState()
  }
})
document.getElementById('live-row').hidden = !isFramed
openInShare.hidden = isFramed
fillForm(DEFAULTS)
// Before onState, which may run at once: a render after it would drop the
// note about what a link asked for.
render()
// The state a link carried (kit/bldrs-app.js#onState): Share's link to this
// app, or this page's own hash when it is opened by itself. A link made
// with the viewer following shows the piece at once.
onState((state) => {
  const names = Object.keys(DEFAULTS)
  fillForm(parseInputs(state, names))
  render()
  // After render, so the note says what the link asked for.
  commitLimits()
  if (isFramed && parseInputs(state, [LIVE])[LIVE] === 1) {
    live.setOn(true)
  }
  updateShareLink()
})
form.addEventListener('input', onEdit)
// Once a field is done with, not while it is typed in: "0.5" starts with "0".
form.addEventListener('change', commitLimits)
form.addEventListener('submit', (event) => event.preventDefault())
liveSwitch.addEventListener('change', () => {
  live.setOn(liveSwitch.checked)
  reportState()
})

document.getElementById('gentlest').addEventListener('click', () => {
  const input = readInput()
  if (!invalidReason({...input, along: 0})) {
    const TENTHS = 100
    // Rounded up to hundredths, then held to the limit.
    form.elements.along.value = alongWithinLimits(Math.ceil(gentlestAlong(input) * TENTHS) / TENTHS).along
    onEdit()
    commitLimits()
  }
})

document.getElementById('download').addEventListener('click', () => {
  const result = solveForm()
  if (!result) {
    return
  }
  const link = el('a')
  link.href = URL.createObjectURL(new Blob([toObj(result.mesh)], {type: 'text/plain'}))
  link.download = OBJ_NAME
  link.click()
  URL.revokeObjectURL(link.href)
})

// Not reported: until an edit, the link keeps whatever state it came with.
updateShareLink()
