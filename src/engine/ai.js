'use strict';
const { RECEIPT_KINDS } = require('./rules');
// 개인 API 키로 문장 작성 (Claude / OpenAI / Gemini). 키가 없거나 실패하면 호출한 쪽이 템플릿으로 대체한다.
// 금액은 AI 에게 맡기지 않는다 — 항상 규정(quick.computeExpenses)으로 계산.

const R = require('./rules');

const PROVIDERS = {
  anthropic: { label: 'Claude', model: 'claude-sonnet-5-5' },   // 결재 검토도 이 모델로 해서 Haiku 는 판단이 모자람
  openai: { label: 'ChatGPT', model: 'gpt-4o-mini' },
  gemini: { label: 'Gemini', model: 'gemini-3.5-flash-lite', fallback: ['gemini-flash-lite-latest'] },   // 3.8-flash 는 무료 티어에서 503 잦음, 3.5-flash 는 생각이 길어 45초 초과
  claude_cli: { label: 'Claude Code (이 PC에 설치된 CLI · 키 없이)', model: 'sonnet', cli: true },   // 그 PC에 claude 가 설치·로그인돼 있어야 함. 사용량은 그 사람 Claude 플랜에서
};

// ---------- Claude Code CLI (claude -p) ----------
// 앱(GUI)으로 켜면 터미널의 PATH 를 못 받는다(맥 Finder·Dock, 윈도우 바로가기) → PATH 외에 설치기가 넣는 자리도 찾는다
function claudeCandidates(platform = process.platform, env = process.env, home = require('os').homedir()) {
  const path = require('path')[platform === 'win32' ? 'win32' : 'posix'];
  const names = platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const dirs = [...String(env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':').filter(Boolean),
    path.join(home, '.local', 'bin'),                                     // 공식 설치기 (맥·리눅스·윈도우)
    path.join(home, '.claude', 'local'),                                  // 예전 로컬 설치
    ...(platform === 'win32' ? [env.APPDATA && path.join(env.APPDATA, 'npm')]   // npm i -g
      : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', path.join(home, '.npm-global', 'bin'), path.join(home, '.volta', 'bin')])].filter(Boolean);
  return [...new Set(dirs)].flatMap(d => names.map(n => path.join(d, n)));
}
let claudeBin = null;
function findClaude() {
  const fs = require('fs');
  if (claudeBin && fs.existsSync(claudeBin)) return claudeBin;
  claudeBin = claudeCandidates().find(f => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } }) || null;
  if (!claudeBin && process.platform !== 'win32') {   // nvm 같은 곳: 로그인 셸에 물어봄
    try { claudeBin = require('child_process').execFileSync(process.env.SHELL || '/bin/sh', ['-lc', 'command -v claude'], { timeout: 5000, encoding: 'utf8' }).split('\n').map(s => s.trim()).filter(s => s.startsWith('/')).pop() || null; } catch (e) { claudeBin = null; }   // alias 줄은 거름
  }
  return claudeBin;
}
/** claude -p 로 한 번 묻기. 프롬프트는 stdin 으로 (윈도우 명령줄 길이·따옴표 문제 없음). files 가 있으면 임시 폴더에 쓰고 Read 도구로만 읽게 한다.
 *  사용자 설정(~/.claude 의 훅·플러그인·CLAUDE.md)은 안 읽음 — 답 모양이 바뀌면 JSON 을 못 읽는다. 로그인 정보는 그대로 씀 */
async function claudeCli(prompt, { model, files = [], timeoutMs = 120000 } = {}) {
  const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
  const bin = findClaude();
  if (!bin) throw new Error('이 PC에서 Claude Code(claude)를 못 찾았어요. claude.com/claude-code 에서 설치하고 터미널에서 claude 를 한 번 실행해 로그인해 주세요.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-claude-'));
  try {
    const ext = m => ({ 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[m] || 'bin');
    const paths = files.map((f, i) => { const p = path.join(dir, `file${i + 1}.${ext(f.mime)}`); fs.writeFileSync(p, Buffer.from(f.data, 'base64')); return p; });
    const input = paths.length ? `첨부 파일:\n${paths.map((p, i) => files[i].label ? `${files[i].label}: ${p}` : p).join('\n')}\n먼저 Read 도구로 첨부 파일을 모두 읽은 뒤 아래 요청에 답해.\n\n${prompt}` : prompt;
    const args = ['-p', '--output-format', 'json', '--model', /^[\w.\-\[\]]+$/.test(model || '') ? model : PROVIDERS.claude_cli.model,
      '--tools', paths.length ? 'Read' : '', ...(paths.length ? ['--allowedTools', 'Read'] : []),
      '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence',
      '--system-prompt', 'Answer exactly in the format the request asks for. No greetings, no explanations.'];
    // 윈도우 npm 설치(claude.cmd)는 셸로만 실행된다 → 인자를 직접 따옴표로 (빈 값 "" 이 사라지지 않게. 인자에 따옴표는 없음)
    const shell = /\.cmd$/i.test(bin);
    const out = await new Promise((resolve, reject) => {
      // npm 으로 깐 claude 는 '#!/usr/bin/env node' 스크립트: 로그인 셸에서 찾았어도 앱(독·파인더)의 PATH 엔 node 가 없어 127 로 죽었음 → 실제 파일이 있는 폴더(node 도 거기 있음)를 PATH 앞에
      const env = { ...process.env }, pk = Object.keys(env).find(k => k.toUpperCase() === 'PATH') || 'PATH';   // 윈도우는 'Path' — env.PATH 로 넣으면 원래 Path 가 버려져 node 를 못 찾음
      try { env[pk] = `${path.dirname(fs.realpathSync(bin))}${path.delimiter}${env[pk] || ''}`; } catch (e) { /* 그대로 */ }
      const cp = spawn(shell ? `"${bin}"` : bin, shell ? args.map(a => `"${a}"`) : args, { cwd: dir, shell, windowsHide: true, env });
      let so = '', se = '';
      const kill = () => { if (shell && process.platform === 'win32') { try { require('child_process').spawn('taskkill', ['/pid', String(cp.pid), '/T', '/F'], { windowsHide: true }); return; } catch (e) { /* 아래 */ } } cp.kill(); };   // 셸로 띄운 claude.cmd 는 cmd.exe 만 죽고 node 가 남아 임시 폴더를 못 지웠음
      const t = setTimeout(() => { kill(); reject(Object.assign(new Error(`Claude Code 응답이 ${Math.round(timeoutMs / 1000)}초 안에 안 왔어요. 잠시 뒤 다시 눌러 주세요.`), { timeout: true })); }, timeoutMs);
      cp.stdout.on('data', d => { so += d; }); cp.stderr.on('data', d => { se += d; });
      cp.on('error', e => { clearTimeout(t); reject(new Error(`Claude Code 를 실행하지 못했어요: ${e.message}`)); });
      cp.on('close', code => { clearTimeout(t); resolve({ code, so, se }); });
      cp.stdin.on('error', () => {});   // claude 가 입력을 안 읽고 먼저 끝나면 EPIPE — 결과는 close 에서 봄 (안 잡으면 main 프로세스 오류 창)
      cp.stdin.end(input);
    });
    let j = null; try { j = JSON.parse(out.so.trim().split('\n').pop()); } catch (e) { /* JSON 이 아님 */ }
    const why = String((j && j.result) || out.se || out.so || '').trim().slice(0, 300);
    if (!j || j.is_error || j.subtype !== 'success') {
      if (/log ?in|logged|auth|credential|\/login/i.test(why)) throw new Error('Claude Code 로그인이 필요해요. 터미널에서 claude 를 한 번 실행해 로그인해 주세요.');
      throw new Error(`Claude Code 호출 실패${out.code ? ` (종료 코드 ${out.code})` : ''}: ${why || '응답 없음'}`);
    }
    return String(j.result || '');
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 임시 폴더 */ } }
}

