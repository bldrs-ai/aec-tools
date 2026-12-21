#!/usr/bin/env python3
"""Geometry solve for the continuous-rail transition at floor 3.

The level rail of the horizontal span turns the corner and climbs into the
rake of the roof flight with no newel: one continuous handrail. This solves
the curved piece (a "wreath" in handrailing terms).

Method, the classical one done numerically:
  1. PLAN: the rail's centreline seen from above is line, arc, line (the
     corner span), arc, line.
  2. FALLING LINE: unroll that plan path flat. On the unrolled drawing the
     rail top is level, then must end on the rake's pitch line at the rake's
     slope. The easing between is a cubic with matched height and slope at
     both ends. With `ease_length: "auto"` its length is 2*rise_needed/slope,
     where the cubic becomes a parabola: constant bend, the gentlest curve
     that does the job, and what a tangent-drawn easement approximates.
  3. Wrap the falling line back onto the plan to get the 3D centreline, and
     sweep the rail section along it without roll (its width stays level).

Reads the "wreath" block of params.json (inches). Writes to out/:
  wreath.step          wreath + stubs of the level and rake rail + spindles
  wreath.md            solved numbers, station table, spindle lengths
  wreath_drawing.svg   plan and unrolled falling line, to scale

Frame: origin on the floor under the level rail where the drawing starts,
+X along the level rail toward the corner, Z up. Heights are to rail TOP.
"""
import json
import math
import sys
from pathlib import Path

import cadquery as cq

from railing import MM, frac, rail_profile

HERE = Path(__file__).parent
LEAD = 16.0  # inches of straight level / rake rail drawn either side for context


class PlanPath:
    """Line, arc, line, arc, line in plan, addressed by distance s along it."""

    def __init__(self, lead_in, turn1, radius, corner, turn2, lead_out):
        # (kind, length, signed turn in radians). The corner span is measured
        # between the two straight rail lines, so the arcs eat into it.
        t1, t2 = math.radians(turn1), math.radians(turn2)
        eat = radius * (math.tan(abs(t1) / 2) + math.tan(abs(t2) / 2))
        self.straight = corner - eat
        if self.straight < -1e-9:
            raise SystemExit(f'plan_radius {radius} is too big for a {corner}" corner span')
        self.segs = [('line', lead_in, 0), ('arc', radius * abs(t1), t1),
                     ('line', max(self.straight, 0), 0), ('arc', radius * abs(t2), t2),
                     ('line', lead_out, 0)]
        self.radius = radius
        self.marks = [0.0]
        for _, length, _ in self.segs:
            self.marks.append(self.marks[-1] + length)
        self.length = self.marks[-1]

    def at(self, s):
        """(x, y, heading) at distance s."""
        x = y = h = 0.0
        for (kind, length, turn), start in zip(self.segs, self.marks):
            d = min(max(s - start, 0), length)
            if kind == 'line' or length == 0:
                x, y = x + d * math.cos(h), y + d * math.sin(h)
            else:
                sign = math.copysign(1, turn)
                a = sign * d / self.radius
                cx, cy = x - sign * self.radius * math.sin(h), y + sign * self.radius * math.cos(h)
                x = cx + sign * self.radius * math.sin(h + a)
                y = cy - sign * self.radius * math.cos(h + a)
                h += a
            if s <= start + length:
                break
        return x, y, h


