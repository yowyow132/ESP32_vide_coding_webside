# ESP32 AI 指揮官（GPT-6.2-Sol 自然語言控板）

用自然語言操控 **EZ Start Kit+ (ESP32)** 硬體，支援即時硬體模擬預覽與 USB Web Serial 實機控制，並使用 OpenAI **`gpt-6.2-sol`**（Responses API + Structured Outputs）精準轉換硬體指令序列。

## 快速開始

1. **啟動網頁**：雙擊 [`run.bat`](./run.bat)（自動偵測 Python 並開啟 `http://127.0.0.1:8090/`），或直接開啟你的 GitHub Pages 網址。
2. **填入 OpenAI API Key**：點右上角「設定 API Key」，貼上你的 `sk-...` 金鑰（預設模型已設為 `gpt-6.2-sol`，僅存在瀏覽器 `localStorage`）。
3. **馬上測試**：還沒接 ESP32 也可直接在右側對話框輸入「讓紅燈亮五次」，左側虛擬開發板會同步演示。

## 燒錄 AI 韌體到 ESP32

### 方法一（推薦）：網頁「一鍵燒錄 AI 韌體」（免裝任何工具）
1. 用電腦版 **Chrome** 或 **Edge** 開啟本網頁，接上 ESP32 USB 線。
2. 確認沒有其他程式（例如 Thonny 或遊戲網頁）同時佔用該 COM 埠。
3. 點畫面上方黃色的 **「一鍵燒錄 AI 韌體」** 按鈕，選擇你的 ESP32 COM 埠，網頁會透過 Web Serial 自動寫入 `:main.py`、重啟並完成連線測試！

### 方法二（備用）：執行 `flash_esp32.bat`
- 雙擊 [`flash_esp32.bat`](./flash_esp32.bat) 即可透過 `mpremote` 將 [`esp32-firmware/ai_controller.py`](./esp32-firmware/ai_controller.py) 上傳為 ESP32 的 `:main.py`（若環境中沒有 `mpremote` 會自動安裝）。

## 支援自然語言指令範例

- `讓紅燈亮五次` / `黃燈跟藍燈交替閃爍 6 次`
- `三顆燈輪流跑馬燈 4 圈`
- `RGB 燈變成彩虹跑馬燈 4 秒` / `模擬警車紅藍閃燈`
- `蜂鳴器唱小星星` / `嗶三聲警告音`
- `在 OLED 上顯示「溫度偏高 注意通風」`
- `打開繼電器` / `讀取現在的溫濕度跟光線，太暗就開藍燈`
