# Tests

Host-side tests with Node's built-in test runner. No `npm install`, no hardware.

```powershell
node --test tests/*.test.js
```

Node 22 or later. Node 18 and 20 also work in bash, but not in PowerShell, which leaves `*` for Node to expand.
The tests `require()` the exact production files from `web/dashboard/js/`
(they are UMD: they work as classic browser scripts and as CommonJS modules).

| File | Checks |
|---|---|
| `counting.test.js` | The counting rule (`rules.js`) against `vectors/counting.json`: the three core Tinkercad tests (T1 correct, T2 one missing, T3 empty), edge cases E1–E6 and E11, and sheet mode S1–S7 with the ± uncertainty |
| `hashchain.test.js` | SHA-256 known-answer vectors; pure-JS SHA-256 equals Node `crypto` and Web Crypto (`crypto.subtle`) on the same inputs; canonical JSON is stable under key order; a chain verifies; editing any field breaks that link and every later one; HMAC matches Node; replay and spoof checks |
| `schema.test.js` | Valid and invalid records |

`vectors/counting.json` is the shared truth for the counting rule. The Tinkercad sketch has the same
arithmetic in a marked block; check it once by hand against these vectors.
