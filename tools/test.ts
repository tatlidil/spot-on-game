// npm test → type check, every challenge check, the circle lab check and the end-to-end run at three phone sizes.
// Needs the dev server on :5410 (npm run dev). Stops at the first failure.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';

const run = (label: string, cmd: string, args: string[]) => {
  process.stdout.write(`${label} … `);
  try {
    execFileSync(cmd, args, { stdio: 'pipe' });
    console.log('ok');
  } catch (e) {
    const err = e as { stdout?: Buffer; stderr?: Buffer };
    console.log('FAIL');
    console.log(String(err.stdout ?? '') + String(err.stderr ?? ''));
    process.exit(1);
  }
};

mkdirSync('tools/out', { recursive: true }); // screenshots from the checks land here (git-ignored)
run('tsc', 'npx', ['tsc', '--noEmit']);
for (const f of readdirSync('tools/checks').filter((f) => !f.startsWith('_')).sort()) run(`check ${f}`, 'node', [`tools/checks/${f}`]);
run('lab circle', 'node', ['tools/labcheck-circle.ts']);
for (const [w, h] of [[390, 844], [375, 667], [430, 932]]) run(`e2e ${w}x${h}`, 'node', ['tools/e2e.ts', String(w), String(h)]);
console.log('ALL OK');
