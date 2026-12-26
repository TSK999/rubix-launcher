export const webOrigin = () => window.location.protocol === "file:"
  ? (import.meta.env.VITE_RUBIX_WEB_ORIGIN || "https://rubixlauncher.lovable.app")
  : window.location.origin;
