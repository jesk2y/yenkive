/**
 * 사이트 기본 설정
 * - 관리자 아이디/비밀번호 및 DB·R2 키는 보안상 코드에 적지 않고
 *   Vercel 대시보드(Settings > Environment Variables)에서 설정합니다.
 */
export const SITE_CONFIG = {
  // 별도의 커스텀 R2 Worker URL을 쓸 때만 입력 (비워 두면 기본 /api/upload-url R2 직접 업로드를 사용합니다)
  r2UploadUrl: "",
  siteTitle: "yen.kive",
  headerTitle: "~2026",
  siteSubtitle: "사진 · 영상 · 기록 아카이브",
  footerText: "yen.kive",
  profile: {
    photoUrl:
      "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200' fill='%23333'><rect width='100%' height='100%' fill='%23222'/><circle cx='100' cy='80' r='35' fill='%23888'/><path d='M40 170c0-33 27-60 60-60s60 27 60 60z' fill='%23888'/></svg>",
    name: "정예나",
    birth: "2006년 7월 21일",
  },
  categories: [
    "Selfie",
    "Portrait",
    "Lives",
    "Mv",
    "Etc",
    "Instagram",
    "Setlog",
    "Rednote",
    "Musics",
    "인터뷰·글",
    "기타",
  ],
  quickLinks: [
    // 필요할 때 공식 SNS나 유튜브 링크를 추가하세요.
    // { label: "YouTube", url: "https://youtube.com/..." },
    // { label: "Instagram", url: "https://instagram.com/..." },
  ],
};
