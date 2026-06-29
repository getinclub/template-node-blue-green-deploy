const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  BlueGreenDeployer,
  metrics,
  resetMetrics,
} = require('../blue_green_deploy');

describe('blue-green deployment', () => {
  beforeEach(() => {
    resetMetrics();
  });

  it('initial state has Blue as active production', () => {
    const deployer = new BlueGreenDeployer();
    const status = deployer.getStatus();

    assert.equal(status.active.color, 'blue');
    assert.equal(status.active.version, 'v2.3.0');
    assert.equal(status.router.current, 'blue');
  });

  it('deployToInactive updates only the inactive environment', () => {
    const deployer = new BlueGreenDeployer();

    deployer.deployToInactive('v2.4.0');

    assert.equal(deployer.blue.version, 'v2.3.0');
    assert.equal(deployer.green.version, 'v2.4.0');
    assert.equal(deployer.activeColor, 'blue');
  });

  it('smoke tests detect database incompatibility before traffic switch', () => {
    const deployer = new BlueGreenDeployer();

    deployer.deployToInactive('v2.5.0', [
      {
        type: 'add_column',
        table: 'users',
        column: 'required_field',
        dataType: 'VARCHAR',
        nullable: false,
      },
    ]);

    const smokeResult = deployer.runSmokeTests();

    assert.equal(smokeResult.passed, false);
    assert.ok(smokeResult.results.some((r) => !r.passed));
  });

  it('failed smoke tests leave traffic on Blue — zero user impact', () => {
    const deployer = new BlueGreenDeployer();

    deployer.deployToInactive('v2.5.0', [
      {
        type: 'add_column',
        table: 'users',
        column: 'required_field',
        dataType: 'VARCHAR',
        nullable: false,
      },
    ]);
    deployer.runSmokeTests();

    assert.equal(deployer.activeColor, 'blue');
    assert.equal(deployer.getActive().version, 'v2.3.0');
    assert.equal(deployer.router.getActiveEnvironment(), 'blue');
  });

  it('good migration passes smoke tests and switches traffic to Green', () => {
    const deployer = new BlueGreenDeployer();

    const result = deployer.deployNewVersion('v2.6.0', [
      {
        type: 'add_column',
        table: 'users',
        column: 'optional_field',
        dataType: 'VARCHAR',
        nullable: true,
      },
    ]);

    assert.equal(result.success, true);
    assert.equal(deployer.activeColor, 'green');
    assert.equal(deployer.getActive().version, 'v2.6.0');
    assert.equal(deployer.getInactive().version, 'v2.3.0');
    assert.equal(deployer.router.getActiveEnvironment(), 'green');
    assert.equal(deployer.inactiveColor, 'blue');
    assert.equal(metrics.successfulDeployments, 1);
  });

  it('rollback instantly switches back to the previous environment', () => {
    const deployer = new BlueGreenDeployer();

    deployer.deployNewVersion('v2.6.0', [
      {
        type: 'add_column',
        table: 'users',
        column: 'optional_field',
        dataType: 'VARCHAR',
        nullable: true,
      },
    ]);

    assert.equal(deployer.activeColor, 'green');
    assert.equal(deployer.getActive().version, 'v2.6.0');

    const rollbackResult = deployer.rollback();

    assert.equal(rollbackResult.success, true);
    assert.equal(deployer.activeColor, 'blue');
    assert.equal(deployer.getActive().version, 'v2.3.0');
    assert.equal(rollbackResult.downtimeMs, 0);
    assert.equal(metrics.rollbacks, 1);
  });

  it('zero errors on active environment during deployment', () => {
    const deployer = new BlueGreenDeployer();

    deployer.deployNewVersion('v2.7.0', []);

    assert.equal(deployer.getActive().version, 'v2.7.0');
    assert.equal(deployer.activeColor, 'green');

    const traffic = deployer.simulateTraffic(50);

    assert.equal(traffic.failed, 0);
    assert.equal(traffic.successful, 50);
  });

  it('deployNewVersion halts on bad NOT NULL migration without switching traffic', () => {
    const deployer = new BlueGreenDeployer();

    const result = deployer.deployNewVersion('v2.3.1', [
      {
        type: 'add_column',
        table: 'users',
        column: 'phone',
        dataType: 'VARCHAR',
        nullable: false,
      },
    ]);

    assert.equal(result.success, false);
    assert.equal(result.step, 'smoke-tests');
    assert.equal(deployer.activeColor, 'blue');
    assert.equal(deployer.getActive().version, 'v2.3.0');
    assert.equal(metrics.failedDeployments, 1);
  });
});
