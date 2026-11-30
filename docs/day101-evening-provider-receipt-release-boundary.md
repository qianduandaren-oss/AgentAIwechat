# Day 101 evening — Provider receipt / journal / archive comparison

The isolated review composes Day 99 release diagnostics with Day 101 signed receipt review. Day 100 local candidate events are compared by a stable digest over the frozen intent, receipt identity, journal identity and result ordinal. The signature checker returns the matched event digest and head only on its fixture-match path, not the raw signed receipt. A candidate installation must belong to the same journal and be covered numerically by the reported head; this is not proof of installation inclusion.

One query per frozen effect is required; missing, duplicate or wrongly bound query inputs fail closed. The archive must match terminal candidates before provider comparison. The original release blockers survive even when everything matches. No ledger updates, dispatch or publish authorization; production does not inspect candidate snapshots or provider inputs.

The integration test extends Day 99's existing real SQLite fixture with Day 100 persisted ordinals and a temporary signing key. It checks successful fixture match, missing and wrongly bound queries, missing archive coverage, freshly signed rollback and signed event identity mismatch, and production non-evaluation. Provider head digests and membership assertions remain synthetic. Separate reads are not atomic across services; real inclusion, continuity, identity, inventory coverage and current policy authority remain unproven.

```bash
npm run test:recovery-writer-provider-receipt-contract
npm run test:recovery-writer-historical-evidence-archive-release-boundary
```

Day 101 noon build fix: encode the string as UTF-8 bytes before passing it to the repository's typed crypto hash update. No key material is stored.
