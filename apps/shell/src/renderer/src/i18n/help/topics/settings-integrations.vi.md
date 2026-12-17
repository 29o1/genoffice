# Cài đặt, ngôn ngữ, chủ đề và tích hợp MCP

## Mở cài đặt

Nút cài đặt ở góc dưới bên trái của Trang chủ mở bảng cài đặt. Bảng đó có ba mục: Chung, Tích hợp và Giới thiệu.

![Cài đặt ▸ Chung, nơi có ngôn ngữ, chủ đề, tự động lưu và công tắc thống kê sử dụng](img/settings-general.png)

## Ngôn ngữ

- Cài đặt có **23 ngôn ngữ giao diện**: tiếng Anh, Trung giản thể, Nhật, Hàn, Pháp, Đức, Tây Ban Nha, Thái, Indonesia, Nga, Ả Rập, Bồ Đào Nha, Ý, Ba Lan, Séc, Hà Lan, Mã Lai, Hebrew, Hindi, Trung Quốc Phồn thể, Việt, Thổ Nhĩ Kỳ và tiếng Hungary.
- Việc đổi có hiệu lực ngay và được ghi nhớ; dải menu gốc được dựng lại theo ngôn ngữ đó.

## Chủ đề

Sáng / Tối / Theo hệ thống. Khi chọn Theo hệ thống, giao diện bám theo vẻ ngoài của hệ điều hành, và vùng trình soạn thảo đổi màu đồng bộ mà không nhấp nháy.

## Chung

- **Gửi số liệu thống kê sử dụng ẩn danh** — được bật theo mặc định. Sử dụng Google Analytics 4 và gửi địa chỉ IP công khai cùng siêu dữ liệu truyền tải của bạn; nội dung tài liệu và tên tệp không bao giờ bị thu thập, và mỗi sự kiện chỉ mang một loại như "đã mở một tệp .docx". Bạn có thể tắt ở đây bất cứ lúc nào.
- **Tự động lưu tất cả tài liệu** bật AutoSave theo mặc định trong mọi trình soạn thảo; bạn vẫn có thể tắt nó cho một cửa sổ.
- **Thư mục loại trừ** — tệp trong các thư mục này không vào danh sách gần đây, tìm kiếm và khôi phục phiên.
- **Vị trí lưu** kèm nút **Thay đổi**, và **Ứng dụng mặc định cho tài liệu Office** để nhận .docx / .xlsx / .pptx về cho GenOffice.

## Giới thiệu

- **Phiên bản**, liên kết GitHub của dự án và nút **Gắn sao trên GitHub**.
- **Kênh cập nhật**: Ổn định hoặc Beta. Đổi kênh sẽ có hiệu lực ngay và kiểm tra bản cập nhật; nó sẽ không hạ bản cài đặt Beta về lại Ổn định.

## Đăng ký ứng dụng mặc định

Cài đặt có thể đăng ký GenOffice làm ứng dụng xử lý .docx / .xlsx / .pptx / .pdf và các định dạng liên quan (đăng ký ứng dụng mặc định ở cấp nền tảng; xác nhận khi được hỏi).

## Thông báo bên thứ ba và cập nhật

- Trợ giúp ▸ Thông báo của bên thứ ba: danh mục giấy phép nguồn mở đầy đủ đi kèm ứng dụng.
- Trợ giúp ▸ Kiểm tra bản cập nhật: kích hoạt một lần kiểm tra thủ công; nếu có bản mới sẽ nhắc cài đặt.

## Tích hợp MCP (dành cho người dùng nâng cao / ứng dụng khách MCP)

**Tích hợp** là bảng kết nối GenOffice với các công cụ bên ngoài và tác nhân lập trình, và nó có bài riêng: Kết nối tác nhân lập trình. Nói ngắn gọn — dùng dòng lệnh cục bộ hoặc MCP, làm theo phần đó, rồi bắt đầu một phiên từ ứng dụng khách của bạn.

![Cài đặt ▸ Tích hợp: trạng thái trình khởi chạy CLI và các tùy chọn cấu hình MCP](img/settings-integrations.png)

Dưới **Máy chủ HTTP cục bộ**, ứng dụng có thể tự chạy máy chủ đó — một công tắc bật và một cổng —, còn **Nâng cao** thêm URL kiểm tra tình trạng và tệp nhật ký. Nó chỉ lắng nghe trên localhost.

## Bảng tra nhanh dòng lệnh

| Lệnh               | Tác dụng                     |
| ------------------ | ---------------------------- |
| `genoffice <file>` | mở một tập tin               |
| `genoffice mcp`    | khởi động máy chủ MCP cục bộ |
| `genoffice --help` | mọi lệnh và tuỳ chọn         |
