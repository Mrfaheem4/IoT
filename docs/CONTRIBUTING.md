# Contributing (3-person workflow)

- **`main`** is always demo-ready: the site opens and `node --test tests/*.test.js` passes. Vercel deploys every push to `main`.
- **Branches** are named `<area>/<what>`, for example `web/gauge-view`, `firmware/tinkercad-v1`, `report/section-5`. One person per branch; merge within 1–2 days.
- **Pull request for everything**, reviewed by one other person. The 2-minute review: does it open, do tests pass, is everything labelled simulated or proposed? Squash-merge.
- **Ownership:** A = `firmware/`, `simulations/`, `tests/`; B = `web/`; C = `report/`, `diagrams/`, `docs/`.
- **Commit messages:** `area: short verb phrase`, e.g. `web: add custody timeline`.
- **Tags at the gates:** `g1-tinkercad` (21 Dec), `g2-must` (24 Dec), `g3-should` (28 Dec), `freeze` (29 Dec).
- **Freeze (29 Dec):** bug-fix PRs only, each with a screenshot or test showing the bug.
- **Report source:** one owner if it is a Word file (binary files cannot be merged).

## Vercel Hobby and team-mates

On the Hobby plan only commits authored by the Vercel account owner trigger a deploy. Team-mates' PRs still
deploy once the owner merges them (the merge commit is the owner's). If a deploy shows "blocked", that is why.

## Code rules for `web/`

- Classic `<script defer src>` only. No ES modules, no `fetch()` of local files, so pages work from `file://`.
- No inline `<script>` or `onclick=` attributes: the Content-Security-Policy in `vercel.json` blocks them.
- Shared logic (`rules.js`, `sha256.js`, `hashchain.js`, `schema.js`) is UMD so the tests `require()` the same code.
- Relative links only.
