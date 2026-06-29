# Challenge: The Failed Deploy That Caused 45 Minutes of Downtime

Welcome to your GetIn Club Sandbox!

## P0 INCIDENT — Production down 45 minutes

**PagerDuty:** user-api v2.3.1 deploy broke every authenticated endpoint. Rollback failed — DB migration added NOT NULL `phone` column incompatible with v2.3.0. Manual DB rollback + redeploy took 45 minutes (~$27k revenue impact).

**Root cause:** Traditional in-place deploy — migration applied to shared DB, no smoke tests, no instant rollback path.

---

## The trap

```
14:00 — Deploy v2.3.0 → v2.3.1
14:02 — New code on all production servers
14:03 — Error rate spikes to 47%
14:05 — Rollback FAILED (migration incompatible with old code)
14:50 — Manual recovery complete
```

Blue-green would have caught this in smoke tests on the **inactive** environment **before** switching traffic.

---

## Your task

Fix **`BlueGreenDeployer`** in **`blue_green_deploy.js`**:

1. **`deployToInactive()`** — deploy code + run migrations on inactive only (Blue stays live)
2. **`runSmokeTests()`** — health, read, write, error-rate checks on inactive
3. **`switchTraffic()`** — flip router + swap active/inactive colors (instant, zero downtime)
4. **`rollback()`** — instant router flip back to previous environment

Do **not** modify `AppServer`, `Database`, `Router`, or `simulateTraditionalDeploy()`.

**Hints:**

```javascript
// deployToInactive
inactive.activeDeploy = true;
if (migrations.length > 0) {
  this.database.runMigration(version, migrations);
}
inactive.version = version;
inactive.activeDeploy = false;

// switchTraffic
this.router.routeTo(currentInactive);
[this.activeColor, this.inactiveColor] = [this.inactiveColor, this.activeColor];

// rollback — reuse switchTraffic (old env is still running!)
```

---

## Expected monitor output (after fix)

```text
🟢 BLUE-GREEN DEPLOY (same bad migration — caught in smoke tests):
   User impact: ZERO (traffic never switched)

🟢 BLUE-GREEN DEPLOY (fixed nullable migration):
✅ ZERO-DOWNTIME DEPLOY ACTIVE:
   Smoke tests gate traffic switch · instant rollback via router flip
```

---

## Local setup

```bash
npm test
npm run simulate
```

---

## Workflow

1. Fix the blue-green orchestrator in `blue_green_deploy.js`.
2. Run `npm test`.
3. Commit, push, open a PR against `main`.

## Push as GitHub template

Repo name: **`template-node-blue-green-deploy`**

Enable **Settings → Template repository** after pushing to your org.

---

## Book vs Prod

| Book | Prod |
|------|------|
| Blue-green = two identical environments | One server, migrate-in-place, pray |
| Router flip = instant rollback | Rollback blocked by irreversible migration |
| Smoke tests before traffic switch | Deploy first, discover in production |

---

## Interview Tip

When asked about blue-green deployment or zero-downtime deploys, say: *"Blue-green means two identical environments — one live, one idle. Deploy to idle, run smoke tests, then flip the router. If anything fails, the old environment is still running and rollback is instant — just flip the router back. I lived through a 45-minute outage where a NOT NULL migration broke rollback. With blue-green, we'd have caught it in smoke tests on the idle environment before a single user was affected. The key trade-off is cost — you're running double infrastructure — but for critical services, that's cheaper than 45 minutes of downtime."*

---

## Key concepts

1. **Two environments** — Blue (live) and Green (idle); deploy never touches live traffic.
2. **Smoke tests gate the switch** — write tests catch migration incompatibilities before users see them.
3. **Instant rollback** — old environment stays warm; router flip takes seconds, not 45 minutes.
4. **Migration safety** — backward-compatible migrations (nullable columns first) or expand-contract pattern.
5. **Shared database caveat** — destructive migrations can break the live environment; smoke-test failures should roll back pending migrations.
