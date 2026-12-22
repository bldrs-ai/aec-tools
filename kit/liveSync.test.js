import {describe, expect, test} from 'bun:test'
import {makeLiveSync} from './liveSync.js'


/** @return {object} a host whose replies the test releases one at a time */
function fakeHost() {
  const sent = []
  const waiting = []
  return {
    sent,
    send: (model) => new Promise((resolve) => {
      sent.push(model.text)
      waiting.push(resolve)
    }),
    answer: (reply = {ok: true}) => waiting.shift()(reply),
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const SETTLE_MS = 5
const settled = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS * 4))


describe('makeLiveSync', () => {
  test('sends nothing while off, and the model at once when turned on', async () => {
    const host = fakeHost()
    const statuses = []
    const sync = makeLiveSync({make: () => ({text: 'a'}), send: host.send, onStatus: (s) => statuses.push(s), settleMs: SETTLE_MS})
    sync.changed()
    await settled()
    expect(host.sent).toEqual([])

    sync.setOn(true)
    expect(host.sent).toEqual(['a'])
    expect(statuses).toEqual(['updating'])
    host.answer()
    await tick()
    expect(statuses).toEqual(['updating', 'live'])
  })

  test('gathers quick changes into one send', async () => {
    const host = fakeHost()
    let text = 'a'
    const sync = makeLiveSync({make: () => ({text}), send: host.send, settleMs: SETTLE_MS})
    sync.setOn(true)
    host.answer()
    await tick()
    for (text of ['b', 'c', 'd']) {
      sync.changed()
    }
    await settled()
    expect(host.sent).toEqual(['a', 'd'])
  })

  test('while one is on its way, only the newest follows it', async () => {
    const host = fakeHost()
    const statuses = []
    let text = 'a'
    const sync = makeLiveSync({make: () => ({text}), send: host.send, onStatus: (s) => statuses.push(s), settleMs: SETTLE_MS})
    sync.setOn(true)
    text = 'b'
    sync.sendNow()
    text = 'c'
    sync.sendNow()
    expect(host.sent).toEqual(['a'])

    host.answer()
    await tick()
    expect(host.sent).toEqual(['a', 'c'])
    // Not live until the newest is shown.
    expect(statuses).not.toContain('live')
    host.answer()
    await tick()
    expect(sync.status()).toBe('live')
  })

  test('says why the host did not show it', async () => {
    const host = fakeHost()
    const heard = []
    const sync = makeLiveSync({make: () => ({text: 'a'}), send: host.send, onStatus: (...args) => heard.push(args)})
    sync.setOn(true)
    host.answer({ok: false, error: 'not permitted'})
    await tick()
    expect(heard.pop()).toEqual(['failed', 'not permitted'])
  })

  test('a send that throws is a failure, not a stuck update', async () => {
    const sync = makeLiveSync({make: () => ({text: 'a'}), send: () => Promise.reject(new Error('No host'))})
    sync.setOn(true)
    await tick()
    expect(sync.status()).toBe('failed')
  })

  test('with nothing to show, sends nothing and says so', () => {
    const host = fakeHost()
    const sync = makeLiveSync({make: () => null, send: host.send})
    sync.setOn(true)
    expect(host.sent).toEqual([])
    expect(sync.status()).toBe('invalid')
  })

  test('turned off, a reply still on its way changes nothing', async () => {
    const host = fakeHost()
    const sync = makeLiveSync({make: () => ({text: 'a'}), send: host.send})
    sync.setOn(true)
    sync.setOn(false)
    host.answer()
    await tick()
    expect(sync.status()).toBe('off')
  })
})
