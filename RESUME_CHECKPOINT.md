# RESUME CHECKPOINT — SmartNovelAI-Plugins (V2.2 In Progress)

- **Timestamp:** 2026-12-19 10:33 ICT (`SAFE_PAUSE`)
- **Repository:** `D:\Projects\SmartNovelAI\SmartNovelAI-Plugins`
- **Remote GitHub:** `https://github.com/doannamktht/SmartNovelAI-Plugins.git` (branch `main`)
- **Last Published Stable Commit (V2.1):** `299df10` (25 Stable `LIVE_PASS` + 17 Experimental `CATALOG_PASS`, verified live `HTTP 200` on all 42 JS + 42 PNG icons)
- **Live GitHub Actions CI Evidence:** Run `#50437596770` (`headSha: 299df10`) — **PASSED (`conclusion: success`)** — `https://github.com/doannamktht/SmartNovelAI-Plugins/actions/runs/50437596770`
- **Local Working Tree Status (Uncommitted V2.2 Work — DO NOT RESET/CLEAN):**
  - Modified: `tools/live-tester.mjs` (hardened V2.2 quality bar: `>= 600` chars Ch.1, `>= 500` chars distinct Ch.2, Vietnamese diacritic density `>= 4%`, mojibake/error-page/duplicate-prefix rejection)
  - Modified: `tools/vbook-converter.mjs` (added recursive `load("*.js")` inlining + async/await transpilation for `fetch()` & helper functions)
  - Modified: `tools/build-repo.mjs` (wired `generated/mit-converted/` + NSFW/non-novel policy filter + `security-gate.mjs` check)
  - Created: `tools/v22-deep-audit.mjs`, `tools/batch-convert-qsang-mit.mjs`
  - Generated intermediate reports (preserved on disk, gitignored):
    - `reports/vbook_full_ecosystem_inventory.json` (24 repos, 554 raw entries: 175 VI novel / 151 unique domains, 258 foreign novel, 96 comic, 25 translate/other)
    - `reports/vi_151_domain_audit.json` (153 unique VI domains probed: `12 ALREADY_LIVE_PASS`, `47 ACTIVE_OK`, `9 REDIRECTED_DOMAIN_ALIVE`, `27 CLOUDFLARE_PROTECTED`, `58 DEAD_OR_UNREACHABLE`)
    - `reports/v22_deep_audit.json` (GitHub Actions run verified; `qsang2025/Qsang_vbook` MIT = 143 total / **54 unencrypted VI novels**; 56 alive breakdown = **24 genuine VI novel candidates** + **32 non-novel/NSFW/foreign/video**; 58 dead re-probed 2x = `40 TIMEOUT_2X`, `9 DNS_NXDOMAIN`, `4 CONN_RESET_OR_BLOCKED`, `2 TLS_CERT_ERROR`, `1 HTTP_404`, `1 HTTP_406`, `1 HTTP_429`, `0 ALIVE_ON_RETRY`)
    - `reports/v22_stable_regression.json` (24/25 Stable PASSED hardened V2.2 bar; `truyencv.io` hit `SINGLE_CHAPTER_ONLY` on 1st search item)

---

## 1. Phạm vi & Ràng buộc đã phê duyệt (V2.2)
- Triển khai **Phương án C + D có chọn lọc** (Giai đoạn 1: chuyển đổi tự động kho MIT; Giai đoạn 2: mở rộng tối đa nguồn Việt sống; Giai đoạn 4: CI/CD tự động; **tạm hoãn Giai đoạn 3** nguồn tiếng Trung).
- **Ràng buộc tuyệt đối:** Không sửa lõi Android (`nekori-app`), không build lại APK, không xóa dữ liệu app, không ảnh hưởng AI Editor/Cache/Single-Flight, **0 request Gemini API**, **0 chi phí**, không vượt Cloudflare/CAPTCHA, không sao chép mã từ repo `license = NONE`.

## 2. Đối soát số liệu V2.0 → V2.1 (đã giải trình chính xác)
- **V1.1 (`7a128c6`):** 19 nguồn upstream MIT Nekori V3 `LIVE_PASS`.
- **V2.0 (`ed731b5`):** +3 nguồn clean-room mới (`sn.wetruyen.com`, `sn.truyendich.vn`, `sn.kyhuyen.com`) = **22 Stable**.
- **V2.1 (`299df10`):** +3 nguồn clean-room mới (`sn.medoctruyenchu.net`, `sn.truyenhoan.com`, `sn.truyenmo.one`) = **25 Stable** *(1 nguồn NSFW `sn.truyencogiaothaox.net` bị loại bởi policy; báo cáo V2.1 ghi "6 mới" là tổng cộng dồn 3 của V2.0 + 3 của V2.1 nên thực tế là `22 + 3 = 25`, không phải `22 + 6 = 28`)*.

