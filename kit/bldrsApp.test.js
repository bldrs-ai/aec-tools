/**
 * kit/bldrs-app.js against a stand-in page: just the window and document it
 * touches, framed, with ports whose messages the test delivers by hand. The
 * module holds one connection, so the tests run in order on it.
 */
import {afterAll, describe, expect, test} from 'bun:test'


const parent = {}
let onWindowMessage = null
const attributes = new Map()
globalThis.window = {
  parent,
  addEventListener: (type, listener) => {
    if (type === 'message') {
      onWindowMessage = listener
    }
  },
}
globalThis.document = {
  documentElement: {
    hasAttribute: (name) => attributes.has(name),
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
  },
}
const kit = await import('./bldrs-app.js')

afterAll(() => {
  delete globalThis.window
  delete globalThis.document
})


/** @return {object} the app's end of a channel: nothing is delivered once closed */
function fakePort() {
  const port = {
    sent: [],
    isClosed: false,
    onmessage: null,
    postMessage: (message) => port.sent.push(message),
    close: () => {
      port.isClosed = true
    },
    deliver: (action, response) => {
      if (!port.isClosed) {
        port.onmessage?.({data: {action, response}})
      }
    },
    models: () => port.sent.filter((m) => m?.action === 'openModel'),
  }
  return port
}

const connect = (port, source = parent) => onWindowMessage({data: 'init', source, ports: [port]})
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))


describe('bldrs-app', () => {
  test('ignores an init from a window that is not the parent', () => {
    const port = fakePort()
    connect(port, {})
    expect(kit.isHosted()).toBe(false)
    expect(port.onmessage).toBeNull()
  })

  test('on reconnect closes the old port, so its late reply answers nothing', async () => {
    const old = fakePort()
    connect(old)
    const first = kit.openModel({name: 'a.obj', type: 'obj', text: 'a'})
    const port = fakePort()
    connect(port)
    expect(old.isClosed).toBe(true)
    expect(await first).toEqual({ok: false, error: 'the viewer reconnected'})

    let answer = null
    kit.openModel({name: 'b.obj', type: 'obj', text: 'b'}).then((response) => {
      answer = response
    })
    expect(port.models().map((m) => m.name)).toEqual(['b.obj'])
    // Share echoes no request id, so only the closed port keeps this from
    // being taken as b's.
    old.deliver('openModel', {ok: true})
    await tick()
    expect(answer).toBeNull()
    port.deliver('openModel', {ok: false, error: 'b failed'})
    await tick()
    expect(answer).toEqual({ok: false, error: 'b failed'})
  })

  test('a cold live link sends one model, though the host also asks for it', async () => {
    const port = fakePort()
    connect(port)
    const live = kit.liveModel(() => ({name: 'piece.obj', type: 'obj', text: 'v'}))
    kit.onState(() => live.setOn(true))
    // Share's order on connecting.
    port.deliver('capabilities', {liveModel: true})
    port.deliver('state', {state: 'live=1'})
    port.deliver('modelWanted', {})
    await tick()
    port.deliver('openModel', {ok: true})
    await tick()
    expect(port.models()).toHaveLength(1)
    expect(live.status()).toBe('live')

    // Asked again with nothing on its way, it answers.
    port.deliver('modelWanted', {})
    await tick()
    expect(port.models()).toHaveLength(2)
    port.deliver('openModel', {ok: true})
    await tick()
    live.setOn(false)
  })
})
