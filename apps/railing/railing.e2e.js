import {expect, test} from '@playwright/test'


// The app on its own page. Where a test needs a host it stands in for one
// (connectFakeHost); the real Apps drawer is covered by Share's own tests
// of the bridge.
test.beforeEach(async ({page}) => {
  await page.goto('/railing/')
})

test('solves the piece from the measurements and follows a change', async ({page}) => {
  // The defaults are a real turn: 9" up over a 6-1/2" half turn.
  await expect(page.locator('#summary')).toContainText('38.5°')
  const lastStation = page.locator('#stations tr').last()
  await expect(lastStation).toContainText('9"')
  await expect(lastStation).toContainText('180°')

  await page.locator('input[name="up"]').fill('12')
  await expect(lastStation).toContainText('12"')
})

test('refuses a rail wider than the turn and shows no numbers', async ({page}) => {
  await page.locator('input[name="width"]').fill('7')
  await expect(page.getByRole('alert')).toContainText('across must be more than the rail width')
  await expect(page.locator('#results')).toBeHidden()
})

test('downloads the piece as an OBJ', async ({page}) => {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', {name: 'Download OBJ'}).click(),
  ])
  expect(download.suggestedFilename()).toBe('railing-wreath.obj')
})

test('by itself, offers Share on the same inputs in place of the viewer switch', async ({page}) => {
  await expect(page.getByRole('switch', {name: 'Live in viewer'})).toBeHidden()
  await page.locator('input[name="up"]').fill('12')
  const link = page.getByRole('link', {name: 'Open in Bldrs Share'})
  // The app's model address in Share, with this app open on these inputs and following.
  await expect(link).toHaveAttribute('href',
    /^https:\/\/bldrs\.ai\/share\/v\/app\/railing\/railing-wreath\.obj#apps:railing~across=6\.5_.*up=12_.*live=1$/)
  await expect(link).toHaveAttribute('target', '_blank')
})

test('offers the gentlest along and takes it', async ({page}) => {
  await expect(page.locator('#gentlest-value')).toHaveText('12-7/16"')
  await page.getByRole('button', {name: 'Use it'}).click()
  await expect(page.locator('input[name="along"]')).toHaveValue('12.44')
})

test('where the gentlest along is past the limit, offers and takes the limit', async ({page}) => {
  // A nearly flat stair and a whole storey to climb.
  await page.locator('input[name="rise"]').fill('1')
  await page.locator('input[name="run"]').fill('36')
  await page.locator('input[name="up"]').fill('120')
  await expect(page.locator('#gentlest-value')).toHaveText('240", the limit')
  await page.getByRole('button', {name: 'Use it'}).click()
  await expect(page.locator('input[name="along"]')).toHaveValue('240')
  await expect(page.locator('#limited')).toBeHidden()
})

// The page is its own parent here, so the test can stand in for Share: it
// posts 'init' with one end of a MessageChannel, as Share's Apps drawer
// does, and keeps the other end.
const connectFakeHost = (page) => page.evaluate(() => {
  const channel = new MessageChannel()
  window.hostPort = channel.port1
  window.hostGot = []
  window.hostPort.onmessage = (event) => window.hostGot.push(event.data)
  window.postMessage('init', '*', [channel.port2])
})

test('follows the theme its host sends, and the user\'s own choice over it', async ({page}) => {
  // The browser's own preference is light, so night can only come from the host.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'day')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(245, 245, 245)')

  await connectFakeHost(page)
  await page.evaluate(() => window.hostPort.postMessage({action: 'theme', response: {mode: 'night'}}))
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(66, 66, 66)')
  await expect(page.locator('body')).toHaveCSS('color', 'rgb(255, 255, 255)')

  // The kit's override, as an app's own theme switch would set it.
  await page.evaluate(async () => {
    const kit = await import('../kit/bldrs-app.js')
    kit.setThemeOverride('day')
  })
  await page.reload()
  await connectFakeHost(page)
  await page.evaluate(() => window.hostPort.postMessage({action: 'theme', response: {mode: 'night'}}))
  // Give the message its turn, then check the page did not follow it.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)))
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'day')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(245, 245, 245)')
})

