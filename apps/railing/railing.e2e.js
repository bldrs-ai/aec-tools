import {expect, test} from '@playwright/test'


// The app on its own page, with no host. What it does inside Bldrs Share
// (the Apps drawer, Show in viewer) is covered by Share's own tests of the
// bridge.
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

// Runs in both projects; the phone is the one it guards. Pitch and Heading
// used to sit off the right edge there, behind a sideways scroll.
test('shows every station column without sideways scrolling', async ({page}) => {
  // A long piece, so the widest values (two-digit inches with a fraction) are in the table.
  await page.locator('input[name="along"]').fill('40')
  const heading = page.locator('#stations th').last()
  await expect(heading).toHaveText('Heading')
  // The table is below the fold on a phone; this only scrolls down to it.
  await heading.scrollIntoViewIfNeeded()
  await expect(heading).toBeInViewport({ratio: 0.95})
  const overflow = await page.locator('.scroll').evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})