def solve(w):
    m = w['rise'] / w['run']                       # rake slope, per inch of plan
    plan = PlanPath(LEAD, w['turn1_deg'], w['plan_radius'], w['corner_span'],
                    w['turn2_deg'], LEAD)
    s_corner, s_join = plan.marks[1], plan.marks[4]   # start of first arc, end of second
    z_level = w['level_rail_height']
    # Rake rail top where the second arc ends. The nosing line passes through
    # tread 1's nosing, taken as riser 1's face; join_before_riser slides the
    # tangent point back from that face along the pitch line.
    z_join = w.get('first_rise', w['rise']) + w['rake_rail_height'] - w['join_before_riser'] * m
    dz = z_join - z_level
    if dz <= 0:
        raise SystemExit('rake rail starts below the level rail: no rise to solve')
    auto = 2 * dz / m
    ease = auto if w['ease_length'] == 'auto' else float(w['ease_length'])
    s_ease = s_join - ease

    def z(s):
        if s <= s_ease:
            return z_level
        if s >= s_join:
            return z_join + (s - s_join) * m
        t = (s - s_ease) / ease
        # Cubic Hermite: height z_level, slope 0 at t=0; z_join, slope m at t=1.
        return z_level + dz * (3 * t * t - 2 * t ** 3) + m * ease * (t ** 3 - t * t)

    def slope(s):
        if s <= s_ease:
            return 0.0
        if s >= s_join:
            return m
        t = (s - s_ease) / ease
        return (dz * (6 * t - 6 * t * t) + m * ease * (3 * t * t - 2 * t)) / ease

    samples = [s_ease + ease * i / 400 for i in range(401)]
    slopes = [slope(s) for s in samples]
    return dict(plan=plan, z=z, slope=slope, m=m, dz=dz, ease=ease, auto=auto,
                s_ease=s_ease, s_corner=s_corner, s_join=s_join,
                z_level=z_level, z_join=z_join, peak=max(slopes), dips=min(slopes) < -1e-9)


def point(sol, s):
    x, y, _ = sol['plan'].at(s)
    return cq.Vector(x * MM, y * MM, sol['z'](s) * MM)


def tangent(sol, s):
    _, _, h = sol['plan'].at(s)
    return cq.Vector(math.cos(h), math.sin(h), sol['slope'](s)).normalized()


def sweep(sol, rail, s0, s1):
    """Rail section swept along the centreline from s0 to s1, no roll."""
    n = max(int((s1 - s0) / 0.25), 2)
    ss = [s0 + (s1 - s0) * i / n for i in range(n + 1)]
    path = cq.Edge.makeSpline([point(sol, s) for s in ss],
                              tangents=(tangent(sol, s0), tangent(sol, s1)))
    t = tangent(sol, s0)
    side = cq.Vector(0, 0, 1).cross(t).normalized()   # level, across the rail
    up = t.cross(side)
    p0 = point(sol, s0)
    wire = cq.Wire.makePolygon(
        [p0 + side * (y * MM) + up * (zz * MM) for y, zz in rail_profile(rail)], close=True)
    # Fixed binormal = Z keeps the section's width level the whole way round.
    return cq.Solid.sweep(wire, [], cq.Wire.assembleEdges([path]),
                          makeSolid=True, mode=cq.Vector(0, 0, 1))


def spindles(sol, w, rail, section):
    """Spindles under the curved piece, evenly spaced from corner to join."""
    out = []
    n = w['spindles']
    for i in range(1, n + 1):
        s = sol['s_corner'] + (sol['s_join'] - sol['s_corner']) * i / (n + 1)
        pitch = math.atan(sol['slope'](s))
        body = sol['z'](s) - rail['depth'] / math.cos(pitch)   # floor to rail underside
        x, y, _ = sol['plan'].at(s)
        solid = (cq.Workplane('XY').box(section * MM, section * MM, body * MM,
                                        centered=(True, True, False))
                 .translate((x * MM, y * MM, 0)).val())
        out.append(dict(i=i, s=s, body=body, pitch=math.degrees(pitch), solid=solid))
    return out


