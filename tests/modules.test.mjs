import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importProjectModule } from "./helpers.mjs";

describe("shared media & music helpers", () => {
  it("normalizes mixed mediaItems in order and supports legacy docs", async () => {
    const { normalizeMediaItems, formatMusicLabel } = await importProjectModule("site/shared.js");

    const mixed = normalizeMediaItems({
      mediaItems: [
        { type: "video", url: "/r2-upload/uploads/videos/a.mp4", thumbUrl: "/r2-upload/uploads/thumbs/a.jpg", name: "a.mp4" },
        { type: "image", url: "/r2-upload/uploads/photos/b.jpg", thumbUrl: "", name: "b.jpg" },
      ],
    });
    assert.equal(mixed.length, 2);
    assert.equal(mixed[0].type, "video");
    assert.equal(mixed[1].type, "image");
    assert.equal(mixed[1].thumbUrl, "/r2-upload/uploads/photos/b.jpg");

    const legacy = normalizeMediaItems({
      images: ["/r2-upload/uploads/photos/p1.jpg", "/r2-upload/uploads/photos/p2.jpg"],
      thumbUrl: "/r2-upload/uploads/thumbs/p1.jpg",
    });
    assert.equal(legacy.length, 2);
    assert.equal(legacy[0].thumbUrl, "/r2-upload/uploads/thumbs/p1.jpg");
    assert.equal(legacy[1].thumbUrl, "/r2-upload/uploads/photos/p2.jpg");

    assert.equal(formatMusicLabel("YEN", "Blue Butterfly"), "YEN · Blue Butterfly");
    assert.equal(formatMusicLabel("", "Only Title"), "Only Title");
    assert.equal(formatMusicLabel("Only Artist", ""), "Only Artist");
    assert.equal(formatMusicLabel("", ""), "");
  });
});

describe("instagram module logic", () => {
  it("deduplicates feed posts and sorts strictly by date desc", async () => {
    const { getInstagramPosts } = await importProjectModule("site/modules/instagram.js");
    const docs = [
      { id: "p-old", data: { channel: "instagram", igKind: "feed", date: "2026-01-01", images: ["/a.jpg"] } },
      { id: "p-new", data: { channel: "instagram", igKind: "feed", date: "2026-03-01", images: ["/b.jpg"], musicArtist: "Artist", musicTitle: "Song" } },
      { id: "p-new", data: { channel: "instagram", igKind: "feed", date: "2026-03-01", images: ["/b.jpg"] } },
      { id: "p-reel", data: { channel: "instagram", igKind: "reels", date: "2026-04-01", videoUrl: "https://youtube.com/shorts/abcdefghijk" } },
      { id: "p-ch", data: { channel: "instagram", igKind: "channel", date: "2026-04-02", description: "hello" } },
    ];
    const posts = getInstagramPosts(docs);
    assert.deepEqual(posts.map((p) => p.id), ["p-new", "p-old"]);
    assert.equal(posts[0].musicLabel, "Artist · Song");
  });

  it("extracts YouTube ID and thumbnail for Instagram reels", async () => {
    const { getInstagramReels } = await importProjectModule("site/modules/instagram.js");
    const reels = getInstagramReels([
      {
        id: "r1",
        data: {
          channel: "instagram",
          igKind: "reels",
          date: "2026-03-10",
          videoUrl: "https://www.youtube.com/shorts/dQw4w9WgXcQ",
          musicArtist: "Rick",
          musicTitle: "Never Gonna",
        },
      },
    ]);
    assert.equal(reels.length, 1);
    assert.equal(reels[0].youtubeId, "dQw4w9WgXcQ");
    assert.equal(reels[0].thumb, "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    assert.equal(reels[0].musicLabel, "Rick · Never Gonna");
  });

  it("builds highlights supporting both photos and videos with music", async () => {
    const { getInstagramHighlights } = await importProjectModule("site/modules/instagram.js");
    const highlights = getInstagramHighlights([
      {
        id: "h1",
        data: {
          channel: "instagram",
          igKind: "highlight-2026",
          date: "2026-02-01",
          order: 0,
          mediaItems: [{ type: "image", url: "/p1.jpg", thumbUrl: "/t1.jpg" }],
          musicArtist: "YEN",
          musicTitle: "Intro",
        },
      },
      {
        id: "h2",
        data: {
          channel: "instagram",
          igKind: "highlight-2026",
          date: "2026-02-01",
          order: 1,
          mediaItems: [{ type: "video", url: "/v1.mp4", thumbUrl: "/vp1.jpg" }],
        },
      },
    ]);
    assert.equal(highlights.length, 1);
    assert.equal(highlights[0].id, "2026");
    assert.equal(highlights[0].stories.length, 2);
    assert.equal(highlights[0].stories[0].type, "image");
    assert.equal(highlights[0].stories[0].musicLabel, "YEN · Intro");
    assert.equal(highlights[0].stories[1].type, "video");
    assert.equal(highlights[0].stories[1].videoUrl, "/v1.mp4");
  });

  it("shares setlog reverse-infinite-scroll grouping for Instagram 🦋 channel", async () => {
    const { getInstagramChannelGroups } = await importProjectModule("site/modules/instagram.js");
    const { buildChatLogGroupsHtml, sliceRecentChatLogGroups } = await importProjectModule("site/modules/setlog.js");
    const { buildPayloadForChannel } = await importProjectModule("site/admin-modules/channel-forms.js");

    const docs = Array.from({ length: 15 }, (_, i) => ({
      id: `ch-${String(i).padStart(2, "0")}`,
      createdAt: new Date(1700000000000 + i * 1000).toISOString(),
      data: {
        channel: "instagram",
        igKind: "channel",
        igChannelKind: "text",
        setlogShowAvatar: i % 2 === 0,
        date: "2026-03-01",
        description: i === 14 ? "첫째 줄\n둘째 줄" : `msg-${i}`,
      },
    }));

    const groups = getInstagramChannelGroups(docs);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].messages.length, 15);
    assert.equal(groups[0].messages[14].text, "첫째 줄\n둘째 줄");
    assert.equal(groups[0].messages[13].showAvatar, false);
    assert.equal(groups[0].messages[14].showAvatar, true);

    const firstPage = sliceRecentChatLogGroups(groups, 10);
    assert.equal(firstPage.hasOlder, true);
    assert.equal(firstPage.visibleGroups[0].messages.length, 10);
    assert.equal(firstPage.visibleGroups[0].messages[0].text, "msg-5");
    assert.equal(firstPage.visibleGroups[0].messages[9].text, "첫째 줄\n둘째 줄");

    const html = buildChatLogGroupsHtml(firstPage.visibleGroups, { scope: "ig-channel", clipBadge: "" });
    assert.match(html, /<div class="setlog-bubble">첫째 줄\n둘째 줄<\/div>/);
    assert.match(html, /<div class="setlog-avatar-slot"><\/div>/);

    // Payload respects setlogAvatar checkbox (checked false -> setlogShowAvatar: false) and preserves newlines
    const payloadHidden = await buildPayloadForChannel({
      state: { selectedChannel: "instagram", mediaItems: [], uploadedThumbs: [] },
      els: {
        date: { value: "2026-03-02" },
        igKind: { value: "channel" },
        igChannelKind: { value: "text" },
        setlogAvatar: { checked: false },
        desc: { value: "안녕\n반가워요" },
        tags: { value: "" },
        videoUrl: { value: "" },
      },
    });
    assert.equal(payloadHidden.setlogShowAvatar, false);
    assert.equal(payloadHidden.description, "안녕\n반가워요");
  });
});

describe("photos ordering & unlimited highlight slides", () => {
  it("preserves user-specified order within same date batch in Photos album", async () => {
    const { getAlbumPhotos } = await importProjectModule("site/modules/photos.js");
    const album = { id: "selfie", label: "Selfie", hideTitle: true, categoryMatches: ["selfie"], samples: [] };
    const batchTs = 1770000000000;
    const items = [
      { id: "id-z", data: { channel: "photos", category: "Selfie", mediaType: "photo", date: "2026-03-05", batchCreatedAt: batchTs, order: 2, images: ["/3rd.jpg"] } },
      { id: "id-a", data: { channel: "photos", category: "Selfie", mediaType: "photo", date: "2026-03-05", batchCreatedAt: batchTs, order: 0, images: ["/1st.jpg"] } },
      { id: "id-m", data: { channel: "photos", category: "Selfie", mediaType: "photo", date: "2026-03-05", batchCreatedAt: batchTs, order: 1, images: ["/2nd.jpg"] } },
    ];
    const sorted = getAlbumPhotos(items, album, "desc");
    assert.deepEqual(sorted.map((p) => p.fullUrl), ["/1st.jpg", "/2nd.jpg", "/3rd.jpg"]);
  });

  it("allows unlimited highlight slides (20+) without cap and counts media slides accurately", async () => {
    const {
      countHighlightSlides,
      getHighlightLimitCheck,
      refreshInstagramHighlightStats,
      buildPayloadForChannel,
      HIGHLIGHT_MAX_SLIDES,
    } = await importProjectModule("site/admin-modules/channel-forms.js");
    const {
      getInstagramHighlights,
      getStoryPreloadWindow,
      syncStoryPreloadWindow,
      clearStoryPreloadCache,
    } = await importProjectModule("site/modules/instagram.js");

    assert.equal(HIGHLIGHT_MAX_SLIDES, Infinity);

    // 1) Counts media slides (photos/videos), including legacy docs with `images` only
    assert.equal(
      countHighlightSlides({ data: { images: ["/a.jpg", "/b.jpg"] } }),
      2
    );
    assert.equal(
      countHighlightSlides({
        data: {
          mediaItems: [
            { type: "image", url: "/a.jpg" },
            { type: "video", url: "/v.mp4" },
            { type: "image", url: "/c.jpg" },
          ],
        },
      }),
      3
    );
    assert.equal(countHighlightSlides({ data: {} }), 0);

    // 2) refreshInstagramHighlightStats sums slides and displays count without /20 cap
    const fakeState = {
      selectedChannel: "instagram",
      editingId: null,
      mediaItems: [],
      highlightCounts: new Map(),
      naru: {
        collection: () => ({
          list: async () => ({
            documents: [
              { id: "legacy-2", data: { channel: "instagram", igKind: "highlight-2025", images: ["/1.jpg", "/2.jpg"] } },
              { id: "single-1", data: { channel: "instagram", igKind: "highlight-2025", mediaItems: [{ type: "image", url: "/3.jpg" }] } },
              { id: "multi-3", data: { channel: "instagram", igKind: "highlight-2025", mediaItems: [{ type: "image", url: "/4.jpg" }, { type: "video", url: "/5.mp4" }, { type: "image", url: "/6.jpg" }] } },
            ],
            nextCursor: null,
          }),
        }),
      },
    };
    const fakeEls = { igKind: { value: "highlight-2025", innerHTML: "" } };
    await refreshInstagramHighlightStats({ state: fakeState, els: fakeEls });
    assert.equal(fakeState.highlightCounts.get("highlight-2025"), 6);
    assert.match(fakeEls.igKind.innerHTML, /2025 하이라이트 \(6장\)/);
    assert.doesNotMatch(fakeEls.igKind.innerHTML, /\/20장|가득 참/);

    // 3) No 20-slide block on existing or new highlights (e.g. 25, 35+ slides allowed)
    const state = {
      selectedChannel: "instagram",
      editingId: null,
      highlightCounts: new Map([["highlight-2026", 24]]),
      mediaItems: Array.from({ length: 12 }, (_, i) => ({
        type: "image",
        url: `/add-${i}.jpg`,
        thumbUrl: `/add-${i}.jpg`,
        name: `add-${i}.jpg`,
      })),
    };
    const els = {
      igKind: { value: "highlight-2026" },
      date: { value: "2026-12-17" },
      desc: { value: "" },
      tags: { value: "" },
      videoUrl: { value: "" },
      musicArtist: { value: "" },
      musicTitle: { value: "" },
    };

    const existingCheck = getHighlightLimitCheck(state, els);
    assert.equal(existingCheck.exceeded, false);
    assert.equal(existingCheck.total, 36);

    const payloads = await buildPayloadForChannel({ state, els });
    assert.equal(Array.isArray(payloads), true);
    assert.equal(payloads.length, 12);

    const newEls = { ...els, igKind: { value: "highlight-__new__" }, igNewHighlight: { value: "Trip" } };
    state.mediaItems = Array.from({ length: 28 }, (_, i) => ({
      type: "image",
      url: `/${i}.jpg`,
      thumbUrl: `/${i}.jpg`,
      name: `${i}.jpg`,
    }));
    const newCheck = getHighlightLimitCheck(state, newEls);
    assert.equal(newCheck.exceeded, false);
    assert.equal(newCheck.total, 28);

    // 4) getInstagramHighlights returns all 35 stories without slicing at 20
    const manyDocs = Array.from({ length: 35 }, (_, i) => ({
      id: `hl-${String(i).padStart(2, "0")}`,
      data: {
        channel: "instagram",
        igKind: "highlight-2026",
        date: "2026-12-17",
        order: i,
        mediaItems: [
          i % 5 === 0
            ? { type: "video", url: `/v-${i}.mp4`, thumbUrl: `/p-${i}.jpg` }
            : { type: "image", url: `/img-${i}.jpg`, thumbUrl: `/img-${i}.jpg` },
        ],
      },
    }));
    const highlights = getInstagramHighlights(manyDocs);
    assert.equal(highlights.length, 1);
    assert.equal(highlights[0].stories.length, 35);

    // 5) Windowed preloading only loads prev/current/next (±1), preloads video poster only, and evicts out-of-window items
    assert.deepEqual(getStoryPreloadWindow(highlights[0].stories, 0), [0, 1]);
    assert.deepEqual(getStoryPreloadWindow(highlights[0].stories, 10), [9, 10, 11]);
    assert.deepEqual(getStoryPreloadWindow(highlights[0].stories, 34), [33, 34]);

    const createdImgs = [];
    class FakeImage {
      constructor() {
        this.src = "";
        this.decoding = "";
        createdImgs.push(this);
      }
    }

    clearStoryPreloadCache();
    syncStoryPreloadWindow(highlights[0].stories, 10, { ImageCtor: FakeImage });
    // Active index 10 -> neighbors are 9 (image) and 11 (image)
    assert.deepEqual(
      createdImgs.map((img) => img.src),
      ["/img-9.jpg", "/img-11.jpg"]
    );

    // Move to index 14 -> neighbors are 13 (image) and 15 (video -> poster /p-15.jpg only, not /v-15.mp4)
    // Out-of-window images (9, 11) must have src cleared to release memory
    syncStoryPreloadWindow(highlights[0].stories, 14, { ImageCtor: FakeImage });
    assert.equal(createdImgs[0].src, "");
    assert.equal(createdImgs[1].src, "");
    assert.deepEqual(
      createdImgs.slice(2).map((img) => img.src),
      ["/img-13.jpg", "/p-15.jpg"]
    );

    clearStoryPreloadCache();
    assert.equal(createdImgs[2].src, "");
    assert.equal(createdImgs[3].src, "");
  });
});

describe("date-based SNS post URL slugs", () => {
  it("assigns YYYY-MM-DD for single posts and -1/-2 for same-day posts in Instagram and Rednote", async () => {
    const { findPostByRouteParam } = await importProjectModule("site/shared.js");
    const { getInstagramPosts } = await importProjectModule("site/modules/instagram.js");
    const { getRednotePosts } = await importProjectModule("site/modules/rednote.js");

    const igDocs = [
      {
        id: "ig-single",
        createdAt: "2025-10-18T10:00:00.000Z",
        data: { channel: "instagram", igKind: "feed", date: "2025-10-18", images: ["/a.jpg"] },
      },
      {
        id: "ig-dup-2",
        createdAt: "2025-11-01T15:00:00.000Z",
        data: { channel: "instagram", igKind: "feed", date: "2025-11-01", images: ["/c.jpg"] },
      },
      {
        id: "ig-dup-1",
        createdAt: "2025-11-01T09:00:00.000Z",
        data: { channel: "instagram", igKind: "feed", date: "2025-11-01", images: ["/b.jpg"] },
      },
      {
        id: "ig-reel-same-day",
        createdAt: "2025-10-18T12:00:00.000Z",
        data: { channel: "instagram", igKind: "reels", date: "2025-10-18", videoUrl: "https://youtube.com/shorts/abcdefghijk" },
      },
    ];

    const igPosts = getInstagramPosts(igDocs);
    const byId = new Map(igPosts.map((p) => [p.id, p]));
    assert.equal(byId.get("ig-single").slug, "2025-10-18");
    assert.equal(byId.get("ig-dup-1").slug, "2025-11-01-1");
    assert.equal(byId.get("ig-dup-2").slug, "2025-11-01-2");

    // Matches date slug, compact YYYYMMDD, legacy id, and fallbacks
    assert.equal(findPostByRouteParam(igPosts, "2025-10-18")?.id, "ig-single");
    assert.equal(findPostByRouteParam(igPosts, "20251018")?.id, "ig-single");
    assert.equal(findPostByRouteParam(igPosts, "ig-single")?.id, "ig-single");
    assert.equal(findPostByRouteParam(igPosts, "2025-11-01-1")?.id, "ig-dup-1");
    assert.equal(findPostByRouteParam(igPosts, "2025-11-01-2")?.id, "ig-dup-2");
    assert.equal(findPostByRouteParam(igPosts, "20251101-2")?.id, "ig-dup-2");
    assert.equal(findPostByRouteParam(igPosts, "2025-11-01")?.id, "ig-dup-1");
    assert.equal(findPostByRouteParam(igPosts, "2025-11-01-3"), null);
    assert.equal(findPostByRouteParam(igPosts, "2025-10-18-2"), null);

    const rnDocs = [
      {
        id: "rn-1",
        createdAt: "2025-10-18T08:00:00.000Z",
        data: { channel: "rednote", date: "2025-10-18", title: "Note 1", images: ["/r1.jpg"] },
      },
      {
        id: "rn-2",
        createdAt: "2025-10-18T20:00:00.000Z",
        data: { channel: "rednote", date: "2025-10-18", title: "Note 2", images: ["/r2.jpg"] },
      },
      {
        id: "rn-solo",
        createdAt: "2025-10-20T10:00:00.000Z",
        data: { channel: "rednote", date: "2025-10-20", title: "Note 3", images: ["/r3.jpg"] },
      },
    ];

    const rnPosts = getRednotePosts(rnDocs);
    const rnById = new Map(rnPosts.map((p) => [p.id, p]));
    assert.equal(rnById.get("rn-1").slug, "2025-10-18-1");
    assert.equal(rnById.get("rn-2").slug, "2025-10-18-2");
    assert.equal(rnById.get("rn-solo").slug, "2025-10-20");

    assert.equal(findPostByRouteParam(rnPosts, "2025-10-18-1")?.id, "rn-1");
    assert.equal(findPostByRouteParam(rnPosts, "2025-10-18-2")?.id, "rn-2");
    assert.equal(findPostByRouteParam(rnPosts, "2025-10-20")?.id, "rn-solo");
    assert.equal(findPostByRouteParam(rnPosts, "rn-2")?.id, "rn-2");
  });

  it("keeps empty Instagram captions empty, hides reel dates in grid, and opens 2.png-style reel modal", async () => {
    const {
      getInstagramPosts,
      getInstagramReels,
      renderInstagramView,
      renderInstagramPostFeed,
      openReelViewer,
      closeReelViewer,
    } = await importProjectModule("site/modules/instagram.js");

    const docs = [
      {
        id: "ig-empty-desc",
        data: {
          channel: "instagram",
          igKind: "feed",
          date: "2025-07-21",
          title: "instagram 2025-07-21",
          description: "",
          mediaItems: [{ type: "video", url: "/v.mp4", thumbUrl: "/t.jpg" }],
          sourceName: "yena",
        },
      },
      {
        id: "ig-hl",
        data: {
          channel: "instagram",
          igKind: "highlight-2026",
          date: "2026-01-01",
          mediaItems: [{ type: "image", url: "/h.jpg", thumbUrl: "/h.jpg" }],
        },
      },
      {
        id: "ig-reel-1",
        data: {
          channel: "instagram",
          igKind: "reels",
          date: "2026-11-10",
          title: "Instagram Reel 2026-11-10",
          description: "",
          videoUrl: "https://youtube.com/shorts/IQ6QAmSploc",
          sourceName: "yena",
        },
      },
    ];

    const posts = getInstagramPosts(docs);
    assert.equal(posts[0].caption, "");
    const reels = getInstagramReels(docs);
    assert.equal(reels[0].caption, "");
    assert.equal(reels[0].slug, "2026-11-10");

    // Verify channel bar renders below highlights bar
    const grid = { className: "", innerHTML: "" };
    const reelsModal = { hidden: true };
    const reelsStage = { innerHTML: "" };
    const reelsAccount = { textContent: "" };
    const reelsCaption = { textContent: "", hidden: false };
    const reelsMusic = { innerHTML: "", hidden: true };
    const reelsMuteBtn = {
      dataset: {},
      innerHTML: "",
      hidden: false,
      attrs: {},
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
    };
    const ctx = {
      state: {
        igSubTab: "feed",
        igChannelOpen: false,
        selectedIgPostId: null,
        selectedIgReelId: null,
        igCarouselIndex: {},
        visibleCount: 10,
        renderedCount: 0,
      },
      els: {
        grid,
        emptyState: { hidden: false },
        emptyDesc: { textContent: "" },
        reelsModal,
        reelsStage,
        reelsAccount,
        reelsCaption,
        reelsMusic,
        reelsMuteBtn,
      },
      PAGE_SIZE: 10,
      getItemsForChannel: () => docs,
      hasMoreForChannel: () => false,
      updateInfiniteSentinel: () => {},
      syncUrlPath: () => {},
    };
    renderInstagramView(ctx);
    const hlPos = grid.innerHTML.indexOf("ig-highlights-bar");
    const chPos = grid.innerHTML.indexOf("ig-channel-bar");
    assert.ok(hlPos > -1 && chPos > hlPos, "channel bar should appear below highlights bar");

    // Verify reels grid does NOT render upload date badge
    ctx.state.igSubTab = "reels";
    renderInstagramView(ctx);
    assert.match(grid.innerHTML, /class="ig-reel-cell"/);
    assert.doesNotMatch(grid.innerHTML, /ig-reel-date-badge/);
    assert.doesNotMatch(grid.innerHTML, /2026\.11\.10/);

    // Verify post detail shows empty caption with account ID only, no controls bar, and mute toggle
    renderInstagramPostFeed(ctx, "2025-07-21");
    assert.match(grid.innerHTML, /<p class="ig-caption"><strong>yena<\/strong><\/p>/);
    assert.doesNotMatch(grid.innerHTML, /<video[^>]*\scontrols[\s>]/);
    assert.match(grid.innerHTML, /data-ig-mute-toggle="1"/);

    // Verify reel modal opens with cropped YouTube embed (controls=0, enablejsapi=1, mute=0 unmuted by default), cover mask, and mute toggle
    ctx.state.selectedIgReelId = reels[0].id;
    openReelViewer(ctx, reels[0]);
    assert.equal(reelsModal.hidden, false);
    assert.match(reelsStage.innerHTML, /youtube-nocookie\.com\/embed\/IQ6QAmSploc/);
    assert.match(reelsStage.innerHTML, /controls=0/);
    assert.match(reelsStage.innerHTML, /enablejsapi=1/);
    assert.match(reelsStage.innerHTML, /mute=0/);
    assert.match(reelsStage.innerHTML, /ig-yt-cover-mask/);
    assert.equal(reelsCaption.hidden, true);
    assert.equal(reelsMuteBtn.dataset.muted, "false");

    closeReelViewer(ctx);
    assert.equal(reelsModal.hidden, true);
    assert.equal(reelsStage.innerHTML, "");
    assert.equal(ctx.state.selectedIgReelId, null);
  });
});

