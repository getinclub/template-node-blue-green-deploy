/**
 * Blue-Green Deployment — production outage prevention.
 *
 * Fix BlueGreenDeployer in this file:
 *   deployToInactive(), runSmokeTests(), switchTraffic(), rollback()
 */

// ── Simulated infrastructure (DO NOT MODIFY) ─────────────────────────────────

class AppServer {
  constructor(name, version, database) {
    this.name = name;
    this.version = version;
    this.database = database;
    this.healthy = true;
    this.requestCount = 0;
    this.errorCount = 0;
    this.startTime = Date.now();
    this.activeDeploy = false;
  }

  handleRequest(endpoint, userData = {}) {
    this.requestCount += 1;

    if (!this.healthy) {
      this.errorCount += 1;
      return { status: 500, error: 'Service unhealthy' };
    }

    const dbCompatible = this.database.checkCompatibility(this.version);
    if (!dbCompatible.compatible) {
      this.errorCount += 1;
      return {
        status: 500,
        error: `Database incompatibility: ${dbCompatible.reason}`,
      };
    }

    switch (endpoint) {
      case '/api/health':
        return {
          status: 200,
          version: this.version,
          uptime: Date.now() - this.startTime,
          requests: this.requestCount,
        };
      case '/api/users':
        return {
          status: 200,
          version: this.version,
          users: [
            { id: 1, name: 'Alice', email: 'alice@example.com' },
            { id: 2, name: 'Bob', email: 'bob@example.com' },
          ],
        };
      case '/api/users/create': {
        const result = this.database.insert('users', {
          name: userData.name || 'Unknown',
          email: userData.email || 'no-email@example.com',
        }, this.version);

        if (!result.success) {
          this.errorCount += 1;
          return { status: 500, error: result.error };
        }
        return { status: 201, user: result.data };
      }
      default:
        return { status: 404, error: 'Not found' };
    }
  }

  getMetrics() {
    return {
      name: this.name,
      version: this.version,
      healthy: this.healthy,
      requests: this.requestCount,
      errors: this.errorCount,
      errorRate: this.requestCount > 0
        ? ((this.errorCount / this.requestCount) * 100).toFixed(1)
        : 0,
      uptime: Date.now() - this.startTime,
    };
  }
}

class Database {
  constructor() {
    this.schema = {
      tables: {
        users: {
          columns: [
            { name: 'id', type: 'INTEGER', nullable: false },
            { name: 'name', type: 'VARCHAR', nullable: false },
            { name: 'email', type: 'VARCHAR', nullable: false },
          ],
        },
      },
    };
    this.data = {
      users: [
        { id: 1, name: 'Alice', email: 'alice@example.com' },
        { id: 2, name: 'Bob', email: 'bob@example.com' },
      ],
    };
    this.migrations = [];
  }

  runMigration(version, changes) {
    for (const change of changes) {
      if (change.type === 'add_column') {
        const table = this.schema.tables[change.table];
        if (table) {
          const exists = table.columns.find((c) => c.name === change.column);
          if (!exists) {
            table.columns.push({
              name: change.column,
              type: change.dataType,
              nullable: change.nullable !== false,
            });
          }
        }
      }
    }

    this.migrations.push({ version, changes, appliedAt: Date.now() });
  }

  rollbackLastMigration() {
    const last = this.migrations.pop();
    if (!last) return { rolledBack: false };

    for (const change of last.changes) {
      if (change.type === 'add_column') {
        const table = this.schema.tables[change.table];
        if (table) {
          table.columns = table.columns.filter((c) => c.name !== change.column);
        }
      }
    }

    return { rolledBack: true, version: last.version };
  }

  checkCompatibility(appVersion) {
    const v230Known = new Set(['id', 'name', 'email']);

    if (appVersion === 'v2.3.0') {
      for (const col of this.schema.tables.users.columns) {
        if (!v230Known.has(col.name) && col.nullable === false) {
          return {
            compatible: false,
            reason: `${col.name} column is NOT NULL — v2.3.0 cannot insert without it`,
          };
        }
      }
    }

    return { compatible: true };
  }