// A real host for the viewer switch, which a page only shows in a frame: a
// page that frames the app and keeps one end of a MessageChannel, answering
// each `openModel` only when the test says (`window.answer`).
const frameApp = async (page, firstMessages = [], {isOldHost = false} = {}) => {
  await page.goto('/apps.json')
  await page.setContent('<iframe id="app" src="/railing/" style="width:400px;height:700px"></iframe>')
  const app = page.frameLocator('#app')
  await expect(app.locator('#stations tr').last()).toBeVisible()
  await page.evaluate(([messages, isOldHost]) => {
    const channel = new MessageChannel()
    window.hostGot = []
    window.models = () => window.hostGot.filter((m) => m?.action === 'openModel')
    window.answer = (response = {ok: true}, requestId) => channel.port1.postMessage({action: 'openModel', response, requestId})
    channel.port1.onmessage = (event) => window.hostGot.push(event.data)
    document.getElementById('app').contentWindow.postMessage('init', '*', [channel.port2])
    if (!isOldHost) {
      channel.port1.postMessage({action: 'capabilities', response: {liveModel: true}})
    }
    for (const message of messages) {
      channel.port1.postMessage(message)
    }
  }, [firstMessages, isOldHost])
  return app
}
const modelCount = (page) => page.evaluate(() => window.models().length)
const lastState = (page) => page.evaluate(() => window.hostGot.filter((m) => m?.action === 'setState').pop()?.state)

test('in a host, the switch starts off, and on it the viewer follows each change', async ({page}) => {
  const app = await frameApp(page, [{action: 'state', response: {state: ''}}])
  const live = app.getByRole('switch', {name: 'Live in viewer'})
  await expect(live).not.toBeChecked()
  await expect(app.getByRole('link', {name: 'Open in Bldrs Share'})).toBeHidden()
  // Off: an edit sends the viewer nothing.
  await app.locator('input[name="up"]').fill('10')
  await expect.poll(() => lastState(page)).toContain('up=10')
  expect(await modelCount(page)).toBe(0)

  await live.check()
  await expect(app.locator('#status')).toHaveText('Updating the viewer…')
  await expect.poll(() => modelCount(page)).toBe(1)
  const first = await page.evaluate(() => window.models()[0])
  expect(first).toMatchObject({action: 'openModel', name: 'railing-wreath.obj', type: 'obj', live: true})
  expect(first.text).toContain('\nf ')
  await page.evaluate(() => window.answer())
  await expect(app.locator('#status')).toHaveText('Live: the viewer shows this piece.')
  // The link says the viewer follows, so a copy of it shows the piece at once.
  await expect.poll(() => lastState(page)).toContain('live=1')

  // Edits while one model is on its way: only the newest follows it.
  await app.locator('input[name="up"]').fill('11')
  await expect.poll(() => modelCount(page)).toBe(2)
  await app.locator('input[name="up"]').fill('12')
  await app.locator('input[name="up"]').fill('13')
  await expect(app.locator('#status')).toHaveText('Updating the viewer…')
  await page.evaluate(() => window.answer())
  await expect.poll(() => modelCount(page)).toBe(3)
  await page.evaluate(() => window.answer())
  await expect(app.locator('#status')).toHaveText('Live: the viewer shows this piece.')
  const texts = await page.evaluate(() => window.models().map((m) => m.text))
  expect(new Set(texts).size).toBe(3)

  // Off again: the next edit stays in the app.
  await live.uncheck()
  await expect(app.locator('#status')).toHaveText('')
  await app.locator('input[name="up"]').fill('14')
  await expect.poll(() => lastState(page)).toContain('up=14')
  expect(await lastState(page)).not.toContain('live')
  expect(await modelCount(page)).toBe(3)
})

test('a link made with the viewer following shows the piece at once', async ({page}) => {
  const app = await frameApp(page, [{action: 'state', response: {state: 'up=12_live=1'}}])
  await expect(app.getByRole('switch', {name: 'Live in viewer'})).toBeChecked()
  await expect.poll(() => modelCount(page)).toBe(1)
  await expect(app.locator('input[name="up"]')).toHaveValue('12')
})

