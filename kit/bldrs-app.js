/**
 * The script side of the app kit: an app page's connection to the host
 * (Bldrs Share, which shows the page in its Apps drawer) and the page's
 * theme. Import it from an app's script, or load dist/kit/bldrs-app.js as a
 * module. It starts by itself: importing it applies the theme and listens
 * for the host. apps/README.md is the reference.
 *
 * The host hands over one end of a MessageChannel in a window message
 * `'init'` once the frame has loaded. Any embedding page may: an app only
 * ever asks, and the host decides what an app is allowed to do.
 */
import {makeLiveSync} from './liveSync.js'
import {makeRequests} from './requests.js'
import {isThemeMode, resolveTheme} from './theme.js'


const OVERRIDE_KEY = 'bldrs-app-theme'
const root = document.documentElement
// A page whose author fixed its theme: <html data-theme="night" data-theme-locked>.
const lockedTheme = root.hasAttribute('data-theme-locked') ? root.getAttribute('data-theme') : null
const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)')

let port = null
let hostTheme = null
let resolveHost
const hostReady = new Promise((resolve) => {
  resolveHost = resolve
})
// Which request each reply answers (kit/requests.js).
const requests = makeRequests({post: (message) => port.postMessage(message)})
const themeListeners = new Set()
const stateListeners = new Set()
// The state to start from: the host's, or this page's own hash when it runs
// by itself. null until one is known.
let startState = null
// A state set on a framed page before its host connected: kept, and sent as
// the host connects. null for none.
let unsentState = null
// What the host says it can do beyond the first bridge (`capabilities`,
// sent before `state`). A host from before the message says nothing, and
// its `state` then settles it as an empty set.
let resolveCapabilities
const hostCapabilities = new Promise((resolve) => {
  resolveCapabilities = resolve
})
// Called when the host asks for this app's live model. The host may ask
// before the app has said how to make one, so the asking is kept.
const modelWantedListeners = new Set()
let isModelWanted = false


/** @return {string|null} the user's own choice for this app, if any */
export function getThemeOverride() {
  try {
    const stored = localStorage.getItem(OVERRIDE_KEY)
    return isThemeMode(stored) ? stored : null
  } catch {
    // Storage can be refused to a framed page; then there is no override.
    return null
  }
}


/**
 * Choose this app's theme whatever the host shows, or pass null to follow
 * the host again. Kept on this device, for this app's origin.
 *
 * @param {string|null} mode 'day', 'night' or null
 */
export function setThemeOverride(mode) {
  try {
    if (isThemeMode(mode)) {
      localStorage.setItem(OVERRIDE_KEY, mode)
    } else {
      localStorage.removeItem(OVERRIDE_KEY)
    }
  } catch {
    // Not stored: the choice then lasts until the next theme change.
  }
  applyTheme(isThemeMode(mode) ? mode : undefined)
}


/** @return {string} the theme the page shows now, 'day' or 'night' */
export function getTheme() {
  return root.getAttribute('data-theme')
}


/**
 * @param {Function} listener called with 'day' or 'night' when the shown theme changes
 * @return {Function} call it to stop listening
 */
export function onThemeChange(listener) {
  themeListeners.add(listener)
  return () => themeListeners.delete(listener)
}


/** @return {boolean} whether a host has connected */
export function isHosted() {
  return port !== null
}


/** @return {Promise<void>} resolves once a host connects; never on a page opened by itself */
export function whenHosted() {
  return hostReady
}


/**
 * Ask the host for something and wait for its reply. Only one `openModel`
 * is with the host at a time (kit/requests.js).
 *
 * @param {string|object} message a message name ('getLoadedFile') or `{action, ...}`
 * @return {Promise<*>} the reply's `response`; rejects when there is no host
 */
export function request(message) {
  if (!port) {
    return Promise.reject(new Error('No host: this page is not running inside Bldrs Share.'))
  }
  return requests.request(message)
}


/** @return {Promise<object>} what the host knows of the open model's file */
export function getLoadedFile() {
  return request('getLoadedFile')
}


/** @return {Promise<Array>} the selected elements' ids */
export function getSelectedElements() {
  return request('getSelectedElements')
}


/**
 * Hand the host a model to open in place of the open one. Needs the
 * `openModel` permission.
 *
 * @param {object} model
 * @param {string} model.name a file name ending in `.<type>`
 * @param {string} model.type 'obj'
 * @param {string} model.text the file's text
 * @return {Promise<object>} `{ok: true}` once the viewer shows it, else `{ok: false, error}`;
 *   a call made while another is loading waits for it, and is told
 *   'superseded' if a newer call takes its place before it is sent
 */
export function openModel({name, type, text}) {
  return request({action: 'openModel', name, type, text})
}


