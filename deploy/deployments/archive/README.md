# Archived deployment records — history only, do not resume

These files record the first Preview deployments, made in November 2026.
They are real on-chain history: the contract addresses and transaction ids
in them really happened and can be looked up on the Preview indexer.

**Nothing recorded in them should be trusted as a working program.** Those
deployments were made while the admin key, the five operator keys and the
wallet-hash key were all derived from labels in this public repository
(`deriveDemoSecretKey` in `protocol/encoding.mjs`). Anyone who can read
this repository can rebuild those keys, act as admin or operator on those
contracts, and recompute every wallet hash the records contain.

That is why the scripts now refuse them:

- records made before external role keys existed have no `roleKeys` field,
  and `assertRecordMatchesRoleKeys` (`deploy/src/role-keys.mjs`) sends
  them here;
- the redeployment they warned about has since happened: on 1 Dec 2026
  all eight contracts were deployed and wired on Preview with the role
  keys and the maintenance key in files outside this repository, one
  clearance + policy binding ran end to end, and one holder-key rotation
  ran on-chain — the live record is `../preview.json`.

| File | What it was |
| --- | --- |
| `preview.2026-11-demo-keys.json` | The complete first Preview deployment: all eight contracts deployed and wired (19 wiring steps), plus one end-to-end clearance and policy binding. |
| `preview.2026-11-pre-merge-backup.json` | A partial earlier deployment, kept as a backup from before the add/remove circuit pairs were merged into toggles. |

They are kept as history only. Do not point `npm run deploy` or
`npm run clearance` at them.
