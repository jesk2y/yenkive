import {
  assignDateRouteSlugs,
  formatDate,
  formatMusicLabel,
  isSystemDoc,
  normalizePostDateSlug,
} from "../shared.js";

const PHOTO_CATEGORY_SET = new Set([
  "photo",
  "photos",
  "selfie",
  "portrait",
  "셀피",
  "포트레이트",
]);

const LIVE_VIDEO_CATEGORY_SET = new Set([
  "lives",
  "live",
  "라이브",
  "인스타 라이브",
  "틱톡 라이브",
]);

export const CHANNEL_META = {
  instagram: { label: "Instagram", iconUrl: "/assets/home/icon-instagram.png" },
  rednote: { label: "Rednote", iconUrl: "/assets/home/icon-rednote.png" },
  setlog: { label: "Setlog", iconUrl: "/assets/home/icon-setlog.png" },
  videos: { label: "Videos", iconUrl: "/assets/home/icon-youtube.png" },
  musics: { label: "Musics", iconUrl: "/assets/home/icon-soundcloud.png" },
};

const sundayGridCache = new Map();

/**
 * 'photo' 카테고리 문서인지 판별합니다. (달력 집계에서 제외 대상)
 */
export function isExcludedPhotoDoc(doc, menus = null) {
  if (!doc || isSystemDoc(doc)) return true;
  const d = doc.data || {};
  const ch = String(d.channel || "").trim().toLowerCase();
  const cat = String(d.category || "").trim().toLowerCase();
  const mediaType = String(d.mediaType || "").trim().toLowerCase();

  if (ch === "photos" || ch === "photo") return true;
  if (ch) return false;

  if (PHOTO_CATEGORY_SET.has(cat)) return true;
  const customPhotoMatches = (menus?.submenus?.photos || []).flatMap((sub) => [
    String(sub?.id || "").trim().toLowerCase(),
    String(sub?.label || "").trim().toLowerCase(),
  ]);
  if (cat && customPhotoMatches.includes(cat)) return true;

  return mediaType === "photo";
}

/**
 * 문서의 대표 채널 키를 정규화해 반환합니다.
 */
export function resolvePostChannel(doc) {
  const d = doc?.data || {};
  const ch = String(d.channel || "").trim().toLowerCase();
  const cat = String(d.category || "").trim().toLowerCase();
  const mediaType = String(d.mediaType || "").trim().toLowerCase();

  if (ch === "instagram" || cat === "instagram") return "instagram";
  if (ch === "rednote" || cat === "rednote") return "rednote";
  if (ch === "setlog" || cat === "setlog") return "setlog";
  if (
    ch === "videos" ||
    ["lives", "live", "mv", "etc", "라이브", "뮤비", "뮤직비디오", "기타"].includes(cat) ||
    mediaType === "video"
  ) {
    return "videos";
  }
  if (ch === "musics" || ["musics", "music", "음악"].includes(cat)) {
    return "musics";
  }
  return ch || cat || "post";
}

function isInstagramHighlightKind(igKind) {
  const kind = String(igKind || "").trim().toLowerCase();
  return kind === "highlight" || kind === "story" || kind.startsWith("highlight-");
}

function getSetlogItemKind(d = {}) {
  return d.setlogKind || (d.videoUrl ? "video" : d.images?.length ? "photo" : "text");
}

function getIgChannelItemKind(d = {}) {
  return d.igChannelKind || (d.videoUrl ? "video" : d.images?.length || d.coverUrl ? "photo" : "text");
}

function isLiveVideoCategory(d = {}) {
  return LIVE_VIDEO_CATEGORY_SET.has(String(d.category || "").trim().toLowerCase());
}

function sortDocsChronological(docs) {
  return docs.slice().sort((a, b) => {
    const ca = Date.parse(a?.createdAt || a?.data?.createdAt || 0) || 0;
    const cb = Date.parse(b?.createdAt || b?.data?.createdAt || 0) || 0;
    if (ca !== cb) return ca - cb;
    return String(a?.id || "").localeCompare(String(b?.id || ""));
  });
}

function buildDateSlugMap(items) {
  const stubs = assignDateRouteSlugs(
    items.map((x) => ({
      id: x.doc.id,
      rawDate: x.doc.data?.date || "",
      createdAt: x.doc.createdAt || x.doc.data?.createdAt || "",
    }))
  );
  return new Map(stubs.map((s) => [s.id, s.slug]));
}

