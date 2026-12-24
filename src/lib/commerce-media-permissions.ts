// Commerce uses in-place navigation, so the document may outlive the first
// editor. Only grant the first-party document the ability to request audio.
// The browser still requires the user's permission when recording starts.
export function commerceRecordingPage(pathname:string) {
  return pathname==='/commerce'||(pathname.startsWith('/commerce/')&&!pathname.startsWith('/commerce/canvas-share/'));
}
