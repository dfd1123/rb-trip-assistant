'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  /** 개발 중: 엔진 코드가 바뀌어 앱을 다시 켜야 할 때 알림 */
  onDevStale: fn => ipcRenderer.on('dev-stale', () => fn()),
  /** 지출 품의 매달 알림을 눌렀을 때: 그 알림(id)의 품의를 다시 쓰기 */
  onPuiRemind: fn => ipcRenderer.on('pui-remind', (_e, id) => fn(id)),
  /** 내장한 결재 문서를 처리했을 수 있음 → 미결 목록 다시 읽기 */
  onReviewChanged: fn => ipcRenderer.on('review-changed', (_e, closed) => fn(closed)),
  /** 내장한 결재 문서가 로그아웃됨 (오래 안 써서 그룹웨어가 로그아웃) */
  onReviewLogout: fn => ipcRenderer.on('review-logout', () => fn()),
  /** 새 결재 알림을 눌렀을 때: 그 문서(id, 여러 건이면 '')를 보여 줌 */
  onReviewOpen: fn => ipcRenderer.on('review-open', (_e, id) => fn(id)),
  onReviewProgress: fn => ipcRenderer.on('review-progress', (_e, d) => fn(d)),
  /** route: '/api/...', body: object → data (실패 시 throw) */
  call: async (route, body) => {
    const r = await ipcRenderer.invoke('api', route, body);
    if (!r.ok) throw new Error(r.error);
    return r.data;
  },
  /** 끌어다 놓은 File → 실제 파일 경로 */
  pathForFile: f => webUtils.getPathForFile(f),
});
