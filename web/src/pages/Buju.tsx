// 부주의뢰함 (#/buju, 서버 server/buju.ts · functions/api/buju/ask.ts). 2026-12-21 길드원 카톡 요청으로 안내 글과 '문의하기' 하나로 바꿨다
// ('2명 이상 신용인들로 구성해서 경험치 측정 후 부주 해 드립니다', '문의 버튼만 따로', '누른 사람한테 개인톡으로 안내', 제작자 '싹 빼고 안내+문의만').
// 누르면 받는 사람(Pages 비밀값 BUJU_STAFF)에게 알림, 받는 사람은 이 화면 아래 '받은 문의'에서 누가 눌렀는지와 카톡 단추를 본다.
// 예전 의뢰 · 부주러 · 내 의뢰 화면은 archive/buju-board/. 부주일지 목록(#/bujubook)도 이 파일 (BujuBooksPage).
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "../auth";
import type { Me } from "../auth";
import { useAsync } from "../data";
import { KakaoButton, Nick } from "../kakao";
import { ago } from "../market";
import { go } from "../router";
import { Loading, NewTag, TopBar } from "../ui";
import { markThingSeen, thingNew } from "../news";
import { fetchBooks } from "../buju";
import type { BujuBook } from "../buju";
import "./buju.css";

interface AskData {
  mine: number | null;
  staff: boolean;
  asks: { id: number; user: string; at: number }[];
}

export function BujuPage(_props: { me: Me; query?: URLSearchParams }) {
  const [reload, setReload] = useState(0);
  const { data, error } = useAsync(useCallback(() => api<AskData>("/api/buju/ask"), [reload]), "buju.ask");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  // 받는 사람: 화면을 보면 새 문의 배지를 지운다 (지우기 전에 새 것을 적어 두어 줄에 N 표)
  useEffect(() => {
    if (!data?.staff || !data.asks.length) return;
    const ks = data.asks.map((a) => `buju:a${a.id}`);
    setFresh(new Set(data.asks.filter((a) => thingNew(`buju:a${a.id}`) > 0).map((a) => a.id)));
    markThingSeen(...ks);
  }, [data]);
  const ask = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ ok: true; at: number }>("/api/buju/ask", "POST", {});
      setSent(r.at);
      setReload((n) => n + 1);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const last = sent ?? data?.mine ?? null;
  return (
    <>
      <TopBar title="부주의뢰함" />
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <div className="panel bj-ask">
            <p className="bj-ask-text">
              2명 이상 신용인들로 구성해서
              <br />
              경험치 측정 후 부주 해 드립니다.
              <small>(시급별로도 받습니다)</small>
            </p>
            <button className="bj-new bj-ask-btn" onClick={ask} disabled={busy}>
              {busy ? "보내는 중…" : "문의하기"}
            </button>
            {err && <div className="error">{err}</div>}
            {last && (
              <div className="bj-ask-done">
                <b>문의했어요</b>
                <span>개인톡으로 안내드리겠습니다</span>
                <small>{ago(last)}</small>
              </div>
            )}
          </div>
          {data.staff && (
            <>
              <h3 className="bj-ask-head">받은 문의 {data.asks.length}</h3>
              {data.asks.length === 0 ? (
                <div className="empty">아직 없어요.</div>
              ) : (
                <ul className="mk-list">
                  {data.asks.map((a) => (
                    <li key={a.id} className="mk-item">
                      <div className="mk-row bj-ask-row">
                        <span className="mk-name">
                          <b>
                            <NewTag on={fresh.has(a.id)} />
                            <Nick name={a.user} /> <KakaoButton name={a.user} nested />
                          </b>
                        </span>
                        <small>{ago(a.at)}</small>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

/** 부주일지 목록 (#/bujubook): 비공개 일지(보는 사람만) 맨 위, 그 아래 성사된 의뢰마다. 하나뿐이면 바로 그 일지로 */
export function BujuBooksPage({ me }: { me: Me }) {
  const { data: books, error } = useAsync(useCallback(() => fetchBooks(), []), "bujubooks");
  const dev = me.role === "developer";
  useEffect(() => {
    if (books && books.length === 1 && !me.diary && !dev) go(`#/bujubook/${books[0].id}`, true);
  }, [books, me.diary, dev]);
  const partner = (b: BujuBook) => (b.side === "asker" ? b.worker : b.side === "worker" ? b.asker : `${b.asker} → ${b.worker}`);
  return (
    <>
      <TopBar title="부주일지" />
      {!books ? (
        <Loading error={error} />
      ) : (
        <ul className="mk-list bj-books">
          {me.diary && (
            <li className="mk-item" data-notap>
              <a className="mk-row" href="#/diary">
                <span className="mk-name">
                  <b>{me.diary}</b>
                </span>
              </a>
            </li>
          )}
          {books.map((b) => (
            <li key={b.id} className={"mk-item" + (b.status === "done" ? " mk-done" : "")}>
              <a className="mk-row" href={`#/bujubook/${b.id}`}>
                <span className={"rq-status " + (b.status === "doing" ? "rq-status-accepted" : "rq-status-done")}>{b.status === "doing" ? "진행 중" : "완료"}</span>
                <span className="mk-name">
                  <b>{b.char}</b>
                  <small>{partner(b)}</small>
                </span>
                <span className="mk-price">
                  <b>{b.openWon.toLocaleString("ko-KR")}원</b>
                  <small>정산 전 {b.openRuns}개</small>
                </span>
              </a>
            </li>
          ))}
          {!books.length && !me.diary && <div className="empty">아직 부주일지가 없어요. 부주의뢰함에서 의뢰가 성사되면 생겨요.</div>}
        </ul>
      )}
    </>
  );
}
