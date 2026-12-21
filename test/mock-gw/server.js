'use strict';
// 아마란스10 흉내 서버 (자동 입력 엔진 E2E 테스트용).
// 실제 화면에서 확인한 구조를 재현: RealGrid2 DOM 클래스, 코드도움 모달, 결재상신 모달, window.open 팝업,
// dzEditor iframe(본문은 실제 '출장신청 및 출장경비 사전품의' 양식 HTML).

const http = require('http');
const fs = require('fs');
const path = require('path');

const FIX = path.join(__dirname, '..', 'fixtures');
const saved = [];
let pending = [];     // 미결문서 (setPending)
let review = { docs: {}, files: {} };   // 결재 검토용 본문·참조·첨부·댓글 (setReview)
let slow = null;     // 로그인 화면이 늦게 뜨는 경우 {ms, text} (setSlowLogin)
let settle = null;   // 정산 화면 상태 (settle.js). 테스트가 setSettle 로 넣고 getSettle 로 읽음

const INDEX = `<!doctype html><html><head><meta charset="utf-8"><title>Amaranth 10 (mock)</title><style>
body{font-family:sans-serif;margin:0} .rg-root{border:1px solid #ccc;margin:10px;width:1200px} table{border-collapse:collapse}
td{border:1px solid #ddd;height:28px;min-width:90px;padding:0 4px;position:relative} .rg-checkbar-cell{min-width:24px}
.rg-list-editor{position:absolute;background:#fff;border:1px solid #888;z-index:5} .rg-list-editor div{padding:4px 10px;cursor:pointer}
.dlg{position:fixed;left:200px;top:120px;width:600px;background:#fff;border:2px solid #333;z-index:10;padding:10px}
.dlg .r{padding:4px;border-bottom:1px solid #eee;cursor:pointer} .bar{position:fixed;bottom:0;left:0;right:0;background:#556;padding:8px}
input.rg-editor{position:absolute;left:0;top:0;width:100%;height:100%;box-sizing:border-box}
</style></head><body><div id="app"></div><script src="/settle.js"></script><script src="/compose.js"></script><script>
const $=s=>document.querySelector(s);
// 가짜 API: 실제 아마란스처럼 로그인하면 oAuthToken·signKey 쿠키와 사용자 정보가 생기고, 품의 목록은 fetch 로 받는다 (앱은 목록을 API 로만 읽음)
const ST={'작성':'2','상신대기':'2','진행중':'0','결재진행':'0','결재완료':'1','반려':'3','임시보관':'5'};
const toApi=r=>({getDtYymm:(r.품의연월||'').replace('-',''),getDtDd:r.품의일,getSq:r.순번,getFg:r.품의구분==='지출'?'1':'2',rmkDc:r.적요||'',unitSumam:Number(String(r.총금액||'0').replace(/,/g,'')),approState:ST[r.결재상태]||'2',approStateNm:r.결재상태||'',noDoc:r.문서번호||'',sendUnitAm:0,refundUnitAm:0,remainUnitAm:0});
const realFetch=window.fetch.bind(window);
window.fetch=async(url,opt)=>{ const u=String(url);
  if(u.endsWith('/nonprofit/NCA0018/0BN00001')){ const b=JSON.parse((opt&&opt.body)||'{}'); const ym=String(b.getDtYearMonth||'').slice(0,6);
    const st=await realFetch('/settle/state').then(r=>r.json()).catch(()=>null);   // 정산 mock 의 신청 품의도 목록에 (출장 보고 화면 테스트)
    const extra=st&&st.approve?st.approve.map(a=>({품의연월:a.품의연월,품의일:a.품의일,순번:a.순번,품의구분:'지출',적요:a.적요+'로 인한 출장',총금액:a.총금액,결재상태:a.결재상태})):[];
    const top=JSON.parse(localStorage.top||'[]').concat(extra).filter(r=>r.순번&&(r.품의연월||'').replace('-','')===ym&&(!b.getDt||String(+r.품의일)===String(+b.getDtDate)));
    return new Response(JSON.stringify({resultCode:0,resultData:top.map(toApi)}),{status:200,headers:{'Content-Type':'application/json'}}); }
  if(u.endsWith('/nonprofit/NCA0019/0BN00001'))   // 품의서승인 목록: 결의로 나간 금액 (테스트용: 순번×100). 품의서입력 목록(NCA0018)은 실제처럼 0
    return new Response(JSON.stringify({resultCode:0,resultData:JSON.parse(localStorage.top||'[]').filter(r=>r.순번).map(r=>({...toApi(r),sendUnitAm:Number(r.순번)*100,refundUnitAm:5}))}),{status:200,headers:{'Content-Type':'application/json'}});
  if(u.endsWith('/nonprofit/NPCodePicker/0BN00001')&&JSON.parse((opt&&opt.body)||'{}').helpTy==='ABGT_BOTTOM_CODE2')   // 사업코드도움 목록 (부서·과제)
    return new Response(JSON.stringify({resultCode:0,resultData:{resultList:DEPTS.map(([c,n])=>({mgtCd:c,mgtNm:n,printCd:c,printNm:n,bottomCd:'',bottomNm:''}))}}),{status:200,headers:{'Content-Type':'application/json'}});
  if(u.endsWith('/eap/eap107A04')){ const docs=JSON.parse(localStorage.docs||'[]');   // 상신문서 목록 (테스트가 localStorage.docs 로 넣음: DOC_NO·FORM_NM·DOC_TITLE)
    return new Response(JSON.stringify({resultCode:200,resultData:{list:{list:docs,totalCount:docs.length}}}),{status:200,headers:{'Content-Type':'application/json'}}); }
  const ok=d=>new Response(JSON.stringify({resultCode:0,resultData:d}),{status:200,headers:{'Content-Type':'application/json'}});
  if(u.endsWith('/gw/gw999A03')) return ok([{name:'미결문서',menuNo:'1001000',childCount:0,originMenuNo:null},{name:'기결문서',menuNo:'1001100',childCount:0,originMenuNo:null}]);
  if(['eap111A15','eap110A90','eap126A05','gw026A03','ecm001A03'].includes(u.split('/').pop())||(u.endsWith('/eap/eap111A19')&&!localStorage.docs)){   // 결재 검토용 (setReview)
    const f=opt.body instanceof FormData, id=f?opt.body.get('fileSn'):(b=>b.docId||b.moduleSeq)(JSON.parse(opt.body)), r=await realFetch('/review?kind='+u.split('/').pop()+'&id='+encodeURIComponent(id)).then(r=>r.json());
    if(f) return r==null?new Response('{"resultCode":500}',{status:200,headers:{'Content-Type':'application/json'}}):new Response(Uint8Array.from(atob(r),c=>c.charCodeAt(0)),{status:200,headers:{'Content-Type':'application/octet-stream'}});
    return ok(r); }
  if(u.endsWith('/gw/gw015A34')){ const b=JSON.parse(opt.body), all=[['11','홍길동','시험팀'],['12','홍길순','시험팀'],['21','홍길동','개발팀']];   // 댓글에서 부를 사람 찾기. 문서가 정한 범위를 안 보내면 실제처럼 아무도 안 나옴
    return ok({searchSeq:b.searchSeq,mentionList:b.compFilter!=='1000'?[]:all.filter(p=>p[1].includes(b.empName)).map(([empSeq,empName,dispDeptName],i)=>({compSeq:'1000',deptSeq:'D'+empSeq,empSeq,empName,dispEmpName:null,dispDeptName,rowNum:i+1}))}); }
  if(u.endsWith('/eap/eap105A04')){ if(JSON.parse(opt.body).nMenuID!=='1001000') return ok({map:{list:[],totalCount:0}});   // 미결함은 서버에 있음 (문서 창에서 처리하면 빠짐)
    const list=await realFetch('/pending').then(r=>r.json()); return ok({map:{list,totalCount:list.length}}); }
  return realFetch(url,opt); };
const SLOW=__SLOW__; let slowDone=!SLOW;   // 실제처럼 로그인 안 된 화면이 늦게 로그인으로 넘어감 (setSlowLogin)
function route(){
  if(!localStorage.auth&&!slowDone){ $('#app').textContent=SLOW.text; return setTimeout(()=>{ slowDone=true; route(); },SLOW.ms); }
  if(localStorage.auth){ document.cookie='oAuthToken=mock-token; path=/'; document.cookie='signKey=mock-key; path=/'; sessionStorage.userInfo=JSON.stringify({coCd:'1000',deptCd:'MBU1000',empCd:'250303',ucUserInfo:{deptName:localStorage.dept||'개발 2팀'}}); }
  if(!localStorage.auth){ if(location.hash!=='#/login') location.hash='#/login'; return loginPage(); }
  if(location.hash.startsWith('#/HP/NPC1023/NCA0018')) return budget();
  if(location.hash.startsWith('#/popup?')) return docPopup();
  if(window.settleRoute && window.settleRoute(location.hash)) return;
  if(window.composeRoute && window.composeRoute(location.hash)) return;
  $('#app').innerHTML='<h1>일정 HOME</h1>';
}
// 결재 문서 창: 실제처럼 처리 요청 뒤 부모 창이 없으면 스스로 닫음
function docPopup(){ const id=new URLSearchParams(location.hash.split('?')[1]).get('docID');
  $('#app').innerHTML='<button id="ok">승인</button> <button id="no">반려</button><h1>결재 문서 '+id+'</h1>';
  // 실제 댓글 부품(그룹웨어 588 묶음)과 같은 모양: [등록]을 누르면 묻지 않고 바로 저장, 저장하는 동안 버튼이 막힘
  if(id!=='3') $('#app').insertAdjacentHTML('beforeend','<div class="commentBox"><div id="commentDiv"><div class="write_area"><div id="rpWriteDiv" class="rpWrite"><div id="rpTextArea"><div id="rpText" class="rpText" contenteditable="true"></div><div id="rpFnc"><div class="reCompBtn"><button type="button"><div><span>등록</span></div></button></div></div></div></div></div></div></div>');
  if(id!=='3') $('#rpText')['__reactFiber$mock']={return:{stateNode:{props:{param:{params:{compFilterMen:'1000',bizFilterMen:'',deptFilterMen:'',empFilterMen:'',dutyFilterMen:'',posiFilterMen:'',includeSubDeptYn:'Y'}}}}}};
  if(id!=='3') $('.commentBox button').onclick=e=>{ const b=e.currentTarget, t=$('#rpText'), k=t.cloneNode(true), recv=[]; if(!t.innerHTML.trim()) return; b.disabled=true;
    for(const m of k.querySelectorAll('[name=mentionSpan]')){ recv.push(['compseq','deptseq','empseq'].map(a=>m.getAttribute(a)).join()); m.outerHTML='|>@empseq="'+m.getAttribute('empseq')+'",name="'+m.getAttribute('value')+'"@<|'; }
    const c=k.textContent;
    setTimeout(()=>realFetch('/review-comment',{method:'POST',body:JSON.stringify({id,contents:c,recv})}).then(()=>realFetch('/gw/api/gw026A01',{method:'POST'})).then(()=>{ t.innerHTML=''; b.disabled=false; }),300); };
  for(const b of ['ok','no']) $('#'+b).onclick=async()=>{ await realFetch('/eap/eap110A21',{method:'POST',body:id}); if(b==='ok') setTimeout(()=>window.close(),10); }; }
// 로그인: 아이디 → [다음] → 비밀번호 (두 단계). 테스트 계정 tester / pw1234
function loginPage(){
  $('#app').innerHTML='<h1>로그인</h1><div id="lg"><input type="text" id="uid" placeholder="아이디"> <button id="next">다음</button></div><p id="lgerr"></p>';
  // 실제 아마란스처럼: 2단계는 아이디가 고정(disabled 입력칸)되고, 틀리면 그 화면에 그대로 남는다. [다른계정으로 로그인]으로 1단계로
  $('#next').onclick=()=>{ const id=$('#uid').value; if(!id) return;
    $('#lg').innerHTML='<input type="text" id="uid_fixed" disabled value="'+id+'"> <input type="password" id="upw" placeholder="비밀번호"> <button id="lgbtn">로그인</button><br><a href="#" id="other">다른계정으로 로그인</a>';
    const go=()=>{ if(id==='tester'&&$('#upw').value==='pw1234'){ localStorage.auth=1; location.hash='#/main'; } else $('#lgerr').textContent='! 아이디/비밀번호가 일치하지 않습니다.'; };
    $('#upw').addEventListener('keydown',e=>{ if(e.key==='Enter') go(); }); $('#lgbtn').onclick=go;
    $('#other').onclick=e=>{ e.preventDefault(); loginPage(); $('#uid').value=id; }; };
  $('#uid').addEventListener('keydown',e=>{ if(e.key==='Enter') $('#next').click(); });
}
window.addEventListener('hashchange', route);
// 자동 로그아웃: 실제처럼 주소는 그대로, 화면 위에 로그인 창만. 회사코드·아이디는 고정, [다음] 뒤에야 비밀번호 칸이 보임. 뒤 화면에는 쓸 수 있는 글 칸이 남아 있음
window.autoLogout=(id='tester')=>{ delete localStorage.auth;
  $('#app').insertAdjacentHTML('afterbegin','<input type="text" id="behind">');
  document.body.insertAdjacentHTML('beforeend','<div class="dlg"><div class="loginForm"><div class="text01">자동 로그아웃 되었습니다.</div><input type="text" id="reqCompCd" placeholder="회사코드" disabled value="mockComp"><input type="text" id="reqLoginId" placeholder="아이디" disabled value="'+id+'"><input type="password" id="reqLoginPw" placeholder="비밀번호" style="display:none"><button id="lnext">다음</button><button id="lgo" style="display:none">로그인</button></div></div>');
  const go=()=>{ if($('#reqLoginId').value==='tester'&&$('#reqLoginPw').value==='pw1234'){ localStorage.auth=1; document.querySelector('.dlg:has(.loginForm)').remove(); } };
  $('#lnext').onclick=()=>{ $('#reqCompCd').style.display=$('#lnext').style.display='none'; $('#reqLoginPw').style.display=$('#lgo').style.display=''; };
  $('#lgo').onclick=go; $('#reqLoginPw').addEventListener('keydown',e=>{ if(e.key==='Enter') go(); }); };
const TOP=['품의연월','품의일','순번','품의구분','적요','총금액','결재상태','문서번호'], BOT=['부서','예산과목','품의금액','적요','첨부파일'];
// 실제 사업코드도움: 부서코드 | 부서명, 행이 많고 보이는 행만 그림(가상 스크롤). 매니퓰레이터 사업부는 아래쪽.
const DEPTS=[];for(let i=0;i<30;i++)DEPTS.push(['D'+(1000+i),'테스트부서'+i]);DEPTS.splice(24,0,['MBU1000','매니퓰레이터 사업부']);DEPTS.push(['P2026004','RBY1 과제 (2026)']);   // 참여연구원으로 등록된 과제도 같은 목록에 나옴
const SEARCH='__SEARCH__';   // enter: Enter로 검색 / button: 돋보기 버튼만 / none: 검색 안 됨(스크롤로 찾기)
const CODES=[['8120002','여비교통비(판)_국내교통비'],['8120003','여비교통비(판)_국내숙박비'],['8120004','여비교통비(판)_식대'],['1260001','선급과제비(재료비)'],['1260003','선급과제비(연구활동비)']];
let S;
function budget(){
  // 위쪽 품의 목록은 새로고침해도 남도록 localStorage 에 보관 (삭제 테스트용). 순번 44 는 결재 진행 중인 기존 품의
  const def=[1,2,3,4].map(n=>({품의연월:'2026-10',품의일:'14',순번:String(39+n),품의구분:'지출',적요:'예전 품의',총금액:'1,000',결재상태:'결재완료'}))
    .concat([{품의연월:'2026-10',품의일:'14',순번:'44',품의구분:'지출',적요:'기존 품의',총금액:'10,000',결재상태:'진행중'},{품의연월:'2026-10',품의일:'14'}]);
  S={top:JSON.parse(localStorage.top||'null')||def,bot:[],focus:null,enter:0,checked:-1,marks:new Set(),off:null,stick:true};
  render();
}
// 실제 RealGrid 처럼 보이는 행만 DOM 에 그림: 위쪽 목록은 마지막 5행만 (화면상 행 번호 ≠ 데이터 행 번호)
function gridHtml(id,cols,all){
  const maxOff=Math.max(0,all.length-5); if(id==='top'&&(S.off==null||S.off>maxOff||S.stick)) S.off=maxOff;
  const off=id==='top'?S.off:0, rows=id==='top'?all.slice(off,off+5):all;
  return '<div class="rg-root" id="'+id+'"><table class="rg-header"><tr><td class="rg-head-cell rg-checkbar-head"></td>'+cols.map(c=>'<td class="rg-header-cell"><span class="rg-header-renderer">'+c+'</span></td>').join('')+'</tr></table>'+
   '<table class="rg-body">'+rows.map((r,j)=>{const i=j+off; return '<tr class="rg-data-row"><td class="rg-checkbar-cell" data-i="'+i+'">'+(id==='top'&&S.marks&&S.marks.has(i)?'☑':'☐')+'</td>'+cols.map(c=>'<td class="rg-data-cell'+((c==='부서'||c==='예산과목')&&id==='bot'?' rg2-button-codepicker':'')+'" data-g="'+id+'" data-r="'+i+'" data-c="'+c+'"><div class="rg-renderer">'+(r[c]||'')+'</div>'+((c==='부서'||c==='예산과목')&&id==='bot'?'<div class="rg-cell-buttons" style="position:absolute;right:2px;top:5px"><div class="rg-button-action" style="width:18px;height:18px;background:#ccc"></div></div>':'')+'</td>').join('')+'</tr>';}).join('')+'</table></div>';
}
function render(){
  localStorage.top=JSON.stringify(S.top);
  // 실제 화면처럼 위쪽 그리드 React fiber 에 RealGrid2 데이터 공급자(getRowCount/getJsonRow)를 달아 둔다
  const ST={'진행중':'0','결재완료':'1','작성':'2','상신대기':'2','임시보관':'5'};
  const dp={ getRowCount:()=>S.top.length, getJsonRow:i=>{const r=S.top[i]; if(!r) return null; return r.순번?{getDtYymm:(r.품의연월||'').replace('-',''),getDtDd:r.품의일,getSq:r.순번,getFg:r.품의구분==='지출'?'1':'2',rmkDc:r.적요||'',unitSumam:Number(String(r.총금액||'0').replace(/,/g,''))+'.0000',approState:ST[r.결재상태]||'2',noDoc:''}:{getDtYymm:'',getSq:''};} };
  $('#app').innerHTML='<div class="tools"><button id="btnPrint" title="인쇄"><img src="/ic_print.png" alt=""></button><button id="btnDel" title="삭제"><img src="/ic_delete.png" alt=""></button></div>'+gridHtml('top',TOP,S.top)+gridHtml('bot',BOT,S.bot)+(S.checked>=0?'<div class="bar"><button id="btnAppr">결재상신</button></div>':'');
  $('#top').__reactFiber$mock={memoizedProps:{dataProvider:dp},stateNode:null,return:null};
  if($('#btnAppr')) $('#btnAppr').onclick=approvalDialog;
  $('#btnDel').onclick=()=>{ if(!S.marks.size) return; dialog('알림','<p>선택한 품의를 삭제하시겠습니까?</p>',()=>{ if(S.top.some((r,i)=>S.marks.has(i)&&/임시보관|진행|완료/.test(r.결재상태||''))){ setTimeout(()=>{ const a=dialog('경고','<p>결재상태가 임시보관, 결재완료, 결재진행이거나 진행상태가 승인완료인 데이터가 존재하여 삭제할 수 없습니다.</p>',()=>{}); a.classList.add('OBTAlert_root'); a.querySelector('.cancel').remove(); },50); return; } S.top=S.top.filter((r,i)=>!S.marks.has(i)); S.marks.clear(); S.checked=-1; render(); }); };
}
// 실제처럼 첨부파일 칸에서 Enter 로 확정된 행만 합계에 반영
const total=()=>S.bot.filter(r=>r.done).reduce((s,r)=>s+Number(String(r.품의금액||'0').replace(/,/g,'')),0);
function dialog(title, bodyHtml, onOk){
  const d=document.createElement('div'); d.className='dlg'; d.innerHTML='<h3>'+title+'</h3>'+bodyHtml+'<div><button class="cancel">취소</button><button class="ok">확인</button></div>';
  document.body.appendChild(d); d.querySelector('.cancel').onclick=()=>d.remove(); d.querySelector('.ok').onclick=()=>{ if(onOk(d)!==false) d.remove(); }; return d;
}
// 실제 코드도움 목록은 캔버스(RealGridJS). 글자가 DOM 에 없고, React fiber 의 props 에 GridView/DataProvider 가 있다.
function codeHelp(title, items, onPick){
  let shown=items, cur=-1, top=0;
  const d=dialog(title,'<label>검색어 <span id="name"><input type="text"></span></label> <button class="OBTConditionPanel_searchButton__x" style="width:28px;height:24px"><img src="/icon-btn-search.png" alt=""></button> <input class="OBTDatePickerRebuild_inputYMD__x" value="2026-10-15"><div data-orbit-component="OBTDataGrid" class="g" style="position:relative"><canvas width="560" height="243"></canvas></div>',()=>{ if(cur<0) return false; onPick(shown[cur]); });
  const cv=d.querySelector('canvas'), ctx=cv.getContext('2d'), H=27;
  const paint=()=>{ ctx.fillStyle='#fff'; ctx.fillRect(0,0,560,243); ctx.fillStyle='#000'; ctx.font='13px sans-serif'; ctx.fillText('코드',8,18); ctx.fillText('이름',200,18);
    for(let i=top;i<Math.min(shown.length,top+8);i++){ const y=H*(i-top+1); if(i===cur){ ctx.fillStyle='#cde'; ctx.fillRect(0,y,560,H); ctx.fillStyle='#000'; } ctx.fillText(shown[i][0],8,y+18); ctx.fillText(shown[i][1],200,y+18); } };
  const draw=q=>{ shown=items.filter(it=>!q||it.join(' ').includes(q)); cur=shown.length?0:-1; top=0; paint(); };
  const dp={ getRowCount:()=>shown.length, getJsonRow:i=>({CODE:shown[i][0], NAME:shown[i][1]}) };
  const gv={ setCurrent:c=>{ cur=c.dataRow!=null?c.dataRow:c.itemIndex; top=Math.max(0,cur-3); paint(); }, getItemIndex:i=>i, getDataSource:()=>dp, setFocus(){} };
  d.querySelector('.g').__reactFiber$mock={ memoizedProps:{ id:'g' }, return:{ memoizedProps:{ gridView:gv, provider:dp }, return:null } };
  cv.addEventListener('click',e=>{ const r=cv.getBoundingClientRect(); const i=top+Math.floor((e.clientY-r.top)/H)-1; if(i>=0&&i<shown.length){ cur=i; paint(); } });
  draw('');
  const q=d.querySelector('#name input');
  q.addEventListener('keydown',e=>{ if(e.key==='Enter'&&SEARCH==='enter') draw(q.value); });
  d.querySelector('.OBTConditionPanel_searchButton__x').onclick=()=>{ if(SEARCH!=='none') draw(q.value); };
}
function editCell(td, onCommit){
  const inp=document.createElement('input'); inp.className='rg-editor'; inp.value=td.querySelector('.rg-renderer').textContent; td.appendChild(inp); inp.focus();
  inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.stopPropagation(); const v=inp.value; inp.remove(); onCommit(v); } });
}
document.addEventListener('wheel',e=>{ if(!S||!e.target.closest('#top')) return; const maxOff=Math.max(0,S.top.length-5);
  S.off=Math.max(0,Math.min(maxOff,S.off+(e.deltaY>0?1:-1))); S.stick=S.off===maxOff; render(); },{passive:true});
document.addEventListener('dblclick',e=>{
  const td=e.target.closest('td.rg-data-cell'); if(!td) return; const g=td.dataset.g, r=+td.dataset.r, c=td.dataset.c;
  if(g==='top'&&c==='품의구분'){ const l=document.createElement('div'); l.className='rg-dropdownlist'; l.innerHTML='<div class="rg-dropdown-item"><span class="rg-dropdown-label">1.지출</span></div><div class="rg-dropdown-item"><span class="rg-dropdown-label">2.수입</span></div>';
    td.appendChild(l); l.querySelectorAll('.rg-dropdown-item').forEach(o=>o.onclick=ev=>{ ev.stopPropagation(); S.top[r].품의구분=o.textContent.replace(/^[0-9]+[.]/,''); render(); }); }
  if(g==='top'&&c==='적요') editCell(td,v=>{ S.top[r].적요=v; S.focus={g,r,c}; render(); });
  if(g==='bot'&&(c==='품의금액'||c==='적요')) editCell(td,v=>{ S.bot[r][c]=c==='품의금액'?Number(v.replace(/,/g,'')).toLocaleString('en-US'):v; S.focus={g,r,c:c==='적요'?'첨부파일':c}; render(); });
});
document.addEventListener('click',e=>{
  const cb=e.target.closest('td.rg-checkbar-cell');
  if(cb&&cb.closest('#top')){ const k=+cb.dataset.i; if(S.marks.has(k)) S.marks.delete(k); else S.marks.add(k); S.checked=k; S.top[S.checked].총금액=total().toLocaleString('en-US'); render(); return; }
  const td=e.target.closest('td.rg-data-cell'); if(!td) return; const g=td.dataset.g, r=+td.dataset.r, c=td.dataset.c;
  S.focus={g,r,c};
  // 실제처럼 셀 오른쪽 아이콘(.rg-button-action)을 눌러야 코드도움이 열림
  if(e.target.closest('.rg-button-action')){
    if(g==='bot'&&c==='부서') codeHelp('사업코드도움',DEPTS,it=>{ S.bot[r].부서=it[1]; render(); });
    if(g==='bot'&&c==='예산과목') codeHelp('예산과목코드도움',CODES,it=>{ S.bot[r].예산과목=it[1]; render(); });
  }
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||!S||!S.focus) return;
  const f=S.focus;
  if(f.g==='top'&&f.c==='품의구분'&&S.top[f.r].품의구분){ if(++S.enter===3){ S.top[f.r].순번=String(Math.max(...S.top.map(r=>+r.순번||0))+1); S.top[f.r].적요='출장'; S.top[f.r].결재상태='작성'; S.top.push({품의연월:'2026-10',품의일:'14'}); S.bot.push({}); S.focus={g:'bot',r:0,c:'부서'}; render(); } }
  else if(f.g==='bot'&&f.c==='첨부파일'){ S.bot[f.r].done=true; S.bot.push({}); S.focus={g:'bot',r:f.r+1,c:'부서'}; render();
    // 실제 (2026-11-04): 품의부서에 예산이 없으면 줄을 저장할 때마다 알림창. 줄은 들어가지만 창이 떠 있는 동안 다른 클릭은 막힘
    if(localStorage.budgetZero==='1'){ const d=document.createElement('div'); d.className='OBTAlert_root'; d.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.3);z-index:30;display:flex;align-items:center;justify-content:center';
      d.innerHTML='<div style="background:#fff;padding:16px;min-width:300px"><p>예산이 초과되었습니다.</p><button class="o">확인</button></div>'; document.body.insertBefore(d,document.body.firstChild);
      d.querySelector('.o').onclick=()=>d.remove(); localStorage.alerts=String((+localStorage.alerts||0)+1); } }   // 횟수는 새로고침(품의 삭제)해도 남게
});
function approvalDialog(){
  let form='품의서입력(복수)지출';
  const d=dialog('전자결재상신','<div>결재양식 <span class="dd">'+form+'</span><div class="opts" style="display:none"></div></div><div>제목 <input type="text" class="t"></div>',d=>{
    const t=d.querySelector('.t').value; if(!t) return false;
    window.__approval={form,title:t};
    window.open('/popup.html?form='+encodeURIComponent(form)+'&title='+encodeURIComponent(t),'popup_page_1','width=1000,height=900');
  });
  const opts=['품의서입력(복수)지출','품의서입력(복수)지출_정부과제 회의비 신청','출장신청 및 출장경비 사전품의','출장보고서 및 정산 품의서'];
  d.querySelector('.dd').onclick=()=>{ const o=d.querySelector('.opts'); o.style.display='block'; o.innerHTML=opts.map(x=>'<div class="r">'+x+'</div>').join('');
    o.querySelectorAll('.r').forEach(r=>r.onclick=()=>{ form=r.textContent; d.querySelector('.dd').textContent=form; o.style.display='none'; }); };
}
route();
</script></body></html>`;