def drawing(sol, w, path_out):
    """Plan (left) and unrolled falling line (right), 1 inch = 10 px."""
    k, pad = 10, 40
    plan = sol['plan']
    pts = [plan.at(plan.length * i / 300)[:2] for i in range(301)]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    pw = (max(xs) - min(xs)) * k
    ph = (max(ys) - min(ys)) * k
    zmax = sol['z'](plan.length) + 4
    ew, eh = plan.length * k, zmax * k
    W, H = pw + ew + 3 * pad, max(ph, eh) + 2 * pad + 30
    ex0, base = pw + 2 * pad, pad + 20 + eh       # elevation origin (s=0, z=0)

    def P(x, y):
        return f'{pad + (x - min(xs)) * k:.1f},{pad + 20 + (max(ys) - y) * k:.1f}'

    def E(s, z):
        return f'{ex0 + s * k:.1f},{base - z * k:.1f}'

    o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W:.0f}" height="{H:.0f}" '
         f'font-family="sans-serif" font-size="12"><rect width="100%" height="100%" fill="white"/>',
         f'<text x="{pad}" y="20" font-weight="bold">Plan (rail centreline)</text>',
         f'<text x="{ex0}" y="20" font-weight="bold">Falling line (plan path unrolled; '
         f'height to rail top above floor 3)</text>',
         f'<polyline fill="none" stroke="#999" stroke-width="2" points="{" ".join(P(*p) for p in pts)}"/>']
    wre = [sol['s_start'] + (sol['s_join'] - sol['s_start']) * i / 200 for i in range(201)]
    o.append(f'<polyline fill="none" stroke="#b5651d" stroke-width="5" '
             f'points="{" ".join(P(*plan.at(s)[:2]) for s in wre)}"/>')
    o.append(f'<line x1="{ex0}" y1="{base}" x2="{ex0 + ew}" y2="{base}" stroke="black"/>')
    o.append(f'<text x="{ex0}" y="{base + 15}">floor 3</text>')
    allS = [plan.length * i / 400 for i in range(401)]
    o.append(f'<polyline fill="none" stroke="#999" stroke-width="2" '
             f'points="{" ".join(E(s, sol["z"](s)) for s in allS)}"/>')
    o.append(f'<polyline fill="none" stroke="#b5651d" stroke-width="5" '
             f'points="{" ".join(E(s, sol["z"](s)) for s in wre)}"/>')
    for n, (label, s) in enumerate((('rise begins', sol['s_ease']), ('corner begins', sol['s_corner']),
                     ('rake begins', sol['s_join']))):
        px, py = P(*plan.at(s)[:2]).split(',')
        o.append(f'<circle cx="{px}" cy="{py}" r="4" fill="black"/>')
        o.append(f'<text x="{float(px) + 6}" y="{float(py) - 6 + (n == 0) * 24}">{label}</text>')
        o.append(f'<line x1="{ex0 + s * k:.1f}" y1="{base}" x2="{ex0 + s * k:.1f}" '
                 f'y2="{base - sol["z"](s) * k:.1f}" stroke="black" stroke-dasharray="4 3"/>')
        o.append(f'<text x="{ex0 + s * k + 4:.1f}" y="{base - sol["z"](s) * k - 8 - (n == 0) * 16:.1f}">'
                 f'{label}: {frac(sol["z"](s))}</text>')
    o.append('</svg>')
    path_out.write_text('\n'.join(o))


