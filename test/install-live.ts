/**
 * Runs each tool's real official installer, exactly as setup does, and checks the tool works afterwards.
 * CI runs it on macOS, Linux and Windows. Locally it skips tools that are already installed.
 * Tools not offered on this platform are skipped.
 */
import { isInstalled, runInstaller } from '../src/setup';
import { tools, type Platform } from '../src/upstreams';

let failed = 0;
for (const u of tools()) {
  const cmd = u.install?.[process.platform as Platform];
  // Tools for a plugin this setup does not install (and a minutes-long cargo build) are not run here.
  const skip = !cmd ? 'not on this platform' : u.forPlugin ? `optional, for ${u.forPlugin}` : (await isInstalled(u)) ? 'already installed' : '';
  if (skip) {
    console.log(`${u.id}: skipped, ${skip}`);
    continue;
  }
  const r = await runInstaller(cmd!);
  const ok = await isInstalled(u);
  console.log(`${u.id}: ${ok ? 'installed and runs' : 'FAILED'}`);
  if (!ok) {
    failed++;
    console.log(r.output.split('\n').slice(-20).join('\n'));
  }
}
process.exit(failed ? 1 : 0);
