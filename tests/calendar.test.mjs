import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCalendarEntries,
  buildSundayCalendarGrid,
  isExcludedPhotoDoc,
} from "../site/modules/calendar.js";
import { findStoryHighlightByDate } from "../site/modules/instagram.js";
import {
  buildChatLogGroups,
  computeVisibleCountForDate,
  renderChatLogView,
} from "../site/modules/setlog.js";
import { buildHomeCalendarHtml } from "../site/modules/home.js";

test("isExcludedPhotoDoc excludes photo channel, legacy photo category, and system docs", () => {
  assert.equal(isExcludedPhotoDoc({ id: "__site_menus__", data: { _system: "menus" } }), true);
  assert.equal(isExcludedPhotoDoc({ id: "p1", data: { channel: "photos", date: "2026-12-01" } }), true);
  assert.equal(isExcludedPhotoDoc({ id: "p2", data: { category: "Selfie", date: "2026-12-01" } }), true);
  assert.equal(isExcludedPhotoDoc({ id: "p3", data: { mediaType: "photo", date: "2026-12-01" } }), true);

  assert.equal(isExcludedPhotoDoc({ id: "ig1", data: { channel: "instagram", mediaType: "photo", date: "2026-12-01" } }), false);
  assert.equal(isExcludedPhotoDoc({ id: "rn1", data: { channel: "rednote", date: "2026-12-01" } }), false);
  assert.equal(isExcludedPhotoDoc({ id: "sl1", data: { channel: "setlog", date: "2026-12-01" } }), false);
  assert.equal(isExcludedPhotoDoc({ id: "v1", data: { channel: "videos", date: "2026-12-01" } }), false);
  assert.equal(isExcludedPhotoDoc({ id: "m1", data: { channel: "musics", date: "2026-12-01" } }), false);
});