  insert(table, data, appVersion) {
    const compatibility = this.checkCompatibility(appVersion);
    if (!compatibility.compatible) {
      return { success: false, error: compatibility.reason };
    }

    const tableSchema = this.schema.tables[table];
    if (!tableSchema) {
      return { success: false, error: `Table ${table} not found` };
    }

    for (const col of tableSchema.columns) {
      if (!col.nullable && data[col.name] === undefined && col.name !== 'id') {
        return {
          success: false,
          error: `Column ${col.name} is NOT NULL but no value provided`,
        };
      }
    }

    const newRow = { id: this.data[table].length + 1, ...data };
    this.data[table].push(newRow);
    return { success: true, data: newRow };
  }

  getSchema() {
    return JSON.parse(JSON.stringify(this.schema));
  }
}

class Router {
  constructor() {
    this.activeEnvironment = null;
    this.routingLog = [];
  }

  routeTo(environment) {
    const previous = this.activeEnvironment;
    this.activeEnvironment = environment;
    this.routingLog.push({
      timestamp: Date.now(),
      from: previous,
      to: environment,
    });
    return { previous, current: environment };
  }

  getActiveEnvironment() {
    return this.activeEnvironment;
  }
}

// ── Metrics (DO NOT MODIFY) ───────────────────────────────────────────────────

const deploymentHistory = [];
const metrics = {
  deployments: 0,
  successfulDeployments: 0,
  failedDeployments: 0,
  rollbacks: 0,
  totalDowntimeMs: 0,
  smokeTestsRun: 0,
  smokeTestsPassed: 0,
};

function resetMetrics() {
  metrics.deployments = 0;
  metrics.successfulDeployments = 0;
  metrics.failedDeployments = 0;
  metrics.rollbacks = 0;
  metrics.totalDowntimeMs = 0;
  metrics.smokeTestsRun = 0;
  metrics.smokeTestsPassed = 0;
  deploymentHistory.length = 0;
}

// ── YOUR FIX: Blue-Green deployment orchestrator ──────────────────────────────

class BlueGreenDeployer {
  constructor() {
    this.database = new Database();
    this.router = new Router();

    this.blue = new AppServer('blue-server', 'v2.3.0', this.database);
    this.green = new AppServer('green-server', 'v2.3.0', this.database);

    this.router.routeTo('blue');
    this.activeColor = 'blue';
    this.inactiveColor = 'green';
  }

  getActive() {
    return this[this.activeColor];
  }

  getInactive() {
    return this[this.inactiveColor];
  }

  getBoth() {
    return {
      blue: this.blue,
      green: this.green,
      active: this.activeColor,
    };
  }

  deployToInactive(version, migrations = []) {
    const inactive = this.getInactive();
    const inactiveColor = this.inactiveColor;

    // 🚨 BUG: deploy not implemented — version never updates, migrations never run
    return {
      success: true,
      deployedTo: inactiveColor,
      version,
      server: inactive,
    };
  }

  runSmokeTests() {
    const inactive = this.getInactive();
    const inactiveColor = this.inactiveColor;

    metrics.smokeTestsRun++;

    const results = [];
    let allPassed = true;

    // 🚨 BUG: smoke tests stubbed — always pass without exercising inactive server

    if (allPassed) {
      metrics.smokeTestsPassed += 1;
    }

    return {
      passed: allPassed,
      results,
      server: inactiveColor,
      version: inactive.version,
    };
  }

  switchTraffic() {
    const currentActive = this.activeColor;

    // 🚨 BUG: router never updated, colors never swapped

    return {
      success: true,
      active: this.activeColor,
      version: this.getActive().version,
      previousActive: currentActive,
    };
  }

  rollback() {
    // 🚨 BUG: rollback does not switch traffic back

    metrics.rollbacks += 1;

    return {
      success: true,
      rolledBackTo: this.activeColor,
      version: this.getActive().version,
      failedVersion: this.getInactive().version,
      downtimeMs: 0,
    };
  }

