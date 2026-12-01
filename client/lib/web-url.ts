export function webUrl(protocol: string, host: string, port: string, path: string) {
  if (!["http", "https"].includes(protocol) || !host.trim()) return "";
  try {
    const address = host.trim();
    if (/[\s/@?#\\]/.test(address) || address.includes("://")) return "";
    const bracketed = address.includes(":") && !address.startsWith("[") ? `[${address}]` : address;
    if (port && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)) return "";
    if (path && (!path.startsWith("/") || path.startsWith("//") || /[\r\n\\]/.test(path))) return "";
    const url = new URL(`${protocol}://${bracketed}${port ? `:${port}` : ""}${path || "/"}`);
    if (!url.hostname || url.username || url.password) return "";
    return url.href;
  } catch {
    return "";
  }
}
