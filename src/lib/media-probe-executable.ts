const PACKAGED_FFPROBE_EXECUTABLE = process.platform === 'win32'
  ? 'runtime-tools\\ffprobe.exe'
  : 'runtime-tools/ffprobe';
const DEVELOPMENT_FFPROBE_EXECUTABLE = process.platform === 'win32'
  ? 'node_modules\\ffprobe-static\\bin\\win32\\x64\\ffprobe.exe'
  : process.platform === 'darwin'
    ? `node_modules/ffprobe-static/bin/darwin/${process.arch}/ffprobe`
    : `node_modules/ffprobe-static/bin/linux/${process.arch}/ffprobe`;

export function ffprobeExecutable() {
  const configured = process.env.FFPROBE_PATH?.trim();
  if (configured) return configured;
  return process.env.NODE_ENV === 'production'
    ? PACKAGED_FFPROBE_EXECUTABLE
    : DEVELOPMENT_FFPROBE_EXECUTABLE;
}