test('the host asking for the piece turns the switch on', async ({page}) => {
  // What Share sends when the page was opened on the app's model address.
  const app = await frameApp(page, [{action: 'state', response: {state: 'up=12'}}, {action: 'modelWanted', response: {}}])
  await expect(app.getByRole('switch', {name: 'Live in viewer'})).toBeChecked()
  await expect.poll(() => modelCount(page)).toBe(1)
  await expect.poll(() => lastState(page)).toContain('live=1')
})

test('a cold live link, with the host also asking, sends the piece once', async ({page}) => {
  // Share's order when a live link is opened: the state, then the asking.
  const app = await frameApp(page, [{action: 'state', response: {state: 'up=12_live=1'}}, {action: 'modelWanted', response: {}}])
  await expect.poll(() => modelCount(page)).toBe(1)
  await page.evaluate(() => window.answer())
  await expect(app.locator('#status')).toHaveText('Live: the viewer shows this piece.')
  expect(await modelCount(page)).toBe(1)
})

test('says why the viewer did not show the piece, and keeps it out while the inputs do not solve', async ({page}) => {
  const app = await frameApp(page, [{action: 'state', response: {state: ''}}])
  await app.getByRole('switch', {name: 'Live in viewer'}).check()
  await expect.poll(() => modelCount(page)).toBe(1)
  await page.evaluate(() => window.answer({ok: false, error: 'not permitted'}))
  await expect(app.locator('#status')).toHaveText('Could not show it: not permitted')

  // A rail wider than the turn: nothing to send.
  await app.locator('input[name="width"]').fill('9')
  await expect(app.locator('#status')).toHaveText('The viewer keeps the last piece until the measurements solve.')
  expect(await modelCount(page)).toBe(1)
})

test('a Share from before live models is sent nothing, and the app says why', async ({page}) => {
  // Such a host would store a new file at every edit.
  const app = await frameApp(page, [{action: 'state', response: {state: ''}}], {isOldHost: true})
  await app.getByRole('switch', {name: 'Live in viewer'}).check()
  await expect(app.locator('#status')).toHaveText('Could not show it: this version of Bldrs Share cannot follow an app live')
  expect(await modelCount(page)).toBe(0)
})

test('with the switch on, rapid edits put one model at a time with the host', async ({page}) => {
  await page.clock.install()
  const app = await frameApp(page, [{action: 'state', response: {state: ''}}])
  const live = app.getByRole('switch', {name: 'Live in viewer'})
  const up = app.locator('input[name="up"]')
  const status = app.locator('#status')
  await live.check()
  await expect.poll(() => modelCount(page)).toBe(1)

  // Edits, and the switch off and on again, while that one is with the host.
  for (const value of ['10', '11', '12']) {
    await up.fill(value)
    await page.clock.runFor(200)
  }
  await live.uncheck()
  await live.check()
  // A reply that names another request is not this one's.
  await page.evaluate(() => window.answer({ok: false, error: 'stale'}, 'other'))
  await page.clock.runFor(200)
  expect(await modelCount(page)).toBe(1)
  await expect(status).toHaveText('Updating the viewer…')

  // Its own reply, echoing the id: the newest piece follows, and only that one.
  await page.evaluate(() => window.answer({ok: true}, window.models()[0].requestId))
  await expect.poll(() => modelCount(page)).toBe(2)
  const [first, second] = await page.evaluate(() => window.models())
  expect(second.requestId).not.toBe(first.requestId)
  expect(second.text).not.toBe(first.text)

  // A host that never replies is reported, and is given nothing further.
  await page.clock.fastForward('02:01')
  await expect(status).toHaveText('Could not show it: no reply from the viewer')
  await up.fill('13')
  await page.clock.runFor(200)
  expect(await modelCount(page)).toBe(2)
  // Its late reply frees it for the newest piece.
  await page.evaluate(() => window.answer())
  await expect.poll(() => modelCount(page)).toBe(3)
  await page.evaluate(() => window.answer())
  await expect(status).toHaveText('Live: the viewer shows this piece.')
})

test('a live link asking for too much is limited before any model is made', async ({page}) => {
  const app = await frameApp(page, [{action: 'state', response: {state: 'up=5000_spacing=1e-9_live=1'}}])
  await expect.poll(() => modelCount(page)).toBe(1)
  await expect(app.locator('#limited')).toContainText('Up is limited to')
  await expect(app.locator('input[name="up"]')).toHaveValue('120')
  await expect.poll(() => lastState(page)).toContain('up=120')
  await expect.poll(() => lastState(page)).toContain('spacing=0.25')
})