// AI 답의 숫자: 글자 속 '첫 번째 수'만 ("1 SET (2EA)" → 1, "1,460,000 (VAT 146,000)" → 1460000). 숫자를 전부 이어 붙이면 12·1460000146000 이 됐음
const firstNum = v => typeof v === 'number' ? v : (m => m ? Number(m[0].replace(/,/g, '')) : NaN)(/-?\d[\d,]*(?:\.\d+)?/.exec(String(v ?? '')));
/** AI 답의 JSON: ```json 블록 → 답 전체 → 가장 바깥 [..]·{..} 순으로 (맺음말에 괄호가 있거나 배열 대신 객체 하나로 답해도) */
function jsonOf(text, want = '{') {   // want: 기대하는 모양 먼저 ('{' 객체 / '[' 배열) — 반대 모양 조각(객체 안의 배열)을 집지 않게
  const t = String(text || ''), fence = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(t), arr = (/\[[\s\S]*\]/.exec(t) || [])[0], obj = (/\{[\s\S]*\}/.exec(t) || [])[0];
  for (const c of [fence && fence[1], t, ...(want === '[' ? [arr, obj] : [obj, arr])]) { if (!c) continue; try { return JSON.parse(c.trim()); } catch (e) { /* 다음 */ } }
  throw new Error('json');
}
const qtyOf = v => Math.round((firstNum(v) || 0) * 1000) / 1000;   // 수량은 소수 가능 (1.5m) — 반올림하지 않음

/** Gemini 답 글자. 차단·안전 중단이면 content 가 없음 */
function geminiText(j) {
  const c = j && j.candidates && j.candidates[0], parts = c && c.content && c.content.parts;
  if (parts) return parts.map(x => x.text || '').join('');
  const why = (j && j.promptFeedback && j.promptFeedback.blockReason) || (c && c.finishReason) || '빈 응답';
  throw new Error(`Gemini 가 답을 주지 않았어요 (${why}). 내용을 바꾸거나 잠시 뒤 다시 해 주세요.`);
}
// Gemini 무료 등급은 분당 15회. 요청 시작을 5초 간격 이상으로 벌려 분당 12회를 넘지 않게 (설정에서 유료 키라고 하면 안 벌림)
let nextGemini = 0;
const geminiTurn = () => { const at = Math.max(Date.now(), nextGemini); nextGemini = at + 5000; return new Promise(r => setTimeout(r, at - Date.now())); };
async function post(url, headers, body, timeoutMs = 45000) {
  // 503(혼잡)·429(한도)·529 는 잠깐 뒤 다시 (최대 3회: 2초, 5초 간격)
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
      const json = await res.json().catch(e => { if (e && e.name === 'AbortError') throw e; return {}; });   // 본문 읽다 시간 초과도 시간 초과로
      if (res.ok) return json;
      const daily = res.status === 429 && /per day/i.test(JSON.stringify(json));   // 하루 한도는 다시 보내도 안 풀리고 요청만 더 씀
      if (daily) throw new Error('Gemini 하루 무료 한도(500회)를 다 썼어요. 미국 서부 자정(한국 오후 4~5시)에 풀려요. 설정에서 다른 AI 나 결제한 키를 쓸 수 있어요.');
      if ([429, 500, 502, 503, 504, 529].includes(res.status) && attempt < 2) { await new Promise(r => setTimeout(r, [2000, 5000][attempt])); continue; }
      const msg = (json.error && (json.error.message || json.error.type)) || res.statusText;
      throw new Error(`AI 호출 실패 (${res.status}): ${msg}${res.status === 404 ? ' — 설정에서 모델 이름을 확인해 주세요.' : ''}`);
    } catch (e) {
      // 시간 초과는 "This operation was aborted"(영어)로만 떠서 사용자가 뭔지 몰랐음 → 한글로, 다른 모델로 다시 시도할 수 있게 표시
      if (e && e.name === 'AbortError') throw Object.assign(new Error(`AI 응답이 ${Math.round(timeoutMs / 1000)}초 안에 안 왔어요. 잠시 뒤 다시 눌러 주세요.`), { timeout: true });
      throw e;
    } finally { clearTimeout(t); }
  }
}

