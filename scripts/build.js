// src/*.js를 이어 붙여 dist/backend.js·dist/frontend.js를 만든다(의존성 없음).
// dist/runtime.js(React·JSX 변환·아이콘·Tailwind)는 bun build로 묶는다. 컴포넌트가 처음 나올 때만 불러온다.
// 실행: 이 폴더(extension)에서 node scripts/build.js  (runtime은 bun이 PATH에 있을 때만 다시 묶음)
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const join = async (names) =>
  (await Promise.all(names.map((n) => readFile(`src/${n}.js`, 'utf8'))))
    .map((s) => s.replace(/^import [^;]*? from '\.\/[^']*';\r?\n/gms, ''))
    .join('\n');

await mkdir('dist', { recursive: true });
await writeFile('dist/backend.js', await join(['core', 'studio', 'studio-service', 'story', 'story-service', 'service', 'backend']));
await writeFile('dist/frontend.js', await join(['core', 'studio-ui', 'viewers-ui', 'story', 'story-ui', 'frontend']));
console.log('built dist/backend.js, dist/frontend.js');

if (process.argv.includes('--runtime')) {
  const r = spawnSync('bun', ['build', 'src/runtime/runtime.js', '--outfile', 'dist/runtime.js', '--target', 'browser', '--format', 'esm', '--minify',
    '--define', 'process.env.NODE_ENV="production"'], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
  console.log('built dist/runtime.js');
}
