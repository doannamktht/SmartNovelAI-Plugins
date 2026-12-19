# SmartNovelAI-Plugins

Kho plugin truyện chữ tiếng Việt đã **kiểm thử thực tế (Live Verified)** tương thích trực tiếp với **SmartNovelAI V1.3.1 / V1.4** (Nekori API v3).

## Cách thêm kho plugin trên Samsung Galaxy S26 Ultra
1. Mở **SmartNovelAI** → **Duyệt (Browse)** → **Tiện ích mở rộng / Nguồn (Extensions / Repositories)** → **Thêm kho (Add Repository)**.
2. Dán URL file `plugins.min.json` sau khi đẩy kho này lên GitHub:
   ```
   https://raw.githubusercontent.com/<TEN_GITHUB_CUA_BAN>/SmartNovelAI-Plugins/main/plugins.min.json
   ```
3. Bấm làm mới danh sách và cài các nguồn truyện tiếng Việt bạn muốn dùng.

## Công cụ tự động cập nhật & kiểm thử thực tế (không mock)
```bash
# 1. Tải mới danh sách nguồn MIT tiếng Việt
npm run fetch

# 2. Sinh plugin clean-room từ cấu hình CSS selector công khai (configs/vi_convert_sites.json)
npm run generate

# 3. Chạy kiểm thử sống (Search -> Details -> Ch.1 -> Ch.2 + kiểm tra tiếng Việt)
npm run test:upstream
npm run test:generated

# 4. Đóng gói lại plugins.min.json (chỉ giữ nguồn LIVE_PASS, loại trùng tên miền)
node tools/build-repo.mjs --base-url=https://raw.githubusercontent.com/<TEN_GITHUB_CUA_BAN>/SmartNovelAI-Plugins/main
```

Xem chi tiết danh sách nguồn đã kiểm thử thực tế và nguồn lỗi tại [CATALOG_STATUS.md](./CATALOG_STATUS.md).
