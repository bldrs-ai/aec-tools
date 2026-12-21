#!/usr/bin/env python3
"""Parametric stair railing: each flight + the level guard at its top.

Reads params.json (inches), writes:
  out/railing.step   named assembly, millimetres (opens in Bldrs Share)
  out/cutlist.csv    one row per distinct part
  out/cutlist.md     same, readable

Frame: X runs up the flight, Z is up, the rail's centreline is at Y=0 and
the stair sits on the -Y side. Riser 1's face is at X=0.

Heights are measured the way code measures them: vertically from the
nosing line (rake) or the floor (level) to the TOP of the rail.
"""
import csv
import json
import math
import sys
from fractions import Fraction
from pathlib import Path

import cadquery as cq

HERE = Path(__file__).parent
MM = 25.4  # the STEP is written in mm; every dimension below is inches until solid creation


def frac(x, denom=16):
    """Inches as a tape-measure fraction, rounded to 1/16."""
    f = Fraction(round(x * denom), denom)
    whole, rem = divmod(f.numerator, f.denominator)
    if rem == 0:
        return f'{whole}"'
    return f'{whole}-{rem}/{f.denominator}"' if whole else f'{rem}/{f.denominator}"'


def rail_profile(r, z_stretch=1.0):
    """Rail cross-section as (y, z) points, z=0 at the top of the crown.

    Raised flat crown, bevelled shoulders out to full width, under-bevel
    back in to a flat bottom that takes the spindles.
    z_stretch > 1 gives the section as seen on a plumb cut through a raked
    rail, so the section square to the rail stays true.
    """
    w, d = r['width'] / 2, r['depth']
    c, b = r['crown_width'] / 2, r['bottom_flat_width'] / 2
    s, u = r['shoulder_drop'], r['under_bevel']
    half = [(c, 0), (w, -s), (w, -(d - u)), (b, -d)]
    pts = half + [(-y, z) for y, z in reversed(half)]
    return [(y, z * z_stretch) for y, z in pts]


def prism_between(profile_yz, p0, p1):
    """Solid whose ends are the profile on plumb planes at p0 and p1.

    A ruled loft rather than an extrude so a raked rail gets plumb end
    cuts, which is how it meets a newel face. Only for rails along X.
    """
    def wire(p):
        return cq.Wire.makePolygon(
            [cq.Vector(p[0] * MM, (p[1] + y) * MM, (p[2] + z) * MM) for y, z in profile_yz],
            close=True)
    return cq.Solid.makeLoft([wire(p0), wire(p1)], ruled=True)


def box(sx, sy, sz, cx, cy, z0):
    """Box of size (sx, sy, sz) centred at (cx, cy) with its base at z0."""
    return (cq.Workplane('XY').box(sx * MM, sy * MM, sz * MM, centered=(True, True, False))
            .translate((cx * MM, cy * MM, z0 * MM)).val())


