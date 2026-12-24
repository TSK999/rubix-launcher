// Platform seam for native game services. Console Mode's IPC layer only knows this contract
// ({ available, request, on, stop }); each platform supplies its own implementation.
const none = { available: false, on() {}, stop() {}, request: async () => ({ ok: false, error: 'Requires Windows desktop.' }) };
module.exports = function createNativeService() {
  if (process.platform === 'win32') return require('./windows-service.cjs')();
  return none;
};
