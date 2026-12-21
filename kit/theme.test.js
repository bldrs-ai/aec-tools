import {expect, test} from 'bun:test'
import {resolveTheme} from './theme'


test('standalone, the page follows the operating system', () => {
  expect(resolveTheme({osPrefersDark: true})).toBe('night')
  expect(resolveTheme({osPrefersDark: false})).toBe('day')
  expect(resolveTheme()).toBe('day')
})

test('hosted, the host wins over the operating system', () => {
  expect(resolveTheme({host: 'day', osPrefersDark: true})).toBe('day')
  expect(resolveTheme({host: 'night', osPrefersDark: false})).toBe('night')
})

test('the user\'s override wins over the host and the operating system', () => {
  expect(resolveTheme({override: 'day', host: 'night', osPrefersDark: true})).toBe('day')
  expect(resolveTheme({override: 'night', host: 'day'})).toBe('night')
})

test('a theme the author locked wins over everything', () => {
  expect(resolveTheme({locked: 'night', override: 'day', host: 'day'})).toBe('night')
})

test('anything that is not day or night is no wish at all', () => {
  expect(resolveTheme({locked: '', override: 'dark', host: 'Night', osPrefersDark: true})).toBe('night')
  expect(resolveTheme({override: null, host: 'blue'})).toBe('day')
})