def build_flight(p, fl):
    """One flight and, when it has a `landing`, the level guard at its top."""
    r, sp, nw, ld = p['rail'], p['spindle'], p['newel'], fl.get('landing')
    rise, run, n_risers = fl['rise'], fl['run'], fl['risers']
    n_treads = n_risers - 1
    pitch = math.atan2(rise, run)
    floor_z = n_risers * rise
    ns, ss = nw['section'], sp['section']
    parts = []   # (name, solid, colour)
    cuts = []    # dict rows

    def cut(part, qty, length, stock, note=''):
        cuts.append(dict(flight=fl['name'], part=part, qty=qty, length_in=round(length, 3),
                         length=frac(length), stock=stock, note=note))

    # --- stair, for context only (not in the cut list) ---
    for i in range(1, n_treads + 1):
        parts.append((f'context/tread-{i:02d}',
                      box(run + 1, fl['stair_width'], 1, (i - 1) * run + run / 2 - 0.5,
                          -fl['stair_width'] / 2, i * rise - 1), 'gray'))
    parts.append(('context/upper-floor',
                  box(60, fl['stair_width'] + 40, 1, n_treads * run + 30,
                      -fl['stair_width'] / 2 + 20, floor_z - 1), 'gray'))

    # --- newels ---
    # Bottom newel stands on the lower floor just ahead of riser 1; the top
    # newel stands on the upper floor just past the last riser.
    x_bot = -ns / 2
    x_top = n_treads * run + ns / 2
    # Rail top on the rake at a given x: nosing line is z = rise + x*tan(pitch).
    rake_top = lambda x: rise + x * math.tan(pitch) + r['height_on_rake']
    h_bot = rake_top(0) + nw['above_rail']
    h_top = r['height_on_level'] + nw['above_rail']
    parts.append(('newel/bottom', box(ns, ns, h_bot, x_bot, 0, 0), 'saddlebrown'))
    parts.append(('newel/top', box(ns, ns, h_top, x_top, 0, floor_z), 'saddlebrown'))
    cut('Newel, bottom of flight', 1, h_bot, f'{frac(ns)} sq')
    cut('Newel, top of flight', 1, h_top, f'{frac(ns)} sq')

    # --- raked rail, between the newel faces ---
    xa, xb = 0.0, n_treads * run
    prof_rake = rail_profile(r, 1 / math.cos(pitch))
    parts.append(('rail/rake',
                  prism_between(prof_rake, (xa, 0, rake_top(xa)), (xb, 0, rake_top(xb))),
                  'peru'))
    rake_len = (xb - xa) / math.cos(pitch)
    cut('Rail, rake', 1, rake_len, 'rail profile',
        f'plumb cut both ends, {math.degrees(pitch):.1f} deg pitch; length is along the rail')

    # --- rake spindles ---
    # Evenly spaced on each tread. Every tread repeats the same positions, so
    # there are only per_tread distinct lengths on the whole flight.
    k = sp['per_tread']
    under_drop = r['depth'] / math.cos(pitch)   # rail depth on a plumb line
    for j in range(k):
        f = (j + 0.5) / k
        # Shoulder length at the spindle's centreline: tread to rail underside.
        body = r['height_on_rake'] + f * rise - under_drop
        for i in range(1, n_treads + 1):
            x = (i - 1) * run + f * run
            parts.append((f'spindle/rake-{i:02d}-{j + 1}',
                          box(ss, ss, body, x, 0, i * rise), 'burlywood'))
        cut(f'Spindle, rake, position {j + 1} of {k}', n_treads,
            body + sp['tenon_top'] + sp['tenon_bottom'], f'{frac(ss)} sq',
            f'top cut at {math.degrees(pitch):.1f} deg; shoulder to shoulder {frac(body)} at centre')

    # --- level guard: corner span (+Y) then horizontal span (back along -X) ---
    oc = sp['level_spacing_on_centre']
    level_top = floor_z + r['height_on_level']
    body_lvl = r['height_on_level'] - r['depth']
    prof_lvl = rail_profile(r)

    def level_span(name, n_spindles, start, direction):
        """Rail + spindles between two newels. Returns the far newel's centre."""
        clear = (n_spindles + 1) * oc - ss      # newel face to newel face
        dx, dy = direction
        far = (start[0] + dx * (clear + ns), start[1] + dy * (clear + ns))
        a = (start[0] + dx * ns / 2, start[1] + dy * ns / 2)
        b = (far[0] - dx * ns / 2, far[1] - dy * ns / 2)
        if dx:
            rail = prism_between(prof_lvl, (a[0], a[1], level_top), (b[0], b[1], level_top))
        else:
            # prism_between only runs along X: build it there and turn it.
            rail = (prism_between(prof_lvl, (0, 0, level_top), (clear, 0, level_top))
                    .rotate((0, 0, 0), (0, 0, 1), 90 * dy)
                    .translate((a[0] * MM, a[1] * MM, 0)))
        parts.append((f'rail/{name}', rail, 'peru'))
        cut(f'Rail, {name}', 1, clear, 'rail profile', 'square cut both ends')
        for m in range(1, n_spindles + 1):
            d = m * oc - ss / 2
            parts.append((f'spindle/{name}-{m:02d}',
                          box(ss, ss, body_lvl, a[0] + dx * d, a[1] + dy * d, floor_z),
                          'burlywood'))
        parts.append((f'newel/{name}-end', box(ns, ns, h_top, far[0], far[1], floor_z),
                      'saddlebrown'))
        return far

    if not ld:
        return parts, cuts
    cut('Newel, level guard', 2, h_top, f'{frac(ns)} sq', 'corner, end of run')
    corner_end = level_span('corner span', ld['corner_span_spindles'], (x_top, 0), (0, 1))
    level_span('horizontal span', ld['horizontal_span_spindles'], corner_end, (-1, 0))
    n_lvl = ld['corner_span_spindles'] + ld['horizontal_span_spindles']
    cut('Spindle, level', n_lvl, body_lvl + sp['tenon_top'] + sp['tenon_bottom'],
        f'{frac(ss)} sq', f'square both ends; shoulder to shoulder {frac(body_lvl)}')

    return parts, cuts


def main():
    params_path = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / 'params.json'
    p = json.loads(params_path.read_text())
    parts, cuts = [], []
    for n, fl in enumerate(p['flights']):
        fparts, fcuts = build_flight(p, fl)
        # Where the flights sit relative to each other isn't measured, and
        # the cut list doesn't need it: lay them out side by side.
        offset = cq.Vector(0, n * 120 * MM, 0)
        tag = fl['name'].replace(' ', '-')
        parts += [(f'{tag}/{name}', s.translate(offset), c) for name, s, c in fparts]
        cuts += fcuts
    out = HERE / 'out'
    out.mkdir(exist_ok=True)

    assy = cq.Assembly(name='railing')
    for name, solid, colour in parts:
        assy.add(solid, name=name.replace('/', '_').replace(' ', '-'), color=cq.Color(colour))
    assy.save(str(out / 'railing.step'))

    cols = ['flight', 'part', 'qty', 'length', 'length_in', 'stock', 'note']
    with open(out / 'cutlist.csv', 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(cuts)

    rail_total = sum(c['length_in'] * c['qty'] for c in cuts if c['stock'] == 'rail profile')
    sp_total = sum(c['length_in'] * c['qty'] for c in cuts if c['part'].startswith('Spindle'))
    lines = ['# Railing cut list', '',
             f'Generated from `{params_path.name}`. Lengths are finished lengths, no kerf or waste.',
             '', '| Flight | Part | Qty | Length | Stock | Note |', '|---|---|---|---|---|---|']
    lines += [f"| {c['flight']} | {c['part']} | {c['qty']} | {c['length']} | {c['stock']} | {c['note']} |" for c in cuts]
    lines += ['', f'Rail profile total: {rail_total / 12:.1f} ft. '
                  f'Spindle stock total: {sp_total / 12:.1f} ft '
                  f"({sum(c['qty'] for c in cuts if c['part'].startswith('Spindle'))} spindles)."]
    (out / 'cutlist.md').write_text('\n'.join(lines) + '\n')
    print('\n'.join(lines))


if __name__ == '__main__':
    main()
