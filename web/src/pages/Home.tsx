import type { Me } from "../auth";
import {
  Bell,
  CharacterSwitch,
  FitLine,
  FlowLine,
  HeroTitle,
  MeButton,
  NewsDot,
  PixelIcon,
  TopBar,
} from "../ui";
import { VERSION } from "../patchnotes";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { enablePush, markPushAsked, shouldAskPush } from "../push";
import {
  COLS,
  INFO_TILES,
  MAX_SLOTS,
  canGcoin1,
  canPreview,
  canSee,
  clickItem,
  gridSlots,
  isLocked,
  isUpdated,
  itemOf,
  pressItem,
  resetLayout,
  searchUp,
  setEditing,
  useLauncher,
} from "../launcher";
import type { LaunchItem, Layout } from "../launcher";
import { newsFor, useDiaryOn, useMaint, useNews } from "../news";
import type { Maint } from "../news";
import { ClickHint, openGuide } from "../tutorial";
import { showNew } from "../updates";
import { useBackClose } from "../backClose";
import { emojiPic } from "../emojiIcons";

/**
 * 칸 그림: 이모지 (상점 칸만 게임 상점 그림). 제작자 요청 2026-10-31: 게임 아이템 그림을 키운 아이콘은 뭉개져서
 * 보기 싫다, 게임 그림을 굳이 쓸 필요 없다
 */
export function TileIcon({ t }: { t: LaunchItem }) {
  // 이모지도 그림으로 (제작자 2026-11-12 '아이콘 폰인데 pc랑 다르자너': 이모지는 기기 글꼴이라 폰과 PC 가 달랐다, emojiIcons.ts)
  const pic = t.iconPic ?? emojiPic(t.icon);
  return pic ? <img className="tile-pic" src={pic} alt="" draggable={false} /> : <>{t.icon}</>;
}

/**
 * 칸 하나 (홈과 정보가 같이 쓴다). editable: 홈 칸 (꾹 눌러 편집, 끌어서 옮기기, launcher.ts), index: 홈 격자의 자리 번호
 */