test("buildCalendarEntries groups posts by date and applies exact title/summary rules", () => {
  const docs = [
    { id: "p-skip", data: { channel: "photos", title: "Selfie", date: "2026-12-01" } },
    { id: "no-date", data: { channel: "setlog", setlogKind: "video", title: "No Date" } },

    // Instagram Post: 1개면 new post added, 2개 이상이면 {n} new posts added
    {
      id: "ig-1a",
      createdAt: "2026-12-01T01:00:00.000Z",
      data: { channel: "instagram", igKind: "feed", description: "ignored body", date: "2026-12-01" },
    },
    {
      id: "ig-1b",
      createdAt: "2026-12-01T02:00:00.000Z",
      data: { channel: "instagram", igKind: "feed", description: "ignored body 2", date: "2026-12-01" },
    },
    {
      id: "ig-2",
      createdAt: "2026-12-02T01:00:00.000Z",
      data: { channel: "instagram", igKind: "feed", description: "single post", date: "2026-12-02" },
    },

    // Instagram Stories: highlight-* 묶음
    {
      id: "st-1",
      createdAt: "2026-12-03T01:00:00.000Z",
      data: { channel: "instagram", igKind: "highlight-2026", date: "2026-12-03" },
    },
    {
      id: "st-2a",
      createdAt: "2026-12-04T01:00:00.000Z",
      data: { channel: "instagram", igKind: "highlight-2026", date: "2026-12-04" },
    },
    {
      id: "st-2b",
      createdAt: "2026-12-04T02:00:00.000Z",
      data: { channel: "instagram", igKind: "highlight-2025 무물", date: "2026-12-04" },
    },

    // Instagram Broadcast Channel: Message (N), 첫 말풍선 텍스트 또는 [new photo]
    {
      id: "ch-1a",
      createdAt: "2026-12-05T01:00:00.000Z",
      data: { channel: "instagram", igKind: "channel", description: "안녕!", date: "2026-12-05" },
    },
    {
      id: "ch-1b",
      createdAt: "2026-12-05T02:00:00.000Z",
      data: { channel: "instagram", igKind: "channel", description: "두 번째", date: "2026-12-05" },
    },
    {
      id: "ch-photo",
      createdAt: "2026-12-06T01:00:00.000Z",
      data: { channel: "instagram", igKind: "channel", images: ["https://example.com/a.jpg"], date: "2026-12-06" },
    },

    // Videos: lives -> new Instagram Live, 그 외 -> 실제 제목, 내용 없음
    {
      id: "vid-live",
      data: { channel: "videos", category: "lives", title: "원래 라이브 제목", description: "ignored", date: "2026-12-07" },
    },
    {
      id: "vid-mv",
      data: { channel: "videos", category: "mv", title: "새 뮤직비디오", description: "ignored", date: "2026-12-07" },
    },

    // Rednote: 날짜별 1카드
    {
      id: "rn-1",
      createdAt: "2026-12-08T01:00:00.000Z",
      data: { channel: "rednote", title: "샤오홍슈", description: "ignored", date: "2026-12-08" },
    },
    {
      id: "rn-2a",
      createdAt: "2026-12-09T01:00:00.000Z",
      data: { channel: "rednote", title: "A", date: "2026-12-09" },
    },
    {
      id: "rn-2b",
      createdAt: "2026-12-09T02:00:00.000Z",
      data: { channel: "rednote", title: "B", date: "2026-12-09" },
    },

    // Setlog: 텍스트 말풍선 제외, 영상만 카운트
    {
      id: "sl-text-only",
      data: { channel: "setlog", setlogKind: "text", description: "텍스트만", date: "2026-12-10" },
    },
    {
      id: "sl-mix-text",
      data: { channel: "setlog", setlogKind: "text", description: "텍스트", date: "2026-12-11" },
    },
    {
      id: "sl-mix-vid",
      data: { channel: "setlog", setlogKind: "video", videoUrl: "https://example.com/1.mp4", date: "2026-12-11" },
    },
    {
      id: "sl-2v-1",
      data: { channel: "setlog", setlogKind: "video", videoUrl: "https://example.com/2.mp4", date: "2026-12-12" },
    },
    {
      id: "sl-2v-2",
      data: { channel: "setlog", setlogKind: "video", videoUrl: "https://example.com/3.mp4", date: "2026-12-12" },
    },
  ];

  const entries = buildCalendarEntries(docs);
  const byId = new Map(entries.map((e) => [e.id, e]));

  assert.equal(byId.get("ig-post-2026-12-01").title, "Instagram Post");
  assert.equal(byId.get("ig-post-2026-12-01").summary, "2 new posts added");
  assert.equal(byId.get("ig-post-2026-12-01").href, "/instagram/2026-12-01-1");

  assert.equal(byId.get("ig-post-2026-12-02").title, "Instagram Post");
  assert.equal(byId.get("ig-post-2026-12-02").summary, "new post added");

  assert.equal(byId.get("ig-story-2026-12-03").title, "Stories");
  assert.equal(byId.get("ig-story-2026-12-03").summary, "new story added");
  assert.equal(byId.get("ig-story-2026-12-03").href, "/instagram?storyDate=2026-12-03");
  assert.equal(byId.get("ig-story-2026-12-04").title, "Stories");
  assert.equal(byId.get("ig-story-2026-12-04").summary, "2 new stories added");

  assert.equal(byId.get("ig-channel-2026-12-05").title, "Message (2)");
  assert.equal(byId.get("ig-channel-2026-12-05").summary, "안녕!");
  assert.equal(byId.get("ig-channel-2026-12-05").href, "/instagram/channel?date=2026-12-05");
  assert.equal(byId.get("ig-channel-2026-12-06").title, "Message (1)");
  assert.equal(byId.get("ig-channel-2026-12-06").summary, "[new photo]");

  assert.equal(byId.get("vid-live").title, "new Instagram Live");
  assert.equal(byId.get("vid-live").summary, "");
  assert.equal(byId.get("vid-mv").title, "새 뮤직비디오");
  assert.equal(byId.get("vid-mv").summary, "");

  assert.equal(byId.get("rednote-2026-12-08").title, "Rednote Post");
  assert.equal(byId.get("rednote-2026-12-08").summary, "new post added");
  assert.equal(byId.get("rednote-2026-12-09").title, "Rednote Post");
  assert.equal(byId.get("rednote-2026-12-09").summary, "2 new posts added");

  assert.equal(byId.has("setlog-2026-12-10"), false);
  assert.equal(byId.get("setlog-2026-12-11").title, "Setlog");
  assert.equal(byId.get("setlog-2026-12-11").summary, "new video added");
  assert.equal(byId.get("setlog-2026-12-11").href, "/setlog?date=2026-12-11");
  assert.equal(byId.get("setlog-2026-12-12").title, "Setlog");
  assert.equal(byId.get("setlog-2026-12-12").summary, "2 videos added");
});