def main():
    params_path = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / 'params.json'
    p = json.loads(params_path.read_text())
    w, rail = p['wreath'], p['rail']
    sol = solve(w)
    plan = sol['plan']
    # The curved piece runs from wherever the rail first leaves straight-and-
    # level (the corner, or earlier if the rise has to start before it) to
    # the point it lands on the rake.
    sol['s_start'] = min(sol['s_corner'], sol['s_ease'])
    if sol['s_start'] < 0:
        raise SystemExit('the rise starts further back than the drawing: lower rake_rail_height '
                         'or set ease_length')

    out = HERE / 'out'
    out.mkdir(exist_ok=True)
    wreath = sweep(sol, rail, sol['s_start'], sol['s_join'])
    assy = cq.Assembly(name='wreath-floor-3')
    assy.add(wreath, name='wreath', color=cq.Color('peru'))
    if sol['s_start'] > 0.01:
        assy.add(sweep(sol, rail, 0, sol['s_start']), name='level-rail-stub', color=cq.Color('gray'))
    assy.add(sweep(sol, rail, sol['s_join'], plan.length), name='rake-rail-stub',
             color=cq.Color('gray'))
    sps = spindles(sol, w, rail, p['spindle']['section'])
    for sp in sps:
        assy.add(sp['solid'], name=f"spindle-{sp['i']}", color=cq.Color('burlywood'))
    assy.save(str(out / 'wreath.step'))
    drawing(sol, w, out / 'wreath_drawing.svg')

    bb = wreath.BoundingBox()
    deg = lambda slope: math.degrees(math.atan(slope))
    before = sol['s_corner'] - sol['s_ease']
    L = ['# Floor 3 wreath: level rail into the roof flight, no newel', '',
         f'Generated from the `wreath` block of `{params_path.name}`. Heights are to rail top '
         'above floor 3.', '', '## Solve', '',
         f'- Level rail top: {frac(sol["z_level"])}. Rake rail top where the curve lands on it: '
         f'{frac(sol["z_join"])}. Rise to make up: **{frac(sol["dz"])}**.',
         f'- Rake pitch: {deg(sol["m"]):.1f} deg.',
         f'- Easing length (along the plan path): **{frac(sol["ease"])}**'
         + (' (auto: the constant-bend length)' if w['ease_length'] == 'auto'
            else f' (set by hand; constant-bend length would be {frac(sol["auto"])})') + '.',
         (f'- The rise begins {frac(before)} BEFORE the corner, in the horizontal span.'
          if before > 0.01 else
          f'- The rail stays level {frac(-before)} into the corner, then rises.'),
         f'- Steepest pitch in the curve: {deg(sol["peak"]):.1f} deg'
         + (' (steeper than the rake: the rise is squeezed)' if sol['peak'] > sol["m"] + 1e-3 else '') + '.',
         f'- Plan: {w["turn1_deg"]} deg turn, {frac(max(plan.straight, 0))} straight, '
         f'{w["turn2_deg"]} deg turn, at {frac(w["plan_radius"])} centreline radius '
         f'(inside edge of rail {frac(w["plan_radius"] - rail["width"] / 2)}).',
         f'- Curved piece, centreline length in plan: {frac(sol["s_join"] - sol["s_start"])}.',
         f'- Block that contains it: {frac(bb.xlen / MM)} x {frac(bb.ylen / MM)} x '
         f'{frac(bb.zlen / MM)} high.']
    if sol['dips']:
        L.append('- **WARNING: the rail dips below level before rising. Lengthen `ease_length` '
                 'toward the auto value or shorten it; this one is not buildable as drawn.**')
    L += ['', '## Stations', '',
          'Every ' + frac(w['station_step']) + ' along the plan centreline from the start of '
          'the curved piece. x, y are plan position; pitch is the rail\'s slope there.', '',
          '| Station | Along | x | y | Rail top | Pitch | Plan heading |',
          '|---|---|---|---|---|---|---|']
    s, i = sol['s_start'], 0
    stations = []
    while s < sol['s_join'] - 1e-6:
        stations.append(s)
        s += w['station_step']
    stations.append(sol['s_join'])
    x0, y0, _ = plan.at(sol['s_start'])
    for i, s in enumerate(stations):
        x, y, h = plan.at(s)
        L.append(f'| {i} | {frac(s - sol["s_start"])} | {frac(x - x0)} | {frac(y - y0)} | '
                 f'{frac(sol["z"](s))} | {deg(sol["slope"](s)):.1f} deg | {math.degrees(h):.0f} deg |')
    L += ['', '## Spindles under the curve', '',
          '| # | Along | Shoulder to shoulder | Top cut |', '|---|---|---|---|']
    L += [f'| {sp["i"]} | {frac(sp["s"] - sol["s_start"])} | {frac(sp["body"])} | '
          f'{sp["pitch"]:.1f} deg |' for sp in sps]
    (out / 'wreath.md').write_text('\n'.join(L) + '\n')
    print('\n'.join(L))


if __name__ == '__main__':
    main()