function pushToDateBucket(map, dateKey, doc) {
  let list = map.get(dateKey);
  if (!list) {
    list = [];
    map.set(dateKey, list);
  }
  list.push(doc);
}

function formatPluralSummary(count, singular, plural) {
  return count === 1 ? singular : `${count} ${plural}`;
}

function createCalendarEntry({ id, channel, channelLabel, dateKey, title, summary = "", href, createdAt = "" }) {
  const meta = CHANNEL_META[channel] || { label: channel, iconUrl: "" };
  return {
    id,
    channel,
    channelLabel: channelLabel || meta.label,
    iconUrl: meta.iconUrl,
    dateKey,
    displayDate: formatDate(dateKey),
    title,
    summary,
    href,
    createdAt,
  };
}

function buildVideoHref(doc) {
  const cat = String(doc?.data?.category || "").trim().toLowerCase();
  const isMv = cat === "mv" || cat === "music video" || cat === "뮤비" || cat === "뮤직비디오";
  return `${isMv ? "/videos/mv" : "/videos"}?item=${encodeURIComponent(doc.id)}`;
}

/**
 * 전체 문서 목록에서 photo 카테고리를 제외하고,
 * 유효한 date 필드가 있는 포스팅들을 날짜별(YYYY-MM-DD) 그룹핑/요약 규칙에 따라 변환합니다.
 */