describe("pixel OS home screen & real-time KST calendar", () => {
  it("computes KST date parts and midnight rollover accurately across UTC boundary", async () => {
    const {
      getKstDateParts,
      getMsUntilNextKstMidnight,
      buildMonthlyCalendarModel,
      buildHomeScreenHtml,
      handleHomeInteraction,
    } = await importProjectModule("site/modules/home.js");

    // 2026-12-16 23:59:59 KST === 2026-12-16 14:59:59 UTC
    const beforeMidnight = new Date("2026-12-16T14:59:59.000Z");
    const kstBefore = getKstDateParts(beforeMidnight);
    assert.equal(kstBefore.dateKey, "2026-12-16");
    assert.equal(kstBefore.month, 12);
    assert.equal(kstBefore.day, 16);
    assert.equal(kstBefore.weekdayKo, "수요일");
    assert.equal(getMsUntilNextKstMidnight(beforeMidnight), 1120);

    // 1 second later: 2026-12-17 00:00:00 KST === 2026-12-16 15:00:00 UTC
    const atMidnight = new Date("2026-12-16T15:00:00.000Z");
    const kstAt = getKstDateParts(atMidnight);
    assert.equal(kstAt.dateKey, "2026-12-17");
    assert.equal(kstAt.day, 17);
    assert.equal(kstAt.weekdayKo, "목요일");

    // Calendar grid starts on Monday and marks today
    const dec2026 = buildMonthlyCalendarModel(2026, 12, 16);
    // 2026-12-01 is Tuesday -> Monday cell is null, Tuesday cell is 1
    assert.equal(dec2026.weeks[0][0].day, null);
    assert.equal(dec2026.weeks[0][1].day, 1);
    const todayCells = dec2026.weeks.flat().filter((c) => c.isToday);
    assert.equal(todayCells.length, 1);
    assert.equal(todayCells[0].day, 16);

    // Home HTML contains all 6 app tiles as standard <a href> links, calendar, cat widget, and center butterfly admin link
    const htmlGuest = buildHomeScreenHtml({ isAdmin: false, now: beforeMidnight });
    assert.match(htmlGuest, /data-kst-date="2026-12-16"/);
    assert.match(htmlGuest, /12월/);
    assert.match(htmlGuest, /수요일/);
    assert.doesNotMatch(htmlGuest, /<button[^>]*data-home-app=/);
    assert.match(htmlGuest, /<a href="\/instagram"[^>]*data-home-app="instagram"/);
    assert.match(htmlGuest, /<a href="\/rednote"[^>]*data-home-app="rednote"/);
    assert.match(htmlGuest, /<a href="\/setlog"[^>]*data-home-app="setlog"/);
    assert.match(htmlGuest, /<a href="\/videos"[^>]*data-home-app="videos"/);
    assert.match(htmlGuest, /<a href="\/musics"[^>]*data-home-app="musics"/);
    assert.match(htmlGuest, /<a href="\/photos"[^>]*data-home-app="photos"/);
    assert.match(htmlGuest, /href="\/login"[^>]*data-home-admin="1"/);

    const htmlAdmin = buildHomeScreenHtml({ isAdmin: true, now: atMidnight });
    assert.match(htmlAdmin, /href="\/admin"[^>]*data-home-admin="1"/);
    assert.match(htmlAdmin, /data-kst-date="2026-12-17"/);

    // On HTTP(S) pages, standard <a href> tiles delegate to native browser navigation (returns false)
    const origWindow = globalThis.window;
    globalThis.window = { location: { protocol: "https:" } };
    try {
      const httpAnchorTarget = {
        closest: (sel) =>
          sel === "[data-home-app]"
            ? { dataset: { homeApp: "musics" }, getAttribute: (k) => (k === "href" ? "/musics" : null) }
            : null,
      };
      assert.equal(handleHomeInteraction({}, httpAnchorTarget), false);
    } finally {
      globalThis.window = origWindow;
    }

    // Fallback (file: or non-href environments) still routes to the exact target pages with 300ms loading time
    const calls = [];
    const fakeCtx = {
      openHomeSnsApp: (platform, opts) => calls.push(`sns:${platform}:${opts?.loadingMs}`),
      setActiveTab: (tab, opts) => calls.push(`tab:${tab}:${opts?.loadingMs}`),
    };
    for (const app of ["instagram", "rednote", "setlog", "videos", "musics", "photos"]) {
      const target = {
        closest: (sel) => (sel === "[data-home-app]" ? { dataset: { homeApp: app } } : null),
      };
      assert.equal(handleHomeInteraction(fakeCtx, target), true);
    }
    assert.deepEqual(calls, [
      "sns:instagram:300",
      "sns:rednote:300",
      "sns:setlog:300",
      "tab:videos:300",
      "tab:musics:300",
      "tab:photos:300",
    ]);

    // Verify top butterfly bar (.wa-topbar) and bottom tabbar (.wa-tabbar) are removed from main & admin pages
    const fs = await import("node:fs");
    for (const htmlPath of ["site/index.html", "site/login/index.html"]) {
      const html = fs.readFileSync(htmlPath, "utf8");
      assert.doesNotMatch(html, /class="wa-topbar"/);
      assert.doesNotMatch(html, /class="wa-tabbar"/);
    }

    // Verify video etc tab removed and appbar circle icon buttons applied
    const { getDefaultSiteMenus, normalizeSiteMenus } = await importProjectModule("site/shared.js");
    const { getVideoSectionsList } = await importProjectModule("site/modules/videos.js");
    const { renderPhotosView } = await importProjectModule("site/modules/photos.js");

    const defMenus = getDefaultSiteMenus();
    assert.deepEqual(
      defMenus.submenus.videos.map((v) => v.id),
      ["lives", "mv"]
    );
    const normalized = normalizeSiteMenus({
      submenus: {
        videos: [
          { id: "lives", label: "lives", vertical: true },
          { id: "mv", label: "mv", vertical: false },
          { id: "etc", label: "etc", vertical: false },
        ],
      },
    });
    assert.deepEqual(
      getVideoSectionsList(normalized).map((v) => v.id),
      ["lives", "mv"]
    );

    const indexHtml = fs.readFileSync("site/index.html", "utf8");
    assert.doesNotMatch(indexHtml, /data-video-sub="etc"/);
    assert.doesNotMatch(indexHtml, /Latest ↓/);
    assert.match(indexHtml, /id="nav-back-btn"[^>]*appbar-circle-btn/);
    assert.match(indexHtml, /id="album-sort-btn"[^>]*appbar-circle-btn/);

    // Verify Photos albums render as 2-column grid cards instead of list rows
    const photoGrid = { className: "", innerHTML: "" };
    renderPhotosView({
      state: { menus: defMenus, selectedAlbumId: null, albumSort: "desc" },
      els: { grid: photoGrid, activeTagBar: { hidden: false }, emptyState: { hidden: false } },
      getItemsForChannel: () => [
        { id: "ph-1", data: { channel: "photos", category: "Selfie", mediaType: "photo", date: "2026-01-01", images: ["/s1.jpg"] } },
      ],
      updateInfiniteSentinel: () => {},
      updateAppBar: () => {},
    });
    assert.match(photoGrid.innerHTML, /class="album-grid-2"/);
    assert.match(photoGrid.innerHTML, /class="album-card album-row"/);
    assert.doesNotMatch(photoGrid.innerHTML, /class="album-list"/);

    // Verify hidden admin butterfly has no hover effect or tooltip, and IG channel hides top bar title
    assert.doesNotMatch(htmlGuest, /data-home-admin="1"[^>]*title=/);
    const homeCssText = fs.readFileSync("site/styles/home.css", "utf8");
    const igCssText = fs.readFileSync("site/styles/instagram.css", "utf8");
    assert.doesNotMatch(homeCssText, /\.home-dock-admin:hover/);
    assert.match(igCssText, /body\.is-ig-channel \.mobile-shell::before/);
    assert.match(igCssText, /body\.is-ig-channel \.wa-appbar-center/);

    // Verify stopMusicPlayer pauses audio and hides mini player & lyrics modal
    const { stopMusicPlayer } = await importProjectModule("site/modules/musics.js");
    let paused = false;
    const musicCtx = {
      state: { activeTab: "home", currentMusicId: "m1", musicPlaying: true, musicProgress: 0.5 },
      els: {
        scAudio: { pause: () => { paused = true; }, currentTime: 42 },
        scMiniPlayer: { hidden: false },
        scLyricsModal: { hidden: false },
      },
      PROFILE_AVATAR: "",
      getItemsForChannel: () => [],
    };
    stopMusicPlayer(musicCtx);
    assert.equal(paused, true);
    assert.equal(musicCtx.state.currentMusicId, null);
    assert.equal(musicCtx.state.musicPlaying, false);
    assert.equal(musicCtx.els.scMiniPlayer.hidden, true);
    assert.equal(musicCtx.els.scLyricsModal.hidden, true);

    // Verify Photos albums support videos with MM.SS duration badge and minimal lightbox
    const { formatVideoDurationDot, getAlbumPhotos } = await importProjectModule("site/modules/photos.js");
    const { buildPayloadForChannel } = await importProjectModule("site/admin-modules/channel-forms.js");

    assert.equal(formatVideoDurationDot(2), "00.02");
    assert.equal(formatVideoDurationDot(65), "01.05");
    assert.equal(formatVideoDurationDot(0), "00.00");

    const photoPayloads = await buildPayloadForChannel({
      state: {
        selectedChannel: "photos",
        editingId: null,
        mediaItems: [
          { type: "image", url: "/p1.jpg", thumbUrl: "/t1.jpg", name: "p1.jpg" },
          { type: "video", url: "/v1.mp4", thumbUrl: "/vt1.jpg", name: "v1.mp4", durationSec: 2.2 },
        ],
        uploadedThumbs: [],
      },
      els: {
        date: { value: "2026-04-01" },
        photoAlbum: { value: "Portrait" },
        desc: { value: "" },
        tags: { value: "" },
        videoUrl: { value: "" },
      },
    });
    assert.equal(photoPayloads.length, 2);
    assert.equal(photoPayloads[1].channel, "photos");
    assert.equal(photoPayloads[1].mediaType, "video");
    assert.equal(photoPayloads[1].videoUrl, "/v1.mp4");
    assert.equal(photoPayloads[1].durationSec, 2.2);

    const portraitAlbum = { id: "portrait", label: "Portrait", hideTitle: true, categoryMatches: ["portrait"], samples: [] };
    const albumItems = getAlbumPhotos(
      [
        { id: "doc-p1", data: photoPayloads[0] },
        { id: "doc-v1", data: photoPayloads[1] },
      ],
      portraitAlbum,
      "desc"
    );
    assert.equal(albumItems.length, 2);
    assert.equal(albumItems[1].type, "video");
    assert.equal(albumItems[1].durationSec, 2.2);

    const detailGrid = { className: "", innerHTML: "" };
    renderPhotosView({
      state: { menus: defMenus, selectedAlbumId: "portrait", albumSort: "desc", visibleCount: 10, renderedCount: 0 },
      els: { grid: detailGrid, activeTagBar: { hidden: false }, emptyState: { hidden: false } },
      getItemsForChannel: () => [
        { id: "doc-p1", data: photoPayloads[0] },
        { id: "doc-v1", data: photoPayloads[1] },
      ],
      hasMoreForChannel: () => false,
      updateInfiniteSentinel: () => {},
      updateAppBar: () => {},
    });
    assert.match(detailGrid.innerHTML, /<span class="photo-video-duration">00\.02<\/span>/);

    // Lightbox has no header/title/counter and keeps only close (X) button + video support
    const photosHtml = fs.readFileSync("site/photos/index.html", "utf8");
    assert.doesNotMatch(photosHtml, /id="lightbox-title"/);
    assert.doesNotMatch(photosHtml, /id="lightbox-counter"/);
    assert.match(photosHtml, /id="lightbox-close"[^>]*lightbox-back-btn/);
    assert.match(photosHtml, /id="lightbox-close"[\s\S]*?M18 6 6 18M6 6l12 12/);
    assert.match(photosHtml, /id="lightbox-video"/);
  });
});

describe("photo categories, lightbox X, instagram badge removal, admin back nav & image resize", () => {
  it("removes Instagram blue verified checkmarks from feed posts and reels modal", async () => {
    const fs = await import("node:fs");
    const { renderInstagramPostFeed } = await importProjectModule("site/modules/instagram.js");

    const indexHtml = fs.readFileSync("site/index.html", "utf8");
    assert.doesNotMatch(indexHtml, /class="ig-verified"/);

    const grid = { className: "", innerHTML: "" };
    renderInstagramPostFeed(
      {
        state: { igCarouselIndex: {} },
        els: {
          grid,
          emptyState: { hidden: false },
          emptyDesc: { textContent: "" },
        },
        getItemsForChannel: () => [
          {
            id: "ig-1",
            data: {
              channel: "instagram",
              igKind: "feed",
              date: "2026-05-01",
              images: ["/a.jpg"],
              sourceName: "yena",
            },
          },
        ],
      },
      "2026-05-01"
    );
    assert.match(grid.innerHTML, /<span class="ig-author-name">yena<\/span>/);
    assert.doesNotMatch(grid.innerHTML, /ig-verified/);
  });

  it("supports adding and deleting Photos categories directly in the editor", async () => {
    const fs = await import("node:fs");
    const { getDefaultSiteMenus } = await importProjectModule("site/shared.js");
    const { addPhotoCategoryToMenus, removePhotoCategoryFromMenus } = await importProjectModule(
      "site/admin-modules/channel-forms.js"
    );

    const adminHtml = fs.readFileSync("site/admin/index.html", "utf8");
    assert.match(adminHtml, /id="f-photo-album-new"/);
    assert.match(adminHtml, /id="photo-album-add-btn"/);
    assert.match(adminHtml, /id="photo-album-delete-btn"/);

    const base = getDefaultSiteMenus();
    const added = addPhotoCategoryToMenus(base, "Film");
    assert.equal(added.ok, true);
    assert.equal(added.entry.label, "Film");
    assert.equal(added.menus.submenus.photos.length, 3);
    assert.equal(base.submenus.photos.length, 2);

    const dup = addPhotoCategoryToMenus(added.menus, "film");
    assert.equal(dup.ok, false);
    assert.equal(dup.reason, "duplicate");

    const removed = removePhotoCategoryFromMenus(added.menus, "Film");
    assert.equal(removed.ok, true);
    assert.equal(removed.removed.label, "Film");
    assert.equal(removed.menus.submenus.photos.length, 2);
  });

  it("returns to the actual previous view/page on back instead of forcing home", async () => {
    const fs = await import("node:fs");
    const { createAdminNavController, resolveSameOriginReturnUrl } = await importProjectModule(
      "site/admin-modules/admin-nav.js"
    );

    const adminHtml = fs.readFileSync("site/admin/index.html", "utf8");
    assert.match(adminHtml, /id="admin-back-btn"/);
    assert.doesNotMatch(adminHtml, /<a href="\/"[^>]*appbar-circle-btn/);

    assert.equal(
      resolveSameOriginReturnUrl("https://yenkive.com/photos/selfie", "https://yenkive.com"),
      "/photos/selfie"
    );
    assert.equal(
      resolveSameOriginReturnUrl("https://yenkive.com/login", "https://yenkive.com"),
      ""
    );

    // 1) Internal history: hub -> manage -> edit -> back restores manage (not home)
    const restored = [];
    let backCalls = 0;
    const historyStack = [];
    const fakeHistory = {
      get length() {
        return Math.max(2, historyStack.length + 1);
      },
      replaceState(st) {
        historyStack[Math.max(0, historyStack.length - 1)] = st;
      },
      pushState(st) {
        historyStack.push(st);
      },
      back() {
        backCalls += 1;
        if (historyStack.length > 1) {
          historyStack.pop();
          nav.handlePopState({ state: historyStack[historyStack.length - 1] });
        }
      },
    };
    const fakeWindow = { location: { protocol: "https:", origin: "https://yenkive.com", href: "https://yenkive.com/admin" } };
    const fakeDoc = { referrer: "https://yenkive.com/photos/selfie" };
    const nav = createAdminNavController({
      windowObj: fakeWindow,
      documentObj: fakeDoc,
      historyApi: fakeHistory,
      storage: null,
      onRestore: (snap) => restored.push(snap),
    });

    nav.initEntry({ mode: "hub" });
    nav.push({ mode: "manage" });
    nav.push({ mode: "write", selectedChannel: "photos", editingId: "doc-1" });

    assert.equal(nav.goBack(), "history-back-internal");
    assert.equal(restored[restored.length - 1].mode, "manage");
    assert.equal(fakeWindow.location.href, "https://yenkive.com/admin");

    assert.equal(nav.goBack(), "history-back-internal");
    assert.equal(restored[restored.length - 1].mode, "hub");

    // 2) At root entry, back goes to previous external page via browser history (not home)
    const prevBackCalls = backCalls;
    assert.equal(nav.goBack(), "history-back-external");
    assert.equal(backCalls, prevBackCalls + 1);
    assert.equal(fakeWindow.location.href, "https://yenkive.com/admin");
  });

  it("resizes uploaded images wider than 800px and keeps aspect ratio", async () => {
    const { MAX_IMAGE_UPLOAD_WIDTH, computeResizedDimensions } = await importProjectModule(
      "site/admin-modules/media-uploader.js"
    );
    assert.equal(MAX_IMAGE_UPLOAD_WIDTH, 800);
    assert.deepEqual(computeResizedDimensions(1600, 1200), { width: 800, height: 600, resized: true });
    assert.deepEqual(computeResizedDimensions(800, 1000), { width: 800, height: 1000, resized: false });
    assert.deepEqual(computeResizedDimensions(640, 480), { width: 640, height: 480, resized: false });
  });

  it("provides separate photos/rednote/instagram/setlog/music/video tabs on manage page and preserves active tab on back", async () => {
    const fs = await import("node:fs");
    const { getManageChannelTabs } = await importProjectModule("site/admin-modules/channel-forms.js");
    const { createAdminNavController } = await importProjectModule("site/admin-modules/admin-nav.js");
    const { getDefaultSiteMenus } = await importProjectModule("site/shared.js");

    const adminHtml = fs.readFileSync("site/admin/index.html", "utf8");
    assert.match(adminHtml, /id="manage-channel-tabs"/);
    for (const [ch, label] of [
      ["photos", "photos"],
      ["rednote", "rednote"],
      ["instagram", "instagram"],
      ["setlog", "setlog"],
      ["musics", "music"],
      ["videos", "video"],
    ]) {
      assert.match(
        adminHtml,
        new RegExp(`data-manage-channel="${ch}"[^>]*>${label}<`)
      );
    }

    const tabs = getManageChannelTabs(getDefaultSiteMenus());
    assert.deepEqual(
      tabs.map((t) => `${t.id}:${t.label}`),
      [
        "photos:photos",
        "rednote:rednote",
        "instagram:instagram",
        "setlog:setlog",
        "musics:music",
        "videos:video",
      ]
    );

    // Switching manage tab updates current history entry so back from edit restores that exact tab
    const restored = [];
    const stack = [];
    const nav = createAdminNavController({
      windowObj: { location: { protocol: "https:", origin: "https://yenkive.com", href: "https://yenkive.com/admin" } },
      documentObj: { referrer: "" },
      historyApi: {
        get length() {
          return stack.length + 1;
        },
        replaceState(st) {
          stack[Math.max(0, stack.length - 1)] = st;
        },
        pushState(st) {
          stack.push(st);
        },
        back() {
          stack.pop();
          nav.handlePopState({ state: stack[stack.length - 1] });
        },
      },
      storage: null,
      onRestore: (snap) => restored.push(snap),
    });

    nav.initEntry({ mode: "hub" });
    nav.push({ mode: "manage", manageChannel: "photos" });
    nav.updateCurrent({ manageChannel: "instagram" });
    nav.push({ mode: "write", selectedChannel: "instagram", editingId: "ig-1" });
    nav.goBack();
    assert.equal(restored[0].mode, "manage");
    assert.equal(restored[0].manageChannel, "instagram");
  });
});