test('limits what a link or a field asks for, and says so', async ({page}) => {
  await page.goto('about:blank')
  await page.goto('/railing/#spacing%3D1e-9_along%3D1e12')
  const note = page.locator('#limited')
  await expect(note).toContainText('Along is limited to 0–240"')
  await expect(note).toContainText('spacing is limited to 0.25–120"')
  await expect(note).toContainText('200 rows')
  await expect(page.locator('input[name="along"]')).toHaveValue('240')
  // The heading row and 200 stations.
  await expect(page.locator('#stations tr')).toHaveCount(201)

  await page.locator('input[name="spacing"]').fill('4')
  await expect(note).toBeHidden()
  await page.locator('input[name="up"]').fill('5000')
  await expect(note).toContainText('Up is limited to')
  await page.locator('input[name="up"]').blur()
  await expect(page.locator('input[name="up"]')).toHaveValue('120')
  await expect(page).toHaveURL(/up%3D120/)
})

// Runs in both projects; the phone is the one it guards. Pitch and Heading
// used to sit off the right edge there, behind a sideways scroll.
test('shows every station column without sideways scrolling', async ({page}) => {
  // A long piece, so the widest values (two-digit inches with a fraction) are in the table.
  await page.locator('input[name="along"]').fill('40')
  const heading = page.locator('#stations th').last()
  await expect(heading).toHaveText('Hdg')
  // The table is below the fold on a phone; this only scrolls down to it.
  await heading.scrollIntoViewIfNeeded()
  await expect(heading).toBeInViewport({ratio: 0.95})
  const overflow = await page.locator('.scroll').evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('by itself, its link carries the inputs and a copy of it opens on them', async ({page, context}) => {
  await page.locator('input[name="up"]').fill('12')
  await page.locator('input[name="across"]').fill('7')
  await expect(page).toHaveURL(/#.*across%3D7_.*up%3D12/)

  const copy = await context.newPage()
  await copy.goto(page.url())
  await expect(copy.locator('input[name="up"]')).toHaveValue('12')
  await expect(copy.locator('input[name="across"]')).toHaveValue('7')
  await expect(copy.locator('#stations tr').last()).toContainText('12"')
  // A field the link doesn't change keeps its default.
  await expect(copy.locator('input[name="rise"]')).toHaveValue('7.75')
})

test('inside a host, starts from the state the host hands it and reports each edit', async ({page}) => {
  await connectFakeHost(page)
  await page.evaluate(() => window.hostPort.postMessage({action: 'state', response: {state: 'up=12_bogus=1_across=x'}}))
  await expect(page.locator('input[name="up"]')).toHaveValue('12')
  await expect(page.locator('input[name="across"]')).toHaveValue('6.5')
  await expect(page.locator('#stations tr').last()).toContainText('12"')

  await page.locator('input[name="along"]').fill('8')
  const reported = () => page.evaluate(() => window.hostGot.filter((m) => m?.action === 'setState').pop()?.state)
  await expect.poll(reported).toContain('along=8')
  await expect.poll(reported).toContain('up=12')
  // Framed or hosted, the page's own address is not the link: the host's is.
  expect(new URL(page.url()).hash).toBe('')
})

test('framed, an edit made before the host connects still reaches it', async ({page}) => {
  // A real host: a page that frames the app, and hands over its port late.
  await page.goto('/apps.json')
  await page.setContent('<iframe id="app" src="/railing/" style="width:400px;height:700px"></iframe>')
  const app = page.frameLocator('#app')
  await app.locator('input[name="up"]').fill('12')

  await page.evaluate(() => {
    const channel = new MessageChannel()
    window.hostGot = []
    channel.port1.onmessage = (event) => window.hostGot.push(event.data)
    document.getElementById('app').contentWindow.postMessage('init', '*', [channel.port2])
  })
  const reported = () => page.evaluate(() => window.hostGot.filter((m) => m?.action === 'setState').pop()?.state)
  await expect.poll(reported).toContain('up=12')
})