/** @returns {Promise<string>} 모델 답변 텍스트 */
async function complete({ provider, model, key, paid }, prompt) {
  if (provider === 'claude_cli') return claudeCli(prompt, { model });
  const p = PROVIDERS[provider];
  if (!p || !key) throw new Error('AI 키가 설정되지 않았습니다.');
  model = model || p.model;
  if (provider === 'anthropic') {
    const j = await post('https://api.anthropic.com/v1/messages',
      { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      { model, max_tokens: 8000, messages: [{ role: 'user', content: prompt }] });
    if (j.stop_reason === 'max_tokens') throw new Error('AI 답이 너무 길어 잘렸어요. 내용을 나눠 다시 해 주세요.');
    return (j.content || []).map(c => c.text || '').join('');
  }
  if (provider === 'openai') {
    const j = await post('https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${key}` },
      { model, messages: [{ role: 'user', content: prompt }] });
    return j.choices[0].message.content;
  }
  // 혼잡(503)·시간 초과면 가벼운 모델로 한 번 더
  const models = [model, ...(p.fallback || []).filter(m => m !== model)];
  let last;
  for (const m of models) {
    try {
      if (!paid) await geminiTurn();
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`,
        { 'x-goog-api-key': key }, { contents: [{ parts: [{ text: prompt }] }] });
      return geminiText(j);
    } catch (e) { last = e; if (!e.timeout && !/\((?:429|500|502|503|504)\)|aborted/.test(e.message)) throw e; }
  }
  throw last;
}

/** 파일과 함께 묻기. files: [{ mime, data(base64), label? }]. Gemini·Claude·OpenAI 모두 이미지·PDF */
// Claude 는 이미지가 20장을 넘으면 한 변 2000px 까지만 받음 (어차피 1568px 로 줄여 봄). 큰 사진은 미리 줄임
function fitImage(f) {
  if (f.mime === 'application/pdf') return f;
  try {
    const img = require('electron').nativeImage.createFromBuffer(Buffer.from(f.data, 'base64')), { width, height } = img.getSize(), k = 1568 / Math.max(width, height);
    if (!(k < 1)) return f;
    return { ...f, mime: 'image/jpeg', data: img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' }).toJPEG(90).toString('base64') };
  } catch { return f; }   // electron 밖(시험)이나 못 여는 그림은 그대로
}
async function completeWithFiles({ provider, model, key, paid }, prompt, files, { timeoutMs = 90000, maxTokens = 8000, head = '' } = {}) {
  // head: 요청마다 같은 앞부분(지시·검토 기준). Claude 에선 캐시해 두고 다시 읽을 때 1/20 값
  if (head && provider !== 'anthropic') { prompt = head + prompt; head = ''; }
  if (provider === 'claude_cli') return claudeCli(prompt, { model, files, timeoutMs: Math.max(timeoutMs, 180000) });
  const withLabel = (f, part, text) => f.label ? [text(f.label), part] : [part];
  const p = PROVIDERS[provider];
  if (!p || !key) throw new Error('AI 키가 설정되지 않았습니다.');
  model = model || p.model;
  if (provider === 'anthropic') {
    const blocks = files.map(fitImage).flatMap(f => withLabel(f, f.mime === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: f.mime, data: f.data } }
      : { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.data } }, text => ({ type: 'text', text })));
    const j = await post('https://api.anthropic.com/v1/messages', { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      { model, max_tokens: maxTokens, messages: [{ role: 'user', content: [...(head ? [{ type: 'text', text: head, cache_control: { type: 'ephemeral' } }] : []), ...blocks, { type: 'text', text: prompt }] }] }, timeoutMs);
    if (j.stop_reason === 'max_tokens') throw new Error('AI 답이 너무 길어 잘렸어요 (영수증이 아주 많은 파일). 파일을 나눠 다시 해 주세요.');
    return (j.content || []).map(c => c.text || '').join('');
  }
  if (provider === 'openai') {
    const part = f => f.mime === 'application/pdf' ? { type: 'file', file: { filename: `${f.label || 'file'}.pdf`, file_data: `data:${f.mime};base64,${f.data}` } } : { type: 'image_url', image_url: { url: `data:${f.mime};base64,${f.data}` } };
    const j = await post('https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${key}` },
      { model, ...(/^gpt-4/.test(model) ? { temperature: 0 } : {}), messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, ...files.flatMap(f => withLabel(f, part(f), text => ({ type: 'text', text })))] }] }, timeoutMs);   // 추론 모델(gpt-5 이후)은 temperature 를 안 받음
    return j.choices[0].message.content;
  }
  const models = [model, ...(p.fallback || []).filter(m => m !== model)];
  let last;
  for (const m of models) {
    try {
      if (!paid) await geminiTurn();
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, { 'x-goog-api-key': key },
        { contents: [{ parts: [...files.flatMap(f => withLabel(f, { inline_data: { mime_type: f.mime, data: f.data } }, text => ({ text }))), { text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }, timeoutMs);   // 같은 자료면 같은 답이 나오게
      return geminiText(j);
    } catch (e) { last = e; if (!e.timeout && !/\((?:429|500|502|503|504)\)|aborted/.test(e.message)) throw e; }
  }
  throw last;
}

/** 영수증·증빙 한 장(파일 하나)을 읽어 경비로 분류. 파일 하나에 영수증이 여러 장이면 여러 개.
 *  items: { key: '예산과목 이름' } → [{ item, amount, date, vendor, memo }] (영수증이 아니면 []) */
async function readReceipt(ai, file, items, period = '', rates = {}) {
  const list = Object.entries(items).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  const prompt = `이 파일은 회사 국내·해외 출장 정산에 붙일 영수증이나 증빙이야. 결제 내역을 읽어서 JSON 배열로만 답해.
각 항목: {"item": 예산과목 키, "kind": 무슨 결제인지 ${RECEIPT_KINDS.join('|')} 중 하나 (영수증의 업종·품목으로. 주유소=주유, 고속도로·하이패스=통행료, 주차장=주차, 택시·카카오T=택시), "amount": 결제 금액(원, 숫자만), "date": "YYYY-MM-DD" 또는 "", "time": 결제 시각 "HH:MM" 또는 "", "meal": 식대면 "조식"|"중식"|"석식", 아니면 "", "vendor": 가게·회사 이름, "people": 식대면 몇 명이 먹었는지 (숫자), 아니면 0, "memo": 무엇에 쓴 돈인지 10자 안팎. 식대는 인원과 끼니로 (예: "1인 조식", "2인 석식"), 숙박은 "숙박 1박", 교통은 "KTX 서울-부산" 식}
예산과목 키 (이 중 하나만):
${list}
규칙:
- 숙박(호텔·모텔·숙소) → domestic_lodging, 음식점·카페·편의점 식사 → meal, 주유·통행료·택시·버스·기차·KTX·주차 → domestic_transport. 해외면 overseas_* 나 airfare.
- travel_etc(기타)는 해외 로밍·여행자 보험뿐. 뭔지 모르겠다고 기타로 두지 마.
- 네이버페이·카카오페이 같은 간편결제 영수증은 품목이 없어. 상호명·시각·금액으로 판단해: 상호가 식당·주점·카페·편의점(GS25·CU·세븐일레븐)·키오스크·○○정·○○돈·○○집 같으면 meal, 호텔·모텔·료칸·펜션·여기어때·야놀자면 domestic_lodging. memo 에 "온라인 결제" 같은 말은 쓰지 마.
- 식대 끼니(meal)는 거래 시각으로: 10시 전 조식, 10~15시 중식, 15시 뒤 석식. memo 에도 같은 끼니를 써.
- 금액은 실제 결제한 총액(부가세 포함). 통화가 원이 아니면 원으로 바꾸지 말고 그 숫자를 넣고 "currency" 에 통화 코드(USD·JPY·EUR 등, 원이면 KRW). 금액을 못 읽으면 null (0 아님).
- 식대 인원(people): 영수증에 인원·메뉴 수량이 보이면 그걸로, 안 보이면 금액으로 짐작해 (회사 식대 기준 1인 한 끼: 조식 ${rates.breakfast || 8000}원·중식 ${rates.lunch || 15000}원·석식 ${rates.dinner || 15000}원). memo 의 "N인"도 같은 수로.
- date 는 실제 결제한 날(거래일시·승인일시·결제일). 출력일·발행일·주문번호 날짜와 다르면 결제한 날로.
- 한 파일에 영수증이 여러 장이면 각각 따로. 영수증·결제 내역이 아니면 [].
${period ? `- 출장 기간: ${period}` : ''}`;
  const text = await completeWithFiles(ai, prompt, [file]);
  let arr = []; try { arr = jsonOf(text, '['); } catch (e) { throw new Error('AI 답을 읽지 못했어요'); }
  if (arr && !Array.isArray(arr) && typeof arr === 'object') { const inner = Object.values(arr).filter(Array.isArray); if (inner.length === 1) arr = inner[0]; }   // {"receipts": [...]} 꼴
  if (!Array.isArray(arr)) arr = [arr];
  arr = arr.filter(r => r && typeof r === 'object');
  const cur = r => (c => /^[A-Z]{3}$/.test(c) ? c : 'KRW')(String(r.currency || '').trim().toUpperCase());
  return arr.map(r => ({ item: items[r.item] ? r.item : '', kind: RECEIPT_KINDS.includes(r.kind) ? r.kind : '', currency: cur(r),
    amount: (n => Number.isFinite(n) && n >= 0 ? Math.round(n) : '')(r.amount == null || r.amount === '' ? NaN : firstNum(r.amount)),   // 못 읽은 금액 '' (0원과 구별). 음수(취소·환불)도 '' — 절댓값이면 같은 금액이 두 번 청구됨
    refund: Number(firstNum(r.amount)) < 0,
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || '')) ? String(r.date) : '', meal: /^(조식|중식|석식)$/.test(String(r.meal || '')) ? String(r.meal) : '', time: /^\d{1,2}:\d{2}$/.test(String(r.time || '')) ? String(r.time).padStart(5, '0') : '', vendor: String(r.vendor || '').slice(0, 40), memo: String(r.memo || '').slice(0, 40), people: Math.max(0, Math.round(firstNum(r.people) || 0)) })).filter(r => r.amount > 0 || r.item);   // '2명' 도
}

