# Railing

Solves a handrail "wreath": the curved piece that carries a level rail round
a half turn and up onto the rake of a flight, with no newel between them.

## What you measure

The piece is fixed by its two cut faces. Mark the centre of each cut on the
rail tops, then measure the offset between them:

- **Across**: centre to centre of the two rails. Take it on the floor with a
  plumb line.
- **Along**: how far the level cut sits back from the start of the turn.
- **Up**: the rise between the two rail tops. Take it with a level.

Plus the flight's step rise and run, which give the pitch the piece has to
leave at, and the rail's width and depth.

"Along" is the one shape choice. Longer starts the rise earlier and keeps it
gentle; "Use gentlest along" sets it where the piece is never steeper than
the stair.

## What you get

The pitch figures, the block that contains the piece, a plan and
falling-line drawing, a station table (set the spacing to a link's length to
get each joint of a segmented template), and the piece as an OBJ in
millimetres.

Inside Bldrs Share, "Live in viewer" puts the piece in the viewer and
keeps it in step with the measurements; a link copied while it is on opens
the same piece for someone else. By itself the page links to Share on the
same measurements instead.

The rail section is a placeholder until a real one is traced.

## Limits

- Half turns only.
- Inputs are held to the ranges in `src/limits.js` (turns up to 120", along
  up to 240", station spacing from 1/4"), and the station table to 200 rows:
  a link carries the inputs, and an unbounded one would freeze the page. The
  app says when it has changed a value.
- A mesh, not an exact solid. `cad/` holds the Python scripts
  (CadQuery) that write a STEP file of the same curve for a CNC shop, and an
  earlier whole-stair cut list. They are not part of the app.

## Method

`src/wreathGeometry.js` has it in full: the plan path is unrolled flat, the
rail's height along it is a cubic that starts level and ends at the stair's
slope, and the section is swept along the result without roll.