describe("mobile chatlog scroll preservation, smooth carousel & unmuted autoplay", () => {
  it("slices only newly revealed older chatlog items and prepends without replacing innerHTML", async () => {
    const {
      buildChatLogGroups,
      sliceOlderChatLogRange,
      renderChatLogView,
    } = await importProjectModule("site/modules/setlog.js");

    const docs = Array.from({ length: 25 }, (_, i) => ({
      id: `m-${String(i).padStart(2, "0")}`,
      createdAt: new Date(1700000000000 + i * 1000).toISOString(),
      data: {
        channel: "setlog",
        setlogKind: "text",
        date: i < 12 ? "2026-03-01" : "2026-03-02",
        description: `msg-${i}`,
      },
    }));
    const groups = buildChatLogGroups(docs);

    const range = sliceOlderChatLogRange(groups, 10, 20);
    const msgs = range.olderGroups.flatMap((g) => g.messages.map((m) => m.text));
    assert.equal(msgs.length, 10);
    assert.equal(msgs[0], "msg-5");
    assert.equal(msgs[9], "msg-14");
    assert.equal(range.hasOlder, true);

    // Prepend path inserts into DOM without clobbering containerEl.innerHTML and preserves anchor offset
    let innerHtmlWrites = 0;
    const inserted = [];
    let anchorTop = 40;
    const fakeAnchor = {
      getBoundingClientRect: () => ({ top: anchorTop }),
    };
    const fakeDivider = {
      dataset: { chatlogGroup: "sl-2026.03.02" },
      insertAdjacentHTML(pos, html) {
        inserted.push({ target: "divider", pos, html });
        anchorTop += 150;
      },
    };
    const fakeContainer = {
      get innerHTML() {
        return "";
      },
      set innerHTML(_v) {
        innerHtmlWrites += 1;
      },
      insertAdjacentHTML(pos, html) {
        inserted.push({ target: "container", pos, html });
        anchorTop += 250;
      },
      querySelector(sel) {
        if (sel === "[data-chatlog-msg]") return fakeAnchor;
        if (sel === ".setlog-date-divider[data-chatlog-group]") return fakeDivider;
        return null;
      },
    };
    const fakeScroll = { scrollTop: 60, scrollHeight: 1000, clientHeight: 600 };
    const stateRef = { visibleCount: 20 };

    renderChatLogView({
      containerEl: fakeContainer,
      scrollEl: fakeScroll,
      getGroups: () => groups,
      isActiveView: () => true,
      pageSize: 10,
      stateRef,
      append: true,
    });

    // When visibleCount already equals prevVisibleCount (20 -> 20), nothing is overwritten
    assert.equal(innerHtmlWrites, 0);

    // Simulate incremental prepend (10 -> 20): updates scrollTop by anchor delta (400px) without innerHTML wipe
    const stateRef2 = { visibleCount: 10 };
    renderChatLogView({
      containerEl: {
        ...fakeContainer,
        insertAdjacentHTML(pos, html) {
          inserted.push({ target: "container", pos, html });
          anchorTop += 250;
        },
      },
      scrollEl: fakeScroll,
      getGroups: () => groups,
      isActiveView: () => true,
      pageSize: 10,
      stateRef: {
        get visibleCount() {
          return stateRef2.visibleCount;
        },
        set visibleCount(v) {
          stateRef2.visibleCount = v;
        },
      },
      append: false,
    });
    // Verify sliceOlderChatLogRange + same-day split produces both divider & earlier group
    assert.equal(range.olderGroups.length, 2);
    assert.equal(range.olderGroups[0].id, "sl-2026.03.01");
    assert.equal(range.olderGroups[1].id, "sl-2026.03.02");
  });

  it("slides Instagram and Rednote carousels via CSS transform without full innerHTML rerender", async () => {
    const {
      renderInstagramPostFeed,
      updateInstagramCarouselSlide,
      buildInstagramYouTubeEmbedUrl,
    } = await importProjectModule("site/modules/instagram.js");
    const {
      renderRednotePostDetail,
      updateRednoteCarouselSlide,
    } = await importProjectModule("site/modules/rednote.js");

    assert.match(buildInstagramYouTubeEmbedUrl("dQw4w9WgXcQ"), /mute=0/);
    assert.match(buildInstagramYouTubeEmbedUrl("dQw4w9WgXcQ"), /autoplay=1/);
    assert.match(buildInstagramYouTubeEmbedUrl("dQw4w9WgXcQ"), /playsinline=1/);

    const igGrid = { className: "", innerHTML: "" };
    renderInstagramPostFeed(
      {
        state: { igCarouselIndex: {} },
        els: { grid: igGrid, emptyState: { hidden: false }, emptyDesc: { textContent: "" } },
        getItemsForChannel: () => [
          {
            id: "ig-multi",
            data: {
              channel: "instagram",
              igKind: "feed",
              date: "2026-06-01",
              images: ["/p1.jpg", "/p2.jpg", "/p3.jpg"],
              sourceName: "yena",
            },
          },
        ],
      },
      "2026-06-01"
    );
    assert.match(igGrid.innerHTML, /class="ig-carousel-track"/);
    assert.match(igGrid.innerHTML, /translate3d\(-0%, 0, 0\)/);
    assert.match(igGrid.innerHTML, /loading="eager"/);

    // Partial slide update moves track without touching innerHTML
    const trackEl = { style: { transform: "translate3d(-0%, 0, 0)" } };
    const counterEl = { textContent: "1/3" };
    const prevBtn = { hidden: true };
    const nextBtn = { hidden: false };
    const dots = [0, 1, 2].map((i) => ({
      active: i === 0,
      classList: {
        toggle(cls, val) {
          if (cls === "active") this._owner.active = Boolean(val);
        },
      },
    }));
    dots.forEach((d) => {
      d.classList._owner = d;
    });
    const fakeMediaEl = {
      dataset: { igCarousel: "ig-multi", igTotal: "3", igIndex: "0" },
      querySelector(sel) {
        if (sel === ".ig-carousel-track") return trackEl;
        if (sel === ".ig-media-counter") return counterEl;
        if (sel === ".ig-carousel-nav.prev") return prevBtn;
        if (sel === ".ig-carousel-nav.next") return nextBtn;
        return null;
      },
      querySelectorAll: () => [],
    };
    const fakeArticle = {
      dataset: { igPostArticle: "ig-multi" },
      querySelector: (sel) => (sel === "[data-ig-carousel]" ? fakeMediaEl : null),
      querySelectorAll: (sel) => (sel === ".ig-dot" ? dots : []),
    };
    const fakeRoot = {
      querySelector: () => fakeArticle,
      querySelectorAll: (sel) => (sel === "[data-ig-post-article]" ? [fakeArticle] : []),
    };

    assert.equal(updateInstagramCarouselSlide(fakeRoot, "ig-multi", 1), true);
    assert.equal(trackEl.style.transform, "translate3d(-100%, 0, 0)");
    assert.equal(counterEl.textContent, "2/3");
    assert.equal(prevBtn.hidden, false);
    assert.equal(nextBtn.hidden, false);
    assert.deepEqual(dots.map((d) => d.active), [false, true, false]);

    // Rednote detail renders unmuted autoplay video and smooth carousel track
    const rnGrid = { className: "", innerHTML: "" };
    renderRednotePostDetail(
      {
        state: { rnSlideIndex: 0 },
        els: { grid: rnGrid },
        updateAppBar: () => {},
        getItemsForChannel: () => [
          {
            id: "rn-vid",
            data: {
              channel: "rednote",
              date: "2026-06-02",
              title: "Video Note",
              mediaItems: [
                { type: "video", url: "/v1.mp4", thumbUrl: "/t1.jpg" },
                { type: "image", url: "/i2.jpg", thumbUrl: "/i2.jpg" },
              ],
            },
          },
        ],
      },
      "2026-06-02"
    );
    assert.match(rnGrid.innerHTML, /class="rn-carousel-track"/);
    assert.match(rnGrid.innerHTML, /<video[^>]*playsinline webkit-playsinline autoplay/);
    assert.doesNotMatch(rnGrid.innerHTML, /<video[^>]*\smuted[\s>]/);

    const rnTrack = { style: { transform: "translate3d(-0%, 0, 0)" } };
    const rnCounter = { textContent: "1/2" };
    const rnPrev = { hidden: true };
    const rnNext = { hidden: false };
    const rnFakeMedia = {
      dataset: { rnCarousel: "1", rnTotal: "2", rnIndex: "0" },
      querySelector(sel) {
        if (sel === ".rn-carousel-track") return rnTrack;
        if (sel === ".ig-media-counter") return rnCounter;
        if (sel === ".ig-carousel-nav.prev") return rnPrev;
        if (sel === ".ig-carousel-nav.next") return rnNext;
        return null;
      },
      querySelectorAll: () => [],
    };
    const rnFakeRoot = {
      querySelector: (sel) => (sel === "[data-rn-carousel]" ? rnFakeMedia : null),
      querySelectorAll: () => [],
    };
    assert.equal(updateRednoteCarouselSlide(rnFakeRoot, 1), true);
    assert.equal(rnTrack.style.transform, "translate3d(-100%, 0, 0)");
    assert.equal(rnCounter.textContent, "2/2");
    assert.equal(rnPrev.hidden, false);
    assert.equal(rnNext.hidden, true);
  });

  it("attempts unmuted video autoplay first and falls back to muted autoplay only when blocked", async () => {
    const { tryAutoplayVideoWithSound } = await importProjectModule("site/shared.js");

    // 1) Unmuted autoplay allowed
    const muteHistory1 = [];
    const okVideo = {
      muted: true,
      volume: 0,
      playsInline: false,
      setAttribute() {},
      play: () => Promise.resolve(),
    };
    const res1 = await tryAutoplayVideoWithSound(okVideo, {
      onMuteChange: (m) => muteHistory1.push(m),
    });
    assert.deepEqual(res1, { playing: true, muted: false });
    assert.equal(okVideo.muted, false);
    assert.equal(okVideo.volume, 1);
    assert.equal(muteHistory1[muteHistory1.length - 1], false);

    // 2) Unmuted autoplay blocked -> falls back to muted autoplay so video still plays
    const muteHistory2 = [];
    let playAttempts = 0;
    const blockedVideo = {
      muted: false,
      volume: 1,
      playsInline: false,
      setAttribute() {},
      play() {
        playAttempts += 1;
        if (playAttempts === 1) return Promise.reject(new Error("NotAllowedError"));
        return Promise.resolve();
      },
    };
    const res2 = await tryAutoplayVideoWithSound(blockedVideo, {
      onMuteChange: (m) => muteHistory2.push(m),
    });
    assert.deepEqual(res2, { playing: true, muted: true });
    assert.equal(blockedVideo.muted, true);
    assert.equal(playAttempts, 2);
    assert.deepEqual(muteHistory2, [false, true]);
  });

  it("uploads Instagram reels directly as video files with optional custom thumbnail", async () => {
    const { buildPayloadForChannel, syncFormForChannel } = await importProjectModule(
      "site/admin-modules/channel-forms.js"
    );
    const { getInstagramReels, openReelViewer } = await importProjectModule(
      "site/modules/instagram.js"
    );

    // 1) syncFormForChannel shows video-upload & optional image-upload (NOT youtube-url) for reels
    const fieldEls = [
      "ig-kind",
      "youtube-url",
      "video-upload",
      "image-upload",
      "ig-music",
      "desc",
      "tags",
    ].map((key) => ({ dataset: { field: key }, hidden: true }));
    const formEls = {
      channelPickerPanel: { hidden: false },
      editorPanel: { hidden: true },
      selectedChannelBadge: { textContent: "" },
      formHeading: { textContent: "" },
      saveBtn: { textContent: "" },
      desc: { style: {}, placeholder: "" },
      fileInput: { accept: "", multiple: true },
      dropzoneTitle: { textContent: "" },
      igKind: { value: "reels" },
      lVideoUpload: { textContent: "" },
      videoUploadStatus: { textContent: "" },
      lImageUpload: { textContent: "" },
      uploadStatus: { textContent: "" },
      lDesc: { textContent: "" },
      lTags: { textContent: "" },
      tags: { placeholder: "" },
      fieldEls,
    };
    syncFormForChannel({
      state: { selectedChannel: "instagram", editingId: null, menus: {} },
      els: formEls,
    });
    const visible = new Set(fieldEls.filter((f) => !f.hidden).map((f) => f.dataset.field));
    assert.equal(visible.has("video-upload"), true);
    assert.equal(visible.has("image-upload"), true);
    assert.equal(visible.has("youtube-url"), false);
    assert.equal(formEls.fileInput.accept, "image/*");
    assert.equal(formEls.fileInput.multiple, false);

    // 2) Payload with custom thumbnail photo prefers custom thumbnail over auto poster
    const payloadCustom = await buildPayloadForChannel({
      state: {
        selectedChannel: "instagram",
        uploadedVideo: {
          url: "/r2-upload/uploads/videos/reel1.mp4",
          name: "reel1.mp4",
          posterUrl: "/r2-upload/uploads/thumbs/auto.jpg",
        },
        mediaItems: [
          {
            type: "image",
            url: "/r2-upload/uploads/photos/custom-cover.jpg",
            thumbUrl: "/r2-upload/uploads/thumbs/custom-cover-thumb.jpg",
            name: "custom-cover.jpg",
          },
        ],
        uploadedThumbs: [],
      },
      els: {
        date: { value: "2026-06-15" },
        igKind: { value: "reels" },
        videoUrl: { value: "" },
        desc: { value: "비하인드 릴스" },
        tags: { value: "reels" },
        musicArtist: { value: "YEN" },
        musicTitle: { value: "Intro" },
      },
    });
    assert.equal(payloadCustom.videoUrl, "/r2-upload/uploads/videos/reel1.mp4");
    assert.equal(payloadCustom.youtubeId, "");
    assert.equal(payloadCustom.coverUrl, "/r2-upload/uploads/photos/custom-cover.jpg");
    assert.equal(payloadCustom.thumbUrl, "/r2-upload/uploads/thumbs/custom-cover-thumb.jpg");
    assert.equal(payloadCustom.customThumbUrl, "/r2-upload/uploads/photos/custom-cover.jpg");

    // 3) Payload without custom thumbnail falls back to auto-extracted video poster
    const payloadAuto = await buildPayloadForChannel({
      state: {
        selectedChannel: "instagram",
        uploadedVideo: {
          url: "/r2-upload/uploads/videos/reel2.mp4",
          name: "reel2.mp4",
          posterUrl: "/r2-upload/uploads/thumbs/auto2.jpg",
        },
        mediaItems: [],
        uploadedThumbs: [],
      },
      els: {
        date: { value: "2026-06-16" },
        igKind: { value: "reels" },
        videoUrl: { value: "" },
        desc: { value: "" },
        tags: { value: "" },
      },
    });
    assert.equal(payloadAuto.videoUrl, "/r2-upload/uploads/videos/reel2.mp4");
    assert.equal(payloadAuto.coverUrl, "/r2-upload/uploads/thumbs/auto2.jpg");
    assert.equal(payloadAuto.thumbUrl, "/r2-upload/uploads/thumbs/auto2.jpg");
    assert.equal(payloadAuto.customThumbUrl, "");

    // 4) Direct-uploaded reel renders as HTML5 <video> with custom thumb in viewer
    const parsedReels = getInstagramReels([{ id: "reel-direct-1", data: payloadCustom }]);
    assert.equal(parsedReels[0].youtubeId, "");
    assert.equal(parsedReels[0].thumb, "/r2-upload/uploads/thumbs/custom-cover-thumb.jpg");
    assert.equal(parsedReels[0].videoUrl, "/r2-upload/uploads/videos/reel1.mp4");

    const reelsStage = { innerHTML: "" };
    const reelsModal = { hidden: true };
    const reelsMuteBtn = { dataset: {}, innerHTML: "", hidden: true, setAttribute() {} };
    openReelViewer(
      {
        els: {
          reelsModal,
          reelsStage,
          reelsMuteBtn,
          reelsAccount: { textContent: "" },
          reelsCaption: { textContent: "", hidden: false },
          reelsMusic: { innerHTML: "", hidden: true },
        },
      },
      parsedReels[0]
    );
    assert.equal(reelsModal.hidden, false);
    assert.match(reelsStage.innerHTML, /<video[^>]*src="\/r2-upload\/uploads\/videos\/reel1\.mp4"/);
    assert.match(reelsStage.innerHTML, /poster="\/r2-upload\/uploads\/thumbs\/custom-cover-thumb\.jpg"/);
    assert.equal(reelsMuteBtn.dataset.muted, "false");
  });
});