/** 발주서(PDF·이미지 파일, 또는 워드·엑셀에서 뽑은 글자) → 거래처·품목·금액. 못 읽는 값은 빈 글자/0 */
async function readPurchaseOrder(ai, file, text = '') {
  const prompt = `이 파일은 우리 회사(레인보우로보틱스)가 받은 견적서나 거래처에 보낸 발주서야. 내용을 읽어 JSON 하나로만 답해:
{"vendor": {"name": 공급 업체 회사 이름, "address": 주소, "contact": 공급 업체 담당자 이름, "phone": 담당자 전화번호 또는 "", "email": 담당자 이메일 또는 ""},
 "order_date": "YYYY-MM-DD" 또는 "",
 "items": [{"name": 사람이 알아볼 품목 이름 (예: "PCB 제작", "모션 컨트롤러"). 모델명·파일명 같은 긴 코드는 넣지 말고 무엇인지로,
   "part_no": 모델명·규격 (예: "261012_JMD40DRV8350RH_V4.0.0_GERBER, FR-4 4층 1.6T 금도금", "Ez-ML-PE-RSA"). 없으면 "",
   "unit": 수량 단위 — EA·PCS·SET·M 같은 단위만 (없으면 "EA"). "Sample"·"Lot" 같은 건 단위가 아님,
   "qty": 수량(숫자), "unit_price": 1개 단가(숫자). 단가 칸이 숫자가 아니면(Sample·Lot 등) 금액 ÷ 수량,
   "amount": 공급가액(숫자), "urgency": "긴급" 또는 "일반" 또는 ""}],
 "currency": 문서 금액의 통화 코드 — 원이면 "KRW", 달러면 "USD", 그 밖에는 ISO 코드(EUR·JPY·CNY 등). "Price USD"·"Amount USD"·$·US$ 처럼 표시돼 있으면 그 통화,
 "supply": 공급가액 합계(숫자), "vat": 부가세 금액(숫자, 문서에 부가세 금액이 없으면 0), "total": 합계(숫자),
 "vat_note": 문서에 부가세 금액 줄은 없지만 "부가세 별도"·"VAT 별도"·"VAT excluded" 라고 적혀 있으면 "별도", 금액이 "부가세 포함"·"VAT 포함" 가격이라고 적혀 있으면 "포함", 부가세 얘기가 아예 없으면 "",
 "summary": 구매 결재자가 알아야 할 중요 정보 3~8줄 배열. 한 줄에 하나씩 짧게 "항목: 내용" 꼴 (예: "모델명: 261012_JMD40DRV8350RH_V4.0.0_GERBER", "사양: FR-4 4층 1.6T, 동박 내층 1oz/외층 2oz, PSR 노랑·SILK 검정, 금도금", "수량: 50 PCS (샘플)", "금액: 1,460,000원 (부가세 별도)", "발송 예정: 10/19", "결제 조건: 익월말 현금결제", "견적 유효기간: 작성일로부터 7일"). 문서에 없는 건 쓰지 마}
규칙: 공급 업체(공급자·판매자) 정보를 vendor 에 넣어. 레인보우로보틱스 쪽(수신자) 담당자는 넣지 마. 숫자는 쉼표·통화 기호 없이. 모르는 글자는 "", 모르는 금액은 null (0 아님).
금액은 문서에 적힌 통화 그대로. 외화를 원으로 바꾸지 말고 소수점도 그대로 (87.60000 → 87.6). 부가세는 문서에 적힌 대로만 — 짐작해서 10% 를 넣지 마.
"부가세 별도"면 vat 는 0 이고 total 은 공급가액 합계.`;
  const out = file ? await completeWithFiles(ai, prompt, [file]) : await complete(ai, `${prompt}\n\n--- 발주서 내용 (표는 탭으로 구분) ---\n${text}`);
  const m = /\{[\s\S]*\}/.exec(out);
  let j; try { j = JSON.parse(m ? m[0] : out); } catch (e) { throw new Error('AI 가 발주서를 읽지 못했어요'); }
  const currency = (c => /^[A-Z]{3}$/.test(c) ? c : 'KRW')(String(j.currency || '').trim().toUpperCase().replace(/^US\$$|^\$$/, 'USD').replace(/^원$|^₩$/, 'KRW')), krw = currency === 'KRW';
  const num = v => (n => Number.isFinite(n) ? (krw ? Math.round(n) : Math.round(n * 1e5) / 1e5) : '')(v == null || v === '' ? NaN : firstNum(v)), str = (v, n = 80) => String(v || '').trim().slice(0, n);   // 못 읽은 금액은 '' (0원과 구별 — 0 으로 오면 빈 단가 확인을 지나쳤음). 외화는 소수점 그대로 (USD 87.60 이 88원이 됐음)
  const v = j.vendor || {}, vat = num(j.vat), note = String(j.vat_note || '');
  // 부가세 표시: incl 부가세 금액이 따로 있음(합계에 포함) · excl '부가세 별도' · incl_price 금액 자체가 부가세 포함가 · '' 문서에 없음
  const vat_state = vat > 0 ? 'incl' : /별도|제외|미포함|excl/i.test(note) ? 'excl' : /포함|incl/i.test(note) ? 'incl_price' : '';
  return { currency, vat_state, vendor: { name: str(v.name), address: str(v.address, 120), contact: str(v.contact, 40), phone: str(v.phone, 40), email: str(v.email) }, order_date: str(j.order_date, 10),
    items: (Array.isArray(j.items) ? j.items : []).map(i => ({ name: str(i.name), part_no: str(i.part_no), unit: str(i.unit, 10) || 'EA', qty: qtyOf(i.qty) || 1, unit_price: num(i.unit_price), amount: num(i.amount), due: '', urgency: /긴급/.test(String(i.urgency || '')) ? '긴급' : '' })).filter(i => i.name),
    supply: num(j.supply), vat, total: num(j.total), summary: (Array.isArray(j.summary) ? j.summary : []).map(x => str(x && typeof x === 'object' ? Object.entries(x).map(([k, v]) => `${k}: ${v}`).join(', ') : x, 160)).filter(Boolean).slice(0, 10) };
}

