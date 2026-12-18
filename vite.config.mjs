import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// 개발 때도 배포본처럼 만든 파일을 file:// 로 연다 (증빙 미리보기 file: 이미지가 http 화면에선 막힘)
export default defineConfig({
  root: fileURLToPath(new URL('src/ui', import.meta.url)),
  base: './',
  plugins: [react()],
  build: { outDir: '../../app/renderer', emptyOutDir: true, target: 'chrome130', modulePreload: false, chunkSizeWarningLimit: 1000 },
});