describe("mobile browser chrome theme-color, safe-area & double-tap zoom prevention", () => {
  it("configures viewport-fit=cover, theme-color and apple status bar style on all site HTML files", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");

    const htmlFiles = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".html")) htmlFiles.push(full);
      }
    };
    walk("site");

    assert.ok(htmlFiles.length >= 15, "expected site HTML files to be scanned");
    for (const file of htmlFiles) {
      const html = fs.readFileSync(file, "utf8");
      assert.match(html, /<meta[^>]+name="viewport"[^>]+viewport-fit=cover/, `${file} missing viewport-fit=cover`);
      const expectedThemeColor = "#145ea8";
      assert.match(
        html,
        new RegExp(`<meta[^>]+name="theme-color"[^>]+content="${expectedThemeColor}"`),
        `${file} should set theme-color to ${expectedThemeColor}`
      );
      assert.match(
        html,
        /<meta[^>]+name="apple-mobile-web-app-status-bar-style"[^>]+content="default"/,
        `${file} missing apple-mobile-web-app-status-bar-style=default`
      );
      assert.match(html, /<script src="\/theme-init\.js"><\/script>/, `${file} should load shared /theme-init.js`);
      assert.doesNotMatch(html, /linear-gradient\(/, `${file} should not use split linear-gradient`);
    }

    const indexHtml = fs.readFileSync("site/index.html", "utf8");
    assert.match(indexHtml, /<meta name="theme-color" content="#145ea8"/);

    const themeInitJs = fs.readFileSync("site/theme-init.js", "utf8");
    assert.match(themeInitJs, /MOBILE_CHROME_MEDIA_QUERY = "\(pointer: coarse\)"/);
    assert.match(themeInitJs, /brandTopBar:\s*"#145ea8"/);
    assert.doesNotMatch(themeInitJs, /loginSky/);
    assert.match(themeInitJs, /darkBottom:\s*"#0f0f12"/);
    assert.match(themeInitJs, /desktopOuter:\s*"#000000"/);
    assert.match(themeInitJs, /isDarkTab \|\| isIgChannel\s*\?\s*COLORS\.darkBottom\s*:\s*COLORS\.lightBottom/);
    assert.match(themeInitJs, /!isTouchDevice\s*\?\s*COLORS\.desktopOuter/);
  });

  it("keeps PC outer background black, preserves home/login, keeps theme-color blue, and syncs non-home/login outer-bg to theme bottom", async () => {
    const fs = await import("node:fs");

    const appJs = fs.readFileSync("site/app.js", "utf8");
    const themeInitJs = fs.readFileSync("site/theme-init.js", "utf8");
    assert.match(themeInitJs, /MOBILE_CHROME_MEDIA_QUERY = "\(pointer: coarse\)"/);
    assert.match(themeInitJs, /brandTopBar:\s*"#145ea8"/);
    assert.match(themeInitJs, /lightBottom:\s*"#ffffff"/);
    assert.match(themeInitJs, /darkBottom:\s*"#0f0f12"/);
    assert.match(themeInitJs, /desktopOuter:\s*"#000000"/);
    assert.match(themeInitJs, /modalBlack:\s*"#000000"/);
    assert.match(themeInitJs, /DARK_MODAL_IDS\s*=\s*\[[\s\S]*?"photo-lightbox"[\s\S]*?"clip-modal"[\s\S]*?"story-modal"[\s\S]*?"reels-modal"[\s\S]*?"sc-lyrics-modal"/);
    assert.match(themeInitJs, /document\.documentElement\.style\.setProperty\("--bottom-chrome-bg", effectiveBottomBg\)/);
    assert.match(themeInitJs, /document\.documentElement\.style\.backgroundColor = effectiveOuterBg/);
    assert.match(themeInitJs, /document\.body\.style\.backgroundColor = effectiveOuterBg/);
    assert.match(themeInitJs, /document\.body\.classList\.toggle\("is-dark-modal-open", isDarkModalOpen\)/);
    assert.doesNotMatch(appJs, /resolveMobileChromeColor/);
    assert.doesNotMatch(appJs, /#b9e4fa/);
    assert.doesNotMatch(appJs, /linear-gradient\(/);
    assert.match(appJs, /function syncMobileThemeChrome\(/);
    assert.match(appJs, /window\.__yenkiveTheme\.applyChromeTheme\(/);
    assert.match(appJs, /syncMobileThemeChrome\(\{ isHomeScreen, isDarkTab, isIgChannel \}\)/);

    const loginHtml = fs.readFileSync("site/login/index.html", "utf8");
    assert.match(loginHtml, /<body class="is-login-screen" data-page="login">/);
    assert.match(loginHtml, /<script src="\/theme-init\.js"><\/script>/);
    const adminHtml = fs.readFileSync("site/admin/index.html", "utf8");
    assert.match(adminHtml, /<body data-page="admin">/);
    assert.match(adminHtml, /<script src="\/theme-init\.js"><\/script>/);
    assert.match(themeInitJs, /var themeColor = COLORS\.brandTopBar;/);
    assert.match(themeInitJs, /isLoginScreen\s*\?\s*themeColor\s*:\s*COLORS\.lightBottom/);

    const adminJs = fs.readFileSync("site/admin.js", "utf8");
    assert.match(adminJs, /window\.__yenkiveTheme\.applyChromeTheme\(\{\s*isLoginPage:\s*true,\s*isLoginScreen:\s*false,/);
    assert.doesNotMatch(adminJs, /linear-gradient\(/);

    const css = fs.readFileSync("site/styles/common.css", "utf8");
    const homeCss = fs.readFileSync("site/styles/home.css", "utf8");
    assert.match(css, /:root\s*\{[\s\S]*?--outer-bg:\s*#000000;/);
    assert.match(css, /:root\s*\{[\s\S]*?--brand-topbar-bg:\s*#145ea8;/);
    assert.match(css, /:root\s*\{[\s\S]*?--bottom-chrome-bg:\s*#ffffff;/);
    assert.doesNotMatch(css, /body:not\(\.is-dark-theme\)\s*\{\s*background:\s*linear-gradient/);
    assert.doesNotMatch(homeCss, /body\.is-home-screen[\s\S]{0,200}linear-gradient\(/);
    assert.doesNotMatch(css, /body:not\(\.is-home-screen\):not\(\.is-login-screen\)::after/);
    assert.doesNotMatch(css, /@media \(max-width: 768px\)/);
    assert.match(css, /--home-chrome-top-bg:\s*#b9e4fa/);
    assert.match(css, /--home-chrome-bottom-bg:\s*#e5f6fe/);
    assert.match(
      css,
      /@media \(pointer: coarse\)\s*\{\s*:root\s*\{\s*--outer-bg:\s*var\(--brand-topbar-bg\);\s*--bottom-chrome-bg:\s*var\(--light-chrome-bg\);\s*\}/
    );
    assert.match(
      css,
      /@media \(pointer: coarse\)\s*\{[\s\S]*?html:has\(body:not\(\.is-home-screen\):not\(\.is-login-screen\)\),\s*body:not\(\.is-home-screen\):not\(\.is-login-screen\)\s*\{\s*--outer-bg:\s*var\(--bottom-chrome-bg\);\s*\}/
    );
    assert.match(
      css,
      /@media \(pointer: coarse\)\s*\{[\s\S]*?body\.is-dark-theme[\s\S]*?--bottom-chrome-bg:\s*var\(--dark-chrome-bg\);/
    );
    assert.match(
      css,
      /@media \(pointer: coarse\)\s*\{[\s\S]*?body\.is-home-screen\s*\{\s*--outer-bg:\s*var\(--brand-topbar-bg\);\s*\}/
    );
    assert.match(
      css,
      /@media \(pointer: coarse\)\s*\{[\s\S]*?body\.is-login-screen\s*\{\s*--outer-bg:\s*var\(--brand-topbar-bg\);\s*\}/
    );
    assert.match(css, /\.site-brand-bar\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?top:\s*0;[\s\S]*?background:\s*#145ea8;[\s\S]*?env\(safe-area-inset-top/);
    assert.match(css, /\.site-bottom-chrome-bar\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?bottom:\s*0;[\s\S]*?padding-bottom:\s*env\(safe-area-inset-bottom[\s\S]*?background-color:\s*var\(--bottom-chrome-bg\);[\s\S]*?pointer-events:\s*none;/);
    assert.match(css, /\.mobile-shell\s*\{[\s\S]*?padding-top:\s*var\(--brand-bar-height\);/);
    assert.match(homeCss, /\.home-os-main\s*\{[\s\S]*?background-color:\s*var\(--home-chrome-top-bg\)/);
    assert.match(css, /\.home-os-dock\s*\{[\s\S]*?background-color:\s*var\(--home-chrome-bottom-bg\)/);
    assert.match(css, /html\s*\{[\s\S]*?touch-action:\s*manipulation;/);
    assert.match(css, /body\s*\{[\s\S]*?touch-action:\s*manipulation;/);
    assert.match(css, /\.wa-appbar\s*\{[\s\S]*?env\(safe-area-inset-top/);
    assert.doesNotMatch(css, /\.home-os-statusbar/);
    assert.doesNotMatch(css, /\.home-status-/);
    assert.match(css, /\.wa-tabbar\s*\{[\s\S]*?env\(safe-area-inset-bottom/);
    assert.match(css, /\.home-os-dock\s*\{[\s\S]*?env\(safe-area-inset-bottom/);
  });

  it("renders colorful ring for stories within 24h and gray inactive ring after 24h", async () => {
    const fs = await import("node:fs");
    const {
      getInstagramHighlights,
      renderInstagramView,
      STORY_ACTIVE_WINDOW_MS,
    } = await importProjectModule("site/modules/instagram.js");

    const nowMs = Date.parse("2026-12-17T12:00:00.000Z");
    const within24hIso = new Date(nowMs - 2 * 60 * 60 * 1000).toISOString();
    const exactly24hIso = new Date(nowMs - STORY_ACTIVE_WINDOW_MS).toISOString();
    const olderIso = new Date(nowMs - 48 * 60 * 60 * 1000).toISOString();

    const docs = [
      {
        id: "h-recent-old",
        createdAt: olderIso,
        data: {
          channel: "instagram",
          igKind: "highlight-recent",
          date: "2026-12-15",
          images: ["/old.jpg"],
        },
      },
      {
        id: "h-recent-new",
        createdAt: within24hIso,
        data: {
          channel: "instagram",
          igKind: "highlight-recent",
          date: "2026-12-17",
          images: ["/new.jpg"],
        },
      },
      {
        id: "h-expired-24h",
        createdAt: exactly24hIso,
        data: {
          channel: "instagram",
          igKind: "highlight-expired",
          date: "2026-12-16",
          images: ["/exp.jpg"],
        },
      },
      {
        id: "h-date-only",
        data: {
          channel: "instagram",
          igKind: "highlight-legacy",
          date: "2025-08-17",
          images: ["/legacy.jpg"],
        },
      },
    ];

    const highlights = getInstagramHighlights(docs, { nowMs });
    const byId = new Map(highlights.map((h) => [h.id, h]));
    assert.equal(byId.get("recent").isActive, true);
    assert.equal(byId.get("expired").isActive, false);
    assert.equal(byId.get("legacy").isActive, false);

    // Render with real Date.now() using one fresh story and one 48h-old story
    const liveNow = Date.now();
    const liveDocs = [
      {
        id: "live-fresh",
        createdAt: new Date(liveNow - 60 * 1000).toISOString(),
        data: { channel: "instagram", igKind: "highlight-fresh", date: "2026-12-17", images: ["/f.jpg"] },
      },
      {
        id: "live-stale",
        createdAt: new Date(liveNow - 30 * 60 * 60 * 1000).toISOString(),
        data: { channel: "instagram", igKind: "highlight-stale", date: "2026-12-15", images: ["/s.jpg"] },
      },
    ];
    const grid = { className: "", innerHTML: "" };
    renderInstagramView({
      state: {
        igSubTab: "feed",
        igChannelOpen: false,
        selectedIgPostId: null,
        selectedIgReelId: null,
        igCarouselIndex: {},
        visibleCount: 10,
        renderedCount: 0,
      },
      els: { grid, emptyState: { hidden: false }, emptyDesc: { textContent: "" }, reelsModal: { hidden: true }, reelsStage: { innerHTML: "" } },
      PAGE_SIZE: 10,
      getItemsForChannel: () => liveDocs,
      hasMoreForChannel: () => false,
      updateInfiniteSentinel: () => {},
      syncUrlPath: () => {},
    });

    assert.match(grid.innerHTML, /data-ig-highlight="fresh"[\s\S]*?<span class="ig-highlight-ring">/);
    assert.match(grid.innerHTML, /data-ig-highlight="stale"[\s\S]*?<span class="ig-highlight-ring is-inactive">/);

    const css = fs.readFileSync("site/styles/instagram.css", "utf8");
    assert.match(css, /\.ig-highlight-ring\.is-inactive\s*\{\s*background:\s*#c7c7cc;/);
  });

  it("applies image/video preload, font-display swap, parallel init and rAF scroll throttling optimizations", async () => {
    const fs = await import("node:fs");
    const { renderInstagramPostFeed } = await importProjectModule("site/modules/instagram.js");
    const { renderRednotePostDetail } = await importProjectModule("site/modules/rednote.js");

    const indexHtml = fs.readFileSync("site/index.html", "utf8");
    const igHtml = fs.readFileSync("site/instagram/index.html", "utf8");
    const setlogHtml = fs.readFileSync("site/setlog/index.html", "utf8");
    const photosHtml = fs.readFileSync("site/photos/index.html", "utf8");
    assert.match(indexHtml, /<link rel="preconnect" href="https:\/\/cdn\.jsdelivr\.net" crossorigin \/>/);
    assert.match(igHtml, /<video id="story-video"[^>]*preload="none"/);
    assert.match(igHtml, /<video id="clip-video"[^>]*preload="none"/);
    assert.match(setlogHtml, /<video id="clip-video"[^>]*preload="none"/);
    assert.match(photosHtml, /<video id="lightbox-video"[^>]*preload="none"/);

    for (const cssPath of [
      "site/styles/instagram.css",
      "site/styles/rednote.css",
      "site/styles/musics.css",
      "site/styles/photos.css",
    ]) {
      const css = fs.readFileSync(cssPath, "utf8");
      assert.match(css, /contain:\s*layout style;/, `${cssPath} missing containment optimization`);
    }

    const appJs = fs.readFileSync("site/app.js", "utf8");
    assert.match(appJs, /Promise\.all\(\[\s*modulePromise,\s*dataPromise,\s*menusPromise,\s*authPromise,?\s*\]\)/);

    const setlogJs = fs.readFileSync("site/modules/setlog.js", "utf8");
    assert.match(setlogJs, /scrollRafId = requestAnimationFrame\(processScrollFrame\)/);

    // Inactive carousel video slides use preload="metadata" instead of preload="auto"
    const igGrid = { className: "", innerHTML: "" };
    renderInstagramPostFeed(
      {
        state: { igCarouselIndex: {} },
        els: { grid: igGrid, emptyState: { hidden: false }, emptyDesc: { textContent: "" } },
        getItemsForChannel: () => [
          {
            id: "ig-vids",
            data: {
              channel: "instagram",
              igKind: "feed",
              date: "2026-07-01",
              mediaItems: [
                { type: "video", url: "/v1.mp4", thumbUrl: "/t1.jpg" },
                { type: "video", url: "/v2.mp4", thumbUrl: "/t2.jpg" },
              ],
            },
          },
        ],
      },
      "2026-07-01"
    );
    assert.match(igGrid.innerHTML, /src="\/v1\.mp4"[^>]*preload="auto"/);
    assert.match(igGrid.innerHTML, /src="\/v2\.mp4"[^>]*preload="metadata"/);

    const rnGrid = { className: "", innerHTML: "" };
    renderRednotePostDetail(
      {
        state: { rnSlideIndex: 0 },
        els: { grid: rnGrid },
        updateAppBar: () => {},
        getItemsForChannel: () => [
          {
            id: "rn-vids",
            data: {
              channel: "rednote",
              date: "2026-07-02",
              title: "Two videos",
              mediaItems: [
                { type: "video", url: "/rv1.mp4", thumbUrl: "/rt1.jpg" },
                { type: "video", url: "/rv2.mp4", thumbUrl: "/rt2.jpg" },
              ],
            },
          },
        ],
      },
      "2026-07-02"
    );
    assert.match(rnGrid.innerHTML, /src="\/rv1\.mp4"[^>]*preload="auto"/);
    assert.match(rnGrid.innerHTML, /src="\/rv2\.mp4"[^>]*preload="metadata"/);
  });

  it("shows home loading overlay until imgs, CSS bg images and fonts load, falls back on timeout, and skips on revisit", async () => {
    const fs = await import("node:fs");
    const {
      HOME_BG_ASSET_URLS,
      HOME_LOAD_TIMEOUT_MS,
      buildHomeScreenHtml,
      isHomeAssetsReady,
      renderHomeView,
      resetHomeAssetsReady,
      stopHomeCalendarAutoRefresh,
      waitForHomeAssetsReady,
    } = await importProjectModule("site/modules/home.js");

    assert.ok(HOME_LOAD_TIMEOUT_MS >= 3000 && HOME_LOAD_TIMEOUT_MS <= 4000);
    assert.deepEqual(HOME_BG_ASSET_URLS, [
      "/assets/home/wallpaper-main.png",
      "/assets/home/wallpaper-dock.png",
    ]);

    assert.match(buildHomeScreenHtml({ showLoader: true }), /class="home-loading-overlay"/);
    assert.doesNotMatch(buildHomeScreenHtml({ showLoader: false }), /class="home-loading-overlay"/);

    // 1) Waits for DOM imgs + CSS bg images + document.fonts.ready
    let imgListener = null;
    let fontsResolved = false;
    let resolveFonts = null;
    const loadedBgUrls = [];
    const fakeImg = {
      complete: false,
      naturalWidth: 0,
      addEventListener(ev, fn) {
        if (ev === "load") imgListener = fn;
      },
      decode: () => Promise.resolve(),
    };
    const fakeContainer = { querySelectorAll: () => [fakeImg] };
    class FakeImage {
      set src(url) {
        loadedBgUrls.push(url);
        queueMicrotask(() => this.onload?.());
      }
      decode() {
        return Promise.resolve();
      }
    }
    const fontsReady = new Promise((r) => {
      resolveFonts = () => {
        fontsResolved = true;
        r();
      };
    });
    let resolvedFlag = false;
    const waitPromise = waitForHomeAssetsReady(fakeContainer, {
      timeoutMs: 2000,
      ImageCtor: FakeImage,
      fontsApi: { load: () => Promise.resolve(), ready: fontsReady },
    }).then((res) => {
      resolvedFlag = true;
      return res;
    });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(resolvedFlag, false, "should wait while img and fonts are still loading");
    assert.deepEqual(loadedBgUrls, HOME_BG_ASSET_URLS);

    imgListener();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(resolvedFlag, false, "should still wait for document.fonts.ready");

    resolveFonts();
    const normalRes = await waitPromise;
    assert.equal(fontsResolved, true);
    assert.equal(normalRes.timedOut, false);

    // 2) Timeout prevents hanging forever when an asset never loads
    const stuckImg = {
      complete: false,
      naturalWidth: 0,
      addEventListener() {},
    };
    const timedRes = await waitForHomeAssetsReady(
      { querySelectorAll: () => [stuckImg] },
      { timeoutMs: 30, bgUrls: [], ImageCtor: null, fontsApi: null }
    );
    assert.equal(timedRes.timedOut, true);

    // 3) First visit renders overlay, dismisses it, then revisit skips overlay (no flicker)
    resetHomeAssetsReady();
    assert.equal(isHomeAssetsReady(), false);

    let overlayHidden = false;
    const fakeOverlay = {
      classList: {
        add(cls) {
          if (cls === "is-hidden") overlayHidden = true;
        },
      },
      addEventListener() {},
      remove() {},
    };
    const fakeGrid = {
      className: "",
      innerHTML: "",
      querySelector(sel) {
        if (sel === ".home-loading-overlay") return fakeOverlay;
        if (sel === ".home-os-screen") return { querySelectorAll: () => [] };
        return null;
      },
    };
    const homeCtx = {
      state: { activeTab: "home", tag: "", admin: false },
      els: { grid: fakeGrid, activeTagBar: { hidden: false }, emptyState: { hidden: false } },
      updateInfiniteSentinel: () => {},
    };

    renderHomeView(homeCtx);
    assert.match(fakeGrid.innerHTML, /class="home-loading-overlay"/);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(isHomeAssetsReady(), true);
    assert.equal(overlayHidden, true);

    // Revisit after returning from another tab: no overlay rendered at all
    renderHomeView(homeCtx);
    assert.doesNotMatch(fakeGrid.innerHTML, /class="home-loading-overlay"/);
    stopHomeCalendarAutoRefresh();

    const css = fs.readFileSync("site/styles/common.css", "utf8");
    assert.match(css, /\.home-loading-overlay,\s*\.page-loading-overlay\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset:\s*0;/);
    assert.match(css, /\.home-loading-overlay,\s*body\.is-home-screen \.page-loading-overlay\s*\{[\s\S]*?background-color:\s*var\(--home-chrome-bottom-bg\);/);
    assert.match(css, /\.home-loading-overlay\.is-hidden,\s*\.page-loading-overlay\.is-hidden\s*\{[\s\S]*?opacity:\s*0;/);
  });

  it("provides unified page-loading-overlay across all tabs, handles lazy viewport images, timeout and instant cache skip", async () => {
    const fs = await import("node:fs");
    const {
      PAGE_LOAD_TIMEOUT_MS,
      VIEW_BG_ASSETS,
      arePageAssetsImmediatelyReady,
      collectViewportImages,
      createPageLoaderController,
      resetPageLoaderCache,
      waitForPageAssetsReady,
    } = await importProjectModule("site/modules/page-loader.js");

    assert.ok(PAGE_LOAD_TIMEOUT_MS >= 3000 && PAGE_LOAD_TIMEOUT_MS <= 4000);
    assert.deepEqual(VIEW_BG_ASSETS.home, [
      "/assets/home/wallpaper-main.png",
      "/assets/home/wallpaper-dock.png",
    ]);
    assert.deepEqual(VIEW_BG_ASSETS.igChannel, ["/assets/ig-channel-bg.jpeg"]);

    resetPageLoaderCache();

    // 1) collectViewportImages picks visible lazy imgs (upgrading to eager) and ignores off-screen lazy imgs
    const visibleLazyImg = {
      src: "/visible.jpg",
      loading: "lazy",
      complete: false,
      naturalWidth: 0,
      getAttribute(k) {
        return k === "src" ? this.src : k === "loading" ? this.loading : null;
      },
      getBoundingClientRect: () => ({ top: 100, bottom: 300, width: 120, height: 200 }),
    };
    const offscreenLazyImg = {
      src: "/below-fold.jpg",
      loading: "lazy",
      complete: false,
      naturalWidth: 0,
      getAttribute(k) {
        return k === "src" ? this.src : k === "loading" ? this.loading : null;
      },
      getBoundingClientRect: () => ({ top: 2400, bottom: 2600, width: 120, height: 200 }),
    };
    const viewport = { getBoundingClientRect: () => ({ top: 0, bottom: 800, height: 800 }) };
    const picked = collectViewportImages(
      { querySelectorAll: () => [visibleLazyImg, offscreenLazyImg] },
      viewport
    );
    assert.equal(picked.length, 1);
    assert.equal(picked[0], visibleLazyImg);
    assert.equal(visibleLazyImg.loading, "eager");
    assert.equal(offscreenLazyImg.loading, "lazy");

    // 2) waitForPageAssetsReady waits for viewport imgs + CSS bg images + fonts, then caches them
    let fireImgLoad = null;
    let resolveFonts = null;
    const preloadedBgs = [];
    const pendingImg = {
      src: "/photo-1.jpg",
      loading: "eager",
      complete: false,
      naturalWidth: 0,
      getAttribute(k) {
        return k === "src" ? this.src : k === "loading" ? this.loading : null;
      },
      getBoundingClientRect: () => ({ top: 50, bottom: 250, width: 200, height: 200 }),
      addEventListener(ev, fn) {
        if (ev === "load") fireImgLoad = fn;
      },
      decode: () => Promise.resolve(),
    };
    class FakeImage {
      set src(u) {
        preloadedBgs.push(u);
        queueMicrotask(() => this.onload?.());
      }
      decode() {
        return Promise.resolve();
      }
    }
    const container = {
      style: { backgroundImage: "" },
      querySelectorAll(sel) {
        if (sel === "img") return [pendingImg];
        return [];
      },
    };
    const fontsReady = new Promise((r) => {
      resolveFonts = r;
    });

    let done = false;
    const waitP = waitForPageAssetsReady(container, {
      viewportEl: viewport,
      bgUrls: ["/assets/ig-channel-bg.jpeg"],
      timeoutMs: 2000,
      ImageCtor: FakeImage,
      fontsApi: { status: "loading", ready: fontsReady },
    }).then((res) => {
      done = true;
      return res;
    });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(done, false);
    assert.deepEqual(preloadedBgs, ["/assets/ig-channel-bg.jpeg"]);

    pendingImg.complete = true;
    pendingImg.naturalWidth = 400;
    fireImgLoad();
    resolveFonts();
    const loadedRes = await waitP;
    assert.equal(loadedRes.timedOut, false);

    // 3) Once cached & complete, arePageAssetsImmediatelyReady returns true and controller skips overlay without flashing
    assert.equal(
      arePageAssetsImmediatelyReady(container, {
        viewportEl: viewport,
        bgUrls: ["/assets/ig-channel-bg.jpeg"],
        fontsApi: { status: "loaded" },
      }),
      true
    );

    const hiddenClasses = new Set(["is-hidden"]);
    const fakeOverlay = {
      hidden: true,
      classList: {
        add: (c) => hiddenClasses.add(c),
        remove: (c) => hiddenClasses.delete(c),
      },
      addEventListener() {},
    };
    const loader = createPageLoaderController({
      overlayEl: fakeOverlay,
      getContainerEl: () => container,
      getViewportEl: () => viewport,
      timeoutMs: 100,
    });
    const skipRes = await loader.waitAndReveal({ bgUrls: ["/assets/ig-channel-bg.jpeg"] });
    assert.equal(skipRes.skipped, true);
    assert.equal(fakeOverlay.hidden, true);

    // 4) Timeout prevents infinite lock on broken/stalled image
    const stalledImg = {
      src: "/stalled.jpg",
      loading: "eager",
      complete: false,
      naturalWidth: 0,
      getAttribute(k) {
        return k === "src" ? this.src : null;
      },
      getBoundingClientRect: () => ({ top: 20, bottom: 120, width: 100, height: 100 }),
      addEventListener() {},
    };
    const stalledRes = await waitForPageAssetsReady(
      { querySelectorAll: (sel) => (sel === "img" ? [stalledImg] : []) },
      { viewportEl: viewport, timeoutMs: 30, ImageCtor: null, fontsApi: null }
    );
    assert.equal(stalledRes.timedOut, true);

    // 5) index.html, app.js and styles/common.css wire up #page-loading-overlay cleanly
    const indexHtml = fs.readFileSync("site/index.html", "utf8");
    assert.match(indexHtml, /id="page-loading-overlay"[^>]*class="page-loading-overlay"/);
    const appJs = fs.readFileSync("site/app.js", "utf8");
    assert.match(appJs, /createPageLoaderController/);
    assert.match(appJs, /pageLoader\.waitAndReveal\(getCurrentViewLoaderOptions\(\)\)/);
    const css = fs.readFileSync("site/styles/common.css", "utf8");
    assert.match(css, /\.page-loading-overlay\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset:\s*0;/);
    assert.match(css, /body\.is-dark-theme \.page-loading-overlay/);
  });

  it("uses instant cut story transitions with arrow buttons removed and 38%/62% tap zones intact", async () => {
    const fs = await import("node:fs");
    const {
      closeStoryHighlight,
      stepStoryHighlight,
    } = await importProjectModule("site/modules/instagram.js");

    // 1) Arrow buttons and 3D cube wrappers removed; tap zones & z-index preserved
    const igHtml = fs.readFileSync("site/instagram/index.html", "utf8");
    assert.doesNotMatch(igHtml, /id="story-prev-btn"/);
    assert.doesNotMatch(igHtml, /id="story-next-btn"/);
    assert.doesNotMatch(igHtml, /story-cube/);
    assert.match(igHtml, /id="story-prev"[^>]*class="story-tap prev"/);
    assert.match(igHtml, /id="story-next"[^>]*class="story-tap next"/);

    const css = fs.readFileSync("site/styles/instagram.css", "utf8");
    assert.doesNotMatch(css, /\.story-nav-btn/);
    assert.doesNotMatch(css, /\.story-cube/);
    assert.doesNotMatch(css, /preserve-3d/);
    assert.match(css, /\.story-top\s*\{[\s\S]*?z-index:\s*10;/);
    assert.match(css, /\.story-tap\.prev\s*\{[\s\S]*?width:\s*38%;/);
    assert.match(css, /\.story-tap\.next\s*\{[\s\S]*?width:\s*62%;/);

    // 2) Fast instant cut stepping across stories and boundaries
    let wakeSyncCalls = 0;
    const storyModal = { hidden: false };
    const ctx = {
      state: {
        storyHighlight: {
          id: "2026",
          label: "2026",
          cover: "/c.jpg",
          stories: [
            { type: "image", date: "2026.01.01", image: "/s1.jpg", caption: "first" },
            { type: "image", date: "2026.01.02", image: "/s2.jpg", caption: "second" },
          ],
        },
        storyIndex: 0,
      },
      els: {
        storyModal,
        storyBars: { innerHTML: "", querySelectorAll: () => [{ style: {} }, { style: {} }] },
        storyAvatar: { src: "" },
        storyTitle: { textContent: "" },
        storyDate: { textContent: "" },
        storyMusic: { innerHTML: "", hidden: true },
        storyCaption: { textContent: "", hidden: true },
        storyPrev: { hidden: false },
        storyNext: { hidden: false },
        storyImg: { hidden: false, src: "", alt: "" },
        storyVideo: { hidden: true, pause() {}, removeAttribute() {}, load() {} },
        storyMuteBtn: { hidden: true },
      },
      syncVideoWakeLock: () => {
        wakeSyncCalls += 1;
      },
    };

    stepStoryHighlight(ctx, -1);
    assert.equal(ctx.state.storyIndex, 0);

    stepStoryHighlight(ctx, 1);
    assert.equal(ctx.state.storyIndex, 1);
    assert.equal(ctx.els.storyImg.src, "/s2.jpg");

    stepStoryHighlight(ctx, -1);
    assert.equal(ctx.state.storyIndex, 0);
    assert.equal(ctx.els.storyImg.src, "/s1.jpg");

    stepStoryHighlight(ctx, 1);
    stepStoryHighlight(ctx, 1);
    assert.equal(storyModal.hidden, true);
    assert.equal(ctx.state.storyHighlight, null);
    assert.ok(wakeSyncCalls >= 1);
    closeStoryHighlight(ctx);
  });

  it("manages Screen Wake Lock across all dynamic videos, visibilitychange, and error/unsupported fallbacks", async () => {
    const {
      createVideoWakeLockController,
      hasPlayingVideo,
    } = await importProjectModule("site/modules/wake-lock.js");

    const videos = [
      { tagName: "VIDEO", paused: true, ended: false, hidden: false, closest: () => null },
      { tagName: "VIDEO", paused: true, ended: false, hidden: false, closest: () => null },
    ];
    const docListeners = new Map();
    const fakeDoc = {
      visibilityState: "visible",
      querySelectorAll: (sel) => (sel === "video" ? videos : []),
      addEventListener(ev, fn, capture) {
        docListeners.set(`${ev}:${Boolean(capture)}`, fn);
      },
      removeEventListener(ev, _fn, capture) {
        docListeners.delete(`${ev}:${Boolean(capture)}`);
      },
    };

    let requestCalls = 0;
    let releaseCalls = 0;
    let currentSentinel = null;
    const fakeNav = {
      wakeLock: {
        async request(type) {
          assert.equal(type, "screen");
          requestCalls += 1;
          const releaseHandlers = [];
          const sentinel = {
            released: false,
            addEventListener(ev, fn) {
              if (ev === "release") releaseHandlers.push(fn);
            },
            async release() {
              if (this.released) return;
              this.released = true;
              releaseCalls += 1;
              releaseHandlers.forEach((fn) => fn());
            },
          };
          currentSentinel = sentinel;
          return sentinel;
        },
      },
    };

    const controller = createVideoWakeLockController({ doc: fakeDoc, nav: fakeNav });
    controller.init();
    assert.equal(docListeners.has("play:true"), true);
    assert.equal(docListeners.has("pause:true"), true);
    assert.equal(docListeners.has("ended:true"), true);
    assert.equal(docListeners.has("visibilitychange:false"), true);

    // 1) First video starts playing -> acquires screen wake lock
    videos[0].paused = false;
    assert.equal(hasPlayingVideo(fakeDoc), true);
    docListeners.get("play:true")({ target: videos[0] });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(requestCalls, 1);
    assert.equal(controller.isActive(), true);

    // 2) Second video plays and first pauses -> stays locked while second is still playing
    videos[1].paused = false;
    videos[0].paused = true;
    await controller.sync();
    assert.equal(controller.isActive(), true);
    assert.equal(releaseCalls, 0);

    // 3) All videos stop -> releases wake lock
    videos[1].ended = true;
    await controller.sync();
    assert.equal(controller.isActive(), false);
    assert.equal(releaseCalls, 1);

    // 4) Background -> foreground while a video is playing -> re-acquires wake lock
    videos[1].ended = false;
    videos[1].paused = false;
    await controller.sync();
    assert.equal(controller.isActive(), true);
    // Simulate OS releasing sentinel when backgrounded
    fakeDoc.visibilityState = "hidden";
    await currentSentinel.release();
    assert.equal(controller.isActive(), false);
    fakeDoc.visibilityState = "visible";
    docListeners.get("visibilitychange:false")();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(controller.isActive(), true);
    assert.equal(requestCalls, 3);

    controller.destroy();
    assert.equal(controller.isActive(), false);

    // 5) Unsupported browser & rejected request never throw
    const unsupported = createVideoWakeLockController({ doc: fakeDoc, nav: {} });
    assert.equal(await unsupported.sync(), false);

    const failing = createVideoWakeLockController({
      doc: fakeDoc,
      nav: {
        wakeLock: {
          request: () => Promise.reject(new Error("Battery saver active")),
        },
      },
    });
    assert.equal(await failing.sync(), false);
  });

  it("renders iOS-friendly #t=0.001 video thumbnails in Rednote list and waits for loadedmetadata/loadeddata in page-loader", async () => {
    const {
      buildVideoFirstFrameSrc,
      renderRednoteView,
    } = await importProjectModule("site/modules/rednote.js");
    const { waitForPageAssetsReady } = await importProjectModule("site/modules/page-loader.js");

    assert.equal(
      buildVideoFirstFrameSrc("/r2-upload/uploads/videos/sample.mp4"),
      "/r2-upload/uploads/videos/sample.mp4#t=0.001"
    );
    assert.equal(
      buildVideoFirstFrameSrc("/r2-upload/uploads/videos/sample.mp4#t=0.001"),
      "/r2-upload/uploads/videos/sample.mp4#t=0.001"
    );

    const rnGrid = { className: "", innerHTML: "", querySelectorAll: () => [] };
    renderRednoteView({
      state: { selectedRnPostId: null, visibleCount: 10, renderedCount: 0 },
      els: { grid: rnGrid, emptyState: { hidden: false }, emptyDesc: { textContent: "" } },
      getItemsForChannel: () => [
        {
          id: "rn-no-poster-vid",
          data: {
            channel: "rednote",
            date: "2026-08-01",
            title: "No Poster Video",
            videoUrl: "/r2-upload/uploads/videos/clip.mp4",
          },
        },
      ],
      hasMoreForChannel: () => false,
      updateInfiniteSentinel: () => {},
    });

    assert.match(
      rnGrid.innerHTML,
      /<video[^>]*src="\/r2-upload\/uploads\/videos\/clip\.mp4#t=0\.001"[^>]*muted[^>]*playsinline[^>]*webkit-playsinline[^>]*preload="metadata"/
    );

    // page-loader waits for visible video thumbnail loadedmetadata/loadeddata before revealing
    let fireLoadedData = null;
    const fakeVideoThumb = {
      hidden: false,
      preload: "metadata",
      readyState: 0,
      dataset: { rnVideoThumb: "1" },
      src: "/clip.mp4#t=0.001",
      getAttribute(k) {
        return k === "src" ? this.src : k === "preload" ? this.preload : null;
      },
      hasAttribute: () => false,
      getBoundingClientRect: () => ({ top: 40, bottom: 240, width: 180, height: 200 }),
      addEventListener(ev, fn) {
        if (ev === "loadeddata") fireLoadedData = fn;
      },
    };
    let revealed = false;
    const waitP = waitForPageAssetsReady(
      {
        querySelectorAll(sel) {
          if (sel === "video") return [fakeVideoThumb];
          return [];
        },
      },
      {
        viewportEl: { getBoundingClientRect: () => ({ top: 0, bottom: 800, height: 800 }) },
        timeoutMs: 2000,
        ImageCtor: null,
        fontsApi: null,
      }
    ).then((res) => {
      revealed = true;
      return res;
    });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(revealed, false);
    fakeVideoThumb.readyState = 2;
    fireLoadedData();
    const res = await waitP;
    assert.equal(res.timedOut, false);
    assert.equal(revealed, true);
  });

  it("handles SoundCloud lyric tap highlight without hover/focus residue and keeps Screen Wake Lock active for audio playback", async () => {
    const fs = await import("node:fs");
    const css = fs.readFileSync("site/styles/musics.css", "utf8");
    assert.match(
      css,
      /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*\{\s*\.sc-lyric-line:hover\s*\{/
    );
    assert.match(
      css,
      /\.sc-lyric-line:focus,\s*\.sc-lyric-line:focus-visible\s*\{[^}]*outline:\s*none;[^}]*background:\s*transparent;/s
    );
    assert.match(css, /\.sc-lyric-line\.active[\s\S]*?color:\s*#ffffff;/);

    const { bindMusicEvents, syncLyricsProgress } = await importProjectModule("site/modules/musics.js");
    const { createVideoWakeLockController, hasPlayingAudio, hasPlayingMedia } = await importProjectModule(
      "site/modules/wake-lock.js"
    );

    const makeLine = (idx, time) => {
      const classes = new Set();
      let blurred = false;
      return {
        dataset: { lyricIdx: String(idx), lyricTime: String(time) },
        offsetTop: idx * 30,
        clientHeight: 24,
        classList: {
          toggle(cls, force) {
            if (force) classes.add(cls);
            else classes.delete(cls);
          },
          contains: (cls) => classes.has(cls),
        },
        closest: (sel) => (sel === "[data-lyric-time]" ? null : null),
        blur() {
          blurred = true;
        },
        get blurred() {
          return blurred;
        },
      };
    };

    const lines = [makeLine(0, 0), makeLine(1, 10), makeLine(2, 20)];
    lines.forEach((line) => {
      line.closest = (sel) => (sel === "[data-lyric-time]" ? line : null);
    });

    const bodyHandlers = new Map();
    const audioHandlers = new Map();
    let wakeSyncCalls = 0;

    const scAudio = {
      tagName: "AUDIO",
      duration: 100,
      currentTime: 0,
      readyState: 2,
      paused: true,
      ended: false,
      play() {
        this.paused = false;
        return Promise.resolve();
      },
      pause() {
        this.paused = true;
      },
      load() {},
      addEventListener(ev, fn) {
        audioHandlers.set(ev, fn);
      },
    };

    const scLyricsBody = {
      innerHTML: "",
      scrollTop: 0,
      scrollHeight: 0,
      clientHeight: 0,
      querySelectorAll: (sel) => (sel === ".sc-lyric-line" ? lines : []),
      addEventListener(ev, fn) {
        bodyHandlers.set(ev, fn);
      },
      contains: () => false,
    };

    const ctx = {
      PROFILE_AVATAR: "/avatar.png",
      state: {
        activeTab: "home",
        currentMusicId: "track-1",
        musicPlaying: true,
        musicProgress: 0,
      },
      els: {
        scAudio,
        scMiniPlayer: { hidden: false },
        scMiniCoverImg: { src: "", getAttribute: () => "" },
        scMiniTitle: { textContent: "Song A" },
        scMiniSub: { textContent: "" },
        scMiniToggle: { dataset: {}, innerHTML: "", addEventListener() {} },
        scMiniProgressFill: { style: { width: "0%" } },
        scLyricsModal: { hidden: false, addEventListener() {} },
        scLyricsCoverImg: { src: "" },
        scLyricsTitle: { textContent: "Song A" },
        scLyricsArtist: { textContent: "" },
        scLyricsCurTime: { textContent: "" },
        scLyricsDurTime: { textContent: "" },
        scLyricsProgressFill: { style: { width: "0%" } },
        scLyricsToggle: { dataset: {}, innerHTML: "", addEventListener() {} },
        scLyricsBody,
        grid: { querySelectorAll: () => [] },
      },
      getItemsForChannel: () => [
        {
          id: "track-1",
          data: {
            channel: "musics",
            title: "Song A",
            durationSec: 100,
            syncData: [
              { time: 0, text: "First line" },
              { time: 10, text: "Second line" },
              { time: 20, text: "Third line" },
            ],
          },
        },
      ],
      syncVideoWakeLock: () => {
        wakeSyncCalls += 1;
      },
    };

    bindMusicEvents(ctx);

    // 1) Tap second lyric line -> immediately becomes the sole .active line, seeks, blurs, and syncs wake lock
    bodyHandlers.get("click")({ target: lines[1] });
    assert.equal(lines[0].classList.contains("active"), false);
    assert.equal(lines[1].classList.contains("active"), true);
    assert.equal(lines[2].classList.contains("active"), false);
    assert.equal(lines[1].blurred, true);
    assert.ok(scAudio.currentTime >= 10 && scAudio.currentTime < 20);
    assert.ok(wakeSyncCalls >= 1);

    // 2) Song advances to third lyric line -> second line loses .active completely, only third line is .active
    scAudio.currentTime = 21;
    syncLyricsProgress(ctx);
    assert.equal(lines[0].classList.contains("active"), false);
    assert.equal(lines[1].classList.contains("active"), false);
    assert.equal(lines[2].classList.contains("active"), true);

    // 3) Screen Wake Lock activates for playing SoundCloud <audio> and releases on pause
    const docListeners = new Map();
    const fakeDoc = {
      visibilityState: "visible",
      querySelectorAll(sel) {
        if (sel === "audio") return [scAudio];
        return [];
      },
      addEventListener(ev, fn, capture) {
        docListeners.set(`${ev}:${Boolean(capture)}`, fn);
      },
      removeEventListener(ev, _fn, capture) {
        docListeners.delete(`${ev}:${Boolean(capture)}`);
      },
    };
    let reqCount = 0;
    let relCount = 0;
    const fakeNav = {
      wakeLock: {
        async request(type) {
          assert.equal(type, "screen");
          reqCount += 1;
          return {
            released: false,
            addEventListener() {},
            async release() {
              if (this.released) return;
              this.released = true;
              relCount += 1;
            },
          };
        },
      },
    };

    const wakeCtrl = createVideoWakeLockController({ doc: fakeDoc, nav: fakeNav });
    wakeCtrl.init();
    scAudio.paused = false;
    assert.equal(hasPlayingAudio(fakeDoc), true);
    assert.equal(hasPlayingMedia(fakeDoc), true);
    docListeners.get("play:true")({ target: scAudio });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(reqCount, 1);
    assert.equal(wakeCtrl.isActive(), true);

    scAudio.paused = true;
    docListeners.get("pause:true")({ target: scAudio });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(relCount, 1);
    assert.equal(wakeCtrl.isActive(), false);
    wakeCtrl.destroy();
  });

  it("applies sky-blue retro pixel OS styling to login screen only while keeping admin workspace untouched", async () => {
    const fs = await import("node:fs");
    const loginHtml = fs.readFileSync("site/login/index.html", "utf8");
    const adminHtml = fs.readFileSync("site/admin/index.html", "utf8");
    const adminJs = fs.readFileSync("site/admin.js", "utf8");
    const css = fs.readFileSync("site/styles/login.css", "utf8");

    // Login HTML has blue brand theme-color, pixel OS layout, butterfly dock, simplified card without statusbar or admin workspace
    assert.match(loginHtml, /<meta name="theme-color" content="#145ea8"/);
    assert.match(loginHtml, /<body class="is-login-screen" data-page="login">/);
    assert.match(loginHtml, /class="login-os-screen"/);
    assert.doesNotMatch(loginHtml, /class="home-os-statusbar"/);
    assert.doesNotMatch(loginHtml, /home-status-time/);
    assert.doesNotMatch(loginHtml, /class="login-pixel-titlebar"/);
    assert.doesNotMatch(loginHtml, /YEN\.KIVE LOGIN/);
    assert.doesNotMatch(loginHtml, /class="login-pixel-emblem"/);
    assert.doesNotMatch(loginHtml, /class="login-pixel-sub"/);
    assert.doesNotMatch(loginHtml, /class="login-pixel-heading"/);
    assert.match(loginHtml, /id="login-form"/);
    assert.match(loginHtml, /id="login-id"/);
    assert.match(loginHtml, /id="login-pw"/);
    assert.match(loginHtml, /id="gate-login-btn"/);
    assert.match(loginHtml, /\/assets\/home\/dock-butterfly-blue\.png/);
    assert.match(loginHtml, /<script type="module" src="\/login\.js"><\/script>/);
    assert.doesNotMatch(loginHtml, /id="admin-workspace"/);
    assert.doesNotMatch(loginHtml, /src="\/admin\.js"/);

    // Admin HTML is standalone with blue brand theme-color and admin workspace only
    assert.match(adminHtml, /<meta name="theme-color" content="#145ea8"/);
    assert.match(adminHtml, /<body data-page="admin">/);
    assert.match(adminHtml, /id="admin-workspace"/);
    assert.match(adminHtml, /<script type="module" src="\/admin\.js"><\/script>/);
    assert.doesNotMatch(adminHtml, /id="login-form"/);
    assert.doesNotMatch(adminHtml, /src="\/login\.js"/);

    // admin.js keeps admin chrome theme non-login
    assert.match(adminJs, /function syncAdminChromeTheme\(\)/);
    assert.match(adminJs, /isLoginScreen:\s*false/);

    // CSS shows blue brand header and applies wallpaper-main.png & DungGeunMo scoped to login screen without affecting admin workspace
    assert.match(css, /body\.is-login-screen \.wa-header\s*\{\s*background:\s*#145ea8;/);
    assert.doesNotMatch(css, /body\.is-login-screen \.wa-header\s*\{\s*display:\s*none;/);
    assert.match(css, /\.login-os-main\s*\{[\s\S]*?url\("\/assets\/home\/wallpaper-main\.png"\)/);
    assert.match(css, /\.login-page \.login-card\s*\{[\s\S]*?border:\s*2px solid #5aa3e0;/);
    assert.match(css, /\.login-page \.login-input\s*\{[\s\S]*?font-family:\s*"DungGeunMo"/);
    assert.match(css, /\.login-page \.login-submit-btn\s*\{[\s\S]*?background:\s*#145ea8;/);
  });

  it("removes all statusbar time rows and shows global blue yenkive brand bar routing to / on all pages including login", async () => {
    const fs = await import("node:fs");
    const { buildHomeScreenHtml } = await importProjectModule("site/modules/home.js");

    // Neither home nor login renders the legacy status bar time row (7:21 / 100%)
    const homeHtml = buildHomeScreenHtml({ isAdmin: false, now: new Date("2026-12-17T03:00:00.000Z") });
    assert.doesNotMatch(homeHtml, /class="home-os-statusbar"/);
    assert.doesNotMatch(homeHtml, /home-status-time/);
    const loginHtml = fs.readFileSync("site/login/index.html", "utf8");
    assert.doesNotMatch(loginHtml, /class="home-os-statusbar"/);
    assert.doesNotMatch(loginHtml, /home-status-time/);
    assert.doesNotMatch(loginHtml, /7:21/);

    // Global blue brand bar (.site-brand-bar) is inlined directly in all HTML pages without extra JS module FOUC
    assert.equal(fs.existsSync("site/modules/brand-bar.js"), false, "brand-bar.js should be removed after HTML inlining");
    assert.equal(fs.existsSync("site/home/index.html"), false, "duplicate site/home/index.html should be removed");
    assert.equal(fs.existsSync("site/sns"), false, "legacy site/sns directory should be completely removed");
    assert.equal(fs.existsSync("site/styles/sns.css"), false, "legacy site/styles/sns.css should be completely removed");
    for (const htmlPath of [
      "site/index.html",
      "site/musics/index.html",
      "site/photos/index.html",
      "site/videos/index.html",
      "site/instagram/index.html",
      "site/instagram/reels/index.html",
      "site/instagram/channel/index.html",
      "site/rednote/index.html",
      "site/setlog/index.html",
      "site/login/index.html",
      "site/admin/index.html",
      "site/404.html",
    ]) {
      const html = fs.readFileSync(htmlPath, "utf8");
      assert.match(html, /class="site-brand-bar"/, `${htmlPath} missing .site-brand-bar`);
      assert.match(html, /href="\/"[^>]*class="site-brand-bar-link"/, `${htmlPath} missing / link`);
      assert.match(html, /1f98b\.png/, `${htmlPath} missing butterfly icon`);
      assert.match(html, /<span class="site-brand-bar-text">yenkive<\/span>/, `${htmlPath} missing yenkive label`);
      assert.doesNotMatch(html, /brand-bar\.js/, `${htmlPath} should not load brand-bar.js`);
    }

    // CSS displays brand bar on home and login, removes legacy statusbar CSS, and keeps full-screen detail modals above header
    const commonCss = fs.readFileSync("site/styles/common.css", "utf8");
    const homeCss = fs.readFileSync("site/styles/home.css", "utf8");
    const loginCss = fs.readFileSync("site/styles/login.css", "utf8");
    const igCss = fs.readFileSync("site/styles/instagram.css", "utf8");
    const setlogCss = fs.readFileSync("site/styles/setlog.css", "utf8");
    assert.match(commonCss, /\.site-brand-bar\s*\{[\s\S]*?background:\s*#145ea8;/);
    assert.doesNotMatch(commonCss, /\.home-os-statusbar/);
    assert.doesNotMatch(commonCss, /\.home-status-/);
    assert.match(commonCss, /\.wa-appbar\.has-bottom-divider\s*\{\s*border-bottom:\s*1px solid rgba\(0, 0, 0, 0\.08\);/);
    assert.match(homeCss, /body\.is-home-screen \.wa-appbar,\s*body\.is-home-screen \.wa-tabbar\s*\{\s*display:\s*none;/);
    assert.doesNotMatch(homeCss, /body\.is-home-screen \.wa-header,/);
    assert.match(loginCss, /body\.is-login-screen \.wa-header\s*\{\s*background:\s*#145ea8;/);
    assert.doesNotMatch(loginCss, /body\.is-login-screen \.wa-header\s*\{\s*display:\s*none;/);
    assert.match(igCss, /body\.is-ig-channel \.site-brand-bar\s*\{\s*pointer-events:\s*auto;/);

    // app.js routes home tab and brandHomeLink clicks directly to /, and applies divider for Instagram/Rednote/Setlog
    const appJs = fs.readFileSync("site/app.js", "utf8");
    assert.match(appJs, /if \(state\.activeTab === "home"\) return "\/";/);
    assert.match(appJs, /els\.brandHomeLink\?\.addEventListener\("click"/);
    assert.match(appJs, /\["instagram", "rednote", "setlog"\]\.includes\(state\.selectedSnsPlatform\)/);
    assert.match(appJs, /classList\.toggle\("has-bottom-divider", showSnsDivider\)/);

    // Clip modal (IG channel & Setlog video viewer) has no top/bottom bars and anchors X close button inside .clip-shell top-left
    for (const clipPagePath of ["site/instagram/index.html", "site/setlog/index.html"]) {
      const clipPageHtml = fs.readFileSync(clipPagePath, "utf8");
      const clipModalHtml = clipPageHtml.slice(
        clipPageHtml.indexOf('id="clip-modal"'),
        clipPageHtml.indexOf('id="photo-lightbox"')
      );
      assert.doesNotMatch(clipModalHtml, /class="lightbox-header"/);
      assert.doesNotMatch(clipModalHtml, /class="clip-caption-footer"/);
      assert.doesNotMatch(clipModalHtml, /id="clip-timer"/);
      assert.match(clipModalHtml, /id="clip-close"[^>]*lightbox-back-btn/);
      assert.match(clipModalHtml, /M18 6 6 18M6 6l12 12/);
    }
    assert.doesNotMatch(setlogCss, /#clip-modal\.is-setlog-clip #clip-close\s*\{[\s\S]*?position:\s*fixed;/);
    assert.match(commonCss, /\.clip-shell\s*\{[\s\S]*?position:\s*relative;/);
  });

  it("clears IG channel chat DOM before scrolling/toggling class and renders synchronously on back navigation", async () => {
    const fs = await import("node:fs");
    const appJs = fs.readFileSync("site/app.js", "utf8");
    const setlogJs = fs.readFileSync("site/modules/setlog.js", "utf8");

    // goBackFromSubmenu clears channel DOM before navigating back and renders with 0ms delay on direct-entry fallback
    assert.match(
      appJs,
      /if \(state\.activeTab === "sns" && state\.selectedSnsPlatform === "instagram" && state\.igChannelOpen\)\s*\{\s*detachChatLogScroll\(\);\s*clearGridForExit\(\);\s*navigateBackWithinPage\(\(\) => \{\s*state\.igChannelOpen = false;\s*updateAppBar\(\);\s*syncUrlPath\("replace"\);\s*scrollMainToTop\("instant"\);\s*runWithTransition\(\(\) => renderGrid\(\), 0\);/
    );

    // applyRouteFromLocation & popstate clear chat DOM before updateAppBar and render immediately when cached
    assert.match(
      appJs,
      /if \(wasChatLog && !isChatLogViewActive\(\)\)\s*\{\s*clearGridForExit\(\);\s*scrollMainToTop\("instant"\);\s*\}\s*updateAppBar\(\);/
    );
    assert.match(
      appJs,
      /window\.addEventListener\("popstate", async \(e\) => \{\s*inPageHistoryDepth = Number\.isInteger\(e\?\.state\?\.inPageDepth\) \? e\.state\.inPageDepth : 0;\s*applyRouteFromLocation\(\{ syncUrl: false \}\);[\s\S]*?if \(isCurrentChannelDataReady\(\) && !hasPendingDetailSlug\)\s*\{\s*renderGrid\(\);\s*return;\s*\}/
    );

    // setlog scrollToBottom guards against cancelled state after detachChatLogScroll
    assert.match(
      setlogJs,
      /let cancelled = false;\s*const scrollToBottom = \(\) => \{\s*if \(cancelled \|\| !autoPinBottom \|\| !scrollEl \|\| !isActiveView\(\)\) return;/
    );
  });

  it("shows loading spinner, hides stale media until loaded, syncs story progress bar, and preloads next story image", async () => {
    const fs = await import("node:fs");
    const {
      renderStory,
      stepStoryHighlight,
      closeStoryHighlight,
      syncStoryPreloadWindow,
      clearStoryPreloadCache,
    } = await importProjectModule("site/modules/instagram.js");

    // 1) Markup, app.js binding, and CSS checks
    const igHtml = fs.readFileSync("site/instagram/index.html", "utf8");
    const appJs = fs.readFileSync("site/app.js", "utf8");
    const css = fs.readFileSync("site/styles/instagram.css", "utf8");
    assert.match(igHtml, /id="story-loader"[^>]*class="story-loader"[^>]*hidden/);
    assert.match(appJs, /storyLoader:\s*document\.getElementById\("story-loader"\)/);
    assert.match(css, /\.story-stage\.is-media-loading img,\s*\.story-stage\.is-media-loading video\s*\{\s*visibility:\s*hidden;/);
    assert.match(css, /\.story-loader\s*\{[\s\S]*?pointer-events:\s*none;/);

    // 2) Preload priority: next story (index + 1) is preloaded first via Image
    const preloadedUrls = [];
    class FakePreloadImage {
      set src(v) {
        this._src = v;
        if (v) preloadedUrls.push(v);
      }
      get src() {
        return this._src || "";
      }
    }
    const stories = [
      { type: "image", date: "2026.01.01", image: "/s0.jpg", caption: "zero" },
      { type: "video", date: "2026.01.02", videoUrl: "/v1.mp4", poster: "/v1.jpg", caption: "one" },
      { type: "image", date: "2026.01.03", image: "/s2.jpg", caption: "two" },
    ];
    clearStoryPreloadCache();
    syncStoryPreloadWindow(stories, 1, { ImageCtor: FakePreloadImage });
    assert.ok(preloadedUrls.includes("/s2.jpg"));
    assert.ok(preloadedUrls.includes("/s0.jpg"));
    clearStoryPreloadCache();

    // 3) Image & Video loading spinner, visibility: hidden, and progress bar sync
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    const rafQueue = [];
    let rafId = 0;
    globalThis.requestAnimationFrame = (cb) => {
      rafId += 1;
      rafQueue.push({ id: rafId, cb });
      return rafId;
    };
    globalThis.cancelAnimationFrame = (id) => {
      const i = rafQueue.findIndex((x) => x.id === id);
      if (i >= 0) rafQueue.splice(i, 1);
    };

    try {
      const stageClasses = new Set();
      const fillEls = [{ style: { width: "0%" } }, { style: { width: "0%" } }, { style: { width: "0%" } }];
      const storyLoader = { hidden: true };
      const storyImg = {
        hidden: false,
        style: { visibility: "" },
        complete: false,
        naturalWidth: 0,
        _src: "",
        get src() {
          return this._src;
        },
        set src(v) {
          this._src = v;
        },
        getAttribute(name) {
          return name === "src" ? this._src : null;
        },
        removeAttribute(name) {
          if (name === "src") this._src = "";
        },
      };
      const storyVideo = {
        hidden: true,
        style: { visibility: "" },
        readyState: 0,
        duration: 10,
        currentTime: 0,
        muted: false,
        pause() {},
        play() {
          return Promise.resolve();
        },
        removeAttribute() {},
        load() {},
      };

      const ctx = {
        state: {
          storyHighlight: { id: "h1", label: "2026", cover: "/c.jpg", stories },
          storyIndex: 0,
        },
        els: {
          storyModal: { hidden: false },
          storyStage: {
            classList: {
              toggle(cls, force) {
                if (force) stageClasses.add(cls);
                else stageClasses.delete(cls);
              },
            },
          },
          storyLoader,
          storyBars: { innerHTML: "", querySelectorAll: () => fillEls },
          storyAvatar: { src: "" },
          storyTitle: { textContent: "" },
          storyDate: { textContent: "" },
          storyMusic: { innerHTML: "", hidden: true },
          storyCaption: { textContent: "", hidden: true },
          storyPrev: { hidden: false },
          storyNext: { hidden: false },
          storyImg,
          storyVideo,
          storyMuteBtn: { hidden: true, innerHTML: "", setAttribute() {} },
        },
        syncVideoWakeLock() {},
      };

      // Photo slide: hidden + spinner active, progress bar NOT started until onload
      renderStory(ctx);
      assert.equal(storyLoader.hidden, false);
      assert.equal(stageClasses.has("is-media-loading"), true);
      assert.equal(storyImg.style.visibility, "hidden");
      assert.equal(rafQueue.length, 0);

      // Fire onload -> media revealed, spinner hidden, progress bar RAF started
      storyImg.onload();
      assert.equal(storyLoader.hidden, true);
      assert.equal(stageClasses.has("is-media-loading"), false);
      assert.equal(storyImg.style.visibility, "");
      assert.equal(rafQueue.length, 1);

      // Step to video slide: stale image & video hidden + spinner active, progress NOT started until oncanplay
      stepStoryHighlight(ctx, 1);
      assert.equal(storyLoader.hidden, false);
      assert.equal(stageClasses.has("is-media-loading"), true);
      assert.equal(storyVideo.style.visibility, "hidden");
      assert.equal(rafQueue.length, 0);

      // Fire oncanplay -> video revealed, spinner hidden, progress RAF started
      storyVideo.oncanplay();
      assert.equal(storyLoader.hidden, true);
      assert.equal(stageClasses.has("is-media-loading"), false);
      assert.equal(storyVideo.style.visibility, "");
      assert.equal(rafQueue.length, 1);

      // Video mid-playback buffering (onwaiting) shows spinner without hiding video, then onplaying hides it
      storyVideo.onwaiting();
      assert.equal(storyLoader.hidden, false);
      assert.equal(storyVideo.style.visibility, "");
      storyVideo.onplaying();
      assert.equal(storyLoader.hidden, true);

      closeStoryHighlight(ctx);
      assert.equal(storyLoader.hidden, true);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
    }
  });

  it("does not leave .page-loading-overlay stuck when directly opening or refreshing SNS detail slug URLs", async () => {
    const fs = await import("node:fs");
    const appJs = fs.readFileSync("site/app.js", "utf8");

    assert.match(appJs, /let userNavigationSeq = 0;/);
    assert.match(appJs, /const initialNavSeq = userNavigationSeq;/);
    assert.match(appJs, /if \(userNavigationSeq === initialNavSeq\)/);
    assert.doesNotMatch(appJs, /if \(getCurrentViewKey\(\) === initialViewKey\)/);

    assert.match(
      appJs,
      /try\s*\{\s*renderActiveViewContent\(\{ append \}\);\s*\}\s*finally\s*\{\s*if \(!append\)\s*\{[\s\S]*?pageLoader\.waitAndReveal\(getCurrentViewLoaderOptions\(\)\);/
    );
    assert.match(
      appJs,
      /finally\s*\{\s*if \(!initialRendered && userNavigationSeq === initialNavSeq\)\s*\{\s*try\s*\{\s*await modulePromise;\s*renderGrid\(\);\s*\}\s*catch\s*\{\s*pageLoader\.hideNow\(\);/
    );
    assert.match(
      appJs,
      /window\.addEventListener\("popstate",[\s\S]*?try\s*\{\s*await ensureCurrentRouteDataLoaded\(\);\s*\}\s*finally\s*\{\s*renderGrid\(\);\s*\}/
    );

    assert.match(
      appJs,
      /const cachedDoc = state\.itemsById\.get\(targetDocId\);[\s\S]*?state\.naru\.collection\(COLLECTION_NAME\)\.get\(targetDocId\)/
    );
  });

  it("uses direct MPA HTML pages without ?route= redirects and dynamically loads only the required channel module", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");

    const expectedPages = [
      { file: "site/index.html", page: "home", modulePath: "/modules/home.js", cssPath: "/styles/home.css" },
      { file: "site/musics/index.html", page: "musics", modulePath: "/modules/musics.js", cssPath: "/styles/musics.css" },
      { file: "site/photos/index.html", page: "photos", modulePath: "/modules/photos.js", cssPath: "/styles/photos.css" },
      { file: "site/photos/portrait/index.html", page: "photos", modulePath: "/modules/photos.js", cssPath: "/styles/photos.css" },
      { file: "site/photos/selfie/index.html", page: "photos", modulePath: "/modules/photos.js", cssPath: "/styles/photos.css" },
      { file: "site/videos/index.html", page: "videos", modulePath: "/modules/videos.js", cssPath: "/styles/videos.css" },
      { file: "site/videos/lives/index.html", page: "videos", modulePath: "/modules/videos.js", cssPath: "/styles/videos.css" },
      { file: "site/videos/mv/index.html", page: "videos", modulePath: "/modules/videos.js", cssPath: "/styles/videos.css" },
      { file: "site/instagram/index.html", page: "instagram", modulePath: "/modules/instagram.js", cssPath: "/styles/instagram.css" },
      { file: "site/instagram/reels/index.html", page: "instagram", modulePath: "/modules/instagram.js", cssPath: "/styles/instagram.css" },
      { file: "site/instagram/channel/index.html", page: "instagram", modulePath: "/modules/instagram.js", cssPath: "/styles/instagram.css" },
      { file: "site/rednote/index.html", page: "rednote", modulePath: "/modules/rednote.js", cssPath: "/styles/rednote.css" },
      { file: "site/setlog/index.html", page: "setlog", modulePath: "/modules/setlog.js", cssPath: "/styles/setlog.css" },
    ];

    assert.equal(fs.existsSync("site/styles.css"), false, "legacy monolithic site/styles.css should be removed");

    for (const { file, page, modulePath, cssPath } of expectedPages) {
      const html = fs.readFileSync(file, "utf8");
      assert.doesNotMatch(html, /window\.location\.replace/, `${file} must not contain redirect script`);
      assert.doesNotMatch(html, /\?route=/, `${file} must not reference ?route=`);
      assert.doesNotMatch(html, /href="\/styles\.css"/, `${file} must not load legacy /styles.css`);
      assert.match(html, new RegExp(`data-page="${page}"`), `${file} missing data-page="${page}"`);
      const commonMatch = html.match(/<link rel="stylesheet" href="(\/styles\/common\.css\?v=[^"]+)" \/>/);
      const pageCssPattern = new RegExp(`<link rel="stylesheet" href="(${cssPath.replace(/\//g, "\\/").replace(/\./g, "\\.")}\\?v=[^"]+)" \\/>`);
      const pageCssMatch = html.match(pageCssPattern);
      assert.ok(commonMatch, `${file} missing versioned /styles/common.css?v=...`);
      assert.ok(pageCssMatch, `${file} missing versioned ${cssPath}?v=...`);
      assert.ok(
        html.indexOf(pageCssMatch[0]) > html.indexOf(commonMatch[0]),
        `${file} must load ${cssPath} strictly after /styles/common.css`
      );
      const localStylesheets = Array.from(
        html.matchAll(/href="(\/styles\/[^"]+\.css)(?:\?v=[^"]+)?"/g),
        (m) => m[1]
      );
      assert.deepEqual(
        localStylesheets,
        ["/styles/common.css", cssPath],
        `${file} should load only common.css and its own page CSS`
      );
      assert.match(html, /<script src="\/theme-init\.js"><\/script>/, `${file} missing /theme-init.js`);
      assert.match(html, new RegExp(`<link rel="modulepreload" href="${modulePath.replace("/", "\\/")}" \\/>`), `${file} missing modulepreload for ${modulePath}`);
      assert.match(html, /<script type="module" src="\/app\.js"><\/script>/, `${file} missing /app.js`);
    }

    // login, admin & 404 also load versioned common.css cleanly without legacy /styles.css
    const loginPageHtml = fs.readFileSync("site/login/index.html", "utf8");
    assert.deepEqual(
      Array.from(loginPageHtml.matchAll(/href="(\/styles\/[^"]+\.css)\?v=[^"]+"/g), (m) => m[1]),
      ["/styles/common.css", "/styles/login.css"]
    );
    const adminPageHtml = fs.readFileSync("site/admin/index.html", "utf8");
    assert.deepEqual(
      Array.from(adminPageHtml.matchAll(/href="(\/styles\/[^"]+\.css)\?v=[^"]+"/g), (m) => m[1]),
      ["/styles/common.css", "/styles/login.css"]
    );
    const notFoundHtml = fs.readFileSync("site/404.html", "utf8");
    assert.deepEqual(
      Array.from(notFoundHtml.matchAll(/href="(\/styles\/[^"]+\.css)\?v=[^"]+"/g), (m) => m[1]),
      ["/styles/common.css"]
    );

    // No HTML file in site/ contains window.location.replace or ?route=
    const walk = (dir, out = []) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (entry.name.endsWith(".html")) out.push(full);
      }
      return out;
    };
    for (const htmlFile of walk("site")) {
      const html = fs.readFileSync(htmlFile, "utf8");
      assert.doesNotMatch(html, /window\.location\.replace/, `${htmlFile} should not redirect via location.replace`);
      assert.doesNotMatch(html, /\?route=/, `${htmlFile} should not contain ?route=`);
    }

    // app.js & admin.js & login.js & theme-init.js do not parse or construct ?route=
    for (const jsFile of ["site/app.js", "site/admin.js", "site/login.js", "site/theme-init.js"]) {
      const code = fs.readFileSync(jsFile, "utf8");
      assert.doesNotMatch(code, /\?route=|get\("route"\)|includes\("route="\)/, `${jsFile} should not parse or build ?route=`);
    }

    // app.js dynamically imports channel modules on demand instead of statically importing all of them
    const appJs = fs.readFileSync("site/app.js", "utf8");
    for (const mod of ["home", "instagram", "setlog", "rednote", "photos", "videos", "musics"]) {
      assert.doesNotMatch(
        appJs,
        new RegExp(`from\\s+["']\\.\\/modules\\/${mod}\\.js["']`),
        `app.js should not statically import ./modules/${mod}.js`
      );
      assert.match(
        appJs,
        new RegExp(`import\\(["']\\.\\/modules\\/${mod}\\.js["']\\)`),
        `app.js should dynamically import ./modules/${mod}.js`
      );
    }
  });

  it("prevents history loops, popstate fallback bugs, /videos/lives URL overwrite, and uses TTL menu cache + session loader cache", async () => {
    const fs = await import("node:fs");
    const appJs = fs.readFileSync("site/app.js", "utf8");
    const igJs = fs.readFileSync("site/modules/instagram.js", "utf8");
    const commonCss = fs.readFileSync("site/styles/common.css", "utf8");

    // 3-1: goBackFromSubmenu and closeReelViewer avoid pushState loops
    const goBackBody = appJs.slice(
      appJs.indexOf("async function goBackFromSubmenu()"),
      appJs.indexOf("async function openHomeSnsApp(")
    );
    assert.doesNotMatch(goBackBody, /syncUrlPath\("push"\)/);
    assert.match(goBackBody, /navigateBackWithinPage\(/);
    assert.match(appJs, /function navigateBackWithinPage[\s\S]*?history\.back\(\)/);

    const closeReelBody = igJs.slice(
      igJs.indexOf("export function closeReelViewer"),
      igJs.indexOf("export function handleInstagramInteraction")
    );
    assert.doesNotMatch(closeReelBody, /syncUrlPath\("push"\)/);
    assert.match(closeReelBody, /navigateBackFromOverlay/);

    // 3-2: popstate does not fall back to data-album / data-video-sub when HTTP pathname is present
    assert.match(appJs, /const useDomSubFallback = window\.location\.protocol === "file:" \|\| rawSegments\.length === 0;/);
    assert.match(appJs, /const albumCandidate = second\.toLowerCase\(\) \|\| \(useDomSubFallback \? pageAlbum\.toLowerCase\(\) : ""\);/);
    assert.match(appJs, /const videoSubCandidate = second\.toLowerCase\(\) \|\| \(useDomSubFallback \? pageVideoSub\.toLowerCase\(\) : ""\);/);

    // 3-3: init() does not unconditionally overwrite URL (e.g. /videos/lives -> /videos)
    const initBody = appJs.slice(appJs.indexOf("async function init()"));
    assert.doesNotMatch(initBody, /syncUrlPath\("replace"\)/);

    // 3-4: Instagram feed <-> reels tab switch uses pushState
    const subtabBody = igJs.slice(
      igJs.indexOf("const subtabBtn = target.closest"),
      igJs.indexOf("// 2) 🦋 채널 말풍선")
    );
    assert.match(subtabBody, /syncUrlPath\("push"\)/);

    // 3-5: All HTML pages & runtime title stay fixed as "yenkive"
    assert.match(appJs, /function updateDocumentTitle\(\)\s*\{\s*document\.title = "yenkive";\s*\}/);
    assert.doesNotMatch(appJs, /function applyBranding\(/);
    for (const htmlFile of [
      "site/index.html",
      "site/musics/index.html",
      "site/photos/index.html",
      "site/photos/portrait/index.html",
      "site/photos/selfie/index.html",
      "site/videos/index.html",
      "site/videos/lives/index.html",
      "site/videos/mv/index.html",
      "site/instagram/index.html",
      "site/instagram/reels/index.html",
      "site/instagram/channel/index.html",
      "site/rednote/index.html",
      "site/setlog/index.html",
      "site/login/index.html",
      "site/admin/index.html",
      "site/404.html",
    ]) {
      assert.match(fs.readFileSync(htmlFile, "utf8"), /<title>yenkive<\/title>/, `${htmlFile} title should be yenkive`);
    }

    // 4-2: common.css mobile outer-bg rule is active (uncommented)
    assert.doesNotMatch(commonCss, /아래 블록 삭제 또는/);
    assert.match(
      commonCss,
      /@media \(pointer: coarse\)\s*\{[\s\S]*?html:has\(body:not\(\.is-home-screen\):not\(\.is-login-screen\)\),\s*body:not\(\.is-home-screen\):not\(\.is-login-screen\)\s*\{\s*--outer-bg:\s*var\(--bottom-chrome-bg\);\s*\}/
    );

    // 4-3: page-loader persists loaded URLs into sessionStorage across MPA navigations
    const store = new Map();
    const origSession = globalThis.sessionStorage;
    globalThis.sessionStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    try {
      const {
        markAssetUrlLoaded,
        isAssetUrlCached,
        resetPageLoaderCache,
      } = await importProjectModule("site/modules/page-loader.js");
      resetPageLoaderCache();
      markAssetUrlLoaded("/assets/home/wallpaper-main.png");
      assert.equal(isAssetUrlCached("/assets/home/wallpaper-main.png"), true);
      assert.match(store.get("yenkive_loaded_assets_v1") || "", /wallpaper-main\.png/);
      resetPageLoaderCache();
      assert.equal(store.has("yenkive_loaded_assets_v1"), false);
    } finally {
      globalThis.sessionStorage = origSession;
    }

    // 4-4: loadSiteMenus skips redundant DB read when cache is fresh within TTL
    const lsStore = new Map();
    const origLocal = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k),
    };
    try {
      const { loadSiteMenus, writeCachedMenus, getDefaultSiteMenus } = await importProjectModule("site/shared.js");
      writeCachedMenus(getDefaultSiteMenus());
      let dbCalls = 0;
      const fakeNaru = {
        collection: () => ({
          get: async () => {
            dbCalls += 1;
            return { data: getDefaultSiteMenus() };
          },
        }),
      };
      await loadSiteMenus(fakeNaru);
      assert.equal(dbCalls, 0, "fresh menu cache should skip DB fetch");
      await loadSiteMenus(fakeNaru, { force: true });
      assert.equal(dbCalls, 1, "force:true should bypass cache TTL");
    } finally {
      globalThis.localStorage = origLocal;
    }
  });

  it("separates /login and /admin without client-side redirect bounces, unifies home to /, and syncs /admin URL query params", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const {
      buildAdminUrlFromSnapshot,
      parseAdminSnapshotFromSearch,
      createAdminNavController,
    } = await importProjectModule("site/admin-modules/admin-nav.js");

    // 1-2 & 2-1: No client-side window.location.replace bounce between /login and /admin, and redirect configs updated
    const loginJs = fs.readFileSync("site/login.js", "utf8");
    const adminJs = fs.readFileSync("site/admin.js", "utf8");
    assert.doesNotMatch(loginJs, /window\.location\.replace/);
    assert.doesNotMatch(adminJs, /window\.location\.replace/);

    const redirects = fs.readFileSync("site/_redirects", "utf8");
    assert.doesNotMatch(redirects, /\/admin\s+\/login\/index\.html/);
    assert.match(redirects, /\/home\s+\/\s+301/);

    const vercelConfig = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
    assert.equal(
      (vercelConfig.rewrites || []).some((r) => r.source === "/admin" && r.destination === "/login/index.html"),
      false
    );
    assert.equal(
      (vercelConfig.redirects || []).some((r) => r.source === "/home" && r.destination === "/"),
      true
    );

    // 2-2: No remaining href="/home" links in any HTML page under site/
    const walkHtml = (dir, out = []) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkHtml(full, out);
        else if (entry.name.endsWith(".html")) out.push(full);
      }
      return out;
    };
    for (const htmlFile of walkHtml("site")) {
      assert.doesNotMatch(
        fs.readFileSync(htmlFile, "utf8"),
        /href="\/home"/,
        `${htmlFile} should use href="/" instead of href="/home"`
      );
    }

    // 3-6: Admin mode/channel/edit URL query building, parsing, and history synchronization
    assert.equal(buildAdminUrlFromSnapshot({ mode: "hub" }), "/admin");
    assert.equal(buildAdminUrlFromSnapshot({ mode: "menus" }), "/admin?mode=menus");
    assert.equal(
      buildAdminUrlFromSnapshot({ mode: "manage", manageChannel: "photos" }),
      "/admin?mode=manage&channel=photos"
    );
    assert.equal(
      buildAdminUrlFromSnapshot({ mode: "write", selectedChannel: "instagram" }),
      "/admin?mode=write&channel=instagram"
    );
    assert.equal(
      buildAdminUrlFromSnapshot({ mode: "write", selectedChannel: "photos", editingId: "doc-42" }),
      "/admin?mode=write&edit=doc-42"
    );

    assert.deepEqual(parseAdminSnapshotFromSearch(""), {
      mode: "hub",
      selectedChannel: null,
      editingId: null,
      manageChannel: null,
    });
    assert.deepEqual(parseAdminSnapshotFromSearch("?mode=manage&channel=videos"), {
      mode: "manage",
      selectedChannel: null,
      editingId: null,
      manageChannel: "videos",
    });
    assert.deepEqual(parseAdminSnapshotFromSearch("?mode=write&channel=musics"), {
      mode: "write",
      selectedChannel: "musics",
      editingId: null,
      manageChannel: null,
    });
    assert.deepEqual(parseAdminSnapshotFromSearch("?mode=write&edit=doc-42"), {
      mode: "write",
      selectedChannel: null,
      editingId: "doc-42",
      manageChannel: null,
    });
    assert.deepEqual(parseAdminSnapshotFromSearch("?mode=menus"), {
      mode: "menus",
      selectedChannel: null,
      editingId: null,
      manageChannel: null,
    });

    // createAdminNavController writes URL queries via history.replaceState/pushState on /admin
    const recordedUrls = [];
    const stack = [];
    const restored = [];
    const fakeLocation = {
      protocol: "https:",
      origin: "https://yenkive.com",
      pathname: "/admin",
      search: "",
      href: "https://yenkive.com/admin",
    };
    const syncFakeLoc = (url) => {
      if (!url) return;
      const parsed = new URL(url, fakeLocation.origin);
      fakeLocation.pathname = parsed.pathname;
      fakeLocation.search = parsed.search;
      fakeLocation.href = parsed.href;
      recordedUrls.push(`${parsed.pathname}${parsed.search}`);
    };
    const nav = createAdminNavController({
      windowObj: { location: fakeLocation },
      documentObj: { referrer: "" },
      historyApi: {
        get length() {
          return stack.length + 1;
        },
        replaceState(st, _title, url) {
          stack[Math.max(0, stack.length - 1)] = { st, url };
          syncFakeLoc(url);
        },
        pushState(st, _title, url) {
          stack.push({ st, url });
          syncFakeLoc(url);
        },
        back() {
          stack.pop();
          const top = stack[stack.length - 1];
          syncFakeLoc(top?.url);
          nav.handlePopState({ state: top?.st });
        },
      },
      storage: null,
      onRestore: (snap) => restored.push(snap),
    });

    nav.initEntry({ mode: "hub" });
    nav.push({ mode: "manage", manageChannel: "photos" });
    nav.updateCurrent({ manageChannel: "instagram" });
    nav.push({ mode: "write", selectedChannel: "instagram", editingId: "ig-9" });

    assert.deepEqual(recordedUrls, [
      "/admin",
      "/admin?mode=manage&channel=photos",
      "/admin?mode=manage&channel=instagram",
      "/admin?mode=write&edit=ig-9",
    ]);

    nav.goBack();
    assert.equal(restored[0].mode, "manage");
    assert.equal(restored[0].manageChannel, "instagram");

    // Fallback when popstate event has no state: parses current location.search
    fakeLocation.search = "?mode=menus";
    nav.handlePopState({ state: null });
    assert.equal(restored[restored.length - 1].mode, "menus");
  });

  it("removes legacy #tab=/#item= hash routing, uses standard <a href> links for home & SNS menus, and serves static Instagram reels/channel HTML", async () => {
    const fs = await import("node:fs");

    // 1-1: Legacy #tab= / #item= hash routing removed from app.js and admin.js, replaced by ?item= query param
    const appJs = fs.readFileSync("site/app.js", "utf8");
    const adminJs = fs.readFileSync("site/admin.js", "utf8");
    assert.doesNotMatch(appJs, /#tab=|#item=|openItemFromHash/);
    assert.match(appJs, /async function openItemFromQuery\(\)/);
    assert.match(appJs, /params\.get\("item"\)/);
    assert.doesNotMatch(adminJs, /#item=/);
    assert.match(adminJs, /\?item=\$\{encodeURIComponent\(docId\)\}/);

    // 1-3: Home tiles use semantic <a href> links directly to top-level routes and legacy /sns hub UI is removed
    const homeJs = fs.readFileSync("site/modules/home.js", "utf8");
    const homeCss = fs.readFileSync("site/styles/home.css", "utf8");

    assert.doesNotMatch(homeJs, /<button[^>]*data-home-app=/);
    for (const href of ["/instagram", "/rednote", "/setlog", "/musics", "/videos", "/photos"]) {
      assert.match(homeJs, new RegExp(`<a href="${href.replace(/\//g, "\\/")}" class="home-app-tile`));
    }
    assert.doesNotMatch(appJs, /function renderSnsMenu\(|sns-menu-row|\/sns\b/);
    assert.equal(fs.existsSync("site/sns"), false);
    assert.equal(fs.existsSync("site/styles/sns.css"), false);

    // keydown handler should not hijack Enter on native <a> links (.home-app-tile)
    const keydownBody = appJs.slice(
      appJs.indexOf('els.grid?.addEventListener("keydown"'),
      appJs.indexOf("// Clip Player Events")
    );
    assert.doesNotMatch(keydownBody, /\.home-app-tile|\.sns-menu-row/);

    assert.match(homeCss, /\.home-app-tile\s*\{[\s\S]*?color:\s*inherit;[\s\S]*?text-decoration:\s*none;/);

    // 2-3: Static HTML pages for /instagram/reels & /instagram/channel with pre-applied is-ig-channel class
    const reelsHtml = fs.readFileSync("site/instagram/reels/index.html", "utf8");
    const channelHtml = fs.readFileSync("site/instagram/channel/index.html", "utf8");
    assert.match(reelsHtml, /<body data-page="instagram" data-ig-view="reels">/);
    assert.match(channelHtml, /<body class="is-ig-channel" data-page="instagram" data-ig-view="channel">/);

    const redirects = fs.readFileSync("site/_redirects", "utf8");
    assert.doesNotMatch(redirects, /:\w+.*\s200\b/, "_redirects must not use placeholder 200 rewrites that shadow static subdirectories");
    assert.doesNotMatch(redirects, /\/sns\b/, "_redirects must not contain /sns rules");

    const vercelConfig = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
    const rewriteSources = (vercelConfig.rewrites || []).map((r) => r.source);
    assert.equal(rewriteSources.includes("/instagram/reels"), false);
    assert.equal(rewriteSources.includes("/instagram/channel"), false);
    assert.equal(rewriteSources.includes("/instagram/reels/:reelId"), true);
    assert.ok(
      rewriteSources.some((s) => s.startsWith("/instagram/:postId") && s.includes("(?!reels$|channel$)")),
      "vercel instagram postId rewrite must exclude static reels/channel directories"
    );
    assert.equal(
      rewriteSources.some((s) => s.includes("/sns")),
      false,
      "vercel rewrites must not contain /sns routes"
    );
  });

  it("renders list/feed text and layout immediately with lazy images and theme-matched placeholders while excluding IG channel, Setlog, and detail viewers", async () => {
    const fs = await import("node:fs");
    const { createPageLoaderController, resetPageLoaderCache } = await importProjectModule(
      "site/modules/page-loader.js"
    );
    const { buildChatLogGroupsHtml } = await importProjectModule("site/modules/setlog.js");

    // 1) page-loader skipMediaWait reveals overlay immediately without waiting for lazy images
    resetPageLoaderCache();
    let fadeClassAdded = false;
    const overlayEl = {
      hidden: false,
      classList: {
        add(c) {
          if (c === "is-hidden") fadeClassAdded = true;
        },
        remove() {},
      },
      addEventListener() {},
    };
    let lazyUpgraded = false;
    const containerEl = {
      querySelectorAll: () => [
        {
          getAttribute: (k) => (k === "loading" ? "lazy" : k === "src" ? "/img.jpg" : null),
          set loading(v) {
            if (v === "eager") lazyUpgraded = true;
          },
          complete: false,
          naturalWidth: 0,
        },
      ],
    };
    const loader = createPageLoaderController({
      overlayEl,
      getContainerEl: () => containerEl,
    });
    const res = await loader.waitAndReveal({ skipMediaWait: true });
    assert.equal(res.skipped, true);
    assert.equal(lazyUpgraded, false, "skipMediaWait must not upgrade loading=lazy images to eager");

    // 2) app.js uses isLazyFeedView() -> skipMediaWait for lists/feeds while excluding home, IG channel, Setlog, and detail views
    const appJs = fs.readFileSync("site/app.js", "utf8");
    assert.match(appJs, /function isLazyFeedView\(\)/);
    assert.match(appJs, /skipMediaWait:\s*isLazyFeedView\(\)/);
    assert.match(appJs, /if \(state\.selectedSnsPlatform === "setlog"\) return false;/);
    assert.match(appJs, /if \(state\.igChannelOpen \|\| state\.selectedIgPostId \|\| state\.selectedIgReelId\)/);
    assert.match(appJs, /return !state\.selectedRnPostId;/);

    // 3) Excluded targets (Setlog, IG channel, IG/Rednote detail views, reels/story/lightbox modals) do not use loading="lazy"
    const chatHtml = buildChatLogGroupsHtml(
      [
        {
          id: "sl-1",
          dateLabel: "2026.12.18",
          messages: [
            { origIdx: 0, kind: "photo", title: "p", url: "https://example.com/a.jpg", showAvatar: true },
            { origIdx: 1, kind: "video", title: "v", poster: "https://example.com/b.jpg", videoUrl: "https://example.com/b.mp4", showAvatar: true },
          ],
        },
      ],
      { scope: "ig-channel", clipBadge: "" }
    );
    assert.doesNotMatch(chatHtml, /loading="lazy"/, "IG channel / Setlog chat logs must not use loading=lazy");
    const setlogJs = fs.readFileSync("site/modules/setlog.js", "utf8");
    assert.doesNotMatch(setlogJs, /loading="lazy"/);

    const igJs = fs.readFileSync("site/modules/instagram.js", "utf8");
    const igArticleBlock = igJs.slice(
      igJs.indexOf("function buildInstagramSlideInnerHtml"),
      igJs.indexOf("function syncActiveSlidePlayback")
    );
    assert.doesNotMatch(igArticleBlock, /loading="lazy"/, "Instagram single post detail must not use loading=lazy");

    const rnJs = fs.readFileSync("site/modules/rednote.js", "utf8");
    const rnDetailBlock = rnJs.slice(
      rnJs.indexOf("export function renderRednotePostDetail"),
      rnJs.indexOf("function hydrateRednoteVideoThumbs")
    );
    assert.doesNotMatch(rnDetailBlock, /loading="lazy"/, "Rednote single post detail must not use loading=lazy");

    for (const igPage of [
      "site/instagram/index.html",
      "site/instagram/reels/index.html",
      "site/instagram/channel/index.html",
    ]) {
      const html = fs.readFileSync(igPage, "utf8");
      assert.doesNotMatch(html, /loading="lazy"/, `${igPage} viewer modals must not use loading=lazy`);
    }

    // 4) List/feed thumbnail containers use theme background (var(--bg)) and fixed aspect ratios to prevent CLS
    const photosCss = fs.readFileSync("site/styles/photos.css", "utf8");
    const rednoteCss = fs.readFileSync("site/styles/rednote.css", "utf8");
    const videosCss = fs.readFileSync("site/styles/videos.css", "utf8");
    const musicsCss = fs.readFileSync("site/styles/musics.css", "utf8");
    const igCss = fs.readFileSync("site/styles/instagram.css", "utf8");
    assert.match(photosCss, /\.photo-grid-thumb\s*\{[\s\S]*?aspect-ratio:\s*4 \/ 5;[\s\S]*?background-color:\s*var\(--bg\);/);
    assert.match(rednoteCss, /\.rn-card-media\s*\{[\s\S]*?aspect-ratio:\s*4 \/ 5;[\s\S]*?background-color:\s*var\(--bg\);/);
    assert.match(videosCss, /\.live-thumb\s*\{[\s\S]*?aspect-ratio:\s*9 \/ 16;[\s\S]*?background-color:\s*var\(--bg\);/);
    assert.match(videosCss, /\.wide-video-thumb\s*\{[\s\S]*?aspect-ratio:\s*16 \/ 9;[\s\S]*?background-color:\s*var\(--bg\);/);
    assert.match(musicsCss, /\.sc-track-cover-wrap\s*\{[\s\S]*?width:\s*78px;[\s\S]*?height:\s*78px;[\s\S]*?background-color:\s*var\(--bg\);/);
    assert.match(igCss, /\.ig-grid-cell\s*\{[\s\S]*?aspect-ratio:\s*4 \/ 5;[\s\S]*?background-color:\s*var\(--bg\);/);
    assert.match(igCss, /\.ig-reel-cell\s*\{[\s\S]*?aspect-ratio:\s*9 \/ 16;[\s\S]*?background-color:\s*var\(--bg\);/);
  });

  it("streams audio progressively without multi-track preload, aborts previous load on switch/stop, and enforces preload=metadata on admin audio", async () => {
    const fs = await import("node:fs");
    const {
      playMusicTrack,
      stepMusicTrack,
      stopMusicPlayer,
      renderMusicsView,
    } = await importProjectModule("site/modules/musics.js");

    // 1) Musics HTML has single <audio id="sc-audio" preload="none"> and track cards render zero <audio> elements
    const musicsHtml = fs.readFileSync("site/musics/index.html", "utf8");
    assert.match(musicsHtml, /<audio id="sc-audio"[^>]*preload="none"/);

    const events = [];
    const metadataListeners = new Set();
    let audioSrc = "";
    const scAudio = {
      preload: "none",
      readyState: 0,
      duration: 180,
      currentTime: 0,
      get src() {
        return audioSrc;
      },
      set src(v) {
        audioSrc = v;
        events.push(`src:${v}`);
      },
      getAttribute(name) {
        return name === "src" ? audioSrc : null;
      },
      removeAttribute(name) {
        if (name === "src") {
          audioSrc = "";
          events.push("removeSrc");
        }
      },
      pause() {
        events.push("pause");
      },
      load() {
        events.push("load");
      },
      play() {
        events.push(`play:${audioSrc}`);
        return Promise.resolve();
      },
      addEventListener(type, fn) {
        if (type === "loadedmetadata") metadataListeners.add(fn);
      },
      removeEventListener(type, fn) {
        if (type === "loadedmetadata") metadataListeners.delete(fn);
      },
    };

    const tracksDocs = [
      {
        id: "t-1",
        data: {
          channel: "musics",
          title: "Track One",
          date: "2026-12-18",
          durationSec: 200,
          audioUrl: "https://media.example.com/uploads/audios/one.mp3",
        },
      },
      {
        id: "t-2",
        data: {
          channel: "musics",
          title: "Track Two",
          date: "2026-12-17",
          durationSec: 180,
          audioUrl: "https://media.example.com/uploads/audios/two.mp3",
        },
      },
    ];

    const grid = { className: "", innerHTML: "", querySelectorAll: () => [] };
    const ctx = {
      PROFILE_AVATAR: "/avatar.png",
      state: {
        activeTab: "musics",
        visibleCount: 10,
        renderedCount: 0,
        currentMusicId: null,
        musicPlaying: false,
        musicProgress: 0,
      },
      els: {
        grid,
        activeTagBar: { hidden: true },
        emptyState: { hidden: true },
        emptyDesc: { textContent: "" },
        scAudio,
        scMiniPlayer: { hidden: true },
        scMiniCoverImg: { src: "", getAttribute: () => "" },
        scMiniTitle: { textContent: "" },
        scMiniSub: { textContent: "" },
        scMiniToggle: { dataset: {}, innerHTML: "" },
        scMiniProgressFill: { style: { width: "0%" } },
        scLyricsModal: { hidden: true },
      },
      getItemsForChannel: () => tracksDocs,
      hasMoreForChannel: () => false,
      updateInfiniteSentinel: () => {},
      syncVideoWakeLock: () => {},
    };

    const preconnectLinks = [];
    const origDocument = globalThis.document;
    globalThis.document = {
      head: {
        appendChild(el) {
          preconnectLinks.push(el);
        },
      },
      createElement(tag) {
        return { tagName: tag.toUpperCase(), rel: "", href: "" };
      },
      getElementById: () => null,
    };

    try {
      renderMusicsView(ctx);
      assert.doesNotMatch(grid.innerHTML, /<audio[\s>]/i);
      assert.equal(preconnectLinks.length, 1);
      assert.equal(preconnectLinks[0].rel, "preconnect");
      assert.equal(preconnectLinks[0].href, "https://media.example.com");

      // 2) Deferred seek (>0) on Track 1 attaches metadata listener with preload="metadata"
      playMusicTrack(ctx, "t-1", 0.5);
      assert.equal(scAudio.preload, "metadata");
      assert.equal(metadataListeners.size, 1);

      // 3) Switching to Track 2 via stepMusicTrack cleanly aborts Track 1 (removes pending listener, pauses, clears src+load) and plays Track 2 immediately
      events.length = 0;
      stepMusicTrack(ctx, 1);
      assert.equal(metadataListeners.size, 0, "pending loadedmetadata listener from previous track must be removed");
      assert.deepEqual(events, [
        "pause",
        "removeSrc",
        "load",
        "src:https://media.example.com/uploads/audios/two.mp3",
        "play:https://media.example.com/uploads/audios/two.mp3",
      ]);
      assert.equal(ctx.state.currentMusicId, "t-2");
      assert.equal(ctx.state.musicPlaying, true);

      // 4) stopMusicPlayer aborts active network stream and resets preload="none"
      events.length = 0;
      stopMusicPlayer(ctx);
      assert.deepEqual(events, ["pause", "removeSrc", "load"]);
      assert.equal(scAudio.preload, "none");
      assert.equal(ctx.state.currentMusicId, null);
    } finally {
      globalThis.document = origDocument;
    }

    // 5) Admin audio tags & JS Audio probe enforce preload="metadata" and cleanup
    const lyricsModalJs = fs.readFileSync("site/admin-modules/lyrics-modal.js", "utf8");
    const uploaderJs = fs.readFileSync("site/admin-modules/media-uploader.js", "utf8");
    const channelFormsJs = fs.readFileSync("site/admin-modules/channel-forms.js", "utf8");
    assert.match(lyricsModalJs, /<audio id="modal-lyric-audio"[^>]*preload="metadata"/);
    assert.match(uploaderJs, /<audio id="admin-audio-player"[^>]*preload="metadata"/);
    assert.match(channelFormsJs, /audio\.preload\s*=\s*"metadata"/);
    assert.match(channelFormsJs, /removeAttribute\("src"\)/);
  });

  it("renders Instagram story feed view grouped by month in descending order, focuses active story, and returns to full story viewer", async () => {
    const fs = await import("node:fs");
    const {
      buildStoryFeedSections,
      renderStoryFeedView,
      closeStoryFeedView,
    } = await importProjectModule("site/modules/instagram.js");

    for (const igPage of [
      "site/instagram/index.html",
      "site/instagram/channel/index.html",
      "site/instagram/reels/index.html",
    ]) {
      const html = fs.readFileSync(igPage, "utf8");
      const gridIdx = html.indexOf('id="story-grid-btn"');
      const closeIdx = html.indexOf('id="story-close"');
      assert.ok(gridIdx !== -1 && closeIdx !== -1 && gridIdx < closeIdx, `${igPage} must render story-grid-btn before story-close`);
      assert.match(html, /id="story-feed-view"/);
    }

    const stories = [
      { type: "image", date: "2025.10.02", rawDate: "2025-10-02", image: "https://example.com/1.jpg", timestampMs: 1000 },
      { type: "image", date: "2025.10.15", rawDate: "2025-10-15", image: "https://example.com/2.jpg", timestampMs: 2000 },
      { type: "video", date: "2026.05.20", rawDate: "2026-05-20", poster: "https://example.com/3.jpg", videoUrl: "https://example.com/3.mp4", timestampMs: 3000 },
    ];

    const sections = buildStoryFeedSections(stories);
    assert.deepEqual(
      sections.map((s) => s.label),
      ["May 2026", "October 2025"]
    );
    assert.deepEqual(
      sections[1].items.map((item) => item.origIdx),
      [1, 0],
      "stories within a month should be sorted newest first"
    );

    let scrolledIdx = null;
    const shellClasses = new Set();
    const gridBtnClasses = new Set();
    const gridBtnAttrs = {};
    const storyFeedView = {
      hidden: true,
      innerHTML: "",
      querySelector(sel) {
        const m = sel.match(/data-story-feed-idx="(\d+)"/);
        if (!m) return null;
        return {
          scrollIntoView() {
            scrolledIdx = Number(m[1]);
          },
        };
      },
    };

    const ctx = {
      state: {
        storyHighlight: { id: "2026", label: "2026", cover: "https://example.com/c.jpg", stories },
        storyIndex: 1,
        storyFeedOpen: false,
      },
      els: {
        storyModal: { hidden: false },
        storyShell: {
          classList: {
            toggle(cls, force) {
              if (force) shellClasses.add(cls);
              else shellClasses.delete(cls);
            },
          },
        },
        storyGridBtn: {
          classList: {
            toggle(cls, force) {
              if (force) gridBtnClasses.add(cls);
              else gridBtnClasses.delete(cls);
            },
          },
          setAttribute(k, v) {
            gridBtnAttrs[k] = v;
          },
        },
        storyFeedView,
        storyBars: { dataset: {}, classList: { toggle() {} }, querySelectorAll: () => [], innerHTML: "" },
        storyAvatar: { src: "" },
        storyTitle: { textContent: "" },
        storyDate: { textContent: "" },
        storyMusic: { hidden: true, innerHTML: "" },
        storyCaption: { hidden: true, textContent: "" },
        storyPrev: { hidden: false },
        storyNext: { hidden: false },
        storyImg: { hidden: false, style: {}, src: "", getAttribute: () => "", removeAttribute() {} },
        storyVideo: { hidden: true, style: {}, play() { return Promise.resolve(); }, pause() {}, removeAttribute() {}, load() {} },
        storyMuteBtn: { hidden: true, innerHTML: "", setAttribute() {} },
        storyLoader: { hidden: true },
        storyStage: { classList: { toggle() {} } },
      },
      syncVideoWakeLock: () => {},
    };

    renderStoryFeedView(ctx);
    assert.equal(ctx.state.storyFeedOpen, true);
    assert.equal(storyFeedView.hidden, false);
    assert.ok(shellClasses.has("is-story-feed-mode"));
    assert.ok(gridBtnClasses.has("is-active"));
    assert.equal(gridBtnAttrs["aria-pressed"], "true");
    assert.match(storyFeedView.innerHTML, /May 2026/);
    assert.match(storyFeedView.innerHTML, /October 2025/);
    assert.match(storyFeedView.innerHTML, /class="story-feed-card is-current-story" data-story-feed-idx="1"/);
    assert.match(storyFeedView.innerHTML, /story-feed-video-badge/);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(scrolledIdx, 1);

    closeStoryFeedView(ctx, { targetIndex: 2 });
    assert.equal(ctx.state.storyFeedOpen, false);
    assert.equal(ctx.state.storyIndex, 2);
    assert.equal(storyFeedView.hidden, true);
    assert.ok(!shellClasses.has("is-story-feed-mode"));
  });
});

describe("videos module list thumbnails", () => {
  it("renders high-res maxresdefault img thumbnails without initial YouTube iframes", async () => {
    const { renderVideosView } = await importProjectModule("site/modules/videos.js");

    const grid = { className: "", innerHTML: "" };
    const ctx = {
      state: {
        activeTab: "videos",
        videoSubTab: "mv",
        videoSort: "desc",
        visibleCount: 10,
        renderedCount: 0,
        unlockedVideoIds: new Set(),
        menus: {
          submenus: {
            videos: [
              { id: "lives", label: "lives", vertical: true },
              { id: "mv", label: "mv", vertical: false },
            ],
          },
        },
      },
      els: {
        activeTagBar: { hidden: false },
        videosChrome: { hidden: true },
        videosSubnav: { innerHTML: "" },
        grid,
        emptyState: { hidden: false },
        emptyDesc: { textContent: "" },
      },
      getItemsForChannel: () => [
        {
          id: "v1",
          data: {
            channel: "videos",
            mediaType: "video",
            category: "mv",
            date: "2026-05-01",
            title: "MV 1",
            videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            coverUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
          },
        },
        {
          id: "v2",
          data: {
            channel: "videos",
            mediaType: "video",
            category: "mv",
            date: "2026-04-01",
            title: "MV 2",
            videoUrl: "https://youtu.be/9bZkp7q19f0",
            coverUrl: "/r2-upload/uploads/photos/custom-cover.jpg",
          },
        },
      ],
      hasMoreForChannel: () => false,
      updateInfiniteSentinel: () => {},
    };

    renderVideosView(ctx);

    assert.doesNotMatch(grid.innerHTML, /<iframe/i);
    assert.match(grid.innerHTML, /<img src="https:\/\/img\.youtube\.com\/vi\/dQw4w9WgXcQ\/maxresdefault\.jpg"/);
    assert.match(grid.innerHTML, /data-fallback-src="https:\/\/img\.youtube\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg"/);
    assert.match(grid.innerHTML, /<img src="\/r2-upload\/uploads\/photos\/custom-cover\.jpg"/);
  });
});
