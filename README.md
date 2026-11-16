# EduFlow – Smarter Grading, Simpler Workflow

> Công cụ hỗ trợ giáo viên nhập điểm nhanh và tổng hợp, phân tích kết quả học tập.

---

## 1. Giới thiệu

EduFlow được xây dựng theo phong cách ứng dụng tiện ích tập trung, tối giản và hiệu quả cao:
- **Nhập điểm nhanh**: Nhập qua bàn phím, chuẩn bị sẵn sàng cho giọng nói và quét ảnh.
- **Tổng hợp & Phân tích**: Kéo thả file Excel / PDF, chuẩn hóa và tổng hợp báo cáo.
- **Không yêu cầu đăng nhập**: Xử lý tạm thời trong phiên làm việc, không lưu trữ cơ sở dữ liệu.
- **Mật độ thông tin cao**: Cỡ chữ 12–14px gọn gàng, phù hợp màn hình laptop và desktop.

---

## 2. Bảng màu & Design System

- **Primary**: `#245BFF`
- **Primary Dark**: `#173B83`
- **Primary Light**: `#EAF1FF`
- **Background**: `#F7F9FD`
- **White (Surface)**: `#FFFFFF`
- **Border**: `#D5E2FF`
- **Text Primary**: `#172B4D`
- **Text Secondary**: `#64748B`

---

## 3. Hướng dẫn chạy thử trên Windows bằng Terminal

Mở cửa sổ **PowerShell** hoặc **Terminal**:

```powershell
# 1. Di chuyển vào thư mục dự án mới
cd d:\ToolNhapDiem\eduflow-web

# 2. Khởi chạy máy chủ phát triển
npm run dev
```

Sau khi chạy lệnh, trình duyệt truy cập:
👉 **http://localhost:5173**

---

## 4. Kiểm tra biên dịch (TypeScript & Build)

```powershell
cd d:\ToolNhapDiem\eduflow-web
npm run build
```
