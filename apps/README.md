# Writing an app

An app is a web page. Bldrs Share shows it in an iframe in its Apps drawer,
beside the model, and the page talks to Share over a message port. The same
page also runs by itself in a browser tab, with no Share around it.

This is the developer reference for the apps in this repository. It covers
the folder an app lives in, the messages it can exchange with Share (the
bridge), the shared styles, icons, and how an app is tested, previewed and
listed. It is a start: where something is not built yet, it says so.

## What an app looks like

```
apps/<id>/
  app.json        the manifest
  index.html      the page
  icon.svg        the app's icon
  src/main.js     the page's script, bundled to dist/<id>/main.js
  src/*.test.js   unit tests (bun test)
  *.e2e.js        browser tests of the page (Playwright)
kit/
  bldrs-app.css   the shared styles
  bldrs-app.js    the shared script: the bridge and the theme
```

The directory name is the app's id and its place in the published site:
`https://bldrs-ai.github.io/aec-tools/<id>/`.

### app.json

| Field | Meaning |
|---|---|
| `name` | The name people see. |
| `description` | One line saying what the app does. Shown under the name in Share's Apps list. |
| `entry` | The page, relative to the app's directory. Usually `index.html`. |
| `icon` | The icon file, relative to the app's directory. See [Icons](#icons). |
| `bridge` | The bridge version the app was written for. `1` today. Share does not check it yet. |
| `permissions` | What the app would like to do that needs a grant. See [Permissions](#permissions). |

`bun run build` copies every manifest, with its `id`, into `dist/apps.json`.

## The bridge

### Connecting

Once the frame has loaded, Share posts the page a window message with the
data `'init'` and one end of a `MessageChannel`. Everything after that goes
over the port. The kit does this for you:

```js
import {isHosted, whenHosted, openModel} from '../../../kit/bldrs-app.js'

await whenHosted()          // resolves when Share connects; never, in a plain tab
```

A page that does not use the kit listens itself:

```js
window.addEventListener('message', (event) => {
  if (event.data === 'init' && event.source === window.parent && event.ports[0]) {
    const port = event.ports[0]
    port.onmessage = ({data}) => { /* {action, response} */ }
  }
})
```

Share posts the port to the origin of the app's URL in its own registry, so
a page from another origin never receives it. An origin is not one app: every
Pages site under `bldrs-ai.github.io`, this repository's previews and every
other bldrs-ai repository's included, shares it. So a message on the port is
from a page of that origin in the app's frame, not necessarily from the app.
Share's grants belong to the registry entry, named by the app's URL, but it
checks only the origin: another page of it that the frame moves to is handed
a port with the same grants.

### Messages

Every reply is `{action, response}`, where `action` repeats the request's
name. The kit puts a `requestId` on each request that is an object, and
matches a reply by it when the reply echoes it, as `{action, response,
requestId}`. Share does not echo it yet, its live host
([Share#2667](https://github.com/bldrs-ai/Share/pull/2667)) included. So the
kit matches replies by order: reads are answered in the order they were
sent, and Share is given one `openModel` at a time, until it echoes the id.
A call made while one is loading waits, and is told `'superseded'` if a newer call takes
its place. A call with no reply after two minutes is told
`'no reply from the viewer'`. Reads stay bare strings, which is what Share
matches, so they carry no id.

| The app sends | Share replies with `response` | Kit function | Needs |
|---|---|---|---|
| `'getLoadedFile'` | What Share knows of the open model's file, or nothing when no model is open. | `getLoadedFile()` | nothing |
| `'getSelectedElements'` | The selected elements' ids, as an array. | `getSelectedElements()` | nothing |
| `{action: 'openModel', name, type, text}` | `{ok: true}` once the viewer shows the model, else `{ok: false, error}`. | `openModel({name, type, text})` | `openModel` |
| `{action: 'openModel', name, type, text, live: true}` | The same, for a model the viewer keeps in step with the app. | `liveModel(make, onStatus)` | `openModel` |
| `'getTheme'` | `{mode}`, `'day'` or `'night'`. | applied for you | nothing |
| `{action: 'setState', state}` | `{ok: true}`, or `{ok: false, error: 'unsupported state'}`. | `setState(state)` | nothing |
| `'getState'` | `{state}`, the text last set, `''` for none. | `onState(listener)` | nothing |

Share also sends one message without being asked:

| Share sends | When |
|---|---|
| `{action: 'theme', response: {mode}}` | Right after connecting, and again each time Share's theme changes. |
| `{action: 'capabilities', response: {liveModel}}` | Right after connecting, before `state`: what this Share can do beyond the first bridge. An older Share sends none, and the kit then refuses a live model with a reason instead of sending it. |
| `{action: 'state', response: {state}}` | Right after connecting: the text the app last set, `''` for none. |
| `{action: 'modelWanted', response: {}}` | When Share is loading the app's model address and has no model from the app: make it and send it. On a page opened there it comes after `state`. Only to an app with `openModel`. |

`openModel` opens the text as a model in place of the open one, the way a
dropped file opens. `type` is `'obj'`, the only type accepted today; `name`
must end in `.obj` and hold no slash; `text` may be up to 32 MiB. The reply
waits for the viewer: `ok` means the model is on screen. `error` is one of
a few fixed strings (`'not permitted'`, `'unsupported model'`,
`'the viewer could not open it'`, `'the open did not finish'`).

### A live model

For an app whose model follows its inputs, use `liveModel` in place of
`openModel`. Share supports it since
[Share#2667](https://github.com/bldrs-ai/Share/pull/2667). While it is on,
the viewer shows what the app makes and follows each change:

```js
import {liveModel} from '../../kit/bldrs-app.js'

const live = liveModel(
  () => solves() ? {name: 'piece.obj', type: 'obj', text: toObj()} : null,   // null: nothing to show now
  (status, error) => showStatus(status, error))
liveSwitch.addEventListener('change', () => live.setOn(liveSwitch.checked))
form.addEventListener('input', () => live.changed())
```

- **It starts off.** Turning it on replaces the model the user has open, so
  leave that to them: a switch, off to start. Put the switch in your state
  (Railing adds `live=1`), and turn it on when a link's state has it, so a
  copied link shows the model at once.
- **The address is the app's.** Share shows the model at
  `/share/v/app/<id>/<name>` with the app open beside it, and stores
  nothing: whoever opens that link gets the app, which makes the model
  again from the state in the link. So the model must depend only on that
  state. `<id>` is the `id` of the app's entry in Share's registry, and
  `name` may hold only letters, digits, `.`, `_` and `-`. Share asks for the
  model with `modelWanted`, and gives up after 30 seconds; the kit turns
  the live model on for you and `onStatus` hears `'updating'`. A link whose
  state also turns it on still sends one model, not two.
- **One transfer at a time, the newest winning.** `changed()` gathers quick
  edits, and a change made while a model is on its way waits and replaces
  any before it. A change is not a history step in Share.
- **Show the status.** `onStatus` hears `'off'`, `'updating'`, `'live'`,
  `'invalid'` (`make` returned null; the viewer keeps the last model) or
  `'failed'` with the reason. Say it beside the switch (`.status-dot`
  below), so it is always clear whether the viewer shows what the form
  says. For a model that takes a while to make or open, `'updating'` is the
  waiting state.

By itself an app has no viewer. Offer a link to Share on the same state in
place of the switch, as Railing does: `https://bldrs.ai/share/v/app/<id>/<name>#apps:<id>~<state>`.

### State and links

A Share link says which apps are open, and each open app's state:
`#apps:railing~across%3D7_up%3D12,events`. The first app is the one
showing; the rest run beside it. A listed app is named by the `id` of its
registry entry in Share.

The state is the app's own: short text (512 characters at most) that only
the app reads. Share keeps it, puts it in the link and hands it back when
the app's page starts, so a link someone copies reopens the app where it
was. Keep in it what a person would expect a link to bring back, such as
the inputs, and not a document.

```js
import {onState, setState} from '../../kit/bldrs-app.js'

onState((state) => fillForm(parse(state)))   // once, when there is a state to start from
form.addEventListener('input', () => setState(format(readForm())))
```

Call `setState` whenever the state changes; Share waits for a pause before
it rewrites the link. Any text is safe: Share encodes it. Write the state
so an old link still reads after the app changes (Railing names each
value, `across=7_up=12`, where positions would break when a field is
added). Read it as untrusted input: a link can be edited by hand.

On a page opened by itself the kit keeps the same state in the page's own
`#hash`, so the app has a link there too.

The kit's `request(message)` sends any message and resolves with its
`response`; it rejects when the page has no host.

### Permissions

A message that changes what the user sees needs a grant. There is one
today:

| Permission | Lets the app |
|---|---|
| `openModel` | Replace the open model with one it made. |

Listing a permission in `app.json` is a request. The grant is Share's own
registry entry for the app, which is reviewed there. An app that asks
without the grant gets `{ok: false, error: 'not permitted'}`.

### Not built yet

- Share does not read `bridge`, and messages carry no version.
- The two reads (`getLoadedFile`, `getSelectedElements`) need no
  permission. They will.
- There are no events for a new selection or a newly opened model; an app
  asks when it needs to know.

## Styles

Link the kit's stylesheet before the app's own styles, and import the kit's
script (importing it is enough to apply the theme):

```html
<link rel="stylesheet" href="../kit/bldrs-app.css">
```

The stylesheet gives the page Share's paper, type and controls, so an app in
the drawer reads as part of Share. Roboto shows where it is installed and
the system's sans elsewhere: no font is fetched.

### Size

Design for a column about 320px wide. The drawer is between 240px and
roughly 480px on a desktop and can be resized; on a phone the app is a
sheet the width of the screen. The page scrolls down; it should never
scroll sideways. A wide table goes in a `.scroll` wrapper so only the table
does.

### Tokens

CSS variables on `<html>`, with a value for each theme:

| Variable | Day | Night | Use |
|---|---|---|---|
| `--paper` | `#f5f5f5` | `#424242` | The page's ground. |
| `--field` | `#ffffff` | `#101010` | Inputs and figures. |
| `--ink` | black at 87% | `#ffffff` | Text. |
| `--ink-secondary` | black at 60% | white at 70% | Labels and hints. |
| `--hairline`, `--hairline-strong` | | | Rules, and borders of controls. |
| `--accent`, `--accent-dark`, `--on-accent` | `#5555ff` | `#a0a0ff` | The one primary button: fill, hover, text. |
| `--accent-ink` | `#3333cc` | `#ccccff` | Text and lines in the accent's hue. Use this, not `--accent`, for text. |
| `--danger` | `#b71c1c` | `#ff8a80` | Problems. |
| `--radius` | `10px` | | Every corner. |
| `--font`, `--font-mono` | | | Text, and numbers. |

### Components

| Write | Get |
|---|---|
| `<div class="stack">` | The page's column of sections. |
| `<div class="section"><h2>Stair</h2>…</div>` | A small upper-case label over its content. |
| `<div class="columns-2">`, `columns-3` | Equal columns for fields. |
| `<label class="field">Rise<input name="rise"></label>` | A labelled input. Add `inline` for label, input and unit on one line. |
| `<button class="primary">` | The page's main action. One per page. |
| `<button class="outlined">` | A second action beside it. Put both in `<div class="actions">`. |
| `<button class="link">` | An action inside a sentence. |
| `<a class="primary">` | A main action that leaves the page, such as a link to Share. |
| `<label class="switch"><input type="checkbox" role="switch"> Live in viewer</label>` | A switch, for a setting that takes effect at once. |
| `<p class="hint status-dot" data-status="live">` | A status line with a dot: `live`, `updating` (pulses), `failed`, or `off` for none. |
| `<dl class="kv"><dt>Pitch</dt><dd>38.5°</dd></dl>` | Name and value rows. |
| `<div class="scroll"><table class="data">` | A table of numbers. |
| `<div class="figure">` | A drawing on its own ground. Style its lines with the tokens so they hold in both themes. |
| `<p class="hint">` | Secondary text. |
| `<p role="alert">` | A problem. |

Use real `<button>`, `<label>` and `<input>` elements, and keep text at
4.5:1 against its ground in both themes.

### Day and night

The kit sets `data-theme="day"` or `"night"` on `<html>`. It picks, in
this order:

1. the theme the page's author locked: `<html data-theme="night" data-theme-locked>`;
2. the user's own choice for the app, if the app offers one:
   `setThemeOverride('day' | 'night')`, kept on the device for the app's
   origin, and `setThemeOverride(null)` to follow Share again;
3. Share's theme, when the page runs inside Share;
4. the operating system's.

So an app follows Share unless it or its user says otherwise.
`getTheme()` gives the theme now showing, `getThemeOverride()` the user's
choice, and `onThemeChange(listener)` calls back when it changes, for a
page that draws on a canvas.

## Icons

One square SVG, `icon.svg`, named in `app.json`. Share draws it at about
22px in a header and 40px in the Apps list, so keep it to one simple shape
with strokes that survive 22px. Make it self-contained: no fonts, no
links, its own ground and colours, since it is drawn as an image and takes
nothing from the page around it.

## Develop, test, preview, publish

Needs [Bun](https://bun.sh).

```
bun install
bun run test       # unit tests
bun run serve      # build, then serve dist/ at http://localhost:8090/
bun run test-e2e   # browser tests, at desktop and phone sizes
```

Put the app's logic in modules with unit tests, and give the page a browser
test of each thing a person does with it, run at both sizes. A browser test
can stand in for Share: the page is its own parent there, so the test posts
`'init'` with a port, as `apps/railing/railing.e2e.js` does.

Every pull request is built and served at
`https://bldrs-ai.github.io/aec-tools/pr-preview/pr-<number>/`. A push to
`main` publishes the site.

To try an app inside Share before it is listed, run Share locally and point
an entry in its `src/Components/Apps/AppsRegistry.json` at the local or
preview URL.

## Getting listed in Share

Share lists the apps in its own registry,
[`AppsRegistry.json`](https://github.com/bldrs-ai/Share/blob/main/src/Components/Apps/AppsRegistry.json).
An entry names the app, its page's URL, its icon and the permissions Share
grants it. Adding or changing one is a pull request to bldrs-ai/Share,
reviewed there. Share does not read `dist/apps.json` yet. Why apps are
packaged this way, and what the bridge trusts, is in Share's
[app-packaging.md](https://github.com/bldrs-ai/Share/blob/main/design/new/app-packaging.md).
