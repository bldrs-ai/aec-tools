import {describe, expect, test} from 'bun:test'
import {parseInputs} from './inputState'
import {alongWithinLimits, LIMITS, limitInputs} from './limits'
import {MAX_STATIONS, solveWreath, stations} from './wreathGeometry'


const DEFAULTS = {across: 6.5, along: 6, up: 9, rise: 7.75, run: 9.75, width: 3.5, depth: 2, spacing: 2}
// Generous for a few hundred rows; the unbounded loop took minutes or never ended.
const MAX_MS = 500


describe('limitInputs', () => {
  test('leaves ordinary measurements alone', () => {
    expect(limitInputs(DEFAULTS)).toEqual({input: DEFAULTS, limited: []})
  })

  test('brings each field into its range and names it', () => {
    for (const [name, [min, max]] of Object.entries(LIMITS)) {
      expect(limitInputs({[name]: 1e12})).toEqual({input: {[name]: max}, limited: [name]})
      if (min > 0) {
        expect(limitInputs({[name]: min / 1000})).toEqual({input: {[name]: min}, limited: [name]})
      }
    }
  })

  test('leaves what the app refuses with a reason of its own', () => {
    expect(limitInputs({across: 0, along: -2, up: NaN}).limited).toEqual([])
  })

  for (const link of ['spacing=1e-9', 'along=1e12', 'spacing=1e-9_along=1e308_across=1e308_up=1e308']) {
    test(`a link with ${link} makes a bounded table quickly`, () => {
      const start = performance.now()
      const {input} = limitInputs({...DEFAULTS, ...parseInputs(link, Object.keys(DEFAULTS))})
      const marks = stations(solveWreath(input), input.spacing)
      expect(marks.length).toBeLessThanOrEqual(MAX_STATIONS)
      expect(performance.now() - start).toBeLessThan(MAX_MS)
    })
  }
})


describe('alongWithinLimits', () => {
  test('offers the gentlest along, or the limit where that is further', () => {
    expect(alongWithinLimits(12.44)).toEqual({along: 12.44, isLimited: false})
    expect(alongWithinLimits(LIMITS.along[1])).toEqual({along: 240, isLimited: false})
    expect(alongWithinLimits(8629.8)).toEqual({along: 240, isLimited: true})
  })
})


describe('stations', () => {
  test('widens a spacing that would make too many rows, keeping both ends', () => {
    const solved = solveWreath(DEFAULTS)
    for (const spacing of [1e-9, solved.length / MAX_STATIONS, 1e-300]) {
      const marks = stations(solved, spacing)
      expect(marks.length).toBe(MAX_STATIONS)
      expect(marks[0].along).toBe(0)
      expect(marks.at(-1).along).toBe(solved.length)
    }
  })

  test('refuses a path with no finite length', () => {
    expect(() => stations({length: Infinity}, 2)).toThrow('finite')
  })
})