test("findStoryHighlightByDate finds the first story matching the target date", () => {
  const highlights = [
    {
      id: "2025",
      stories: [
        { date: "2025.10.01" },
        { date: "2025.11.11" },
        { date: "2025.11.11" },
      ],
    },
    {
      id: "2026",
      stories: [{ date: "2026.12.03" }],
    },
  ];
  const matched1 = findStoryHighlightByDate(highlights, "2025-11-11");
  assert.equal(matched1.highlight.id, "2025");
  assert.equal(matched1.index, 1);

  const matched2 = findStoryHighlightByDate(highlights, "2026-12-03");
  assert.equal(matched2.highlight.id, "2026");
  assert.equal(matched2.index, 0);

  assert.equal(findStoryHighlightByDate(highlights, "2026-01-01"), null);
});

test("computeVisibleCountForDate expands visibleCount to include older target date and renderChatLogView scrolls & focuses", () => {
  const docs = [];
  for (let i = 1; i <= 15; i += 1) {
    const day = String(i).padStart(2, "0");
    docs.push({
      id: `sl-${day}`,
      data: { channel: "setlog", setlogKind: "text", description: `msg ${day}`, date: `2026-11-${day}` },
    });
  }
  const groups = buildChatLogGroups(docs, { idPrefix: "sl" });
  const needed = computeVisibleCountForDate(groups, "2026-11-02", 10);
  assert.equal(needed, 14);

  let scrolledArgs = null;
  const addedClasses = new Set();
  const mockBubble = {
    scrollIntoView: (opts) => {
      scrolledArgs = opts;
    },
    classList: {
      add: (cls) => addedClasses.add(cls),
      remove: (cls) => addedClasses.delete(cls),
    },
    offsetWidth: 100,
  };
  const mockRow = {
    querySelector: () => mockBubble,
  };
  const containerEl = {
    innerHTML: "",
    querySelector: (sel) => (sel.includes("2026.11.02") ? mockRow : null),
  };
  const scrollEl = { scrollTop: 0, scrollHeight: 1000, clientHeight: 500 };
  const stateRef = { visibleCount: 10 };

  renderChatLogView({
    containerEl,
    scrollEl,
    getGroups: () => groups,
    isActiveView: () => true,
    pageSize: 10,
    stateRef,
    targetDateKey: "2026-11-02",
  });

  assert.equal(stateRef.visibleCount, 14);
  assert.deepEqual(scrolledArgs, { block: "center", behavior: "auto" });
  assert.equal(addedClasses.has("is-chatlog-focus"), true);
});

test("buildSundayCalendarGrid aligns December 2026 starting on Tuesday", () => {
  const cells = buildSundayCalendarGrid(2026, 12);
  assert.equal(cells.length, 35);
  assert.equal(cells[0].day, null);
  assert.equal(cells[1].day, null);
  assert.equal(cells[2].day, 1);
  assert.equal(cells[2].dateKey, "2026-12-01");
  assert.equal(cells[32].day, 31);
});

test("buildHomeCalendarHtml renders mini calendar as a link to /calendar", () => {
  const html = buildHomeCalendarHtml(new Date("2026-12-27T09:00:00Z"));
  assert.match(html, /<a[\s\S]*?href="\/calendar"/);
  assert.match(html, /class="home-calendar-widget/);
});
