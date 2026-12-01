// Record windows belong to the current workspace; changing them needs no server render.
export function pushWorkspaceView(path: string) {
  const basePath = (process.env.NEXT_PUBLIC_KASA_API_PATH ?? "").replace(/\/api\/v1$/, "");
  window.history.pushState(null, "", `${basePath}${path}`);
}
