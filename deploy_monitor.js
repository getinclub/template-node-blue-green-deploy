const {
  BlueGreenDeployer,
  resetMetrics,
  simulateTraditionalDeploy,
} = require('./blue_green_deploy');

function runDeployMonitor() {
  const lines = [
    '🔍 Blue-Green Deployment Monitor',
    '',
    '🔴 TRADITIONAL DEPLOY (what caused the 45-minute outage):',
  ];

  const traditional = simulateTraditionalDeploy('v2.3.1', [
    {
      type: 'add_column',
      table: 'users',
      column: 'phone',
      dataType: 'VARCHAR',
      nullable: false,
    },
  ]);

  lines.push(`   Successful requests: ${traditional.successful}/${traditional.total}`);
  lines.push(`   Failed requests: ${traditional.failed}/${traditional.total}`);
  if (traditional.errors.length > 0) {
    lines.push(`   Error: ${traditional.errors[0]}`);
  }
  lines.push('   Rollback possible: ❌ (migration incompatible with v2.3.0)');
  lines.push('   Estimated downtime: ~45 minutes');

  lines.push('');
  lines.push('🟢 BLUE-GREEN DEPLOY (same bad migration — caught in smoke tests):');

  resetMetrics();
  const deployer = new BlueGreenDeployer();

  const badDeploy = deployer.deployNewVersion('v2.3.1', [
    {
      type: 'add_column',
      table: 'users',
      column: 'phone',
      dataType: 'VARCHAR',
      nullable: false,
    },
  ]);

  lines.push(`   Deployment succeeded: ${badDeploy.success ? 'YES' : 'NO (safely halted)'}`);
  lines.push(`   Failed at step: ${badDeploy.step || 'n/a'}`);
  lines.push(`   Active environment: ${deployer.activeColor.toUpperCase()} (${deployer.getActive().version})`);
  lines.push(`   User impact: ZERO (traffic never switched)`);

  lines.push('');
  lines.push('🟢 BLUE-GREEN DEPLOY (fixed nullable migration):');

  const goodDeploy = deployer.deployNewVersion('v2.3.2', [
    {
      type: 'add_column',
      table: 'users',
      column: 'phone',
      dataType: 'VARCHAR',
      nullable: true,
    },
  ]);

  if (goodDeploy.success) {
    const traffic = deployer.simulateTraffic(20);
    lines.push(`   Traffic switched to: ${deployer.activeColor.toUpperCase()} (${goodDeploy.version})`);
    lines.push(`   Rollback target: ${deployer.inactiveColor.toUpperCase()} (${deployer.getInactive().version})`);
    lines.push(`   Traffic after deploy: ${traffic.successful}/${traffic.total} successful`);
    lines.push(`   Downtime: ${goodDeploy.downtimeMs}ms`);
    lines.push('');
    lines.push('✅ ZERO-DOWNTIME DEPLOY ACTIVE:');
    lines.push('   Smoke tests gate traffic switch · instant rollback via router flip');
  } else {
    lines.push('   ❌ Fixed migration deploy failed — check deployToInactive and switchTraffic');
  }

  return lines.join('\n');
}

if (require.main === module) {
  console.log(runDeployMonitor());
}

module.exports = { runDeployMonitor };
