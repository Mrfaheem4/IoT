# Privacy and data policy (checklist)

Run this checklist before every push to `main` and before the repo is ever made public.

- [ ] **No student or staff data.** No names, roll numbers, CNICs, marks, course codes or real exam schedules. Bundle IDs are `DEMO-xxxx`, scale IDs `DEMO-SCALE-xx`.
- [ ] **No secrets.** No tokens, passwords, API keys or broker credentials. The HMAC key in `web/dashboard/js/config.js` is a labelled demo value. If a real secret is ever committed, rotate it; deleting the file does not remove it from history.
- [ ] **Team names** only with each member's consent. Currently: names and CMS IDs are in the report.
- [ ] **No NUST logo or crest.** Plain text "NUST" only, with "Not an official NUST project".
- [ ] **No course material.** No lecture PPTX, no instructor brief (`.gitignore` blocks them).
- [ ] **No private planning notes** unless the group decided to publish them (the research dossier is ignored).
- [ ] **No photos** of restricted campus areas or people. The NUST map is schematic with generic labels.
- [ ] **AI-generated images** captioned as such.
- [ ] **Public MQTT broker:** fake data only, random topic prefix, retained flag never set, no credentials.
- [ ] **Size:** no file over 25 MB; `tools/` (Docker installer, Velxio clone) never added. Check with `git count-objects -vH`.
- [ ] **Git identity:** commits carry the author email. Consider the GitHub no-reply address before the repo becomes public (GitHub → Settings → Emails → "Keep my email addresses private").
