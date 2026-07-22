# Draft Pro Arena — phòng trực tuyến

## Dùng qua Internet (không cần chung Wi-Fi)

Để mọi người chỉ cần mở một đường link, ứng dụng phải chạy trên máy chủ công khai. Thư mục này đã sẵn sàng để đưa lên Render:

1. Đưa toàn bộ thư mục `online-draft-room` lên một repository GitHub.
2. Trên Render, chọn **New → Blueprint**, kết nối repository đó và tạo dịch vụ từ `render.yaml`.
3. Nếu Render báo tên dịch vụ đã được dùng, đổi giá trị `name` trong `render.yaml` rồi đẩy lại repository.
4. Khi hoàn tất, Render cấp một link dạng `https://...onrender.com`. Gửi link này cho Host và hai đội — mọi người dùng cùng link đó để tạo/vào phòng bằng mã, dù ở khác mạng hay khác địa điểm.

Phòng hiện được giữ trong bộ nhớ của máy chủ. Vì vậy, nếu máy chủ khởi động lại thì các phòng đang mở sẽ mất; không ảnh hưởng các phòng mới tạo sau đó.

## Dùng trong cùng Wi-Fi

1. Trên máy của Host, mở `start_server.cmd` và giữ cửa sổ đó đang chạy.
2. Host mở `http://localhost:8080`, chọn **Tạo phòng (Host)**, rồi gửi mã phòng cho hai đội.
3. Cùng trang đó, Team 1 và Team 2 nhập mã phòng, sau đó bấm nút đội tương ứng.
4. Các thiết bị dùng chung Wi‑Fi mở địa chỉ mạng được in trong cửa sổ máy chủ (dạng `http://192.168.x.x:8080`).

Máy chủ chỉ chấp nhận lựa chọn từ đội đang tới lượt. Host chỉ theo dõi và bấm sang hiệp tiếp theo khi bản cấm/chọn đã hoàn tất.

Nếu Windows hỏi quyền mạng khi mở máy chủ, chọn cho phép trên mạng riêng (Private network) để điện thoại hoặc máy khác trong cùng Wi‑Fi truy cập được.
