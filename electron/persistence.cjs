// Pin the original product identity and copy whole Chromium profiles, never LevelDB rows.
const fs = require('node:fs');
const path = require('node:path');
const PRODUCT = 'RUBIX Launcher';
const LEGACY_NAMES = ['rubix-launcher', 'vite_react_shadcn_ts', 'Rubix Launcher'];
const hasProfile = dir => ['Local Storage', 'IndexedDB'].some(name => fs.existsSync(path.join(dir, name)));
const exclude = new Set(['clip-buffer', 'clips-out', 'Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'SingletonLock', 'SingletonCookie', 'SingletonSocket']);
function copyProfile(from, to) {
  fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false, filter: file => !exclude.has(path.basename(file)) && !fs.lstatSync(file).isSymbolicLink() });
}
function initialize(app, log = console) {
  const root = app.getPath('appData');
  const canonical = path.join(root, PRODUCT);
  const oldDefault = app.getPath('userData');
  app.setName(PRODUCT);
  app.setAppUserModelId?.('com.rubix.launcher');
  const candidates = [...new Set([oldDefault, ...LEGACY_NAMES.map(n => path.join(root, n))])]
    .filter(p => p.toLowerCase() !== canonical.toLowerCase() && hasProfile(p));
  // An existing destination is never overwritten or merged. Ambiguous sources need human recovery.
  if (!hasProfile(canonical) && candidates.length === 1) {
    const source = candidates[0];
    const backup = path.join(root, 'RUBIX Launcher Backups', `pre-1.9.1-${Date.now()}`);
    try {
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    copyProfile(source, backup);
    const staging = canonical + '.migration-staging';
    if (fs.existsSync(staging)) fs.renameSync(staging, staging + '.interrupted-' + Date.now());
    copyProfile(source, staging);
    fs.writeFileSync(path.join(staging, 'rubix-storage-migration.json'), JSON.stringify({ schema: 1, version: '1.9.1', source, backup, completed: true }));
    if (fs.existsSync(canonical)) fs.renameSync(canonical, canonical + ".pre-recovery-" + Date.now());
    fs.renameSync(staging, canonical);
    log.info('Recovered legacy desktop profile; source preserved:', source);
    } catch (error) {
      // Continue using the known legacy profile, not an empty canonical destination.
      app.setPath('userData', source);
      log.warn('Profile recovery interrupted; using original profile without resetting it:', source, error.message);
      return source;
    }
  } else if (candidates.length) {
    log.warn('Legacy profiles preserved; automatic merge refused:', candidates);
    if (!hasProfile(canonical) && hasProfile(oldDefault)) { app.setPath('userData', oldDefault); return oldDefault; }
  }
  app.setPath('userData', canonical);
  return canonical;
}
async function backup(app, session, log = console) {
  const profile = app.getPath('userData');
  const marker = path.join(profile, 'rubix-backup-1.9.1.json');
  if (fs.existsSync(marker)) return;
  await session.defaultSession.flushStorageData();
  const destination = path.join(app.getPath('appData'), 'RUBIX Launcher Backups', `profile-1.9.1-${Date.now()}`);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  await fs.promises.cp(profile, destination, { recursive: true, filter: file => !exclude.has(path.basename(file)) && !fs.lstatSync(file).isSymbolicLink() });
  fs.writeFileSync(marker, JSON.stringify({ schema: 1, destination, version: '1.9.1' }));
  log.info('Desktop profile backup:', destination);
}
module.exports = { initialize, backup, hasProfile, PRODUCT };
