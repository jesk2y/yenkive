# Vercel + Neon DB + Cloudflare R2 배포 가이드

이 프로젝트는 **Vercel(웹 + API) + Neon(Postgres DB) + Cloudflare R2(사진·영상·음원 저장소)** 조합으로 배포할 수 있도록 구성되어 있습니다.

---

## 1단계: Cloudflare R2 버킷 만들기 (사진·영상·음원 저장소)

1. [Cloudflare 대시보드](https://dash.cloudflare.com/)에 로그인합니다.
2. 왼쪽 메뉴에서 **R2 Object Storage**로 이동합니다.
3. **Create bucket**을 클릭하고 버킷 이름(예: `yenkive-media`)을 입력해 생성합니다. (위치: Automatic 권장)
4. 생성한 버킷에 들어가 **Settings** 탭을 엽니다.
   - **Public Access (공개 접속)**:
     - `R2.dev subdomain` 옆 **Allow Access**를 켜거나(예: `https://pub-xxxx.r2.dev`), 본인 커스텀 도메인을 연결합니다.
     - 발급된 공개 주소를 메모해 둡니다 -> 이것이 `R2_PUBLIC_URL`입니다. (끝의 `/`는 제외)
   - **CORS Policy (브라우저 직접 업로드 필수 설정)**:
     - **Add CORS policy**를 누르고 아래 JSON을 그대로 붙여넣어 저장합니다. (배포 후 본인 도메인이 정해지면 `"*"` 대신 `"https://내도메인.vercel.app"`으로 좁힐 수 있습니다.)
     ```json
     [
       {
         "AllowedOrigins": ["*"],
         "AllowedMethods": ["PUT", "GET", "HEAD"],
         "AllowedHeaders": ["*"],
         "ExposeHeaders": ["ETag", "Accept-Ranges", "Content-Range", "Content-Length", "Content-Type"],
         "MaxAgeSeconds": 3600
       }
     ]
     ```
5. R2 메인 화면 오른쪽의 **Manage R2 API Tokens** -> **Create API token**을 클릭합니다.
   - 권한(Permissions): **Object Read & Write**
   - 적용 버킷(Specify bucket): 방금 만든 `yenkive-media` 선택
   - 생성 후 표시되는 아래 3가지 값을 복사해 안전하게 보관합니다.
     - `R2_ACCOUNT_ID` (R2 개요 화면 오른쪽의 Account ID 또는 S3 API 주소 앞부분 32자리)
     - `R2_ACCESS_KEY_ID`
     - `R2_SECRET_ACCESS_KEY`

---

## 2단계: GitHub 저장소에 코드 올리기

> `.gitignore`에 `node_modules/`, `.env.local`, `.naru-dev/`, `*.lnk` 등이 이미 제외되어 있어 필요한 코드만 안전하게 올라갑니다.

1. [GitHub](https://github.com/new)에서 새 저장소(Private 또는 Public 모두 가능)를 생성합니다.
2. **Git CLI 사용 시** (Git이 없다면 https://git-scm.com/download/win 에서 설치):
   ```powershell
   cd C:\Users\JSK\Desktop\my-site
   git init
   git add .
   git commit -m "Migrate site to Vercel + Neon + Cloudflare R2"
   git branch -M main
   git remote add origin https://github.com/내아이디/저장소이름.git
   git push -u origin main
   ```
   *(또는 **GitHub Desktop** 앱에서 `File > Add local repository`로 `C:\Users\JSK\Desktop\my-site` 폴더를 선택해 Publish repository를 눌러도 됩니다.)*

---

## 3단계: Vercel 프로젝트 연결 및 Neon DB 추가

1. [Vercel 대시보드](https://vercel.com/new)에서 **Import Git Repository**로 방금 올린 GitHub 저장소를 선택합니다.
2. 빌드 설정은 `vercel.json`이 자동 적용되므로 별도 수정 없이 **Deploy**를 클릭합니다.
   - Framework Preset: `Other`
   - Output Directory: `site` (자동 인식)
3. 배포가 끝나면 해당 Vercel 프로젝트 상단의 **Storage** 탭으로 이동합니다.
4. **Create Database** -> **Neon (Serverless Postgres)** 를 선택해 무료 플랜으로 생성하고 현재 프로젝트에 연결합니다.
   - 연결이 완료되면 Vercel 환경변수에 `DATABASE_URL`이 자동으로 추가됩니다.
   - DB 테이블(`items`)은 첫 요청 시 자동으로 생성되므로 SQL을 따로 실행하지 않아도 됩니다.

---

## 4단계: Vercel 환경변수 등록 및 재배포

Vercel 프로젝트의 **Settings > Environment Variables**에서 아래 항목을 모두 추가합니다 (Environment는 `Production`, `Preview`, `Development` 모두 체크 권장):

| 변수 이름 | 값 예시 / 설명 |
| --- | --- |
| `DATABASE_URL` | 3단계에서 Neon 연결 시 자동 추가됨 (확인만) |
| `ADMIN_ID` | 관리자 로그인 아이디 (예: `yenkive`) |
| `ADMIN_PASSWORD` | 관리자 로그인 비밀번호 (강력한 비밀번호 설정) |
| `AUTH_SECRET` | 쿠키 서명용 랜덤 문자열 (영문/숫자 32자 이상) |
| `R2_ACCOUNT_ID` | Cloudflare R2 Account ID |
| `R2_ACCESS_KEY_ID` | Cloudflare R2 API Access Key ID |
| `R2_SECRET_ACCESS_KEY` | Cloudflare R2 API Secret Access Key |
| `R2_BUCKET_NAME` | 생성한 R2 버킷 이름 (예: `yenkive-media`) |
| `R2_PUBLIC_URL` | R2 공개 URL (끝에 `/` 제외, 예: `https://pub-xxxx.r2.dev`) |

환경변수를 모두 저장한 뒤, **Deployments** 탭에서 최신 배포의 `⋯` 메뉴 -> **Redeploy**를 한 번 실행합니다.

---

## 5단계: 배포 확인

1. Vercel이 발급한 주소(`https://프로젝트명.vercel.app`)에 접속합니다.
2. `https://프로젝트명.vercel.app/login`으로 이동해 `ADMIN_ID` / `ADMIN_PASSWORD`로 로그인합니다.
3. 사진·영상·음원 업로드 및 글 작성이 정상 작동하는지 확인합니다.
4. 이후 코드를 수정하고 GitHub `main` 브랜치에 Push하면 Vercel이 자동으로 재배포합니다.

---

## 로컬에서 미리 테스트하기 (배포 전 사전 업로드 포함)

배포하기 전에 내 PC에서 먼저 사진·영상·음원을 업로드하고 글을 미리 다 작성해 둘 수 있습니다.

```powershell
cd C:\Users\JSK\Desktop\my-site
npm run dev
```

- 브라우저에서 `http://localhost:4000` (관리자 로그인: `/login`, 기본 테스트 계정 `yenkive` / `123123`)으로 접속합니다.
- 로컬에서 업로드한 파일은 Cloudflare R2와 **똑같은 폴더 구조**로 자동 정리되어 저장됩니다:
  ```text
  r2-upload/
    uploads/
      photos/   ← 사진 파일 (.jpg, .webp, .gif 등)
      videos/   ← 영상 파일 (.mp4, .mov, .webm 등)
      audios/   ← 음원 파일 (.mp3, .wav, .m4a 등)
  ```
- 작성한 글과 메뉴 데이터는 `.local-data/items.json`에 저장됩니다.

### 미리 올려둔 파일과 글을 Cloudflare R2 · Neon DB로 한 번에 옮기기

나중에 Cloudflare R2와 Neon DB를 만든 뒤, `.env.example`을 복사해 `.env.local`을 만들고 키 값을 채워 넣습니다.

1. **파일을 Cloudflare R2로 옮기기** (아래 두 방법 중 편한 것을 선택)
   - **방법 A (명령어 한 줄 · 권장)**:
     ```powershell
     npm run sync:r2
     ```
     `r2-upload/` 안의 `uploads/photos`, `uploads/videos`, `uploads/audios` 폴더 구조 그대로 R2 버킷에 자동 업로드됩니다. (이미 올라간 파일은 건너뜁니다. `--dry-run`으로 미리보기 가능)
   - **방법 B (Cloudflare 웹 대시보드에서 직접 업로드)**:
     R2 버킷 화면에서 `r2-upload` 안의 `uploads` 폴더를 그대로 드래그&드롭합니다. (버킷 내부 경로가 `uploads/photos/파일명` 형태가 되도록 올리면 됩니다.)

2. **미리 작성한 글·메뉴를 Neon DB로 옮기기**:
   ```powershell
   npm run sync:db
   ```
   로컬에 저장된 모든 게시글의 미디어 주소(`/r2-upload/uploads/...`)를 `R2_PUBLIC_URL` 주소(`https://pub-xxxx.r2.dev/uploads/...`)로 자동 변환한 뒤 Neon DB에 한 번에 등록합니다. (`--dry-run`으로 변환 건수 미리보기 가능)

