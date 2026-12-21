# aec-tools

A toolbench of small apps for architecture, engineering and construction
work. Each app is a plain web page that runs on its own, and also as an app
inside [Bldrs Share](https://github.com/bldrs-ai/Share), in its Apps drawer.

## Apps

| App | What it does |
|---|---|
| [Railing](apps/railing/) | Solves the curved handrail piece that carries a level rail round a half turn and up onto a flight, from site measurements. |

## Layout

```
apps/<id>/
  app.json     the manifest: name, description, entry page, bridge version, permissions
  index.html   the page
  src/main.js  the page's script, bundled to dist/<id>/main.js
  src/*.test.js   unit tests (bun test)
  *.e2e.js        browser tests of the page (Playwright)
tools/build.mjs   builds every app into dist/, with dist/apps.json listing them
```

## Develop

Needs [Bun](https://bun.sh).

```
bun install
bun run test       # unit tests
bun run serve      # build, then serve dist/ at http://localhost:8090/
bun run test-e2e   # browser tests, desktop and phone sizes
```

## Adding an app

Make `apps/<id>/` with the files above. `bun run build` picks it up by its
`app.json`.

## Running inside Bldrs Share

Share shows an app's page in an iframe and, once it has loaded, posts it the
message `'init'` with one end of a `MessageChannel`. The app talks to Share
over that port. What an app may ask for is listed in its `permissions` and
granted by Share's own registry entry for the app, not by this file alone.

| Permission | Message the app sends | What Share does |
|---|---|---|
| `openModel` | `{action: 'openModel', name, type: 'obj', text}` | Opens the text as a model in the viewer, replacing the open one, and replies `{action: 'openModel', response: {ok}}`. |

## Publishing

`.github/workflows/pages.yml` builds `dist/` and pushes it to the root of
the `gh-pages` branch on every push to `main`. Pages has to be turned on
once in the repository's settings: "Deploy from a branch", `gh-pages`,
`/ (root)`. The branch appears after the first run of either workflow.

`.github/workflows/pr-preview.yml` builds each pull request and serves it
at `https://bldrs-ai.github.io/aec-tools/pr-preview/pr-<number>/`, with
the link in a comment on the pull request. A preview page runs on its own
there; to try it inside Bldrs Share, point a local Share's registry entry
at the preview URL.
