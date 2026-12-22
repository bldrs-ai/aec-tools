/**
 * Keeps a host's copy of a model in step with what an app makes, one
 * transfer at a time: a change that comes while a transfer is under way
 * waits, and only the newest is sent after it. The part of
 * kit/bldrs-app.js#liveModel that needs no page, so it can be tested as
 * plain logic.
 *
 * Status, as `onStatus(status, error)` hears it:
 * - 'off': not following
 * - 'updating': a model is on its way, or being opened
 * - 'live': the host shows the newest model
 * - 'invalid': there is no model to show right now (`make` returned null);
 *   the host keeps the last one
 * - 'failed': the host refused or could not open it; `error` says why
 */
const SETTLE_MS = 150


/**
 * @param {object} options
 * @param {Function} options.make returns `{name, type, text}`, or null for nothing to show
 * @param {Function} options.send takes a model, resolves to the host's `{ok, error}`
 * @param {Function} [options.onStatus] called with `(status, error)` on each change
 * @param {number} [options.settleMs] how long changes are gathered before a send
 * @return {object} `{setOn, isOn, changed, sendNow, status}`
 */
export function makeLiveSync({make, send, onStatus, settleMs = SETTLE_MS}) {
  let isOn = false
  let isSending = false
  let isStale = false
  let timer = null
  let status = 'off'

  /**
   * @param {string} next
   * @param {string} [error]
   */
  function set(next, error) {
    status = next
    onStatus?.(next, error)
  }

  /** Send the newest model, now or once the transfer under way ends. */
  async function sendNow() {
    clearTimeout(timer)
    timer = null
    if (!isOn) {
      return
    }
    if (isSending) {
      isStale = true
      set('updating')
      return
    }
    const model = make()
    if (!model) {
      set('invalid')
      return
    }
    isSending = true
    set('updating')
    let reply
    try {
      reply = await send(model)
    } catch (e) {
      reply = {ok: false, error: e?.message || 'unknown error'}
    }
    isSending = false
    if (!isOn) {
      return
    }
    if (isStale) {
      isStale = false
      sendNow()
      return
    }
    set(reply?.ok ? 'live' : 'failed', reply?.ok ? undefined : reply?.error || 'unknown error')
  }

  return {
    /** @param {boolean} on follow from now, sending at once; or stop */
    setOn(on) {
      if (on === isOn) {
        return
      }
      isOn = on
      clearTimeout(timer)
      timer = null
      if (on) {
        sendNow()
      } else {
        isStale = false
        set('off')
      }
    },
    isOn: () => isOn,
    /** The model changed: send it once changes stop for a moment. */
    changed() {
      if (!isOn) {
        return
      }
      clearTimeout(timer)
      timer = setTimeout(sendNow, settleMs)
    },
    sendNow,
    status: () => status,
  }
}
