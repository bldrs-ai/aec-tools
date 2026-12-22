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

test('says where Show in viewer works when there is no host', async ({page}) => {
  await page.getByRole('button', {name: 'Show in viewer'}).click()
  await expect(page.locator('#status')).toContainText('inside Bldrs Share')
})

test('offers the gentlest along and takes it', async ({page}) => {
  await expect(page.locator('#gentlest-value')).toHaveText('12-7/16"')
  await page.getByRole('button', {name: 'Use it'}).click()
  await expect(page.locator('input[name="along"]')).toHaveValue('12.44')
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

test('hands the piece to its host and reports the host\'s answer', async ({page}) => {
  await connectFakeHost(page)
  await page.getByRole('button', {name: 'Show in viewer'}).click()
  await expect(page.locator('#status')).toContainText('Opening in the viewer')
  const sent = await (await page.waitForFunction(() => window.hostGot[0])).jsonValue()
  expect(sent).toMatchObject({action: 'openModel', name: 'railing-wreath.obj', type: 'obj'})
  expect(sent.text).toContain('\nf ')
  await page.evaluate(() => window.hostPort.postMessage({action: 'openModel', response: {ok: false, error: 'not permitted'}}))
  await expect(page.locator('#status')).toHaveText('Could not open it: not permitted')
})

test('takes no second open while one is pending', async ({page}) => {
  await page.clock.install()
  await connectFakeHost(page)
  const show = page.getByRole('button', {name: 'Show in viewer'})
  const answer = () => page.evaluate(() => window.hostPort.postMessage({action: 'openModel', response: {ok: true}}))
  await show.click()
  await expect(show).toBeDisabled()
  await answer()
  await expect(page.locator('#status')).toHaveText('Shown in the viewer.')
  await expect(show).toBeEnabled()

  // A host that never replies gives the button back too.
  await show.click()
  await expect(show).toBeDisabled()
  await page.clock.fastForward('02:01')
  await expect(page.locator('#status')).toHaveText('Could not open it: no reply from the viewer')
  await expect(show).toBeEnabled()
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