## 3. Công việc đang dang dở khi SAFE PAUSE
- **`task-1895` đã kết thúc an toàn (`exit 0`, không còn tiến trình chạy ngầm):** Đã convert 43/54 MIT plugins và phát hiện chính xác 2 điểm cần bổ sung vào `tools/vbook-converter.mjs` ngay khi `RESUME ALL`:
  1. Bổ sung các method Jsoup `Elements` trên mảng trả về của `select()`: `.get(i)`, `.attr(k)`, `.text()`, `.html()`, `.last()`, `.remove()`.
  2. Chỉ chuyển `async` cho các hàm thực sự gọi `fetch()` (giữ đồng bộ cho các hàm thuần xử lý chuỗi như `lilyEscape`, `mtStripQueryHash` để tránh trả về Promise thay vì String).
- **Chưa làm:**
  1. Chạy xong `live-tester.mjs` trên `generated/mit-converted/` (43 plugin MIT đã fix `load()` + `async`).
  2. Fix `live-tester.mjs` thử tối đa 3 truyện đầu nếu truyện đầu tiên chỉ có 1 chương (để xác minh `truyencv.io` trên truyện có ≥ 2 chương).
  3. Rà soát CMS & xây adapter theo nhóm cho **~21 website truyện chữ Việt còn sống thật** (trong 24 genuine VI alive trừ 3 đã PASS: `metruyenchu.co`, `metruyenchu.com.vn`, `quykhu.com`, `quykiep.com`, `novest.me`, `doctruyen14.biz`, `nhatruyen.site`, `truyenchuth.com`, `sachhayonline.com`, `docsach.info`, `docsach24.co`, `hoitruyenchu.org`, `medoctruyen.vn`, `tacgiaviet.com`, `truyendich.me`, `truyenkimdung.net`, `vivutruyen.net`, `tutien.pro`, `lilyhub.top`...).
  4. Rà soát 27 nguồn `CLOUDFLARE_PROTECTED` (phân loại nguồn nào dùng được qua WebView hợp lệ của Nekori trong `experimental/` vs `BLOCKED`).
  5. Chạy `build-repo.mjs` + `security-gate.mjs` + `validate-catalog.mjs` → commit & push V2.2 → xác minh GitHub Actions run mới `SUCCESS`.
  6. Chạy **Android UAT thực tế trên Galaxy A56** khi có thiết bị cắm USB (`ANDROID_UAT_PASS` hiện đang `PENDING_DEVICE`).

## 4. Lệnh chính xác để tiếp tục ngay khi `RESUME ALL`
```powershell
# Bước 1: Chạy live-test chuẩn V2.2 trên 43 plugin MIT đã convert
node D:\Projects\SmartNovelAI\SmartNovelAI-Plugins\tools\live-tester.mjs D:\Projects\SmartNovelAI\SmartNovelAI-Plugins\generated\mit-converted D:\Projects\SmartNovelAI\SmartNovelAI-Plugins\reports\mit_converted_live_test.json

# Bước 2: Đọc reports/v22_deep_audit.json (mục cmsDiag) để gom nhóm CMS cho 21 site Việt sống còn lại và viết adapter theo nhóm

# Bước 3: Chạy build-repo.mjs + security-gate.mjs + validate-catalog.mjs, rồi commit & push V2.2
node D:\Projects\SmartNovelAI\SmartNovelAI-Plugins\tools\build-repo.mjs --base-url=https://raw.githubusercontent.com/doannamktht/SmartNovelAI-Plugins/main
node D:\Projects\SmartNovelAI\SmartNovelAI-Plugins\tools\security-gate.mjs D:\Projects\SmartNovelAI\SmartNovelAI-Plugins\plugins\vietnamese
node D:\Projects\SmartNovelAI\SmartNovelAI-Plugins\tools\validate-catalog.mjs D:\Projects\SmartNovelAI\SmartNovelAI-Plugins\plugins.min.json
```
