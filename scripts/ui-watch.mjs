// 개발용: 화면(src/ui)을 고칠 때마다 app/renderer 로 다시 만들고 앱에 알린다. main.js 가 띄우고, 앱이 꺼지면 같이 끝남.
// 앱 안의 node 는 Vite 가 요구하는 버전보다 낮아서 따로 도는 node 로 실행한다.
import { build } from 'vite';
import { fileURLToPath } from 'node:url';

process.on('disconnect', () => process.exit(0));
const watcher = await build({ configFile: fileURLToPath(new URL('../vite.config.mjs', import.meta.url)), logLevel: 'warn', build: { watch: {} } });
watcher.on('event', e => {
  if (e.result) e.result.close();
  if (e.code === 'ERROR') console.error('[dev] 화면 빌드 실패:', e.error.message);
  if (e.code === 'BUNDLE_END' || e.code === 'ERROR') process.send?.(e.code === 'ERROR' ? 'error' : 'ok');
});
