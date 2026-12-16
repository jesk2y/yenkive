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

describe("photos ordering & highlight 20-slide limit", () => {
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

  it("blocks adding slides when highlight exceeds 20 items and counts by photo/media slides, not posts", async () => {
    const {
      countHighlightSlides,
      getHighlightLimitCheck,
      refreshInstagramHighlightStats,
      HIGHLIGHT_MAX_SLIDES,
    } = await importProjectModule("site/admin-modules/channel-forms.js");
    assert.equal(HIGHLIGHT_MAX_SLIDES, 20);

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

    // 2) refreshInstagramHighlightStats sums photos/videos across legacy & new docs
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

    // 3) Limit checks by media item count
    const state = {
      selectedChannel: "instagram",
      highlightCounts: new Map([["highlight-2026", 19]]),
      mediaItems: [
        { type: "image", url: "/a.jpg" },
        { type: "image", url: "/b.jpg" },
      ],
    };
    const els = { igKind: { value: "highlight-2026" } };

    const exceeded = getHighlightLimitCheck(state, els);
    assert.equal(exceeded.exceeded, true);
    assert.equal(exceeded.total, 21);

    state.mediaItems = [{ type: "image", url: "/a.jpg" }];
    const allowed = getHighlightLimitCheck(state, els);
    assert.equal(allowed.exceeded, false);
    assert.equal(allowed.total, 20);

    state.mediaItems = [];
    const emptyAllowed = getHighlightLimitCheck(state, els);
    assert.equal(emptyAllowed.exceeded, false);
    assert.equal(emptyAllowed.total, 19);

    // New highlight with >20 photos is also rejected
    const newEls = { igKind: { value: "highlight-__new__" }, igNewHighlight: { value: "Trip" } };
    state.mediaItems = Array.from({ length: 21 }, (_, i) => ({ type: "image", url: `/${i}.jpg` }));
    const newExceeded = getHighlightLimitCheck(state, newEls);
    assert.equal(newExceeded.exceeded, true);
    assert.equal(newExceeded.total, 21);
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

    // Verify reel modal opens with cropped YouTube embed (controls=0, enablejsapi=1), cover mask, and mute toggle
    ctx.state.selectedIgReelId = reels[0].id;
    openReelViewer(ctx, reels[0]);
    assert.equal(reelsModal.hidden, false);
    assert.match(reelsStage.innerHTML, /youtube-nocookie\.com\/embed\/IQ6QAmSploc/);
    assert.match(reelsStage.innerHTML, /controls=0/);
    assert.match(reelsStage.innerHTML, /enablejsapi=1/);
    assert.match(reelsStage.innerHTML, /ig-yt-cover-mask/);
    assert.equal(reelsCaption.hidden, true);
    assert.equal(reelsMuteBtn.dataset.muted, "true");

    closeReelViewer(ctx);
    assert.equal(reelsModal.hidden, true);
    assert.equal(reelsStage.innerHTML, "");
    assert.equal(ctx.state.selectedIgReelId, null);
  });
});