  deployNewVersion(version, migrations = [], skipSmokeTests = false) {
    const startTime = Date.now();
    metrics.deployments += 1;

    const deployResult = this.deployToInactive(version, migrations);
    if (!deployResult.success) {
      metrics.failedDeployments += 1;
      return { success: false, step: 'deploy', error: 'Deploy to inactive failed' };
    }

    if (!skipSmokeTests) {
      const smokeResult = this.runSmokeTests();
      if (!smokeResult.passed) {
        this.database.rollbackLastMigration();
        metrics.failedDeployments += 1;
        return {
          success: false,
          step: 'smoke-tests',
          error: 'Smoke tests failed — zero user impact',
          smokeResults: smokeResult,
        };
      }
    }

    const switchResult = this.switchTraffic();
    if (!switchResult.success) {
      metrics.failedDeployments += 1;
      return { success: false, step: 'switch', error: 'Traffic switch failed' };
    }

    const activeServer = this.getActive();
    const healthCheck = activeServer.handleRequest('/api/health');

    if (healthCheck.status !== 200) {
      this.rollback();
      metrics.failedDeployments += 1;
      return {
        success: false,
        step: 'post-switch-health',
        error: 'Health check failed after switch — rolled back',
      };
    }

    const totalTime = Date.now() - startTime;
    metrics.successfulDeployments += 1;

    deploymentHistory.push({
      version,
      deployedAt: Date.now(),
      totalTimeMs: totalTime,
      downtimeMs: 0,
      success: true,
    });

    return {
      success: true,
      version,
      totalTimeMs: totalTime,
      downtimeMs: 0,
      activeEnvironment: this.activeColor,
      rollbackTarget: this.inactiveColor,
    };
  }

  simulateTraffic(numRequests = 100, endpoints = ['/api/users', '/api/health']) {
    const server = this.getActive();
    const results = {
      total: numRequests,
      successful: 0,
      failed: 0,
      errors: [],
    };

    for (let i = 0; i < numRequests; i += 1) {
      const endpoint = endpoints[Math.floor(Math.random() * endpoints.length)];
      const response = server.handleRequest(endpoint, {
        name: `User${i}`,
        email: `user${i}@example.com`,
      });

      if (response.status < 400) {
        results.successful += 1;
      } else {
        results.failed += 1;
        if (results.errors.length < 5) {
          results.errors.push(response.error);
        }
      }
    }

    return results;
  }

  getStatus() {
    const active = this.getActive();
    const inactive = this.getInactive();

    return {
      active: {
        color: this.activeColor,
        version: active.version,
        metrics: active.getMetrics(),
      },
      inactive: {
        color: this.inactiveColor,
        version: inactive.version,
        metrics: inactive.getMetrics(),
      },
      router: {
        current: this.router.getActiveEnvironment(),
        history: this.router.routingLog,
      },
      deploymentHistory,
    };
  }
}

// ── Traditional deploy comparison (DO NOT MODIFY) ───────────────────────────────

function simulateTraditionalDeploy(newVersion, migrations = []) {
  const db = new Database();
  const server = new AppServer('prod-server', 'v2.3.0', db);

  if (migrations.length > 0) {
    db.runMigration(newVersion, migrations);
  }

  server.version = newVersion;

  const traffic = { total: 10, successful: 0, failed: 0, errors: [] };

  for (let i = 0; i < traffic.total; i += 1) {
    const response = server.handleRequest('/api/users/create', {
      name: `User${i}`,
      email: `user${i}@example.com`,
    });

    if (response.status < 400) {
      traffic.successful += 1;
    } else {
      traffic.failed += 1;
      if (traffic.errors.length < 3) {
        traffic.errors.push(response.error);
      }
    }
  }

  return {
    success: false,
    rollbackPossible: false,
    estimatedDowntimeMinutes: 45,
    ...traffic,
  };
}

module.exports = {
  AppServer,
  Database,
  Router,
  BlueGreenDeployer,
  metrics,
  resetMetrics,
  deploymentHistory,
  simulateTraditionalDeploy,
};