export function buildCalendarEntries(docs, menus = null) {
  const seen = new Set();
  const validDocs = [];

  for (const doc of docs || []) {
    if (!doc || !doc.id || seen.has(doc.id)) continue;
    if (isExcludedPhotoDoc(doc, menus)) continue;
    const dateKey = normalizePostDateSlug(doc.data?.date);
    if (!dateKey) continue;
    seen.add(doc.id);
    validDocs.push({ doc, dateKey, channel: resolvePostChannel(doc) });
  }

  const igFeedSlugMap = buildDateSlugMap(
    validDocs.filter((x) => x.channel === "instagram" && (!x.doc.data?.igKind || x.doc.data?.igKind === "feed"))
  );
  const igReelsSlugMap = buildDateSlugMap(
    validDocs.filter((x) => x.channel === "instagram" && x.doc.data?.igKind === "reels")
  );
  const rednoteSlugMap = buildDateSlugMap(
    validDocs.filter((x) => x.channel === "rednote")
  );

  const igPostGroups = new Map();
  const igStoryGroups = new Map();
  const igChannelGroups = new Map();
  const rednoteGroups = new Map();
  const setlogGroups = new Map();
  const entries = [];

  for (const { doc, dateKey, channel } of validDocs) {
    const d = doc.data || {};

    if (channel === "instagram") {
      if (d.igKind === "channel") {
        pushToDateBucket(igChannelGroups, dateKey, doc);
      } else if (isInstagramHighlightKind(d.igKind)) {
        pushToDateBucket(igStoryGroups, dateKey, doc);
      } else {
        pushToDateBucket(igPostGroups, dateKey, doc);
      }
      continue;
    }

    if (channel === "rednote") {
      pushToDateBucket(rednoteGroups, dateKey, doc);
      continue;
    }

    if (channel === "setlog") {
      pushToDateBucket(setlogGroups, dateKey, doc);
      continue;
    }

    if (channel === "videos") {
      entries.push(
        createCalendarEntry({
          id: doc.id,
          channel: "videos",
          dateKey,
          title: isLiveVideoCategory(d) ? "new Instagram Live" : String(d.title || "").trim() || "Video",
          href: buildVideoHref(doc),
          createdAt: doc.createdAt || d.createdAt || "",
        })
      );
      continue;
    }

    const meta = CHANNEL_META[channel] || { label: channel };
    const title =
      channel === "musics"
        ? formatMusicLabel(d.musicArtist || d.artist, d.musicTitle || d.title) ||
          String(d.title || "").trim() ||
          "Music"
        : String(d.title || "").trim() || meta.label || channel;

    entries.push(
      createCalendarEntry({
        id: doc.id,
        channel,
        dateKey,
        title,
        href: channel === "musics" ? "/musics" : `/${encodeURIComponent(channel)}`,
        createdAt: doc.createdAt || d.createdAt || "",
      })
    );
  }

  for (const [dateKey, groupDocs] of igPostGroups.entries()) {
    const ordered = sortDocsChronological(groupDocs);
    const first = ordered[0];
    const href =
      first.data?.igKind === "reels"
        ? `/instagram/reels/${encodeURIComponent(igReelsSlugMap.get(first.id) || first.id)}`
        : `/instagram/${encodeURIComponent(igFeedSlugMap.get(first.id) || first.id)}`;
    entries.push(
      createCalendarEntry({
        id: `ig-post-${dateKey}`,
        channel: "instagram",
        dateKey,
        title: "Instagram Post",
        summary: formatPluralSummary(ordered.length, "new post added", "new posts added"),
        href,
        createdAt: first.createdAt || first.data?.createdAt || "",
      })
    );
  }

  for (const [dateKey, groupDocs] of igStoryGroups.entries()) {
    const ordered = sortDocsChronological(groupDocs);
    const first = ordered[0];
    entries.push(
      createCalendarEntry({
        id: `ig-story-${dateKey}`,
        channel: "instagram",
        channelLabel: "Stories",
        dateKey,
        title: "Stories",
        summary: formatPluralSummary(ordered.length, "new story added", "new stories added"),
        href: `/instagram?storyDate=${encodeURIComponent(dateKey)}`,
        createdAt: first.createdAt || first.data?.createdAt || "",
      })
    );
  }

  for (const [dateKey, groupDocs] of igChannelGroups.entries()) {
    const ordered = sortDocsChronological(groupDocs);
    const first = ordered[0];
    const firstKind = getIgChannelItemKind(first.data);
    const firstText = String(first.data?.description || first.data?.title || "").trim();
    entries.push(
      createCalendarEntry({
        id: `ig-channel-${dateKey}`,
        channel: "instagram",
        channelLabel: "Broadcast Channel",
        dateKey,
        title: `Message (${ordered.length})`,
        summary: firstKind === "photo" ? "[new photo]" : firstText,
        href: `/instagram/channel?date=${encodeURIComponent(dateKey)}`,
        createdAt: first.createdAt || first.data?.createdAt || "",
      })
    );
  }

  for (const [dateKey, groupDocs] of rednoteGroups.entries()) {
    const ordered = sortDocsChronological(groupDocs);
    const first = ordered[0];
    const slug = rednoteSlugMap.get(first.id) || first.id;
    entries.push(
      createCalendarEntry({
        id: `rednote-${dateKey}`,
        channel: "rednote",
        dateKey,
        title: "Rednote Post",
        summary: formatPluralSummary(ordered.length, "new post added", "new posts added"),
        href: `/rednote/${encodeURIComponent(slug)}`,
        createdAt: first.createdAt || first.data?.createdAt || "",
      })
    );
  }

  for (const [dateKey, groupDocs] of setlogGroups.entries()) {
    const videoDocs = sortDocsChronological(
      groupDocs.filter((doc) => getSetlogItemKind(doc.data) === "video")
    );
    if (videoDocs.length === 0) continue;
    const first = videoDocs[0];
    entries.push(
      createCalendarEntry({
        id: `setlog-${dateKey}`,
        channel: "setlog",
        dateKey,
        title: "Setlog",
        summary: formatPluralSummary(videoDocs.length, "new video added", "videos added"),
        href: `/setlog?date=${encodeURIComponent(dateKey)}`,
        createdAt: first.createdAt || first.data?.createdAt || "",
      })
    );
  }

  entries.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return b.dateKey.localeCompare(a.dateKey);
    const ca = Date.parse(a.createdAt || 0) || 0;
    const cb = Date.parse(b.createdAt || 0) || 0;
    if (ca !== cb) return cb - ca;
    return String(b.id).localeCompare(String(a.id));
  });

  return entries;
}

/**
 * 일요일 시작(SUN..SAT) 월간 달력 셀 배열을 생성·메모이제이션합니다.
 */
export function buildSundayCalendarGrid(year, month) {
  const cacheKey = `${year}-${month}`;
  const cached = sundayGridCache.get(cacheKey);
  if (cached) return cached;

  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = [];

  for (let i = 0; i < firstDow; i += 1) {
    cells.push({ day: null, dateKey: "", isWeekend: i === 0 || i === 6 });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const col = (firstDow + d - 1) % 7;
    const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ day: d, dateKey, isWeekend: col === 0 || col === 6 });
  }
  while (cells.length % 7 !== 0) {
    const col = cells.length % 7;
    cells.push({ day: null, dateKey: "", isWeekend: col === 0 || col === 6 });
  }

  sundayGridCache.set(cacheKey, cells);
  return cells;
}
