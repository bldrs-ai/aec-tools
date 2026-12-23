# aec-tools

A toolbench of small apps for architecture, engineering and construction
work. Each app is a plain web page that runs on its own, and also as an app
inside [Bldrs Share](https://github.com/bldrs-ai/Share), in its Apps drawer.

## Apps

| App | What it does |
|---|---|
| [Railing](apps/railing/) | Solves the curved handrail piece that carries a level rail round a half turn and up onto a flight, from site measurements. |

## Writing an app

[apps/README.md](apps/README.md) is the developer reference: the folder an
app lives in, the messages it exchanges with Share, the shared styles and
script in `kit/`, icons, and how an app gets listed.

## Develop

Needs [Bun](https://bun.sh).

```
bun install
bun run test       # unit tests
bun run serve      # build, then serve dist/ at http://localhost:8090/
bun run test-e2e   # browser tests, desktop and phone sizes
```

## Publishing

`.github/workflows/pages.yml` runs the unit and browser tests on every push
to `main`, and when they pass builds `dist/` and pushes it to the root of
the `gh-pages` branch. Pages has to be turned on
once in the repository's settings: "Deploy from a branch", `gh-pages`,
`/ (root)`. The branch appears after the first run of either workflow.

`.github/workflows/pr-preview.yml` builds each pull request and serves it
at `https://bldrs-ai.github.io/aec-tools/pr-preview/pr-<number>/`, with
the link in a comment on the pull request. A preview page runs on its own
there; to try it inside Bldrs Share, point a local Share's registry entry
at the preview URL.
