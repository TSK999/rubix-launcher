// Local IPC transport only. The existing authenticated Connect runtime owns all commands.
import { desktopAvailable, native } from '../navidrome/api';
export async function startLocalConnect(userId: string, deviceId: string, receive: (value: unknown) => Promise<unknown>) {
  if (!desktopAvailable) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const off = await listen('rubix:local-command', async ({ payload }) => {
    try {
      const ack = await receive(payload);
      if (ack) await publishLocal('player_ack', ack);
    } catch { /* the remote controller receives no ACK, never a false success */ }
  });
  try { await native('local_connect_start', { userId, deviceId }); }
  catch { off(); return () => {}; }
  return async () => { off(); await native('local_connect_stop').catch(() => {}); };
}
export async function publishLocal(event: string, payload: unknown) {
  if (desktopAvailable) await native('local_connect_publish', { event, payload }).catch(() => {});
}