/** 제품 페이지(캡처 이미지 + 글자) → 품목·가격·판매처. 못 읽는 값은 빈 글자/0 */
async function readProductPage(ai, { url, title, text, shot }) {
  const prompt = `이 이미지는 온라인 쇼핑몰·부품 판매 사이트의 제품 페이지 캡처이고, 아래는 그 페이지 글자야. 회사 구매의뢰서에 쓸 정보를 JSON 하나로만 답해:
{"name": 제품명 (옵션 포함해 사람이 알아볼 이름), "part_no": 모델명·규격·옵션 (없으면 ""), "unit": 단위 (없으면 "EA"), "unit_price": 1개 가격(숫자, 옵션 추가금 포함. 페이지에 적힌 통화 그대로 — 외화를 원으로 바꾸지 말고 소수점도 그대로), "currency": 그 가격의 통화 코드 — 원이면 "KRW", 달러면 "USD", 그 밖에는 ISO 코드, "qty": 페이지에 수량이 보이면 그 수, 아니면 1,
 "price_vat": unit_price 가 부가세 포함 가격이면 "포함", 'VAT 별도' 가격이면 "별도", 모르면 "" (부가세 포함·별도 가격이 둘 다 보이면 별도 가격을 unit_price 로),
 "vendor": {"name": 판매 회사(상호) 이름, "phone": 고객센터·대표 전화 또는 "", "email": 이메일 또는 ""},
 "note": 구매 시 주의할 점·옵션 선택 등 메모 (없으면 ""),
 "summary": 구매 결재자가 알아야 할 중요 정보 3~6줄 배열, "항목: 내용" 꼴 (예: "제품명: …", "옵션: 1.0M", "판매가: 4,000원 (부가세 포함)", "제조사: …", "배송비: 주문 시 결제"). 페이지에 없는 건 쓰지 마}
규칙: 숫자는 쉼표·통화 기호 없이. 상호·전화·이메일은 보통 페이지 아래쪽 사업자 정보에 있어. 모르는 글자는 "", 모르는 금액은 null (0 아님).
페이지 주소: ${url}
페이지 제목: ${title}
--- 페이지 글자 ---
${String(text || '').slice(0, 12000)}`;
  const out = shot ? await completeWithFiles(ai, prompt, [shot]) : await complete(ai, prompt);
  const m = /\{[\s\S]*\}/.exec(out);
  let j; try { j = JSON.parse(m ? m[0] : out); } catch (e) { throw new Error('AI 가 제품 페이지를 읽지 못했어요'); }
  const currency = (c => /^[A-Z]{3}$/.test(c) ? c : 'KRW')(String(j.currency || '').trim().toUpperCase().replace(/^US\$$|^\$$/, 'USD').replace(/^원$|^₩$/, 'KRW')), krw = currency === 'KRW';
  const num = v => (n => Number.isFinite(n) ? (krw ? Math.round(n) : Math.round(n * 1e5) / 1e5) : '')(v == null || v === '' ? NaN : firstNum(v)), str = (v, n = 80) => String(v || '').trim().slice(0, n);   // 못 읽은 금액은 '' (0원과 구별 — 0 으로 오면 빈 단가 확인을 지나쳤음)
  const v = j.vendor || {};
  return { currency, price_vat: /별도/.test(String(j.price_vat || '')) ? 'excl' : 'incl', name: str(j.name, 120), part_no: str(j.part_no), unit: str(j.unit, 10) || 'EA', unit_price: num(j.unit_price), qty: qtyOf(j.qty) || 1, note: str(j.note, 200),
    vendor: { name: str(v.name), phone: str(v.phone, 40), email: str(v.email) }, summary: (Array.isArray(j.summary) ? j.summary : []).map(x => str(x && typeof x === 'object' ? Object.entries(x).map(([k, v]) => `${k}: ${v}`).join(', ') : x, 160)).filter(Boolean).slice(0, 10) };
}

