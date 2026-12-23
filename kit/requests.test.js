import {describe, expect, test} from 'bun:test'
import {makeRequests} from './requests.js'


/** @return {object} requests to a host that records what it is sent */
function fakeHost(options) {
  const sent = []
  const requests = makeRequests({post: (message) => sent.push(message), ...options})
  return {sent, ...requests}
}

const open = (requests, name) => requests.request({action: 'openModel', name})
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))


describe('makeRequests', () => {
  test('two overlapping opens cannot swap replies on a host that echoes no id', async () => {
    const host = fakeHost()
    const a = open(host, 'a')
    const b = open(host, 'b')
    // Only one is with the host, so it can't answer B before A.
    expect(host.sent.map((m) => m.name)).toEqual(['a'])
    host.receive({action: 'openModel', response: {ok: false, error: 'timeout'}})
    expect(await a).toEqual({ok: false, error: 'timeout'})
    expect(host.sent.map((m) => m.name)).toEqual(['a', 'b'])
    host.receive({action: 'openModel', response: {ok: true}})
    expect(await b).toEqual({ok: true})
  })

  test('a newer open replaces one still waiting, which is told so', async () => {
    const host = fakeHost()
    open(host, 'a')
    const b = open(host, 'b')
    open(host, 'c')
    expect(await b).toEqual({ok: false, error: 'superseded'})
    host.receive({action: 'openModel', response: {ok: true}})
    expect(host.sent.map((m) => m.name)).toEqual(['a', 'c'])
  })

  test('sends an id with each object request, and names as bare strings', () => {
    const host = fakeHost()
    host.request('getTheme')
    open(host, 'a')
    expect(host.sent[0]).toBe('getTheme')
    expect(host.sent[1].requestId).toBeString()
  })

  test('with an echoed id, drops a reply that is for another request', async () => {
    const host = fakeHost()
    let answer = null
    open(host, 'a').then((response) => {
      answer = response
    })
    host.receive({action: 'openModel', response: {ok: true}, requestId: 'stale'})
    await tick()
    expect(answer).toBeNull()
    host.receive({action: 'openModel', response: {ok: true}, requestId: host.sent[0].requestId})
    await tick()
    expect(answer).toEqual({ok: true})
  })

  test('matches other actions by echoed id, else in order', async () => {
    const host = fakeHost()
    const first = host.request({action: 'other'})
    const second = host.request({action: 'other'})
    host.receive({action: 'other', response: 2, requestId: host.sent[1].requestId})
    host.receive({action: 'other', response: 1})
    expect(await Promise.all([first, second])).toEqual([1, 2])
  })

  test('a host that never replies times the callers out, and a late reply goes to its own request', async () => {
    const host = fakeHost({openTimeoutMs: 5})
    const a = open(host, 'a')
    expect(await a).toEqual({ok: false, error: 'no reply from the viewer'})
    const b = open(host, 'b')
    // A's late success is not B's: it frees the host, and B is sent.
    host.receive({action: 'openModel', response: {ok: true}})
    host.receive({action: 'openModel', response: {ok: false, error: 'b failed'}})
    expect(await b).toEqual({ok: false, error: 'b failed'})
    expect(host.sent.map((m) => m.name)).toEqual(['a', 'b'])
  })

  test('a reconnect ends what was sent and sends what was waiting', async () => {
    const host = fakeHost()
    const read = host.request('getLoadedFile')
    const a = open(host, 'a')
    open(host, 'b')
    host.reset()
    expect(await a).toEqual({ok: false, error: 'the viewer reconnected'})
    await expect(read).rejects.toThrow('reconnected')
    expect(host.sent.at(-1).name).toBe('b')
  })
})