function TileCell({
  me,
  t: item,
  editable = false,
  dragKey,
  index,
}: {
  me: Me;
  t: LaunchItem;
  editable?: boolean;
  dragKey?: string;
  index?: number;
}) {
  // 성장코인샵: 1군을 열기 전(길드원)에는 예전 2군 칸 그대로 ('2군 전용' 띠와 은빛, 갈라지지 않음. 제작자 2026-11-15 '2군 안의 내용은 그대로')
  const t = item.key === "gcoin" && !canGcoin1(me) ? { ...item, ribbon: "2군 전용", ring: "silver" as const, split: undefined } : item;
  const news = useNews();
  // 고친 메뉴: 다른 색 테두리와 'UPDATE' (그 메뉴에 처음 들어가면 사라진다, updates.ts). '정보'는 안의 메뉴가 고쳐졌을 때도
  const updated = isUpdated(me.id, t);
  // 새로 연 메뉴: 하루 동안 'NEW' (updates.ts MENU_NEW, 제작자 요청 2026-11-05)
  const fresh = !t.soon && !t.locked && showNew(t.to);
  // 개발 중인 칸: 길드원은 못 들어가고 앱개발자는 들어간다 (표시는 같이 보인다)
  const locked = isLocked(t, me);
  const className =
    "tile" +
    (t.soon ? " tile-soon" : "") +
    (locked ? " tile-locked" : "") +
    (t.ring ? ` tile-ring tile-ring-${t.ring}` : "") +
    (fresh ? " tile-new tile-fresh" : updated ? " tile-new" : "") +
    (dragKey === t.key ? " launch-drag-src" : "");
  const inside = (
    <>
      {/* 우주 배경을 켜면 칸 바탕이 반투명이라, 도는 빛은 테두리 안에만 (styles.css .tile-ring-fx) */}
      {t.ring && <i className="tile-ring-fx" aria-hidden />}
      {t.ribbon && <span className="tile-ribbon">{t.ribbon}</span>}
      {/* 오른쪽 위 글자만 (장비대여 담당자 '담당자' / '멍멍', 제작자 요청 2026-11-03). UPDATE 표와 자리가 같아 표가 붙어 있는 동안은 숨기고,
          표가 사라지면(한 번 들어가면) 보인다 (제작자: '업데이트는 어차피 한 번 누르면 사라지니까 우측 위로 해도 돼') */}
      {t.corner && !updated && !fresh && (
        <span className={"tile-corner" + (newsFor(news, t.key) > 0 ? " tile-corner-low" : "")}>
          {t.corner.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      )}
      {fresh ? <span className="tile-update tile-fresh-tag">NEW</span> : updated && <span className="tile-update">UPDATE</span>}
      {/* 사람들이 새로 올린 글·물건 수 (news.ts, 'UPDATE' 와 따로) */}
      {newsFor(news, t.key) > 0 && (
        <span className="news-badge tile-news">
          {newsFor(news, t.key) > 99 ? "99+" : newsFor(news, t.key)}
        </span>
      )}
      <span className="tile-icon">
        <TileIcon t={t} />
      </span>
      {/* 칸 크기는 모두 같게 (제작자 요청: 작은 칸 기준): 이름은 줄을 바꾸지 않고 들어갈 만큼 글자를 줄인다 */}
      <FitLine className="tile-title" text={t.title} wrap={false} />
      {t.soon && <span className="tile-badge">{t.badge ?? "준비 중"}</span>}
    </>
  );
  const handlers = editable
    ? {
        "data-slot": t.key,
        "data-zone": "grid",
        "data-index": index,
        onPointerDown: (e: ReactPointerEvent<HTMLElement>) =>
          pressItem(e, t.key, true),
        onClick: clickItem,
        onContextMenu: (e: ReactMouseEvent) => e.preventDefault(),
      }
    : {};
  if (t.split && !locked)
    return <SplitTile t={t} className={className} inside={inside} handlers={handlers} editable={editable} />;
  return locked ? (
    <span className={className} aria-disabled="true" {...handlers}>
      {inside}
    </span>
  ) : (
    <a className={className} href={t.to} draggable={false} {...handlers}>
      {inside}
    </a>
  );
}

/** 갈라질 때 튀는 불티 (각도, 거리) */
const SPLIT_SPARKS = Array.from({ length: 14 }, (_, i) => ({
  a: (i % 2 ? 1 : -1) * (15 + ((i * 37) % 70)),
  d: 28 + ((i * 13) % 26),
  y: ((i * 29) % 80) - 40,
}));

/**
 * 누르면 좌우로 갈라지는 칸 (성장코인샵 1군 · 2군, 제작자 2026-11-15 '버튼을 누르면 좌우로 갈라지게 A안으로 위아래 높이 꽉차게', '애니메이션 지리게'):
 * 평소에는 한 칸. 누르면 칸이 움찔하고 가운데로 번개처럼 금이 가며 불티가 튀고, 두 쪽이 문짝처럼 양옆으로 날아가며
 * 칸 높이를 꽉 채운 금색 '1군' · 은색 '2군' 단추가 튀어나온다 (둘레를 빛이 돌고, 동전이 통통). 단추를 누르면 그 군의 상점으로,
 * 칸 밖을 누르거나 폰 뒤로 가기면 다시 한 칸으로 닫힌다. 움직임은 transform·opacity 만, 움직임 줄이기면 바로 바뀐다 (styles.css .gs-*)
 */
function SplitTile({
  t,
  className,
  inside,
  handlers,
  editable,
}: {
  t: LaunchItem;
  className: string;
  inside: JSX.Element;
  handlers: Record<string, unknown>;
  editable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [boot, setBoot] = useState(0);
  const news = useNews();
  useBackClose(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el?.closest?.(`[data-split="${t.key}"]`)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open, t.key]);
  const onClick = (e: ReactMouseEvent<HTMLElement>) => {
    if (editable && clickItem(e)) return;
    if ((e.target as Element).closest?.(".gs-btn")) return;
    e.preventDefault();
    if (!open) {
      navigator.vibrate?.([12, 30, 18]);
      setBoot((n) => n + 1);
      setOpen(true);
    }
  };
  return (
    <div
      className={className + " gsplit" + (open ? " gsplit-open" : "")}
      role="button"
      tabIndex={0}
      aria-expanded={open}
      aria-label={`${t.title} · ${t.split!.map((s) => s.label).join(" · ")}`}
      data-split={t.key}
      {...handlers}
      onClick={onClick}
      onKeyDown={(e) => {
        if (!open && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          setBoot((n) => n + 1);
          setOpen(true);
        }
      }}
    >
      {/* 새 것 수는 갈라지는 두 쪽(잘림) 밖에 하나만 (닫혀 있을 때) */}
      {!open && newsFor(news, t.key) > 0 && (
        <span className="news-badge tile-news gs-tile-news">{newsFor(news, t.key) > 99 ? "99+" : newsFor(news, t.key)}</span>
      )}
      <span className="gs-face gs-face-l" aria-hidden={open}>
        {inside}
      </span>
      <span className="gs-face gs-face-r" aria-hidden="true">
        {inside}
      </span>
      {/* 갈라지는 순간만: 번쩍, 금, 불티, 충격파 (열 때마다 다시 그린다) */}
      {open && (
        <span key={boot} className="gs-burst" aria-hidden="true">
          <i className="gs-flash" />
          <svg className="gs-crack" viewBox="0 0 10 100" preserveAspectRatio="none">
            <polyline points="5,0 3,14 7,27 2,41 8,55 3,69 7,83 4,100" />
          </svg>
          <i className="gs-wave" />
          {SPLIT_SPARKS.map((p, i) => (
            <i
              key={i}
              className="gs-spark"
              style={{ ["--sx" as string]: `${p.d * (p.a < 0 ? -1 : 1)}px`, ["--sy" as string]: `${p.y}px`, ["--sd" as string]: `${(i % 5) * 18}ms` }}
            />
          ))}
        </span>
      )}
      {t.split!.map((s, i) => (
        <a
          key={s.to}
          className={`gs-btn gs-btn-${i ? "r" : "l"} gs-${s.tone}`}
          href={s.to}
          tabIndex={open ? 0 : -1}
          aria-hidden={!open}
          draggable={false}
        >
          <i className="gs-glow" aria-hidden="true" />
          <span className="gs-btn-in">
            <TileIcon t={t} />
            <b>{s.label}</b>
          </span>
          {/* 배지는 군마다 따로 (제작자 2026-11-17 '1군인지 2군인지 모르겠다', '과정마다 다 달아야'):
              1군 = 기다리는 1군 신청(담당자) + 담당자가 더 준 코인(아직 팝업으로 안 본 것), 2군 = 기다리는 2군 신청(담당자) */}
          {(() => {
            const c = s.to === "#/gcoin1" ? (news["gcoin.staff1"] ?? 0) + (news["gcoin.gift"] ?? 0) : (news["gcoin.staff"] ?? 0);
            return c > 0 ? <span className="news-badge gs-news">{c > 99 ? "99+" : c}</span> : null;
          })()}
        </a>
      ))}
    </div>
  );
}

/** 칸 목록을 위부터 채워 그린다 (정보 화면, 홈의 '개발 중' 묶음) */
function Tiles({ me, tiles }: { me: Me; tiles: LaunchItem[] }) {
  return (
    <nav className="tiles">
      {tiles.map((t) => (
        <TileCell key={t.key} me={me} t={t} />
      ))}
    </nav>
  );
}

/**
 * 홈 칸 격자: 배치의 자리 그대로 (제작자 요청 2026-11-03: 위로 몰지 말고 중간에 빈 자리가 있어도 그대로, 편집 때는 정해진 자리에만 놓는다).
 * 빈 자리와 이 사람에게 안 보이는 칸(운영진 칸, 개발 중 칸)의 자리는 빈 칸으로 둔다 (평소에는 안 보이고 편집 중에만 점선 칸).
 * 편집 중에는 아래에 빈 줄을 하나 더 두어 더 아래로도 놓을 수 있다
 */
/** 비공개 일지 칸 (launcher ITEMS 에 넣지 않는다) */
const DIARY_TILE: LaunchItem = { key: "diary", title: "일지", to: "#/diary", icon: "📜", match: ["diary"] };
/** 부주일지 칸 (부주의뢰함에서 성사된 의뢰가 있는 사람과 앱개발자만, /api/me 의 bujuBooks. launcher ITEMS 에 넣지 않는다) */
const BOOK_TILE: LaunchItem = { key: "bujubook", title: "부주일지", to: "#/bujubook", icon: "📒", match: ["bujubook"] };

function HomeGrid({
  me,
  layout,
  editing,
  dragKey,
}: {
  me: Me;
  layout: Layout;
  editing: boolean;
  dragKey?: string;
}) {
  // 일지 접속 토글로 지금 켠 사람 (보는 사람에게만 온다, 제작자 2026-12-07 '일지 칸 오른쪽에 퓨앙 접속 중')
  const diaryOn = useDiaryOn();
  const slots = gridSlots(layout).map((k) => (k ? itemOf(k) : undefined));
  const shown = (t: LaunchItem | undefined): t is LaunchItem =>
    !!t && canSee(t, me) && !t.soon;
  let last = -1;
  slots.forEach((t, i) => {
    if (shown(t)) last = i;
  });
  // 비공개 일지 칸 (보는 사람만, server/diary.ts): 배치에 넣지 않고(배치는 서버에 저장되고 사용 기록에 남아서) 명예의 전당 칸 바로 뒤에 끼워 그린다
  // (제작자 2026-11-24 '명예 전당 다음에'. 명예의 전당이 홈에 없으면 마지막 칸 뒤). 뒤 칸들은 한 칸씩 밀려 보일 뿐 배치는 그대로. 편집 중에는 숨긴다
  const hallAt = slots.findIndex((t) => shown(t) && t.key === "hall");
  const at = hallAt >= 0 ? hallAt + 1 : last + 1;
  // 부주일지 칸 (부주의뢰함에서 성사된 의뢰마다, 제작자 2026-12-16 '그들만의 부주일지 버튼, 물론 나는 항상 보이게'): 비공개 일지 칸 바로 뒤에 같은 식으로
  const extras: ReactNode[] = editing
    ? []
    : [
        ...(me.diary
          ? [
              <a key="diary" className="tile" href="#/diary" draggable={false} data-notap>
                <span className="tile-icon">
                  <TileIcon t={DIARY_TILE} />
                </span>
                <FitLine className="tile-title" text={me.diary ?? DIARY_TILE.title} wrap={false} />
                {diaryOn.length > 0 ? (
                  <span className="tile-corner tile-corner-on">
                    <span>{diaryOn.join(" · ")}</span>
                    <span>접속 중</span>
                  </span>
                ) : (
                  <span className="tile-corner tile-corner-off">
                    <span>오프라인</span>
                  </span>
                )}
              </a>,
            ]
          : []),
        ...(me.bujuBooks !== undefined
          ? [
              <a key="bujubook" className="tile" href="#/bujubook" draggable={false} data-notap>
                <span className="tile-icon">
                  <TileIcon t={BOOK_TILE} />
                </span>
                <FitLine className="tile-title" text={BOOK_TILE.title} wrap={false} />
                {me.bujuBooks > 0 && (
                  <span className="tile-corner">
                    <span>{me.bujuBooks}개</span>
                  </span>
                )}
              </a>,
            ]
          : []),
      ];
  const used = Math.min(last + 1, MAX_SLOTS);
  const rows = Math.ceil((used + extras.length) / COLS) + (editing ? 1 : 0);
  const n = Math.min(rows * COLS, MAX_SLOTS + extras.length);
  return (
    <nav className="tiles home-tiles" data-zone="grid">
      {Array.from({ length: n }, (_, j) => {
        if (j >= at && j < at + extras.length) return extras[j - at];
        const i = j >= at + extras.length ? j - extras.length : j;
        const t = slots[i];
        return shown(t) ? (
          <TileCell
            key={t.key}
            me={me}
            t={t}
            editable
            dragKey={dragKey}
            index={i}
          />
        ) : (
          <span
            key={"empty-" + i}
            className="tile tile-empty"
            data-index={i}
            data-zone="grid"
            aria-hidden="true"
          />
        );
      })}
    </nav>
  );
}

/** 정보 (#/info): 위키 자료 메뉴 모음 (사냥터, 장비도 여기) */
export function InfoPage({ me }: { me: Me }) {
  return (
    <>
      <TopBar title="정보" />
      <Tiles me={me} tiles={INFO_TILES} />
    </>
  );
}

export function Home({ me }: { me: Me }) {
  const L = useLauncher();
  // 배치 편집 중에는 폰 뒤로 가기가 편집만 끝낸다 (backClose.ts)
  useBackClose(L.editing, () => setEditing(false));
  const layout = L.preview ?? L.layout;
  // 검색은 아래 탭에 있으면 홈에 검색 칸을 두지 않고, 홈으로 올리면 맨 위에 검색 칸이 생긴다 (제작자 요청 2026-11-01)
  const hasSearch = searchUp(layout);
  // 열린 칸만 홈 격자에 보이고, 개발 중·검토 후 오픈 칸은 그 아래 접힌 '개발 중' 묶음에 (제작자 요청 2026-11-02: 평소에는 접혀서 안 보이게)
  const soon = gridSlots(layout)
    .map(itemOf)
    .filter((t): t is LaunchItem => !!t && canSee(t, me) && !!t.soon);
  const [showSoon, setShowSoon] = useState(false);
  const foldNews = useNews();
  const dragKey = L.drag?.moved ? L.drag.key : undefined;

  return (
    <div className={"home" + (L.editing ? " launch-editing" : "")}>
      <header className="hero">
        {/* 앱 안에서는 게임 속 1군 길드마크 (12칸 그대로), 폰 홈 화면 아이콘은 고화질 원본 (제작자 요청) */}
        {/* 길드마크를 누르면 홈 튜토리얼 (제작자 요청 2026-11-02 '홈 화면 설명은 길드마크 누르면', src/tutorial.tsx) */}
        <button
          className="hero-mark-btn"
          onClick={() => openGuide("홈")}
          aria-label="홈 튜토리얼"
        >
          <img
            className="hero-mark"
            src="guild-mark.png"
            alt=""
            width={72}
            height={72}
          />
          <ClickHint title="홈" />
        </button>
        <div>
          <HeroTitle />
          <p className="hero-sub">
            사파이어 길드 포탈
            {/* 로그인한 사람: 초록 점과 닉네임. 닉네임은 10글자까지라 자르지 않고, 자리가 모자라면 다음 줄로 */}
            <span className="hero-user">
              {/* 알림: 닉네임 앞 작은 🔔 (위의 단추 줄은 좁은 폰에서 'web' 과 겹쳐서) */}
              <Bell className="hero-bell" size={16} />
              {/* 초록 점과 닉네임: 캐릭터를 묶었으면 눌러서 캐릭터 바꾸기 (부캐 묶기) */}
              <CharacterSwitch />
            </span>
          </p>
        </div>
        {/* 내 정보 (직업, 레벨, 캐릭터 사진, 비밀번호, 로그아웃): 'web' 오른쪽의 사람 단추 (제작자 요청) */}
        <MeButton className="pill hero-me" size={32} />
      </header>

      {/* 아이모 점검 전광판: 공식 점검 글이 뜨면 점검이 끝날 때까지 (제작자 요청 2026-11-01) */}
      <MaintBanner />

      {/* 배치 편집 중 (홈 칸을 꾹 누르면): 끌어서 홈 칸끼리, 홈 칸과 아래 탭 사이를 옮긴다 (launcher.ts) */}
      {L.editing && (
        <div className="panel launch-bar">
          <b>배치 편집</b>
          <button className="pill" onClick={resetLayout}>
            기본 배치
          </button>
          <button
            className="pill pill-on"
            onClick={() => setEditing(false)}
            data-tut-dismiss
          >
            완료
          </button>
        </div>
      )}

      <PushAsk />

      {hasSearch && (
        <a
          className={
            "search-entry" + (dragKey === "search" ? " launch-drag-src" : "")
          }
          href="#/search"
          draggable={false}
          data-slot="search"
          data-zone="grid"
          onPointerDown={(e) => pressItem(e, "search", true)}
          onClick={clickItem}
          onContextMenu={(e) => e.preventDefault()}
        >
          <PixelIcon name="search" size={16} /> 아이템, 몬스터, 사냥터 검색
        </a>
      )}

      <HomeGrid me={me} layout={layout} editing={L.editing} dragKey={dragKey} />

      {soon.length > 0 && !L.editing && (
        <>
          <button
            className="soon-fold"
            onClick={() => setShowSoon((v) => !v)}
            aria-expanded={showSoon}
          >
            개발 중 {soon.length} {showSoon ? "▴" : "▾"}
            {/* 접힌 칸 안의 새 것 수 (장비대여 새 신청 등, 미리 보는 사람만) */}
            {canPreview(me) && !showSoon && (
              <NewsDot
                n={soon.reduce((n, t) => n + newsFor(foldNews, t.key), 0)}
              />
            )}
          </button>
          {/* 안의 칸은 운영진(길드마스터, 오피서)과 앱개발자만 (제작자 요청 2026-11-02). 길드원은 단추만 */}
          {showSoon &&
            (canPreview(me) ? (
              <Tiles me={me} tiles={soon} />
            ) : (
              <p className="soon-closed">운영진에게만 보여요</p>
            ))}
        </>
      )}
    </div>
  );
}

/**
 * 홈의 아래 탭 바로 위 작은 글씨 둘. 화면이 떠오르는 효과(.page 의 transform) 밖에 두어야 처음부터 아래에 있다
 * (제작자 요청 2026-11-02: 위에 있다가 확 내려왔다). App.tsx 가 홈일 때 <main> 옆에 그린다
 */
export function HomeCorner() {
  const L = useLauncher();
  return (
    <>
      {/* 배치 편집: 아래 탭 왼쪽 끝 바로 위에 작게 (제작자 요청 2026-11-01: 꾹 누르기와 함께, 버전 글씨의 반대편) */}
      {!L.editing && (
        <button className="home-edit" onClick={() => setEditing(true)}>
          ⚙️ 배치 편집
        </button>
      )}

      {/* 아래 탭 챗봇 아이콘 바로 위에 아주 작게: 누르면 처음부터 지금까지의 패치 내역 (제작자 요청). 2026-11-01 정식 오픈 v1.0 */}
      <a className="home-version" href="#/patch">
        v{VERSION}
      </a>
    </>
  );
}

/** 폰 알림 켜기 카드 (한 번만): 브라우저는 사용자가 눌러야 알림을 허락받을 수 있어서 처음 한 번 묻는다 (제작자 요청: 기본은 허용) */
function PushAsk() {
  const [show, setShow] = useState(shouldAskPush);
  const [busy, setBusy] = useState(false);
  if (!show) return null;
  const close = () => {
    markPushAsked();
    setShow(false);
  };
  return (
    <div className="panel push-ask">
      <span>📱 폰 알림</span>
      <button
        className="pill pill-on"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await enablePush().catch(() => null);
          close();
        }}
      >
        켜기
      </button>
      <button className="pill" onClick={close}>
        나중에
      </button>
    </div>
  );
}

