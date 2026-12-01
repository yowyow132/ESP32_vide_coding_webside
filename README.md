# ESP32 AI 指揮官（GPT-6.2-Sol 自然語言控板）

用自然語言操控 **EZ Start Kit+ (ESP32)** 硬體，支援即時硬體模擬預覽與 USB Web Serial 實機控制，並使用 OpenAI **`gpt-6.2-sol`**（Responses API + Structured Outputs）精準轉換硬體指令序列。

## 快速開始

1. **啟動網頁與本機 API 代理**：雙擊 [`run.bat`](./run.bat)（自動偵測 Python 並開啟 `http://127.0.0.1:8090/`）。
2. **填入 OpenAI API Key**：點右上角「設定 API Key」，貼上你的 `sk-...` 金鑰（預設模型已設為 `gpt-6.2-sol`，僅存在瀏覽器 `localStorage`）。
3. **馬上測試**：還沒接 ESP32 也可直接在右側對話框輸入「讓紅燈亮五次」、「OLED 顯示你好世界」，左側虛擬開發板會同步演示；接上板子並燒錄後即可即時控制實機。

## 燒錄專屬韌體到 ESP32（選用）

> 若目前板子上正在跑 `fps_gun.py`，請確認你要切換功能再執行燒錄。

- 雙擊 [`flash_esp32.bat`](./flash_esp32.bat) 即可將 [`esp32-firmware/ai_controller.py`](./esp32-firmware/ai_controller.py) 上傳為 ESP32 的 `:main.py` 並自動重啟。
- 回到網頁後（Chrome / Edge），點左側工具列「連接 ESP32 (USB)」選擇 COM 埠即可連線（注意不可與其他序列埠工具同時佔用 COM 埠）。

## 支援自然語言指令範例

- `讓紅燈亮五次` / `黃燈跟藍燈交替閃爍 6 次`
- `三顆燈輪流跑馬燈 4 圈`
- `RGB 燈變成彩虹跑馬燈 4 秒` / `模擬警車紅藍閃燈`
- `蜂鳴器唱小星星` / `嗶三聲警告音`
- `在 OLED 上顯示「溫度偏高 注意通風」`
- `打開繼電器` / `讀取現在的溫濕度跟光線，太暗就開藍燈`
