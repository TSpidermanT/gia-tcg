# Giá TCG Trainer

App cá nhân (không thương mại) theo dõi giá thẻ bài và box TCG bản Nhật, bản Anh và giá bán tại Việt Nam.

- `app/` – ứng dụng chạy trên điện thoại (PWA, cài từ Chrome Android)
- `collector/collect.py` – bộ thu thập giá, chạy mỗi sáng bằng GitHub Actions
- `config/` – danh sách shop, giá phát hành, sản phẩm cần theo dõi PSA
- `.github/workflows/collect.yml` – lịch chạy tự động
- `tests/` – chạy thử bằng dữ liệu mẫu (`python tests/mock_run.py`)

Nguồn dữ liệu: TCGCSV (TCGplayer), PriceCharting, open.er-api.com, website các shop. Ảnh sản phẩm: TCGplayer.
Xem hướng dẫn cài đặt từng bước trong tài liệu Claude gửi kèm.