const DOW = "일월화수목금토";
/** 한국 시간 '11/5(목)', '10:30' */
function kstParts(ms: number) {
  const d = new Date(ms + 9 * 3_600_000);
  return {
    day: `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DOW[d.getUTCDay()]})`,
    hm: `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`,
  };
}

/** 띠의 윗줄: '11/5(목) 10:30 ~ 15:00 정기 점검 (연장) · 시리온 서버' */
function maintTop(m: Maint): string {
  const s = kstParts(m.start);
  const e = m.end !== null ? kstParts(m.end) : null;
  const range = `${s.day} ${s.hm} ~ ${e ? (e.day === s.day ? "" : e.day + " ") + e.hm : "종료 시까지"}`;
  return `${range} ${m.label}${m.extended ? " (연장)" : ""}${m.servers ? " · " + m.servers : ""}`;
}

/**
 * 아이모 점검 띠 (제작자 요청 2026-11-01, 2026-11-02 고침: '위아래 폭은 엄청 얇게, 반투명, 테두리 없는 띠, 글씨는 작게,
 * 점검이 이때부터 이때 있구나 하는 인상만'): 좌우를 꽉 채운 얇은 공사 띠 한 줄에 '정기 점검 11/5(목) 10:30 ~ 15:00 · 점검 내용'이 흐른다.
 * 공식 점검 글이 올라온 때부터 점검이 끝날 때까지만 (눌러 봐도 없어지지 않는다). 서버가 점검 글을 2분마다 새로 받는다 (연장 공지도, server/maint.ts).
 * 누르면 그 공식 글
 */
function MaintBanner() {
  const list = useMaint();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(t);
  }, []);
  const shown = list.filter((m) =>
    m.end !== null ? m.end > now : now < m.start + 12 * 3_600_000,
  );
  if (!shown.length) return null;
  return (
    <div className="maint-wrap">
      {shown.map((m) => {
        const on = now >= m.start;
        return (
          <a
            key={m.id}
            className={"maint" + (on ? " maint-on" : "")}
            href={`#/official/${m.id}`}
            aria-label={maintTop(m)}
          >
            <span className="maint-dot" aria-hidden />
            <FlowLine
              text={
                (on ? "점검 중 · " : "") +
                maintTop(m) +
                (m.content ? "  ·  " + m.content : "")
              }
            />
          </a>
        );
      })}
    </div>
  );
}
