# 부주의뢰함 예전 화면 (의뢰 · 부주러 · 내 의뢰)

2026-12-16 에 만들어 연 화면. 2026-12-21 길드원 카톡 요청으로 부주의뢰함을 '안내 글 + 문의하기' 한 화면으로 바꾸며 뺐다 (제작자 '싹 빼고 안내+문의만').
빌드에 안 들어간다. 서버(`web/server/buju.ts`, `web/functions/api/buju/index.ts`·`[id].ts`·`worker.ts`)와 D1 표, 이미 생긴 부주일지(`#/bujubook`)는 그대로 둔다.
되살리려면 이 `Buju.tsx` 의 `BujuPage` 를 `web/src/pages/Buju.tsx` 로 다시 옮기고 `/api/news` 의 'buju:<의뢰>' 배지 줄(커밋 기록 참고)을 되살린다.