// 수신및참조 자동완성 조직도. MOCK_NO_ORG='연구지원팀' 처럼 쉼표로 빼면 그 부서가 없는 회사 (조직개편)
const ORG = ['구매팀', '경영지원부', '경영지원부(전자결재용)', '연구지원팀', '연구기획운영팀', '개발 2팀', '개발 1팀'];
// 구매의뢰서 작성 창 (실제 덤프 구조를 줄여서). MOCK_TEMPDRAFT=1 이면 "임시 저장 본문" 창을 늦게 띄움
const COMPOSE = `<!doctype html><html><head><meta charset="utf-8"><title>전자결재</title><style>
.OBTAutoCompleteChips_item__5KBpq{display:inline-block;margin:2px;padding:1px 4px;border:1px solid #aac} .ac{position:fixed;left:300px;top:220px;background:#fff;border:1px solid #888;z-index:9}
.ac li{padding:3px 8px;cursor:pointer;list-style:none} .tip{position:fixed;left:300px;top:200px;background:#333;color:#fff;font-size:11px;padding:2px 6px;z-index:10}
.tmp{position:fixed;inset:0;background:rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;z-index:20} .tmp .b{background:#fff;padding:16px}
</style></head><body>
<div><span class="title">전자결재</span><div class="topBtn">미리보기</div><div class="topBtn" id="keep">보관</div><div class="topBtn">상신</div></div>
<table border="1"><tbody>
<tr><td><p><span>기&nbsp;&nbsp;안&nbsp;&nbsp;자</span></p></td><td>이정우</td></tr>
<tr><td><p><span>작&nbsp;성&nbsp;부&nbsp;서</span></p></td><td class="bd_color textL pl5">개발 2팀</td></tr>
<tr><td><p><span>수신및참조</span><br></p></td><td><div class="referBox migFormEdit"><div class="flex-1 h-box"><p class="eapAutoChips flex-1"></p><div class="OBTAutoCompleteChips_Wrapper"><div data-orbit-component="OBTAutoCompleteChips" class="OBTAutoCompleteChips_wrapper__5KBpq" id="chips"><div class="OBTAutoCompleteChips_inputWrapper__5KBpq"><input type="text" value="" id="refin"></div></div></div><button class="btnImg ml4"><img alt=""></button></div></div></td></tr>
<tr><td><p><span>시&nbsp; 행&nbsp; 자</span></p></td><td><input type="text" placeholder="시행자를 입력해주세요."></td></tr>
<tr><td><p><span>제&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;목</span></p></td><td><div class="docTitleBox"><input type="text" maxlength="200" id="title"></div></td></tr>
</tbody></table>
<iframe id="editorView_UBAP001" src="/compose-editor.html" style="width:900px;height:600px"></iframe>
<input type="file" multiple id="files">
<script>
const ORG=__ORG__;
const chips=document.getElementById('chips'), inp=document.getElementById('refin');
const add=n=>{ const d=document.createElement('div'); d.className='OBTAutoCompleteChips_item__5KBpq OBTAutoCompleteChips_correct__5KBpq'; d.innerHTML='<div>'+n+' <button>x</button></div>'; chips.insertBefore(d, chips.lastElementChild); window.__chips=(window.__chips||[]).concat(n); };
const close=()=>document.querySelectorAll('.ac,.tip').forEach(x=>x.remove());
inp.addEventListener('input',()=>{ close(); const q=inp.value.trim(); if(!q) return; const hits=ORG.filter(o=>o.includes(q)); if(!hits.length) return;
  const t=document.createElement('div'); t.className='tip'; t.textContent='(주)레인보우로보틱스>본사>'+hits[0]; document.body.appendChild(t);   // 경로 말풍선 (누르면 안 됨)
  const u=document.createElement('ul'); u.className='ac'; u.innerHTML=hits.map(h=>'<li role="option"><span>👥</span> <span>'+h+'</span></li>').join(''); document.body.appendChild(u);
  u.querySelectorAll('li').forEach((li,i)=>li.onclick=()=>{ add(hits[i]); inp.value=''; close(); }); });
inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ const q=inp.value.trim(); const h=ORG.filter(o=>o.includes(q))[0]; if(h){ add(h); inp.value=''; close(); } } });
document.getElementById('files').addEventListener('change',e=>{ window.__files=[...e.target.files].map(f=>f.name); });
// 불러오는 동안 전체 덮개(OBTLoading)가 클릭을 먹는다 — 편집기는 이미 떠 있어도 (실제 구매의뢰서 작성 창, 2026-10-28)
if (__LOADING__) { const l=document.createElement('div'); l.setAttribute('data-orbit-component','OBTLoading'); l.className='OBTLoading_root OBTLoading_full'; l.style.cssText='position:fixed;inset:0;z-index:30;background:rgba(255,255,255,.01)'; document.body.appendChild(l);
  setTimeout(()=>{ l.className='OBTLoading_root OBTLoading_full OBTLoading_closed'; l.style.display='none'; }, __LOADING__); }
if (__TEMPDRAFT__) setTimeout(()=>{ const d=document.createElement('div'); d.className='tmp'; d.innerHTML='<div class="b"><p>작성 중이던 임시 저장 본문이 있습니다. 불러오시겠습니까?</p><button id="tc">취소</button><button id="to">확인</button></div>'; document.body.appendChild(d);
  document.getElementById('tc').onclick=()=>{ d.remove(); window.__tempdraft='cancel'; }; document.getElementById('to').onclick=()=>{ d.remove(); window.__tempdraft='load'; document.getElementById('title').value='옛 임시 제목'; }; }, __TEMPDELAY__);
</script></body></html>`;

