import {expect, test} from 'bun:test'
import {formatInputs, parseInputs} from './inputState'


const NAMES = ['across', 'along', 'up']


test('writes the inputs and reads them back', () => {
  const input = {across: 6.5, along: 12.44, up: 9}
  const state = formatInputs(input)
  expect(state).toBe('across=6.5_along=12.44_up=9')
  expect(parseInputs(state, NAMES)).toEqual(input)
})


test('a field with no number is left out, so it keeps its value', () => {
  expect(formatInputs({across: NaN, along: 6})).toBe('along=6')
})


test('reads only pairs it can use', () => {
  expect(parseInputs('across=7_other=3_along=_up=abc_junk_=4', NAMES)).toEqual({across: 7})
  expect(parseInputs('', NAMES)).toEqual({})
  expect(parseInputs('up=-1.5', NAMES)).toEqual({up: -1.5})
})