/**
 * Keep a model in the host's viewer in step with this app: while it is on,
 * the viewer shows what `make` returns, at an address of the app's own
 * (so a copied link opens the same model for someone else), and follows
 * each `changed()`. One transfer at a time, the newest winning
 * (kit/liveSync.js). Needs the `openModel` permission.
 *
 * It starts off, and the app turns it on (`setOn(true)`), usually from a
 * switch. The host turns it on by itself when the page was opened on the
 * app's model address, since only the app can make the model: `onStatus`
 * then hears 'updating', and `isOn()` is true.
 *
 * @param {Function} make returns `{name, type, text}`, or null when there is nothing to show
 * @param {Function} [onStatus] called with `(status, error)`: 'off', 'updating', 'live',
 *   'invalid' (nothing to show; the viewer keeps the last model) or 'failed'
 * @return {object} `{setOn, isOn, changed, status}`
 */
export function liveModel(make, onStatus) {
  const sync = makeLiveSync({
    make,
    onStatus,
    send: async (model) => {
      await hostReady
      // An older Share would take the message as a plain `openModel` and
      // store a new file on the device at every edit.
      if (!(await hostCapabilities).liveModel) {
        return {ok: false, error: 'this version of Bldrs Share cannot follow an app live'}
      }
      return request({action: 'openModel', name: model.name, type: model.type, text: model.text, live: true})
    },
  })
  const onWanted = () => {
    if (!sync.isOn()) {
      sync.setOn(true)
    } else if (sync.status() !== 'updating') {
      // On a cold live link the state turns this on just before the host
      // asks. The model already on its way is the answer: sent again, the
      // viewer would load it twice. An edit since then has its own send.
      sync.sendNow()
    }
  }
  modelWantedListeners.add(onWanted)
  if (isModelWanted) {
    isModelWanted = false
    onWanted()
  }
  return sync
}


/**
 * Hear the state this app should start from: the text it last passed to
 * `setState`, which Share keeps in the page's link and hands back when the
 * app's page starts, so a copied link reopens the app where it was. On a
 * page opened by itself the state is the page's own `#hash`. Called at most
 * once per connection, and only when there is a state.
 *
 * @param {Function} listener called with the state text
 * @return {Function} call it to stop listening
 */
export function onState(listener) {
  stateListeners.add(listener)
  if (startState) {
    listener(startState)
  }
  return () => stateListeners.delete(listener)
}


/**
 * Say what a link to this app should restore: short text only this app
 * reads (Share refuses more than 512 characters), such as its inputs. Call
 * it whenever that changes. Inside Share it goes into the page's link; on a
 * page opened by itself it becomes the page's own `#hash`.
 *
 * @param {string} state
 */
export function setState(state) {
  if (port) {
    // Not `request`: a host from before app state never answers.
    port.postMessage({action: 'setState', state})
  } else if (window.parent === window) {
    history.replaceState(null, '', state ? `#${encodeURIComponent(state)}` : location.pathname + location.search)
  } else {
    // Framed, and the host hands its port over only once the whole page has
    // loaded: an edit made before then would otherwise never reach the link.
    unsentState = state
  }
}


/** @param {string} state the state to start from; '' is none */
function startFrom(state) {
  if (typeof state !== 'string' || !state) {
    return
  }
  startState = state
  for (const listener of stateListeners) {
    listener(state)
  }
}


/** @param {string} [override] used in place of the stored one */
function applyTheme(override) {
  const mode = resolveTheme({
    locked: lockedTheme,
    override: override ?? getThemeOverride(),
    host: hostTheme,
    osPrefersDark: Boolean(darkQuery?.matches),
  })
  if (mode === root.getAttribute('data-theme')) {
    return
  }
  root.setAttribute('data-theme', mode)
  for (const listener of themeListeners) {
    listener(mode)
  }
}


/** @param {MessageEvent} event a message from the host, on the port */
function onHostMessage({data}) {
  const action = data?.action
  if ((action === 'theme' || action === 'getTheme') && isThemeMode(data.response?.mode)) {
    hostTheme = data.response.mode
    applyTheme()
  }
  if (action === 'capabilities') {
    resolveCapabilities(data.response ?? {})
    return
  }
  if (action === 'state') {
    // No effect when `capabilities` came first.
    resolveCapabilities({})
    startFrom(data.response?.state)
  }
  if (action === 'modelWanted') {
    isModelWanted = modelWantedListeners.size === 0
    for (const listener of modelWantedListeners) {
      listener()
    }
    return
  }
  requests.receive(data)
}


window.addEventListener('message', (event) => {
  if (event.data !== 'init' || event.source !== window.parent || !event.ports[0]) {
    return
  }
  // A reloaded host connects again; the newest port is the live one.
  const oldPort = port
  port = event.ports[0]
  port.onmessage = onHostMessage
  if (oldPort) {
    // Closed first: a late reply on it names no request, so it would be
    // taken for the answer to the next one.
    oldPort.onmessage = null
    oldPort.close()
    requests.reset()
  }
  if (unsentState !== null) {
    port.postMessage({action: 'setState', state: unsentState})
    unsentState = null
  }
  resolveHost()
})
// By itself (not framed), the page's own hash is its state, so the page has
// a link of its own too.
if (window.parent === window && location.hash.length > 1) {
  try {
    startFrom(decodeURIComponent(location.hash.substring(1)))
  } catch {
    // A hash that doesn't decode is not a state.
  }
}
darkQuery?.addEventListener?.('change', () => applyTheme())
applyTheme()
