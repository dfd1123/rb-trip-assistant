// 패키징 직전에 번들·최소화해서 app/ 으로 뽑는다 (리버스 엔지니어링 늦추기).
// write-builtin-key.js 다음에 돌려야 builtin-key.json 이 main 번들 안으로 박힌다.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const R = p => path.join(__dirname, '..', p);
const OUT = R('app');

fs.rmSync(OUT, { recursive: true, force: true });

const common = { bundle: true, minify: true, legalComments: 'none', logLevel: 'info' };

(async () => {
  // 메인 + engine/* 한 파일로. electron·electron-updater·js-yaml 은 공개 라이브러리라 숨길 게 없고
  // node_modules 에서 그대로 로드 (번들하면 네이티브/electron require 가 깨짐).
  await esbuild.build({
    ...common,
    entryPoints: [R('src/main.js')],
    outfile: path.join(OUT, 'main.js'),
    platform: 'node', format: 'cjs', target: 'node20',
    external: ['electron', 'electron-updater', 'js-yaml'],
  });

  // preload 은 contextBridge 로 따로 로드되니 별도 파일
  await esbuild.build({
    ...common,
    entryPoints: [R('src/preload.js')],
    outfile: path.join(OUT, 'preload.js'),
    platform: 'node', format: 'cjs', target: 'node20',
    external: ['electron'],
  });

  // 화면: React 앱 (src/ui → app/renderer)
  await (await import('vite')).build({ configFile: R('vite.config.mjs'), logLevel: 'warn' });

  console.log('[bundle] app/ 생성 완료 (main, preload, renderer 번들·최소화)');
})().catch(e => { console.error('[bundle] 실패:', e); process.exit(1); });