const POPUP = `<!doctype html><html><head><meta charset="utf-8"><title>전자결재</title></head><body>
<div><span class="title">전자결재</span><div class="topBtn">미리보기</div><div class="topBtn" id="keep">보관</div><div class="topBtn">상신</div></div>
<div class="docTitleBox"><input type="text" maxlength="200" id="title"></div>
<iframe id="editorView_UBAP001" src="/editor.html" style="width:900px;height:700px"></iframe>
<input type="file" multiple id="files">
<script>
const q=new URLSearchParams(location.search); document.getElementById('title').value=q.get('title')||'';
document.getElementById('keep').onclick=async()=>{
  if(!confirm('보관하시겠습니까?')) return;
  const ed=document.getElementById('editorView_UBAP001').contentDocument.body.innerHTML;
  await fetch('/saved',{method:'POST',body:JSON.stringify({form:q.get('form'),title:document.getElementById('title').value,body:ed,files:document.getElementById('files').files.length})});
  document.title='보관됨';
};
</script></body></html>`;

function start(port = 0) {
  const srv = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/saved') {
      let b = ''; req.on('data', c => b += c); req.on('end', () => { saved.push(JSON.parse(b)); res.end('ok'); }); return;
    }
    const send = (body, type = 'text/html; charset=utf-8') => { res.writeHead(200, { 'Content-Type': type }); res.end(body); };
    if (req.url === '/settle.js') return send(fs.readFileSync(path.join(__dirname, 'settle.js'), 'utf8'), 'text/javascript; charset=utf-8');
    if (req.url === '/settle/state' && req.method === 'POST') { let b = ''; req.on('data', c => b += c); req.on('end', () => { settle = JSON.parse(b); res.end('ok'); }); return; }
    if (req.url === '/review-comment') { let b = ''; req.on('data', x => b += x); return req.on('end', () => { const { id, contents, recv } = JSON.parse(b), d = review.docs[id] = review.docs[id] || {};
      d.comments = [{ commentSeq: `n${(d.comments || []).length}`, depth: 1, empName: '나회계', deptName: '회계팀', createDate: '2026-12-18 10:00:00', contents, recv }, ...(d.comments || [])]; send('{}', 'application/json'); }); }
    if (req.url.startsWith('/review?')) {
      const q = new URL(req.url, 'http://x').searchParams, id = q.get('id'), d = review.docs[id] || {};
      return send(JSON.stringify({ eap111A19: { docContents: { basicHtml: d.html || '' } }, eap111A15: { resultList: (d.refs || []).map(r => ({ docId: r, formId: '9', docTitle: '품의 ' + r })) },
        eap110A90: { list: (d.files || []).map(f => ({ fileKey: f.sn, dispFileNm: f.name, fileExtsn: f.ext })) }, gw026A03: { commentList: d.comments || [] }, eap126A05: d.line || [{ act_nm: '결재', user_name: '이정호', duty_name: '대표이사', doc_line_sts_nm: '대기' }], ecm001A03: review.files[id] ?? null }[q.get('kind')]), 'application/json');
    }
    if (req.url.endsWith('/empPic/thum_p1')) return send(fs.readFileSync(path.join(__dirname, '../../src/ui/public/favicon.png')), 'application/octet-stream');
    if (req.url === '/pending') return send(JSON.stringify(pending), 'application/json');
    if (req.url === '/eap/eap110A21') { let b = ''; req.on('data', c => b += c); req.on('end', () => { pending = pending.filter(d => String(d.DOC_ID) !== b); res.end('{"resultCode":0}'); }); return; }
    if (req.url === '/settle/state') return send(JSON.stringify(settle), 'application/json');
    if (req.url === '/' || req.url.startsWith('/?')) return send(INDEX.replace('__SEARCH__', process.env.MOCK_SEARCH || 'button').replace('__SLOW__', JSON.stringify(slow)));
    if (req.url.startsWith('/popup.html')) return send(POPUP);
    if (req.url === '/compose.js') return send(fs.readFileSync(path.join(__dirname, 'compose.js'), 'utf8'), 'text/javascript; charset=utf-8');
    if (req.url.startsWith('/compose.html')) return send(COMPOSE.replace('/compose-editor.html', '/compose-editor.html' + (req.url.split('?')[1] ? '?' + req.url.split('?')[1] : '')).replace('__ORG__', JSON.stringify(ORG.filter(o => !(process.env.MOCK_NO_ORG || '').split(',').includes(o)))).replace('__TEMPDRAFT__', process.env.MOCK_TEMPDRAFT ? 'true' : 'false').replace(/__LOADING__/g, String(Number(process.env.MOCK_LOADING) || 0)).replace('__TEMPDELAY__', String(Number(process.env.MOCK_TEMPDRAFT) > 1 ? Number(process.env.MOCK_TEMPDRAFT) : 700)));
    if (req.url.startsWith('/compose-editor.html')) return send(`<!doctype html><html><head><meta charset="utf-8"></head><body contenteditable="true">${fs.readFileSync(path.join(FIX, /방문객/.test(decodeURIComponent(req.url)) ? 'visitor_body.html' : /과제/.test(decodeURIComponent(req.url)) ? 'purchase_project_body.html' : 'purchase_body.html'), 'utf8')}</body></html>`);   // 양식마다 실제 본문
    if (req.url.startsWith('/editor.html'))
      return send(`<!doctype html><html><head><meta charset="utf-8"></head><body contenteditable="true">${fs.readFileSync(path.join(FIX, process.env.MOCK_FORM || 'apply_form_body.html'), 'utf8')}</body></html>`);
    res.writeHead(404); res.end();
  });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ srv, url: `http://127.0.0.1:${srv.address().port}`, saved })));
}

module.exports = { start, setSlowLogin: s => { slow = s; }, setPending: p => { pending = p; }, setReview: r => { review = r; }, setSettle: s => { settle = s; }, getSettle: () => settle };
