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
// Replies carry the request's action and nothing else to match on, so each
// action's requests are answered in the order they were sent.
const waiting = new Map()
const themeListeners = new Set()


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
 * Ask the host for something and wait for its reply.
 *
 * @param {string|object} message a message name ('getLoadedFile') or `{action, ...}`
 * @return {Promise<*>} the reply's `response`; rejects when there is no host
 */
export function request(message) {
  if (!port) {
    return Promise.reject(new Error('No host: this page is not running inside Bldrs Share.'))
  }
  const action = typeof message === 'string' ? message : message.action
  return new Promise((resolve) => {
    if (!waiting.has(action)) {
      waiting.set(action, [])
    }
    waiting.get(action).push(resolve)
    port.postMessage(message)
  })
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
 * @return {Promise<object>} `{ok: true}` once the viewer shows it, else `{ok: false, error}`
 */
export function openModel({name, type, text}) {
  return request({action: 'openModel', name, type, text})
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
  waiting.get(action)?.shift()?.(data.response)
}


window.addEventListener('message', (event) => {
  if (event.data !== 'init' || event.source !== window.parent || !event.ports[0]) {
    return
  }
  // A reloaded host connects again; the newest port is the live one.
  port = event.ports[0]
  port.onmessage = onHostMessage
  resolveHost()
})
darkQuery?.addEventListener?.('change', () => applyTheme())
applyTheme()