/** 메모 + 발주 내용 → 결재 제목용 짧은 설명, '구매 상세 사유', 그리고 (안 골랐으면) 구매목적·프로젝트명 추천 */
async function draftPurchase(ai, { memo, purpose, project, vendor, items, form = '' }) {
  const rnd = form === 'project';   // 구매의뢰서(과제)
  const prompt = `회사 전자결재 '${rnd ? '구매의뢰서(과제)' : '구매의뢰서'}'에 쓸 글을 써 줘. JSON 하나로만 답해:
{"desc": 결재 제목에 들어갈 짧은 설명 — 메모 한 줄을 바탕으로 15~25자 (예: "협동로봇 주변기기용 글로벌 셔터 카메라", "양팔로봇용 무선 LAN 안테나 연장선"). 제품 모델명·영문 코드·수량·프로젝트 이름은 넣지 마 (제목 앞에 ${rnd ? '[과제명 0차]' : '[구매의뢰서 - 프로젝트]'}가 따로 붙음),
 "reason": 구매 상세 사유 2~4문장 (무엇을, 어디에, 왜 사는지. 존댓말 평서문, 과장 없이).${rnd ? ' 국가연구개발과제 구매라 과제의 연구개발 내용과 구매 품목이 어떻게 이어지는지 구체적으로 써. 단, 메모·과제명에 없는 연구 내용·성과·일정은 지어내지 마.' : ''} 사양·금액 같은 제품 상세는 아래에 따로 붙으니 넣지 마}
${rnd ? '' : `구매목적: ${purpose || ''}\n`}${rnd ? '과제' : '프로젝트'}: ${project || ''}
거래처: ${vendor || ''}
품목: ${(items || []).map(i => `${i.name}${i.part_no ? ` (${i.part_no})` : ''} ${i.qty}${i.unit || 'EA'}`).join(', ')}
메모: ${memo || ''}`;
  const text = await complete(ai, prompt);
  const m = /\{[\s\S]*\}/.exec(text);
  let j = {}; try { j = JSON.parse(m ? m[0] : text); } catch (e) { return { desc: '', reason: String(text || '').trim().slice(0, 600) }; }
  let desc = String(j.desc || '').trim().replace(/\s*(구매\s*요청|구매|요청)(의\s*건)?\s*$/, '');
  for (const t of [project].filter(Boolean)) desc = desc.replace(new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(프로젝트|과제)?(용|의)?\\s*`), '');   // 앞에 프로젝트 이름이 오면 뺌
  desc = desc.slice(0, 40);   // 제목이 '… 구매 요청의 건'으로 끝나니 설명엔 '구매' 빼기
  return { desc, reason: String(j.reason || '').trim().slice(0, 1200) };   // 구매목적·프로젝트명은 사람이 고름
}

const WEEK = '일월화수목금토';
function todayLine(today = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())} (${WEEK[today.getDay()]}요일)`;
}

/** 한 줄 메모 → 외부 방문객 신청 칸. 모르는 칸은 비움 (사람이 화면에서 채움) */
async function draftVisitor(ai, memo, { today = new Date() } = {}) {
  const prompt = `회사에 외부 손님이 방문해서 '외부 방문객 내부 공간 출입 신청서'를 쓴다. 메모를 읽고 JSON 하나로만 답해. 메모에 없는 건 "" (지어내지 마).
오늘: ${todayLine(today)}
{"name": 대표 방문자 이름, "org": 소속 회사·기관, "position": 직위, "phone": 연락처, "count": 방문 인원 숫자 (예: "김철수 외 2명" = 3),
 "car": 차량 번호·차종, "date": 방문 첫날 YYYY-MM-DD, "date_end": 여러 날이면 마지막 날 YYYY-MM-DD 아니면 "", "time": 방문 시간 24시간제 "HH:MM~HH:MM" (예: "오후 2~4시" → "14:00~16:00", 모르면 ""),
 "purpose": 방문 목적 한 문장 (존댓말 아닌 명사형, 예: "AMR 공동 개발 협업 미팅"),
 "type": "A"(1층 로비·쇼룸 견학만) | "B"(층별 복도·공용 라운지·외부 회의실) | "C"(사무실·연구 공간 내부 출입) — 장소로 판단, 모르면 "",
 "areas": [{"area": "1층"|"3층"|"4층"|"5층"|"6층"|"7층"|"7층 대회의실", "detail": 그 층 세부 장소 (예: "외부회의실")}],
 "shoot": ["해당없음"|"사진 촬영 필요"|"영상 촬영 필요"|"기타"] — 촬영·녹음 말이 없으면 [],
 "shoot_purpose": 촬영 목적, "urgent_reason": 긴급 방문 사유}
메모: ${memo}`;
  const text = await complete(ai, prompt);
  const m = /\{[\s\S]*\}/.exec(text);
  let j = {}; try { j = JSON.parse(m ? m[0] : text); } catch (e) { throw new Error('AI 답을 못 읽었어요. 다시 눌러 보거나 직접 입력해 주세요.'); }
  const str = (x, n = 80) => String(x ?? '').trim().slice(0, n);
  const date = x => /^\d{4}-\d{2}-\d{2}$/.test(str(x)) ? str(x) : '';
  return { name: str(j.name, 40), org: str(j.org), position: str(j.position, 30), phone: str(j.phone, 40), count: (n => Number.isFinite(n) && n >= 1 ? Math.round(n) : '')(firstNum(j.count)), car: str(j.car, 60),
    date: date(j.date), date_end: date(j.date_end), time: str(j.time, 40), purpose: str(j.purpose, 200), type: ['A', 'B', 'C'].includes(j.type) ? j.type : '',
    areas: (Array.isArray(j.areas) ? j.areas : []).map(a => ({ area: str(a && a.area, 20), detail: str(a && a.detail, 60) })).filter(a => R.VISITOR_AREAS.includes(a.area)),
    shoot: (Array.isArray(j.shoot) ? j.shoot : []).map(x => str(x, 20)).filter(x => R.VISITOR_SHOOTS.includes(x)), shoot_purpose: str(j.shoot_purpose, 120), urgent_reason: str(j.urgent_reason, 200) };
}

const askJson = async (ai, prompt, files = []) => {
  const text = files.length ? await completeWithFiles(ai, prompt, files) : await complete(ai, prompt);
  let j; try { j = jsonOf(text); } catch (e) { throw new Error('AI 답을 못 읽었어요. 다시 눌러 보거나 직접 입력해 주세요.'); }
  return j && typeof j === 'object' && !Array.isArray(j) ? j : {};   // null·배열이면 빈 답 (pickPui 등이 j.index 에서 죽었음)
};

/** 메모와 가장 비슷한 이전 지출 품의 번호 (rows 인덱스), 없으면 -1 */
async function pickPui(ai, memo, rows) {
  if (!rows.length) return -1;
  const list = rows.slice(0, 40).map((r, i) => `${i}. ${r.docTitle || r.memo} (적요: ${r.memo || '-'}, ${r.total}원)`).join('\n');
  const j = await askJson(ai, `이번에 올릴 지출 품의 메모와 같은 종류(같은 비용·용도)의 이전 품의를 고른다. JSON 하나로만 답해: {"index": 번호, 비슷한 게 없으면 -1}
이전 품의:\n${list}\n메모: ${memo}`);
  const i = Math.round(firstNum(j.index));
  return Number.isInteger(i) && i >= 0 && i < Math.min(rows.length, 40) ? i : -1;
}

/** 청구서 및 견적서 + 한 줄 메모 → 지출 품의 칸. 예산과목은 틀 줄·회사 목록(items)에 있는 코드만 (지어내지 않게).
 *  금액은 청구서 통화 그대로 — 원화 환산은 부르는 쪽 */
async function draftPui(ai, memo, { lines = [], items = [], title = '', invoices = [], today = new Date() } = {}) {
  const tpl = lines.length ? `이전 품의(틀) 제목: "${title}"\n이전 예산 줄 (코드 예산과목 · 금액 · 적요):\n${lines.map(l => `- ${l.code} ${l.label} · ${l.amount} · ${l.memo}`).join('\n')}\n` : '';
  const list = items.length ? `회사 예산과목 목록 (코드 분류 > 이름):\n${items.map(x => `${x.code} ${x.path || x.name}`).join('\n')}\n` : '';
  const files = invoices.filter(x => x.file);
  const inv = `\n청구서 및 견적서 ${invoices.length}개: ${invoices.map(x => x.name).join(', ')}${files.length ? ` (그중 ${files.map(x => x.name).join(', ')} 는 첨부 파일 순서대로)` : ''}`
    + invoices.filter(x => x.text).map(x => `\n--- ${x.name} 내용 (표는 탭으로 구분) ---\n${x.text}`).join('');
  const j = await askJson(ai, `회사 전자결재 '품의서입력(복수)지출' 지출 품의를 쓴다. 청구서·견적서(영수증 포함)와 메모를 읽고 JSON 하나로만 답해. 청구서가 여러 개면 청구서마다 예산 줄 하나씩 (한 품의로 묶음).
금액은 청구서·견적서·메모에 있는 것만 (지어내지 마, 모르면 null). 실제 낼 총액(부가세 포함)을 청구서에 적힌 통화 그대로 (환산하지 마).
예산과목 code 는 아래 이전 예산 줄이나 회사 예산과목 목록에서 지출 성격에 가장 맞는 것을 반드시 하나 골라 그 코드를 그대로 써 (목록에 없는 코드는 쓰지 마). 목록이 아예 없을 때만 "".
오늘: ${todayLine(today)}
${tpl}${list}{"memo": 품의 목록에 보일 적요 한 줄 (명사형, 예: "11월 사무용품 구매"), "subject": 결재 문서 제목 가운데 말만 짧게 (예: "AI 툴 결제", "사무용품 구매") — 연월·[품의서]·"요청의 건"은 붙이지 마 (앱이 "[품의서] 26년 10월 AI 툴 결제 요청의 건" 꼴로 만듦),
 "purpose": 품의목적 — 결재자가 이것만 읽고 승인할 수 있게 3~5문장, 결재 문체(~함, ~하고자 함). 무엇을(서비스·품목·요금제·수량), 왜(메모의 업무 용도), 이용 기간·결제 주기, 금액 근거(청구서의 금액·통화·부가세), 기대 효과 순으로. 청구서·메모에 없는 사실은 지어내지 마,
 "ai_tool": 개인이 쓰는 AI 도구(ChatGPT·Claude·Gemini·Cursor·Copilot 등) 구독·사용료면 true, 아니면 false,
 "lines": [{"code": 예산과목 코드, "amount": 숫자 또는 null, "currency": 그 청구서 통화 "KRW"|"USD"|그 밖의 ISO 코드, "date": 그 청구서 청구일(발행일) YYYY-MM-DD 또는 "",
   "memo": 그 줄 적요 — 한국어로 짧게 25자 안 (품목·기간만, 금액·환율·통화는 넣지 마. 예: "Claude Pro 구독료 (10/22~11/22)")}]}
메모: ${memo}${inv}`, files.map(x => x.file));
  const str = (x, n = 120) => String(x ?? '').trim().slice(0, n);
  const nameOf = Object.fromEntries([...items.map(x => [x.code, x.name]), ...lines.map(l => [l.code, l.label])]);
  return { memo: str(j.memo, 80), subject: str(j.subject || j.title, 80), purpose: str(j.purpose, 900), aiTool: j.ai_tool === true,
    lines: (Array.isArray(j.lines) ? j.lines : []).map(l => { const c = str(l && l.code), code = nameOf[c] ? c : '';   // 목록에 없는 코드는 버림
      const n = l && l.amount != null && l.amount !== '' ? firstNum(l.amount) : NaN;   // 0 은 유효, 없으면 '' (빈 칸 = 미입력)
      const cur = str(l && l.currency, 3).toUpperCase(), date = str(l && l.date, 10);
      return { code, label: nameOf[code] || '', amount: Number.isFinite(n) ? n : '', memo: str(l && l.memo, 100), currency: !cur ? 'KRW' : /^[A-Z]{3}$/.test(cur) ? cur : '', date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '' }; }) };
}

/** 한 줄 메모 → 신청서 YAML (금액 제외) */
async function draftApply(ai, memo, { places = [], today = new Date() } = {}) {
  const known = places.length ? `\n자주 가는 곳(이름을 그대로 써): ${places.map(p => p.name).join(' / ')}` : '';
  const prompt = R.applyPrompt(todayLine(today)).replace('- 금액을 모르면 그 줄은 빼. 지어내지 마.', '- expenses 는 쓰지 마 (앱이 회사 규정으로 계산함).') + known + '\n' + memo;
  return R.extractYaml(await complete(ai, prompt));
}

/** 보고서 초안 + 메모 → 보고서 YAML. timed: 일정을 날짜별 문장 대신 방문 목록(visits)으로 받음 */
async function draftReport(ai, draft, memo, { timed = false } = {}) {
  const { expenses, attachments, trip_id, ...rest } = draft;
  return R.extractYaml(await complete(ai, (timed ? require('./schedule').reportAiPrompt(rest) : R.reportPrompt(rest)) + memo));
}

// jfif: 윈도우 크롬·엣지가 JPEG 를 저장하는 확장자
const PROOF_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' };

module.exports = { fitImage, PROOF_MIME, jsonOf, firstNum, PROVIDERS, claudeCandidates, findClaude, complete, completeWithFiles, readReceipt, readPurchaseOrder, readProductPage, draftPurchase, draftApply, draftReport, draftVisitor, pickPui, draftPui };
