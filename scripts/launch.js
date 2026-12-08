const { spawn, execFileSync } = require('child_process');
const path = require('path');

const electronBinary = require('electron');
const projectRoot = path.join(__dirname, '..');

function killExistingAppProcesses() {
  if (process.platform !== 'win32') return;
  try {
    const escapedExe = electronBinary.replace(/'/g, "''");
    const psScript = [
      `$target = '${escapedExe}';`,
      `$procs = Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" | Where-Object { $_.ExecutablePath -eq $target };`,
      `if ($procs) {`,
      `  $pids = $procs | Select-Object -ExpandProperty ProcessId;`,
      `  foreach ($p in $pids) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }`,
      `  Write-Output ("KILLED:" + ($pids -join ","));`,
      `}`,
    ].join(' ');

    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { encoding: 'utf8', windowsHide: true }
    ).trim();

    if (out.startsWith('KILLED:')) {
      const pids = out.replace('KILLED:', '');
      console.log(`[AI Shorts Studio] 기존 실행 프로세스(PID: ${pids}) 종료 완료. 새로 실행합니다...`);
      // Brief pause so Windows releases file/cache locks cleanly
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  } catch (err) {
    console.warn('[AI Shorts Studio] 기존 프로세스 확인 중 경고:', err.message);
  }
}

killExistingAppProcesses();

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronBinary, ['.'], {
  cwd: projectRoot,
  env,
  stdio: 'inherit',
  windowsHide: false,
});

child.on('close', (code) => {
  process.exit(code ?? 0);
});
