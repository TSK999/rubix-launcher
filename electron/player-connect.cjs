// Local IPC credentials never leave the main process. The peer endpoint is
// discovered only in a fixed, per-user file created by the Player integration.
const { app, ipcMain } = require('electron');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
module.exports = (getWindow, registrar = ipcMain) => {
  let socket = null;
  const close = () => { socket?.destroy(); socket = null; };
  const trusted = e => getWindow() && e.sender === getWindow().webContents;
  const emit = value => { const w = getWindow(); if (w && !w.isDestroyed()) w.webContents.send('console:player-local-event', value); };
  registrar.handle('console:player-local-connect', async (e, userId) => {
    if (!trusted(e) || typeof userId !== 'string' || !/^[a-f0-9-]{36}$/i.test(userId)) return { ok: false };
    close();
    let peer;
    try {
      const root = process.platform === 'win32' ? process.env.LOCALAPPDATA : path.join(app.getPath('home'), '.local', 'share');
      const file = path.join(root, 'Rubix', 'Connect', 'player.json');
      if (fs.statSync(file).size > 4096) throw Error();
      peer = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (peer.userId !== userId || !Number.isInteger(peer.port) || peer.port < 1024 || peer.port > 65535 || !/^[a-f0-9]{64}$/i.test(peer.token)) throw Error();
    } catch { return { ok: false, error: 'Local Player integration is not available.' }; }
    return new Promise(resolve => {
      const connection = net.createConnection({ host: '127.0.0.1', port: peer.port });
      socket = connection;
      let buffer = '', ready = false, settled = false;
      const finish = value => { if (!settled) { settled = true; resolve(value); } };
      const timer = setTimeout(() => { if (!ready) { finish({ ok: false, error: 'Local Player did not authenticate.' }); connection.destroy(); } }, 3000);
      connection.on('connect', () => connection.write(JSON.stringify({ type: 'auth', token: peer.token, userId }) + '\n'));
      connection.on('data', data => {
        buffer += data.toString('utf8');
        if (Buffer.byteLength(buffer) > 1024 * 1024) return connection.destroy();
        let n;
        while ((n = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, n); buffer = buffer.slice(n + 1);
          try {
            const event = JSON.parse(line);
            if (!ready) {
              if (event.type !== 'ready') return connection.destroy();
              ready = true; clearTimeout(timer); finish({ ok: true, deviceId: event.deviceId });
            } else if (['player_state', 'player_progress', 'player_ack', 'player_library'].includes(event.type)) emit(event);
          } catch { connection.destroy(); }
        }
      });
      connection.on('error', () => finish({ ok: false, error: 'Local Player connection unavailable.' }));
      connection.on('close', () => { clearTimeout(timer); if (socket === connection) { socket = null; emit({ type: 'offline' }); } finish({ ok: false }); });
    });
  });
  registrar.handle('console:player-local-send', (e, command) => {
    if (!trusted(e) || !socket || socket.destroyed || !command || command.version !== 1 || Buffer.byteLength(JSON.stringify(command)) > 240000) return { ok: false };
    socket.write(JSON.stringify({ type: 'player_command', payload: command }) + '\n');
    return { ok: true };
  });
  registrar.handle('console:player-local-disconnect', e => { if (!trusted(e)) return { ok: false }; close(); return { ok: true }; });
  app.on('before-quit', close);
};
