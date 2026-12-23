/**
 * Matches the host's replies to the app's requests. The part of
 * kit/bldrs-app.js#request that needs no page, so it can be tested as plain
 * logic.
 *
 * An object request carries a `requestId`, and a reply that echoes it goes
 * to that request. Bldrs Share does not echo it yet: its replies name only
 * the action. The reads answer at once and in order, so first-in-first-out
 * serves them. `openModel` replies when the load ends, which may not be the
 * order asked, so only one is ever with the host: the next waits for its
 * reply, and a newer one replaces a waiting one, which is told 'superseded'.
 */

const OPEN_MODEL = 'openModel'
// Past Share's own 60 s wait for a load, so its answer normally comes first.
const OPEN_TIMEOUT_MS = 120000


/**
 * @param {object} options
 * @param {Function} options.post sends a message to the host
 * @param {number} [options.openTimeoutMs] how long an `openModel` caller waits
 * @return {object} `{request, receive, reset}`
 */
export function makeRequests({post, openTimeoutMs = OPEN_TIMEOUT_MS}) {
  let lastId = 0
  // Sent reads and other requests, per action, oldest first.
  const waiting = new Map()
  // The `openModel` the host has, and the one to send after its reply.
  let open = null
  let next = null

  /**
   * @param {object} entry an `openModel` request
   * @param {object} response what its caller is told, if not told already
   */
  function finish(entry, response) {
    clearTimeout(entry.timer)
    entry.resolve(response)
  }

  /** @param {object|null} entry the `openModel` to give the host now */
  function sendOpen(entry) {
    open = entry
    if (entry) {
      post(entry.message)
    }
  }

  return {
    /**
     * @param {string|object} message a message name or `{action, ...}`
     * @return {Promise<*>} the reply's `response`
     */
    request(message) {
      // A name stays a bare string: a host matches it as one.
      const isName = typeof message === 'string'
      const action = isName ? message : message.action
      const id = String(++lastId)
      const sent = isName ? message : {...message, requestId: id}
      return new Promise((resolve, reject) => {
        const entry = {id, message: sent, resolve, reject}
        if (action !== OPEN_MODEL) {
          if (!waiting.has(action)) {
            waiting.set(action, [])
          }
          waiting.get(action).push(entry)
          post(sent)
          return
        }
        // Times out the caller only. A request the host has stays in `open`
        // until it answers, so a late reply can't be taken for a later one.
        entry.timer = setTimeout(() => {
          if (next === entry) {
            next = null
          }
          resolve({ok: false, error: 'no reply from the viewer'})
        }, openTimeoutMs)
        if (!open) {
          sendOpen(entry)
          return
        }
        if (next) {
          finish(next, {ok: false, error: 'superseded'})
        }
        next = entry
      })
    },

    /** @param {object} data a message from the host: `{action, response, requestId?}` */
    receive(data) {
      const {action, response, requestId} = data ?? {}
      const hasId = requestId !== undefined
      if (action === OPEN_MODEL) {
        if (!open || (hasId && requestId !== open.id)) {
          return
        }
        finish(open, response)
        const following = next
        next = null
        sendOpen(following)
        return
      }
      const queue = waiting.get(action) ?? []
      const at = hasId ? queue.findIndex((entry) => entry.id === requestId) : 0
      if (at >= 0) {
        queue.splice(at, 1)[0]?.resolve(response)
      }
    },

    /**
     * The host connected again: nothing sent before will be answered. An
     * `openModel` still waiting its turn goes to the new connection.
     */
    reset() {
      for (const queue of waiting.values()) {
        for (const entry of queue.splice(0)) {
          entry.reject(new Error('The viewer reconnected before it replied.'))
        }
      }
      if (open) {
        finish(open, {ok: false, error: 'the viewer reconnected'})
      }
      const following = next
      next = null
      sendOpen(following)
    },
  }
}
