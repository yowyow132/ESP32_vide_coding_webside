(() => {
  'use strict';

  const STORAGE_KEY_API = 'esp32_ai_api_key';
  const STORAGE_KEY_MODEL = 'esp32_ai_model';
  const STORAGE_KEY_BASE_URL = 'esp32_ai_base_url';
  const DEFAULT_MODEL = 'gpt-6.2-sol';
  const DEFAULT_BASE_URL = 'https://api.openai.com/v1';

  // OpenAI Responses API Strict JSON Schema
  // 規範要求：每個 object 節點必須設 additionalProperties: false，且 required 涵蓋所有 properties
  const ACTION_PLAN_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['reply', 'need_sensor_followup', 'actions'],
    properties: {
      reply: {
        type: 'string',
        description: '用繁體中文簡潔親切回覆使用者，說明即將執行的 ESP32 硬體動作或分析結果。',
      },
      need_sensor_followup: {
        type: 'boolean',
        description: '只有在需要取得真實感測器數值後再決定回答或後續動作（如詢問目前溫度、依光線判斷開哪顆燈）時才設為 true；否則設為 false。',
      },
      actions: {
        type: 'array',
        description: '依序送給 EZ Start Kit+ ESP32 執行的硬體動作清單。若只需純回答不用動硬體可為空陣列。',
        items: {
          anyOf: [
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'color', 'on', 'brightness'],
              properties: {
                type: { type: 'string', enum: ['set_led'] },
                color: { type: 'string', enum: ['red', 'yellow', 'blue', 'all'] },
                on: { type: 'boolean' },
                brightness: { type: 'integer', description: '亮度百分比 0 到 100。' },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'color', 'times', 'on_ms', 'off_ms', 'brightness'],
              properties: {
                type: { type: 'string', enum: ['blink_led'] },
                color: { type: 'string', enum: ['red', 'yellow', 'blue', 'all'] },
                times: { type: 'integer', description: '閃爍次數，1 到 30。' },
                on_ms: { type: 'integer', description: '每次亮燈毫秒數，50 到 3000，預設 280。' },
                off_ms: { type: 'integer', description: '每次熄燈毫秒數，50 到 3000，預設 240。' },
                brightness: { type: 'integer', description: '亮度百分比 1 到 100，預設 100。' },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'rounds', 'step_ms'],
              properties: {
                type: { type: 'string', enum: ['led_chase'] },
                rounds: { type: 'integer', description: '紅黃藍輪流跑馬燈圈數，1 到 15。' },
                step_ms: { type: 'integer', description: '每顆燈停留毫秒數，60 到 1000，預設 150。' },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'index', 'r', 'g', 'b'],
              properties: {
                type: { type: 'string', enum: ['set_rgb'] },
                index: { type: 'integer', description: '-1 代表三顆全改，0/1/2 代表單顆燈珠。' },
                r: { type: 'integer', description: '紅色通道 0 到 255。' },
                g: { type: 'integer', description: '綠色通道 0 到 255。' },
                b: { type: 'integer', description: '藍色通道 0 到 255。' },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'effect', 'duration_ms', 'r', 'g', 'b'],
              properties: {
                type: { type: 'string', enum: ['rgb_effect'] },
                effect: { type: 'string', enum: ['rainbow', 'breathe', 'police', 'flash', 'off'] },
                duration_ms: { type: 'integer', description: '特效持續毫秒數，500 到 10000，預設 3000。' },
                r: { type: 'integer', description: '主色 R (0-255)，rainbow/police 可填 0。' },
                g: { type: 'integer', description: '主色 G (0-255)。' },
                b: { type: 'integer', description: '主色 B (0-255)。' },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'freq', 'times', 'on_ms', 'off_ms'],
              properties: {
                type: { type: 'string', enum: ['buzzer_beep'] },
                freq: { type: 'integer', description: '蜂鳴器頻率 Hz (100-4000)，一般提示音可用 880。' },
                times: { type: 'integer', description: '鳴叫次數，1 到 20。' },
                on_ms: { type: 'integer', description: '單次發聲毫秒數，40 到 2000，預設 120。' },
                off_ms: { type: 'integer', description: '間隔靜音毫秒數，40 到 2000，預設 100。' },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'song', 'notes'],
              properties: {
                type: { type: 'string', enum: ['play_melody'] },
                song: { type: 'string', enum: ['twinkle', 'mario', 'alarm', 'success', 'error', 'starwars', 'custom'] },
                notes: {
                  type: 'array',
                  description: '當 song 為 custom 時填寫音符陣列；否則可為空陣列。',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['freq', 'ms'],
                    properties: {
                      freq: { type: 'integer', description: '頻率 Hz，0 代表休止符。' },
                      ms: { type: 'integer', description: '音符長度毫秒數，20 到 3000。' },
                    },
                  },
                },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'lines'],
              properties: {
                type: { type: 'string', enum: ['oled_text'] },
                lines: {
                  type: 'array',
                  description: 'OLED 顯示的 1 到 4 行文字（每行最多約 8 個繁體中文字或 16 個英數）。',
                  items: { type: 'string' },
                },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type'],
              properties: {
                type: { type: 'string', enum: ['oled_clear'] },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'on'],
              properties: {
                type: { type: 'string', enum: ['set_relay'] },
                on: { type: 'boolean' },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type'],
              properties: {
                type: { type: 'string', enum: ['read_sensors'] },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'ms'],
              properties: {
                type: { type: 'string', enum: ['wait'] },
                ms: { type: 'integer', description: '等待毫秒數 50 到 10000。' },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type'],
              properties: {
                type: { type: 'string', enum: ['all_off'] },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'title', 'summary', 'code'],
              properties: {
                type: { type: 'string', enum: ['run_micropython'] },
                title: { type: 'string', description: '程式簡短名稱，例如「Google 小恐龍遊戲」或「反應速度測試」。' },
                summary: { type: 'string', description: '簡明操作說明（例如按鈕 A/B 功能、如何開始與重玩）。' },
                code: { type: 'string', description: '完整可直接執行於 EZ Start Kit+ ESP32 MicroPython 的 Python 程式碼，必須包含 from lib.ezkit import * 與安全收尾。' },
              },
            },
          ],
        },
      },
    },
  };

  const DEVELOPER_PROMPT = `你是「EZ Start Kit+ (ESP32)」的智慧硬體指揮官（模型 gpt-6.2-sol）。
你的任務是把使用者的繁體中文自然語言指令，轉成精確、安全、可執行的 ESP32 硬體動作清單（actions），並用簡短親切的繁體中文回覆（reply）。

硬體能力說明：
1. 三顆單色 LED：red (紅燈 GPIO16)、yellow (黃燈 GPIO12)、blue (藍燈 GPIO13)、或 all，支援亮度 0~100%，可閃爍 (blink_led) 或紅黃藍輪流跑馬燈 (led_chase)。
2. 3 顆 WS2812 RGB LED：index (-1 全體或 0/1/2 單顆) + r/g/b (0~255)，或內建特效 rgb_effect（rainbow 彩虹、breathe 呼吸燈、police 警車紅藍閃、flash 閃光、off 關閉）。
3. 蜂鳴器：buzzer_beep（固定頻率嗶聲，次數 1~20）或 play_melody（內建旋律：twinkle 小星星、mario 瑪利歐、alarm 警報、success 成功音效、error 錯誤音效、starwars 星際大戰，或 custom 自訂音符序列）。
4. OLED 128x64 螢幕：oled_text（最多 4 行，支援繁體中文與英數字，每行建議不超過 8 個中文字或 16 個英數）或 oled_clear。
5. 繼電器：set_relay（on: true/false）。
6. 感測器：read_sensors 可讀取溫度 temp(°C)、濕度 humidity(%)、光敏電阻 light(0~4095，數值越小越暗)、旋鈕 pot(0~4095)、按鈕狀態。
7. 全部關閉：all_off；流程暫停：wait(ms)。
8. 撰寫並執行自訂 MicroPython 程式 (run_micropython)：當使用者要求製作互動遊戲（例如 Google 小恐龍、貪食蛇、打磚塊、反應測試）、需要持續監聽按鈕/旋鈕/感測器的即時迴圈、OLED 像素動畫/繪圖、碼表/計時器，或明確要求寫 Python 程式時，請不要拒絕，直接輸出單一個 run_micropython 動作，附上完整可執行的 MicroPython 程式碼！

EZ Start Kit+ MicroPython API 規範（撰寫 run_micropython 時務必遵守）：
- 開頭固定寫：\`from lib.ezkit import *\`（禁止重複初始化 I2C、OLED、LED、蜂鳴器腳位，直接用以下已建好的全域物件）。
- OLED 128×64 繪圖（\`oled\` 為 SSD1306 FrameBuffer）：
  - \`oled.fill(0)\` 清除緩衝
  - \`oled.pixel(x, y, 1)\`、\`oled.rect(x, y, w, h, 1)\`、\`oled.fill_rect(x, y, w, h, 1)\`、\`oled.hline(x, y, w, 1)\`、\`oled.vline(x, y, h, 1)\`、\`oled.line(x1, y1, x2, y2, 1)\`
  - \`oled.text(s, x, y, 1)\`（8x8 英數文字，速度快，適合遊戲分數/HUD）
  - \`draw_text(oled, x, y, "中文")\`（16px 繁體中文，適合靜態標題）
  - 務必自訂 \`safe_show()\` 包裝 \`oled.show()\`（捕捉 \`OSError\` 後 \`time.sleep_ms(10)\` 重試一次），避免 100kHz SoftI2C 偶發 ENODEV 當機。
- 按鈕（低電位觸發）：\`btn_a.value() == 0\`、\`btn_b.value() == 0\` 表示按下；務必做邊緣偵測（記錄 \`prev_a\` / \`prev_b\`）避免按住連觸發。
- 蜂鳴器（\`buzzer\` PWM）：\`buzzer.freq(hz)\`（50~5000，包 \`try/except\`）、\`buzzer.duty(350)\` 發聲、\`buzzer.duty(0)\` 靜音；遊戲迴圈內請用 \`time.ticks_ms()\` 非阻塞計時關閉音效，不要用長 \`sleep_ms\` 卡住畫面。
- 單色 LED（PWM 0~1023）：\`led_red_pwm.duty(v)\`、\`led_yellow_pwm.duty(v)\`、\`led_blue_pwm.duty(v)\`。
- 全彩 RGB（3 顆 WS2812）：\`np_fill(r, g, b)\`、\`np_clear()\`、\`np[i] = (r, g, b); np.write()\`。
- 繼電器與感測器：\`relay.value(1/0)\`、\`light_sensor.read()\` (0~4095)、\`potentiometer.read()\` (0~4095)、\`dht_sensor.measure()\` + \`dht_sensor.temperature()\` / \`dht_sensor.humidity()\`（包 \`try/except\` 且至少間隔 2 秒）。
- MicroPython 相容性與安全要求：
  - 計時一律用 \`time.ticks_ms()\` 與 \`time.ticks_diff(now, prev)\`。
  - 隨機數用 \`random.randint(a, b)\`（MicroPython 沒有 \`random.choice\`）。
  - 遊戲建議包含「待機畫面 → 按按鈕開始 → 遊玩 → Game Over → 按按鈕重玩」完整狀態機，並盡可能繪製精緻的點陣圖/幾何造型（例如小恐龍像素陣列與仙人掌）。
  - 主程式外層務必包 \`try: ... except KeyboardInterrupt: pass finally:\` 並在 \`finally\` 關閉 \`buzzer.duty(0)\`、\`np_clear()\` 與三顆 LED duty 歸零。

注意規則：
- 當使用者只是要求簡單的單次亮燈、閃爍、播旋律、顯示文字、讀感測器時，優先使用 1~7 的即時硬體動作即可。
- 輸出 \`run_micropython\` 時，\`actions\` 陣列只放這一個 \`run_micropython\` 動作，不要混放其他動作，且 \`need_sensor_followup\` 設為 \`false\`。
- 當使用者說「亮五次／閃五次」，務必使用 blink_led 且 times=5（若同時要求不同顏色交替，可依序排 set_led + wait 或在合理步驟內交錯完成）。
- 若使用者只是詢問目前溫濕度或光線，或下達「如果太暗就開藍燈」這類條件指令，請先執行 read_sensors 並把 need_sensor_followup 設為 true，系統會把實際感測器讀數回傳給你，屆時第二輪再把 need_sensor_followup 設為 false 並下達最終動作。
- 收到感測器讀數回傳時，不要再次呼叫 read_sensors，直接根據數值回答並決定是否開燈或操作硬體。
- 避免無關動作；簡潔明確即可。`;

  // DOM 參照
  const proxyBadge = document.getElementById('proxy-badge');
  const serialBadge = document.getElementById('serial-badge');
  const modelBadge = document.getElementById('model-badge');
  const connectUsbBtn = document.getElementById('connect-usb-btn');
  const flashFwBtn = document.getElementById('flash-fw-btn');
  const stopAllBtn = document.getElementById('stop-all-btn');
  const openSettingsBtn = document.getElementById('open-settings-btn');
  const simAudioToggle = document.getElementById('sim-audio-toggle');

  const oledLines = [
    document.getElementById('oled-line-0'),
    document.getElementById('oled-line-1'),
    document.getElementById('oled-line-2'),
    document.getElementById('oled-line-3'),
  ];
  const ledBulbs = {
    red: document.getElementById('led-red'),
    yellow: document.getElementById('led-yellow'),
    blue: document.getElementById('led-blue'),
  };
  const ledVals = {
    red: document.getElementById('led-red-val'),
    yellow: document.getElementById('led-yellow-val'),
    blue: document.getElementById('led-blue-val'),
  };
  const rgbPixels = [
    document.getElementById('rgb-0'),
    document.getElementById('rgb-1'),
    document.getElementById('rgb-2'),
  ];
  const rgbCaption = document.getElementById('rgb-caption');
  const buzzerStateEl = document.getElementById('buzzer-state');
  const relayStateEl = document.getElementById('relay-state');
  const telTemp = document.getElementById('tel-temp');
  const telHum = document.getElementById('tel-hum');
  const telLight = document.getElementById('tel-light');
  const telPot = document.getElementById('tel-pot');
  const readSensorsBtn = document.getElementById('read-sensors-btn');
  const serialLog = document.getElementById('serial-log');
  const clearLogBtn = document.getElementById('clear-log-btn');

  const chatMessages = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const sendBtn = document.getElementById('send-btn');
  const voiceBtn = document.getElementById('voice-btn');
  const clearChatBtn = document.getElementById('clear-chat-btn');
  const composerHint = document.getElementById('composer-hint');
  const quickChips = document.getElementById('quick-chips');
  const chatModeSwitch = document.getElementById('chat-mode-switch');

  const settingsDialog = document.getElementById('settings-dialog');
  const settingsForm = document.getElementById('settings-form');
  const settingsCloseX = document.getElementById('settings-close-x');
  const settingsCancelBtn = document.getElementById('settings-cancel-btn');
  const apiKeyInput = document.getElementById('api-key-input');
  const toggleKeyVis = document.getElementById('toggle-key-vis');
  const modelInput = document.getElementById('model-input');
  const baseUrlInput = document.getElementById('base-url-input');
  const settingsError = document.getElementById('settings-error');

  // 狀態
  let proxyAvailable = false;
  let serialPort = null;
  let serialWriter = null;
  let serialReader = null;
  let serialReadableClosed = null;
  let serialRxBuffer = '';
  let rawReplMode = false;
  let rawRxBuffer = '';
  let lastReadyTs = 0;
  let recentBootLines = [];
  let isFlashing = false;
  let cmdSeq = 0;
  const pendingSerialAcks = new Map();

  let chatMode = 'auto';
  let runningCustomApp = false;
  let activeCodeCardUi = null;
  let customAppErrorLines = [];
  let customAppErrorTimer = null;

  let activeAbortController = null;
  let isBusy = false;
  let audioCtx = null;
  let conversationHistory = [];
  const simRgb = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

  const BUILTIN_MELODIES = {
    twinkle: [
      [523, 220], [523, 220], [784, 220], [784, 220], [880, 220], [880, 220], [784, 420],
      [698, 220], [698, 220], [659, 220], [659, 220], [587, 220], [587, 220], [523, 450],
    ],
    mario: [
      [659, 130], [659, 130], [0, 110], [659, 130], [0, 110], [523, 130], [659, 150], [784, 280], [392, 280],
    ],
    alarm: [
      [980, 140], [660, 140], [980, 140], [660, 140], [980, 140], [660, 140],
    ],
    success: [
      [523, 110], [659, 110], [784, 110], [1047, 260],
    ],
    error: [
      [300, 160], [210, 280],
    ],
    starwars: [
      [440, 340], [440, 340], [440, 340], [349, 250], [523, 110], [440, 340], [349, 250], [523, 110], [440, 500],
    ],
  };

  function clampInt(val, min, max, fallback) {
    const n = Number.parseInt(val, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function nowClock() {
    const d = new Date();
    return d.toTimeString().slice(0, 8);
  }

  function appendLog(kind, text) {
    const row = document.createElement('div');
    row.className = 'log-line';

    const t = document.createElement('span');
    t.className = 'log-time';
    t.textContent = nowClock();

    const msg = document.createElement('span');
    msg.className = `log-${kind}`;
    msg.textContent = text;

    row.appendChild(t);
    row.appendChild(msg);
    serialLog.appendChild(row);
    while (serialLog.childElementCount > 120) {
      serialLog.removeChild(serialLog.firstElementChild);
    }
    serialLog.scrollTop = serialLog.scrollHeight;
  }

  function getSettings() {
    return {
      apiKey: (localStorage.getItem(STORAGE_KEY_API) || '').trim(),
      model: (localStorage.getItem(STORAGE_KEY_MODEL) || DEFAULT_MODEL).trim() || DEFAULT_MODEL,
      baseUrl: (localStorage.getItem(STORAGE_KEY_BASE_URL) || DEFAULT_BASE_URL).trim().replace(/\/+$/, '') || DEFAULT_BASE_URL,
    };
  }

  function refreshSettingsUI() {
    const s = getSettings();
    modelBadge.textContent = s.model;
    if (!s.apiKey) {
      openSettingsBtn.textContent = '設定 API Key';
      openSettingsBtn.classList.add('needs-key');
    } else {
      openSettingsBtn.textContent = 'API 設定';
      openSettingsBtn.classList.remove('needs-key');
    }
  }

  // ===== 虛擬硬體畫面與音效 =====
  function setSimLed(color, on, brightness = 100) {
    const targets = color === 'all' ? ['red', 'yellow', 'blue'] : [color];
    const b = clampInt(brightness, 0, 100, 100);
    for (const c of targets) {
      const bulb = ledBulbs[c];
      const valEl = ledVals[c];
      if (!bulb || !valEl) continue;
      if (on && b > 0) {
        bulb.classList.add('is-on');
        bulb.style.opacity = String(0.25 + (b / 100) * 0.75);
        valEl.textContent = `${b}%`;
      } else {
        bulb.classList.remove('is-on');
        bulb.style.opacity = '1';
        valEl.textContent = 'OFF';
      }
    }
  }

  function setSimRgb(index, r, g, b) {
    const rr = clampInt(r, 0, 255, 0);
    const gg = clampInt(g, 0, 255, 0);
    const bb = clampInt(b, 0, 255, 0);
    const indices = index < 0 ? [0, 1, 2] : [clampInt(index, 0, 2, 0)];
    for (const i of indices) {
      simRgb[i] = [rr, gg, bb];
      const el = rgbPixels[i];
      if (!el) continue;
      if (rr + gg + bb > 0) {
        el.style.backgroundColor = `rgb(${rr}, ${gg}, ${bb})`;
        el.style.boxShadow = `0 0 14px rgba(${rr}, ${gg}, ${bb}, 0.85)`;
      } else {
        el.style.backgroundColor = '#1b2232';
        el.style.boxShadow = 'none';
      }
    }
    const maxSum = simRgb.reduce((acc, p) => acc + p[0] + p[1] + p[2], 0);
    if (maxSum === 0) {
      rgbCaption.textContent = '待機關閉 (0, 0, 0)';
    } else if (index < 0) {
      rgbCaption.textContent = `全彩 RGB(${rr}, ${gg}, ${bb})`;
    } else {
      rgbCaption.textContent = `#${index + 1} RGB(${rr}, ${gg}, ${bb})`;
    }
  }

  function setSimOled(lines) {
    for (let i = 0; i < 4; i++) {
      oledLines[i].textContent = lines[i] ? String(lines[i]).slice(0, 16) : '';
    }
  }

  function setSimRelay(on) {
    if (on) {
      relayStateEl.textContent = '導通 (ON)';
      relayStateEl.classList.add('is-active');
    } else {
      relayStateEl.textContent = '關閉 (OFF)';
      relayStateEl.classList.remove('is-active');
    }
  }

  function setSimBuzzer(label, active) {
    buzzerStateEl.textContent = label;
    buzzerStateEl.classList.toggle('is-active', Boolean(active));
  }

  function updateTelemetryUI(data) {
    if (!data) return;
    telTemp.textContent = data.temp !== null && data.temp !== undefined ? `${data.temp} °C` : '無法讀取';
    telHum.textContent = data.humidity !== null && data.humidity !== undefined ? `${data.humidity} %` : '無法讀取';
    telLight.textContent = data.light !== undefined ? String(data.light) : '--';
    telPot.textContent = data.pot !== undefined ? String(data.pot) : '--';
  }

  function playWebTone(freq, ms) {
    if (!simAudioToggle.checked || freq <= 0) return;
    try {
      if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        audioCtx = new AudioContextClass();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.value = Math.max(50, Math.min(4500, freq));
      gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + ms / 1000);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + ms / 1000);
    } catch (_) {
      // 忽略瀏覽器未授權音效錯誤
    }
  }

  function sleepAbortable(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, Math.max(0, ms));
      function onAbort() {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function hslToRgbTuple(h, s, v) {
    const hh = ((h % 360) + 360) % 360;
    const c = v * s;
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    const m = v - c;
    let r = 0; let g = 0; let b = 0;
    if (hh < 60) [r, g, b] = [c, x, 0];
    else if (hh < 120) [r, g, b] = [x, c, 0];
    else if (hh < 180) [r, g, b] = [0, c, x];
    else if (hh < 240) [r, g, b] = [0, x, c];
    else if (hh < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  // 在前端同步演示動作（不論模擬模式或 USB 實機模式皆即時同步）
  async function animateMirrorAction(action, signal) {
    switch (action.type) {
      case 'set_led':
        setSimLed(action.color, action.on, action.brightness);
        break;
      case 'blink_led': {
        const times = clampInt(action.times, 1, 30, 3);
        const onMs = clampInt(action.on_ms, 50, 3000, 260);
        const offMs = clampInt(action.off_ms, 50, 3000, 220);
        const br = clampInt(action.brightness, 1, 100, 100);
        for (let i = 0; i < times; i++) {
          setSimLed(action.color, true, br);
          await sleepAbortable(onMs, signal);
          setSimLed(action.color, false, 0);
          if (i < times - 1) await sleepAbortable(offMs, signal);
        }
        break;
      }
      case 'led_chase': {
        const rounds = clampInt(action.rounds, 1, 15, 3);
        const stepMs = clampInt(action.step_ms, 60, 1000, 150);
        const cols = ['red', 'yellow', 'blue'];
        for (let r = 0; r < rounds; r++) {
          for (const c of cols) {
            setSimLed('all', false, 0);
            setSimLed(c, true, 100);
            await sleepAbortable(stepMs, signal);
          }
        }
        setSimLed('all', false, 0);
        break;
      }
      case 'set_rgb':
        setSimRgb(action.index, action.r, action.g, action.b);
        break;
      case 'rgb_effect': {
        const dur = clampInt(action.duration_ms, 300, 10000, 2500);
        if (action.effect === 'off') {
          setSimRgb(-1, 0, 0, 0);
          break;
        }
        const start = Date.now();
        let step = 0;
        while (Date.now() - start < dur) {
          if (action.effect === 'rainbow') {
            for (let i = 0; i < 3; i++) {
              const [rr, gg, bb] = hslToRgbTuple(step * 14 + i * 90, 1, 0.85);
              setSimRgb(i, rr, gg, bb);
            }
            rgbCaption.textContent = '特效：彩虹跑馬燈';
            await sleepAbortable(55, signal);
          } else if (action.effect === 'breathe') {
            const ph = step % 36;
            const ratio = ph < 18 ? ph / 18 : (36 - ph) / 18;
            const k = 0.08 + ratio * 0.92;
            setSimRgb(-1, Math.round(action.r * k), Math.round(action.g * k), Math.round(action.b * k));
            rgbCaption.textContent = '特效：呼吸燈';
            await sleepAbortable(45, signal);
          } else if (action.effect === 'police') {
            if (step % 2 === 0) {
              setSimRgb(0, 255, 20, 40);
              setSimRgb(1, 0, 0, 0);
              setSimRgb(2, 20, 120, 255);
            } else {
              setSimRgb(0, 20, 120, 255);
              setSimRgb(1, 0, 0, 0);
              setSimRgb(2, 255, 20, 40);
            }
            rgbCaption.textContent = '特效：警車閃燈';
            await sleepAbortable(135, signal);
          } else if (action.effect === 'flash') {
            if (step % 2 === 0) setSimRgb(-1, action.r, action.g, action.b);
            else setSimRgb(-1, 0, 0, 0);
            await sleepAbortable(140, signal);
          } else {
            break;
          }
          step++;
        }
        break;
      }
      case 'buzzer_beep': {
        const freq = clampInt(action.freq, 100, 4000, 880);
        const times = clampInt(action.times, 1, 20, 1);
        const onMs = clampInt(action.on_ms, 40, 2000, 120);
        const offMs = clampInt(action.off_ms, 40, 2000, 100);
        for (let i = 0; i < times; i++) {
          setSimBuzzer(`${freq} Hz`, true);
          playWebTone(freq, onMs);
          await sleepAbortable(onMs, signal);
          setSimBuzzer('靜音', false);
          if (i < times - 1) await sleepAbortable(offMs, signal);
        }
        break;
      }
      case 'play_melody': {
        const notes = action.song !== 'custom' && BUILTIN_MELODIES[action.song]
          ? BUILTIN_MELODIES[action.song].map(([freq, ms]) => ({ freq, ms }))
          : (Array.isArray(action.notes) ? action.notes : []);
        for (const n of notes) {
          const f = clampInt(n.freq, 0, 5000, 0);
          const d = clampInt(n.ms, 20, 3000, 180);
          if (f > 0) {
            setSimBuzzer(`旋律 ${f}Hz`, true);
            playWebTone(f, d);
          } else {
            setSimBuzzer('休止符', false);
          }
          await sleepAbortable(d + 25, signal);
        }
        setSimBuzzer('靜音', false);
        break;
      }
      case 'oled_text':
        setSimOled(action.lines || []);
        break;
      case 'oled_clear':
        setSimOled(['', '', '', '']);
        break;
      case 'set_relay':
        setSimRelay(Boolean(action.on));
        break;
      case 'wait':
        await sleepAbortable(clampInt(action.ms, 50, 10000, 500), signal);
        break;
      case 'all_off':
        setSimLed('all', false, 0);
        setSimRgb(-1, 0, 0, 0);
        setSimBuzzer('靜音', false);
        setSimRelay(false);
        setSimOled(['ESP32 AI', 'ALL OFF', 'READY', '']);
        break;
      default:
        break;
    }
  }

  // ===== Web Serial USB 通訊 =====
  function updateSerialStatusUI(connected) {
    if (connected) {
      if (runningCustomApp) {
        serialBadge.textContent = 'USB 執行自訂程式';
        serialBadge.className = 'pill pill-app';
      } else {
        serialBadge.textContent = 'USB ESP32 已連線';
        serialBadge.className = 'pill pill-usb';
      }
      connectUsbBtn.textContent = '中斷 ESP32';
    } else {
      runningCustomApp = false;
      serialBadge.textContent = '模擬預覽模式';
      serialBadge.className = 'pill pill-sim';
      connectUsbBtn.textContent = '連接 ESP32 (USB)';
    }
  }

  function clearCustomAppErrorCapture() {
    customAppErrorLines = [];
    if (customAppErrorTimer) {
      clearTimeout(customAppErrorTimer);
      customAppErrorTimer = null;
    }
  }

  function handleSerialLine(line) {
    appendLog('rx', line);
    try {
      const msg = JSON.parse(line);
      if (msg.event === 'ready') {
        lastReadyTs = Date.now();
        appendLog('info', `裝置就緒：${msg.board || 'EZ Start Kit+'}`);
        return;
      }
      if (msg.id && pendingSerialAcks.has(msg.id)) {
        const entry = pendingSerialAcks.get(msg.id);
        pendingSerialAcks.delete(msg.id);
        entry.resolve(msg);
      }
      return;
    } catch (_) {
      // 非 JSON 行（例如自訂程式輸出或開機訊息）
      recentBootLines.push(line);
      if (recentBootLines.length > 12) recentBootLines.shift();
    }

    if (runningCustomApp && activeCodeCardUi) {
      const isErrStart =
        line.includes('Traceback (most recent call last)') ||
        /^(SyntaxError|IndentationError|NameError|TypeError|AttributeError|ValueError|ImportError|MemoryError|OSError|RuntimeError|ZeroDivisionError|KeyError|IndexError):/.test(line);
      if (customAppErrorLines.length > 0 || isErrStart) {
        if (customAppErrorLines.length < 18) {
          customAppErrorLines.push(line);
        }
        if (customAppErrorTimer) clearTimeout(customAppErrorTimer);
        const targetCard = activeCodeCardUi;
        customAppErrorTimer = setTimeout(() => {
          const traceText = customAppErrorLines.join('\n');
          if (targetCard && traceText) {
            targetCard.showError(traceText);
          }
          customAppErrorTimer = null;
        }, 450);
      }
    }
  }

  async function startSerialReadLoop() {
    const decoder = new TextDecoderStream();
    serialReadableClosed = serialPort.readable.pipeTo(decoder.writable);
    serialReader = decoder.readable.getReader();
    try {
      while (true) {
        const { value, done } = await serialReader.read();
        if (done) break;
        if (value) {
          if (rawReplMode) {
            rawRxBuffer += value;
            continue;
          }
          serialRxBuffer += value;
          const lines = serialRxBuffer.split(/\r?\n/);
          serialRxBuffer = lines.pop() || '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed) handleSerialLine(trimmed);
          }
        }
      }
    } catch (err) {
      if (serialPort) {
        appendLog('err', `序列埠讀取中斷：${err.message || err}`);
      }
    }
  }

  async function disconnectSerial() {
    const oldPort = serialPort;
    serialPort = null;
    for (const [, pending] of pendingSerialAcks) {
      pending.reject(new Error('USB 已中斷連線'));
    }
    pendingSerialAcks.clear();

    try {
      if (serialReader) await serialReader.cancel();
    } catch (_) {}
    try {
      if (serialReadableClosed) await serialReadableClosed.catch(() => {});
    } catch (_) {}
    try {
      if (serialWriter) serialWriter.releaseLock();
    } catch (_) {}
    try {
      if (oldPort) await oldPort.close();
    } catch (_) {}

    serialReader = null;
    serialWriter = null;
    serialReadableClosed = null;
    runningCustomApp = false;
    activeCodeCardUi = null;
    clearCustomAppErrorCapture();
    updateSerialStatusUI(false);
    appendLog('info', '已中斷 ESP32 USB 連線，切回純模擬模式');
  }

  async function sendSerialCommand(payload, timeoutMs = 15000, signal = null) {
    if (!serialPort || !serialWriter) {
      throw new Error('ESP32 USB 未連線');
    }
    const id = `c${++cmdSeq}`;
    const frame = JSON.stringify({ ...payload, id });
    const encoded = new TextEncoder().encode(frame + '\n');
    const TX_CHUNK = 64;
    const effectiveTimeoutMs = timeoutMs + Math.ceil(encoded.length / TX_CHUNK) * 20;
    appendLog('tx', frame);

    const ackPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingSerialAcks.delete(id);
        reject(new Error(`指令 ${payload.type} 等待裝置回應逾時`));
      }, effectiveTimeoutMs);

      function cleanup() {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      }
      function onAbort() {
        pendingSerialAcks.delete(id);
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      pendingSerialAcks.set(id, {
        resolve: (val) => { cleanup(); resolve(val); },
        reject: (err) => { cleanup(); reject(err); },
      });
    });

    try {
      for (let offset = 0; offset < encoded.length; offset += TX_CHUNK) {
        await serialWriter.write(encoded.slice(offset, offset + TX_CHUNK));
        if (offset + TX_CHUNK < encoded.length) {
          await sleepAbortable(15, signal);
        }
      }
    } catch (writeErr) {
      const pending = pendingSerialAcks.get(id);
      if (pending) {
        pendingSerialAcks.delete(id);
        pending.reject(writeErr);
      }
    }
    return ackPromise;
  }

  async function connectSerial() {
    if (!('serial' in navigator)) {
      appendLog('err', '此瀏覽器不支援 Web Serial，請改用電腦版 Chrome 或 Edge。');
      return;
    }
    try {
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });
      serialPort = port;
      serialWriter = port.writable.getWriter();
      updateSerialStatusUI(true);
      appendLog('info', '已開啟 USB 序列埠 (115200 baud)，正在測試 ai_controller 韌體...');
      startSerialReadLoop();

      // 短暫檢查是否為 ai_controller 韌體
      try {
        const res = await sendSerialCommand({ type: 'ping' }, 2200);
        if (res && res.ok) {
          appendLog('info', `韌體握手成功：${JSON.stringify(res.data)}`);
        }
      } catch (_) {
        appendLog('err', '提醒：未收到 AI 韌體回應（可能板子目前燒的是別的程式）。請直接點上方「一鍵燒錄 AI 韌體」按鈕即可更新！');
      }
    } catch (err) {
      if (err && err.name === 'NotFoundError') return;
      appendLog('err', `USB 連線失敗：${err.message || err}`);
      await disconnectSerial();
    }
  }

  function bytesToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  async function writeSerialRaw(text) {
    if (!serialWriter) throw new Error('序列埠寫入器未開啟');
    await serialWriter.write(new TextEncoder().encode(text));
  }

  async function waitForRawPattern(pattern, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (rawRxBuffer.includes(pattern)) return;
      await sleepAbortable(25, null);
    }
    throw new Error(`等待裝置進入 ${pattern} 逾時`);
  }

  async function execRawRepl(pyCode, timeoutMs = 6000) {
    rawRxBuffer = '';
    await writeSerialRaw(pyCode + '\x04');
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const okIdx = rawRxBuffer.indexOf('OK');
      if (okIdx !== -1) {
        const tail = rawRxBuffer.slice(okIdx + 2);
        const eot1 = tail.indexOf('\x04');
        if (eot1 !== -1) {
          const eot2 = tail.indexOf('\x04', eot1 + 1);
          if (eot2 !== -1) {
            const stdoutText = tail.slice(0, eot1);
            const stderrText = tail.slice(eot1 + 1, eot2);
            if (stderrText.trim()) {
              throw new Error(`ESP32 寫入錯誤：${stderrText.trim()}`);
            }
            return stdoutText.trim();
          }
        }
      }
      await sleepAbortable(20, null);
    }
    throw new Error('ESP32 Raw REPL 執行逾時，請重新插拔 USB 再試');
  }

  async function loadFirmwareSource() {
    let fetchErr = null;
    if (location.protocol !== 'file:') {
      try {
        const fwResp = await fetch('./esp32-firmware/ai_controller.py', { cache: 'no-store' });
        if (!fwResp.ok) {
          throw new Error(`無法下載韌體檔 (${fwResp.status})`);
        }
        return await fwResp.text();
      } catch (err) {
        fetchErr = err;
      }
    }

    if (
      typeof window.ESP32_AI_FIRMWARE_SOURCE === 'string' &&
      window.ESP32_AI_FIRMWARE_SOURCE.includes('def main():')
    ) {
      appendLog('info', '已從內建韌體檔載入 ai_controller.py。');
      return window.ESP32_AI_FIRMWARE_SOURCE;
    }

    if (location.protocol === 'file:') {
      throw new Error('直接開檔（file://）模式無法讀取外部韌體檔，請改執行 run.bat 透過 http://127.0.0.1:8090/ 開啟網頁。');
    }
    throw fetchErr || new Error('無法下載韌體檔');
  }

  async function ensureSerialConnected() {
    if (!('serial' in navigator)) {
      throw new Error('此瀏覽器不支援 Web Serial，請改用電腦版 Chrome 或 Edge。');
    }
    if (serialPort && serialWriter) return;
    appendLog('info', '請在瀏覽器彈窗選擇 ESP32 的 USB COM 埠...');
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });
    serialPort = port;
    serialWriter = port.writable.getWriter();
    updateSerialStatusUI(true);
    startSerialReadLoop();
  }

  async function uploadFileViaRawRepl(filename, sourceText, onProgress) {
    if (filename !== 'main.py' && filename !== 'user_app.py') {
      throw new Error(`不允許寫入的目標檔名：${filename}`);
    }
    rawReplMode = true;
    rawRxBuffer = '';
    try {
      appendLog('info', `正在中斷 ESP32 目前程式並進入 Raw REPL 寫入 ${filename}...`);
      await writeSerialRaw('\r\x03\x03');
      await sleepAbortable(250, null);
      await writeSerialRaw('\r\x03\x03');
      await sleepAbortable(250, null);

      rawRxBuffer = '';
      await writeSerialRaw('\r\x01');
      try {
        await waitForRawPattern('raw REPL', 1600);
      } catch (_) {
        await writeSerialRaw('\r\x03\x03');
        await sleepAbortable(350, null);
        rawRxBuffer = '';
        await writeSerialRaw('\r\x01');
        await waitForRawPattern('raw REPL', 1800);
      }
      await sleepAbortable(60, null);

      const rawBytes = new TextEncoder().encode(sourceText);
      const CHUNK_SIZE = 384; // 3 的倍數，方便直接 Base64 分段寫入
      const totalChunks = Math.max(1, Math.ceil(rawBytes.length / CHUNK_SIZE));

      await execRawRepl(`import ubinascii as _b\n_f = open('${filename}', 'wb')\n`);
      for (let i = 0; i < totalChunks; i++) {
        const slice = rawBytes.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        const b64 = bytesToBase64(slice);
        if (b64) {
          await execRawRepl(`_f.write(_b.a2b_base64('${b64}'))\n`);
        }
        const pct = Math.round(((i + 1) / totalChunks) * 100);
        if (typeof onProgress === 'function') onProgress(pct);
      }
      await execRawRepl("_f.close()\nprint('UPLOAD_OK')\n");

      await writeSerialRaw('\x02'); // Ctrl+B 離開 Raw REPL
      await sleepAbortable(120, null);
      serialRxBuffer = '';
    } finally {
      rawReplMode = false;
    }
  }

  async function restoreAiControllerMode() {
    if (!serialPort || !serialWriter) {
      runningCustomApp = false;
      activeCodeCardUi = null;
      return false;
    }
    clearCustomAppErrorCapture();
    appendLog('info', '正在停止自訂程式並重啟 AI 指揮官韌體...');
    try {
      await writeSerialRaw('\r\x03\x03');
      await sleepAbortable(220, null);
      await writeSerialRaw('\r\x03\x03');
      await sleepAbortable(120, null);
      serialRxBuffer = '';
      await writeSerialRaw('\x04'); // Ctrl+D 軟重啟執行 main.py
      await sleepAbortable(1500, null);

      const pingRes = await sendSerialCommand({ type: 'ping' }, 3000);
      runningCustomApp = false;
      activeCodeCardUi = null;
      updateSerialStatusUI(true);
      setSimOled(['ESP32 AI', 'GPT-6.2-SOL', 'USB READY', '']);
      if (pingRes && pingRes.ok) {
        appendLog('info', '已恢復 AI 指揮官控板模式！');
        return true;
      }
    } catch (_) {
      runningCustomApp = false;
      activeCodeCardUi = null;
      updateSerialStatusUI(true);
    }
    appendLog('info', '已中斷自訂程式（若先前覆蓋過 main.py，請點上方「一鍵燒錄 AI 韌體」恢復控板）。');
    return false;
  }

  async function runMicroPythonOnEsp32(code, title, { persistAsMain = false, cardUi = null } = {}) {
    if (isFlashing) {
      throw new Error('正在上傳程式中，請稍候再試。');
    }
    if (!code || !String(code).trim()) {
      throw new Error('程式碼內容為空，無法執行。');
    }
    if (persistAsMain) {
      const ok = window.confirm(
        `確定要將「${title || '自訂程式'}」寫入 ESP32 的 main.py 作為開機自動執行程式嗎？\n（之後點上方「一鍵燒錄 AI 韌體」即可隨時恢復 AI 控板模式）`
      );
      if (!ok) return false;
    }

    isFlashing = true;
    flashFwBtn.disabled = true;
    connectUsbBtn.disabled = true;
    const targetFile = persistAsMain ? 'main.py' : 'user_app.py';

    try {
      await ensureSerialConnected();
      if (cardUi) cardUi.setStatus('上傳至 ESP32 0%...', 'running');
      await uploadFileViaRawRepl(targetFile, code, (pct) => {
        if (cardUi) cardUi.setStatus(`上傳至 ESP32 ${pct}%...`, 'running');
      });

      clearCustomAppErrorCapture();
      runningCustomApp = true;
      activeCodeCardUi = cardUi;
      updateSerialStatusUI(true);

      if (persistAsMain) {
        await writeSerialRaw('\x04'); // Ctrl+D 軟重啟執行新 main.py
        appendLog('info', `已寫入 main.py 並啟動「${title || '自訂程式'}」。`);
        if (cardUi) {
          cardUi.setStatus('✅ 已寫入 main.py 並開機執行！拔掉 USB 重接電源也能玩（點「一鍵燒錄 AI 韌體」可恢復控板）。', 'ok');
        }
      } else {
        await sleepAbortable(100, null);
        await writeSerialRaw("exec(open('user_app.py').read(), {'__name__': '__main__'})\r\n");
        appendLog('info', `已在 ESP32 執行「${title || 'user_app.py'}」。`);
        if (cardUi) {
          cardUi.setStatus(`✅ 已在 ESP32 執行「${title || '自訂程式'}」！請直接操作板子按鈕；按「停止並回控板」或「急停／全關」即可退出。`, 'ok');
        }
      }
      setSimOled(['CUSTOM APP', String(title || 'USER APP').slice(0, 16), 'RUNNING ON ESP32', '按急停可回控板']);
      return true;
    } catch (err) {
      if (err && err.name === 'NotFoundError') {
        appendLog('info', '已取消選擇 COM 埠。');
        if (cardUi) cardUi.setStatus('已取消選擇 COM 埠。', '');
        return false;
      }
      appendLog('err', `執行 MicroPython 失敗：${err.message || err}`);
      if (cardUi) cardUi.setStatus(`執行失敗：${err.message || err}`, 'err');
      throw err;
    } finally {
      rawReplMode = false;
      isFlashing = false;
      flashFwBtn.disabled = false;
      connectUsbBtn.disabled = false;
    }
  }

  async function flashFirmwareViaWebSerial() {
    if (isFlashing) return;
    if (!('serial' in navigator)) {
      appendLog('err', '此瀏覽器不支援 Web Serial，請改用電腦版 Chrome 或 Edge。');
      return;
    }

    const ok = window.confirm(
      '將透過 USB 把 ai_controller.py 寫入 ESP32 的 main.py（會覆蓋原本的 main.py，約需 3 秒）。\n注意：若有開 Thonny 或其他序列埠工具請先關閉。確定繼續嗎？'
    );
    if (!ok) return;

    isFlashing = true;
    flashFwBtn.disabled = true;
    connectUsbBtn.disabled = true;
    flashFwBtn.textContent = '準備燒錄...';
    let serialStage = false;

    try {
      const fwSource = await loadFirmwareSource();
      if (!fwSource.includes('def main():')) {
        throw new Error('韌體內容格式不正確');
      }

      serialStage = true;
      await ensureSerialConnected();
      await uploadFileViaRawRepl('main.py', fwSource, (pct) => {
        flashFwBtn.textContent = `燒錄中 ${pct}%`;
      });

      appendLog('info', '寫入 main.py 完成，正在重啟 ESP32...');
      flashFwBtn.textContent = '重啟驗證中...';
      const rebootStartTs = Date.now();
      recentBootLines = [];
      await writeSerialRaw('\r\x04'); // Enter + Ctrl+D 軟重啟執行新 main.py

      runningCustomApp = false;
      activeCodeCardUi = null;
      clearCustomAppErrorCapture();
      updateSerialStatusUI(true);

      // 等待 ESP32 印出 ready（最多 4.5 秒，收到立刻進入 ping）
      while (Date.now() - rebootStartTs < 4500) {
        if (lastReadyTs >= rebootStartTs) break;
        await sleepAbortable(100, null);
      }

      let pingRes = null;
      let lastPingErr = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          pingRes = await sendSerialCommand({ type: 'ping' }, 2500);
          if (pingRes && pingRes.ok) break;
        } catch (err) {
          lastPingErr = err;
          if (attempt < 3) await sleepAbortable(600, null);
        }
      }

      if (pingRes && pingRes.ok) {
        appendLog('info', `網頁一鍵燒錄成功並已連線！${JSON.stringify(pingRes.data)}`);
        appendChatMessage('ai', '已完成網頁一鍵燒錄並自動連線到你的 ESP32！現在直接輸入「讓紅燈亮五次」就能立刻控制實機。');
      } else {
        throw lastPingErr || new Error('重啟後未收到 ping 回應');
      }
    } catch (err) {
      if (err && err.name === 'NotFoundError') {
        appendLog('info', '已取消選擇 COM 埠。');
      } else {
        appendLog('err', `網頁燒錄失敗：${err.message || err}`);
        let hint = '';
        if (!serialStage) {
          hint = '提示：讀取韌體檔失敗，若你是直接雙擊 index.html 開啟，請改執行 run.bat 透過 http://127.0.0.1:8090/ 開啟。';
        } else if (String(err.message || '').includes('ping')) {
          const bootTail = recentBootLines.length ? `\nESP32 最後輸出：${recentBootLines.slice(-4).join(' | ')}` : '';
          hint = `提示：程式其實已經寫入 main.py 了，只是重啟後沒有回應 ping。請按一下 ESP32 板子上的「EN / RESET」鍵（或拔插 USB），再點上方「連接 USB」即可使用。${bootTail}`;
        } else {
          hint = '提示：請確認沒有其他軟體（如 Thonny、fps-game 網頁）同時連著這片 ESP32，若按鈕無反應可拔插 USB 再試。';
        }
        appendChatMessage('error', `網頁燒錄失敗：${err.message || err}\n${hint}`);
      }
    } finally {
      rawReplMode = false;
      isFlashing = false;
      flashFwBtn.disabled = false;
      connectUsbBtn.disabled = false;
      flashFwBtn.textContent = '一鍵燒錄 AI 韌體';
    }
  }

  flashFwBtn.addEventListener('click', flashFirmwareViaWebSerial);

  connectUsbBtn.addEventListener('click', () => {
    if (serialPort) disconnectSerial();
    else connectSerial();
  });

  if ('serial' in navigator) {
    navigator.serial.addEventListener('disconnect', (ev) => {
      if (serialPort && ev.target === serialPort) {
        disconnectSerial();
      }
    });
  }

  // ===== 執行單一動作與整批動作 =====
  function generateSimulatedSensors() {
    return {
      temp: Number((24 + Math.random() * 4).toFixed(1)),
      humidity: Math.round(52 + Math.random() * 14),
      light: Math.round(900 + Math.random() * 2100),
      pot: Math.round(1200 + Math.random() * 1800),
      btn_a: 0,
      btn_b: 0,
      simulated: true,
    };
  }

  function formatActionTag(a) {
    switch (a.type) {
      case 'set_led': return `${a.color}燈 ${a.on ? `亮(${a.brightness}%)` : '關'}`;
      case 'blink_led': return `${a.color}燈閃 ${a.times} 次`;
      case 'led_chase': return `三燈跑馬燈 ${a.rounds} 圈`;
      case 'set_rgb': return `RGB(${a.r},${a.g},${a.b})`;
      case 'rgb_effect': return `RGB特效:${a.effect}`;
      case 'buzzer_beep': return `嗶 ${a.times} 聲 (${a.freq}Hz)`;
      case 'play_melody': return `旋律:${a.song}`;
      case 'oled_text': return `OLED:${(a.lines || []).filter(Boolean).join('/')}`;
      case 'oled_clear': return '清除OLED';
      case 'set_relay': return `繼電器:${a.on ? '開' : '關'}`;
      case 'read_sensors': return '讀取感測器';
      case 'wait': return `等待 ${a.ms}ms`;
      case 'all_off': return '全部關閉';
      case 'run_micropython': return `MicroPython:${a.title || '自訂程式'}`;
      default: return a.type;
    }
  }

  function estimateActionTimeoutMs(action) {
    let estimated = 1000;
    switch (action.type) {
      case 'blink_led': {
        const times = clampInt(action.times, 1, 30, 3);
        const onMs = clampInt(action.on_ms, 50, 3000, 260);
        const offMs = clampInt(action.off_ms, 50, 3000, 220);
        estimated = times * (onMs + offMs);
        break;
      }
      case 'led_chase': {
        const rounds = clampInt(action.rounds, 1, 15, 3);
        const stepMs = clampInt(action.step_ms, 60, 1000, 150);
        estimated = rounds * 3 * stepMs;
        break;
      }
      case 'rgb_effect':
        estimated = clampInt(action.duration_ms, 300, 10000, 2500);
        break;
      case 'buzzer_beep': {
        const times = clampInt(action.times, 1, 20, 1);
        const onMs = clampInt(action.on_ms, 40, 2000, 120);
        const offMs = clampInt(action.off_ms, 40, 2000, 100);
        estimated = times * (onMs + offMs);
        break;
      }
      case 'play_melody': {
        const notes = action.song !== 'custom' && BUILTIN_MELODIES[action.song]
          ? BUILTIN_MELODIES[action.song].map(([freq, ms]) => ({ freq, ms }))
          : (Array.isArray(action.notes) ? action.notes : []);
        estimated = notes.reduce((sum, n) => sum + clampInt(n && n.ms, 20, 3000, 180) + 45, 0);
        break;
      }
      case 'wait':
        estimated = clampInt(action.ms, 50, 10000, 500);
        break;
      default:
        estimated = (action.duration_ms || 0);
        break;
    }
    return Math.max(8000, estimated + 5000);
  }

  async function executeSingleAction(action, signal) {
    if (action.type === 'read_sensors') {
      let sensorData = null;
      if (serialPort) {
        const res = await sendSerialCommand({ type: 'read_sensors' }, 4000, signal);
        sensorData = res && res.data ? res.data : generateSimulatedSensors();
      } else {
        appendLog('tx', `${JSON.stringify(action)} [模擬]`);
        await sleepAbortable(180, signal);
        sensorData = generateSimulatedSensors();
        appendLog('rx', `${JSON.stringify({ ok: true, type: 'read_sensors', data: sensorData })} [模擬]`);
      }
      updateTelemetryUI(sensorData);
      return sensorData;
    }

    if (serialPort) {
      // USB 實機模式：同時送出 JSON 給 ESP32，並在前端鏡像同步動畫
      if (
        action.type === 'play_melody' &&
        action.song === 'custom' &&
        Array.isArray(action.notes) &&
        action.notes.length > 16
      ) {
        const MAX_NOTES_PER_CMD = 16;
        for (let i = 0; i < action.notes.length; i += MAX_NOTES_PER_CMD) {
          const subAction = {
            type: 'play_melody',
            song: 'custom',
            notes: action.notes.slice(i, i + MAX_NOTES_PER_CMD),
          };
          const timeout = estimateActionTimeoutMs(subAction);
          await Promise.all([
            sendSerialCommand(subAction, timeout, signal),
            animateMirrorAction(subAction, signal),
          ]);
        }
      } else {
        const timeout = estimateActionTimeoutMs(action);
        await Promise.all([
          sendSerialCommand(action, timeout, signal),
          animateMirrorAction(action, signal),
        ]);
      }
    } else {
      appendLog('tx', `${JSON.stringify(action)} [模擬]`);
      await animateMirrorAction(action, signal);
    }
    return null;
  }

  async function executeActionList(actions, tagEls, signal, codeCards = []) {
    let lastSensorData = null;
    let codeCardIdx = 0;
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      const tag = tagEls[i];
      if (tag) tag.classList.add('is-running');

      if (action.type === 'run_micropython') {
        const cardUi = codeCards[codeCardIdx++] || null;
        if (serialPort) {
          await runMicroPythonOnEsp32(action.code, action.title, { persistAsMain: false, cardUi });
        } else if (cardUi) {
          cardUi.setStatus('未連接 ESP32：請先點右上角連接 USB，再按「▶ 在 ESP32 執行」即可開玩！', '');
        }
      } else {
        if (serialPort && runningCustomApp) {
          await restoreAiControllerMode();
        }
        const data = await executeSingleAction(action, signal);
        if (data) lastSensorData = data;
      }

      if (tag) {
        tag.classList.remove('is-running');
        tag.classList.add('is-done');
      }
    }
    return lastSensorData;
  }

  async function emergencyStopAll() {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    setSimLed('all', false, 0);
    setSimRgb(-1, 0, 0, 0);
    setSimBuzzer('靜音', false);
    setSimRelay(false);
    setSimOled(['ESP32 AI', 'ALL OFF', 'READY', '']);

    if (serialPort && serialWriter) {
      if (runningCustomApp) {
        await restoreAiControllerMode();
        return;
      }
      try {
        const frame = JSON.stringify({ id: `stop_${++cmdSeq}`, type: 'all_off' }) + '\n';
        appendLog('tx', frame.trim());
        await serialWriter.write(new TextEncoder().encode(frame));
      } catch (err) {
        appendLog('err', `急停送出失敗：${err.message || err}`);
      }
    } else {
      appendLog('info', '已執行模擬急停：所有硬體狀態已歸零');
    }
  }

  stopAllBtn.addEventListener('click', emergencyStopAll);

  readSensorsBtn.addEventListener('click', async () => {
    try {
      const data = await executeSingleAction({ type: 'read_sensors' }, null);
      if (data) {
        appendLog('info', `感測器更新：溫度=${data.temp}°C 濕度=${data.humidity}% 光線=${data.light} 旋鈕=${data.pot}`);
      }
    } catch (err) {
      appendLog('err', `讀取感測器失敗：${err.message || err}`);
    }
  });

  clearLogBtn.addEventListener('click', () => {
    serialLog.textContent = '';
  });

  // ===== OpenAI gpt-6.2-sol API 呼叫 =====
  function extractResponsesOutputText(data) {
    if (data && typeof data.output_text === 'string' && data.output_text.trim()) {
      return data.output_text.trim();
    }
    if (data && Array.isArray(data.output)) {
      for (const item of data.output) {
        if (item && item.type === 'message' && Array.isArray(item.content)) {
          for (const part of item.content) {
            if (part && (part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string') {
              return part.text.trim();
            }
          }
        }
      }
    }
    throw new Error('模型回應格式異常，找不到 output_text');
  }

  async function callGpt62Sol(messagesForInput) {
    const { apiKey, model, baseUrl } = getSettings();
    if (!apiKey) {
      throw new Error('尚未設定 OpenAI API Key，請先點右上角「設定 API Key」。');
    }

    const devPrompt = chatMode === 'code'
      ? `${DEVELOPER_PROMPT}\n\n【目前為寫程式模式】請一律使用 run_micropython 撰寫完整可執行的 MicroPython 程式來滿足使用者需求，不要改用一般單次硬體指令。`
      : DEVELOPER_PROMPT;

    const requestBody = {
      model,
      input: [
        { role: 'developer', content: devPrompt },
        ...messagesForInput,
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'esp32_action_plan',
          strict: true,
          schema: ACTION_PLAN_SCHEMA,
        },
      },
    };

    const endpoint = proxyAvailable ? '/api/openai' : `${baseUrl}/responses`;
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };
    if (proxyAvailable) {
      headers['X-OpenAI-Base-URL'] = baseUrl;
    }

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const detail = data?.error?.message || `HTTP ${resp.status}`;
      throw new Error(`OpenAI API 錯誤 (${resp.status})：${detail}`);
    }

    const rawJson = extractResponsesOutputText(data);
    return JSON.parse(rawJson);
  }

  // ===== 對話渲染與提交 =====
  function createCodeCardElement(action) {
    const codeText = String(action.code || '');
    const titleText = String(action.title || '自訂 MicroPython 程式');
    const summaryText = String(action.summary || '');
    const lineCount = codeText ? codeText.split(/\r?\n/).length : 0;

    const wrap = document.createElement('div');
    wrap.className = 'code-card';

    const head = document.createElement('div');
    head.className = 'code-card-head';
    const titleEl = document.createElement('span');
    titleEl.className = 'code-card-title';
    titleEl.textContent = `🐍 ${titleText}`;
    const badgeEl = document.createElement('span');
    badgeEl.className = 'action-tag';
    badgeEl.textContent = 'MicroPython';
    head.appendChild(titleEl);
    head.appendChild(badgeEl);
    wrap.appendChild(head);

    if (summaryText) {
      const sumEl = document.createElement('div');
      sumEl.className = 'code-card-summary';
      sumEl.textContent = summaryText;
      wrap.appendChild(sumEl);
    }

    const details = document.createElement('details');
    details.className = 'code-card-details';
    details.open = true;
    const summaryToggle = document.createElement('summary');
    summaryToggle.textContent = `檢視 MicroPython 程式碼（${lineCount} 行）`;
    const pre = document.createElement('pre');
    pre.className = 'code-card-pre';
    const codeEl = document.createElement('code');
    codeEl.textContent = codeText;
    pre.appendChild(codeEl);
    details.appendChild(summaryToggle);
    details.appendChild(pre);
    wrap.appendChild(details);

    const btnRow = document.createElement('div');
    btnRow.className = 'code-card-actions';

    const runBtn = document.createElement('button');
    runBtn.type = 'button';
    runBtn.className = 'btn btn-small btn-primary';
    runBtn.textContent = '▶ 在 ESP32 執行';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn btn-small btn-warn';
    saveBtn.textContent = '💾 寫入開機執行 (main.py)';

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'btn btn-small btn-danger';
    stopBtn.textContent = '⏹ 停止並回控板';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-small';
    copyBtn.textContent = '📋 複製程式碼';

    btnRow.appendChild(runBtn);
    btnRow.appendChild(saveBtn);
    btnRow.appendChild(stopBtn);
    btnRow.appendChild(copyBtn);
    wrap.appendChild(btnRow);

    const statusEl = document.createElement('div');
    statusEl.className = 'code-card-status';
    statusEl.textContent = '準備就緒，可直接在 ESP32 執行。';
    wrap.appendChild(statusEl);

    const errBox = document.createElement('div');
    errBox.className = 'code-card-err';
    errBox.hidden = true;
    const errTextEl = document.createElement('div');
    const fixBtn = document.createElement('button');
    fixBtn.type = 'button';
    fixBtn.className = 'btn btn-small btn-primary';
    fixBtn.style.marginTop = '8px';
    fixBtn.textContent = '🔧 讓 AI 自動修復';
    errBox.appendChild(errTextEl);
    errBox.appendChild(fixBtn);
    wrap.appendChild(errBox);

    let lastTrace = '';
    const cardUi = {
      el: wrap,
      setStatus(msg, tone = '') {
        statusEl.textContent = msg;
        statusEl.className = `code-card-status${tone ? ` is-${tone}` : ''}`;
      },
      showError(trace) {
        lastTrace = trace;
        errTextEl.textContent = `ESP32 執行發生錯誤：\n${trace}`;
        errBox.hidden = false;
        cardUi.setStatus('程式執行發生錯誤，可點下方「讓 AI 自動修復」。', 'err');
      },
      clearError() {
        lastTrace = '';
        errTextEl.textContent = '';
        errBox.hidden = true;
      },
    };

    runBtn.addEventListener('click', async () => {
      cardUi.clearError();
      try {
        await runMicroPythonOnEsp32(codeText, titleText, { persistAsMain: false, cardUi });
      } catch (err) {
        cardUi.setStatus(`執行失敗：${err.message || err}`, 'err');
      }
    });

    saveBtn.addEventListener('click', async () => {
      cardUi.clearError();
      try {
        await runMicroPythonOnEsp32(codeText, titleText, { persistAsMain: true, cardUi });
      } catch (err) {
        cardUi.setStatus(`寫入失敗：${err.message || err}`, 'err');
      }
    });

    stopBtn.addEventListener('click', async () => {
      cardUi.setStatus('正在停止並切回 AI 控板模式...', 'running');
      await restoreAiControllerMode();
      cardUi.setStatus('已停止並切回 AI 控板模式。', '');
    });

    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(codeText);
        copyBtn.textContent = '已複製！';
        setTimeout(() => { copyBtn.textContent = '📋 複製程式碼'; }, 1400);
      } catch (_) {
        cardUi.setStatus('複製失敗，請手動展開程式碼框選複製。', 'err');
      }
    });

    fixBtn.addEventListener('click', () => {
      if (isBusy || !lastTrace) return;
      submitNaturalCommand(
        `剛剛這份 MicroPython 程式「${titleText}」在 ESP32 執行時發生以下錯誤，請修正並重新輸出完整可執行的 run_micropython 程式碼：\n${lastTrace}`
      );
    });

    return cardUi;
  }

  function appendChatMessage(role, text, actions = []) {
    const card = document.createElement('article');
    card.className = `msg ${role === 'user' ? 'msg-user' : role === 'error' ? 'msg-err' : 'msg-ai'}`;

    const roleEl = document.createElement('div');
    roleEl.className = 'msg-role';
    roleEl.textContent = role === 'user' ? '你' : role === 'error' ? '系統錯誤' : `AI 指揮官 (${getSettings().model})`;
    card.appendChild(roleEl);

    const textEl = document.createElement('div');
    textEl.className = 'msg-text';
    textEl.textContent = text;
    card.appendChild(textEl);

    const tagEls = [];
    const codeCards = [];
    if (actions.length > 0) {
      const box = document.createElement('div');
      box.className = 'msg-actions';
      for (const a of actions) {
        const tag = document.createElement('span');
        tag.className = 'action-tag';
        tag.textContent = formatActionTag(a);
        box.appendChild(tag);
        tagEls.push(tag);
      }
      card.appendChild(box);

      for (const a of actions) {
        if (a && a.type === 'run_micropython') {
          const cardUi = createCodeCardElement(a);
          card.appendChild(cardUi.el);
          codeCards.push(cardUi);
        }
      }
    }

    chatMessages.appendChild(card);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return { card, textEl, tagEls, codeCards };
  }

  function setBusyState(busy, hintText = '') {
    isBusy = busy;
    sendBtn.disabled = busy;
    sendBtn.textContent = busy ? '執行中...' : '送出執行';
    if (hintText) composerHint.textContent = hintText;
  }

  async function submitNaturalCommand(rawText) {
    const prompt = rawText.trim();
    if (!prompt || isBusy) return;

    const { apiKey } = getSettings();
    if (!apiKey) {
      appendChatMessage('error', '請先點右上角「設定 API Key」，貼入你的 OpenAI API Key 才能呼叫 gpt-6.2-sol。');
      settingsDialog.showModal();
      return;
    }

    appendChatMessage('user', prompt);
    chatInput.value = '';
    setBusyState(true, '正在請 gpt-6.2-sol 翻譯並安排硬體指令...');

    activeAbortController = new AbortController();
    const signal = activeAbortController.signal;

    try {
      const recent = conversationHistory.slice(-8);
      const turnInput = [...recent, { role: 'user', content: prompt }];

      let plan = await callGpt62Sol(turnInput);
      let actions = Array.isArray(plan.actions) ? plan.actions : [];
      let uiMsg = appendChatMessage('ai', plan.reply || '正在執行指令...', actions);

      setBusyState(true, actions.length ? `正在依序執行 ${actions.length} 個硬體動作...` : '完成回覆');
      const sensorData = await executeActionList(actions, uiMsg.tagEls, signal, uiMsg.codeCards);

      // 若模型要求根據真實感測器讀數進行後續判斷（最多追問 1 輪防呆）
      if (plan.need_sensor_followup && sensorData) {
        setBusyState(true, '已取得感測器數值，正由 gpt-6.2-sol 決定後續動作...');
        const followupMsg = `真實感測器讀數回傳：${JSON.stringify(sensorData)}。請直接根據這些數值回答使用者，並執行必要的後續硬體動作（此次請勿再呼叫 read_sensors，且 need_sensor_followup 請設為 false）。`;
        const round2Input = [
          ...turnInput,
          { role: 'assistant', content: plan.reply || '我先讀取感測器數值。' },
          { role: 'user', content: followupMsg },
        ];
        const plan2 = await callGpt62Sol(round2Input);
        const actions2 = Array.isArray(plan2.actions) ? plan2.actions : [];
        const uiMsg2 = appendChatMessage('ai', plan2.reply || '已完成判斷並執行。', actions2);
        await executeActionList(actions2, uiMsg2.tagEls, signal, uiMsg2.codeCards);
        conversationHistory.push({ role: 'user', content: prompt });
        conversationHistory.push({ role: 'assistant', content: plan2.reply || '' });
      } else {
        const mpAction = actions.find((a) => a && a.type === 'run_micropython');
        const historyAssistantText = mpAction
          ? `${plan.reply || ''}\n\n[已產生 MicroPython 程式：${mpAction.title}]\n\`\`\`python\n${String(mpAction.code || '').slice(0, 8000)}\n\`\`\``
          : (plan.reply || '');
        conversationHistory.push({ role: 'user', content: prompt });
        conversationHistory.push({ role: 'assistant', content: historyAssistantText });
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        appendChatMessage('ai', '已收到急停指令，所有動作已立即中止。');
      } else {
        appendChatMessage('error', err.message || String(err));
      }
    } finally {
      activeAbortController = null;
      const defaultHint = chatMode === 'code'
        ? '寫程式模式：直接描述想製作的遊戲或 ESP32 程式，AI 會寫好 MicroPython 並送上板子執行。'
        : '按 Enter 送出，Shift+Enter 換行。未接實機時會先在左側模擬板演示。';
      setBusyState(false, defaultHint);
      chatInput.focus();
    }
  }

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!chatInput.value.trim()) {
      chatInput.setCustomValidity('請先輸入想對 ESP32 說的指令');
      chatInput.reportValidity();
      return;
    }
    chatInput.setCustomValidity('');
    submitNaturalCommand(chatInput.value);
  });

  chatInput.addEventListener('input', () => {
    chatInput.setCustomValidity('');
  });

  // IME 組字安全送出（注音／日文選字按 Enter 絕不誤送出）
  chatInput.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      chatForm.requestSubmit();
    }
  });

  if (chatModeSwitch) {
    chatModeSwitch.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn || isBusy) return;
      chatMode = btn.dataset.mode === 'code' ? 'code' : 'auto';
      for (const b of chatModeSwitch.querySelectorAll('button[data-mode]')) {
        const active = b.dataset.mode === chatMode;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      }
      composerHint.textContent = chatMode === 'code'
        ? '寫程式模式：直接描述想製作的遊戲或 ESP32 程式，AI 會寫好 MicroPython 並送上板子執行。'
        : '智慧自動模式：簡單指令直接控板；要求遊戲或迴圈程式時自動寫 MicroPython 上板執行。';
    });
  }

  quickChips.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-prompt]');
    if (!btn || isBusy) return;
    submitNaturalCommand(btn.dataset.prompt);
  });

  clearChatBtn.addEventListener('click', () => {
    conversationHistory = [];
    chatMessages.textContent = '';
    appendChatMessage('ai', '對話已重設。你可以直接用中文告訴我想讓 ESP32 做什麼，例如：「讓紅燈亮五次」。');
  });

  // 語音輸入（Web Speech API）
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let speechRec = null;
  if (!SpeechRec) {
    voiceBtn.disabled = true;
    voiceBtn.title = '此瀏覽器不支援 Web Speech 語音輸入';
  } else {
    voiceBtn.addEventListener('click', () => {
      if (speechRec) {
        speechRec.stop();
        return;
      }
      speechRec = new SpeechRec();
      speechRec.lang = 'zh-TW';
      speechRec.interimResults = false;
      speechRec.maxAlternatives = 1;
      voiceBtn.textContent = '聆聽中...';
      voiceBtn.classList.add('btn-danger');
      speechRec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          chatInput.value = transcript;
          submitNaturalCommand(transcript);
        }
      };
      speechRec.onerror = (ev) => {
        appendLog('err', `語音辨識錯誤：${ev.error}`);
      };
      speechRec.onend = () => {
        speechRec = null;
        voiceBtn.textContent = '語音';
        voiceBtn.classList.remove('btn-danger');
      };
      speechRec.start();
    });
  }

  // ===== 設定 Modal 互動（Modern Web Guidance 規範） =====
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    openSettingsBtn.addEventListener('click', () => {
      settingsDialog.showModal();
    });
  }

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    settingsDialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, settingsDialog); });
    settingsDialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, settingsDialog)) settingsDialog.close('cancel');
    });
  }

  function populateSettingsModal() {
    const s = getSettings();
    apiKeyInput.value = s.apiKey;
    modelInput.value = s.model;
    baseUrlInput.value = s.baseUrl;
    settingsError.textContent = '';
    apiKeyInput.setAttribute('aria-invalid', 'false');
  }

  openSettingsBtn.addEventListener('click', populateSettingsModal);
  settingsCloseX.addEventListener('click', () => settingsDialog.close('cancel'));
  settingsCancelBtn.addEventListener('click', () => settingsDialog.close('cancel'));

  settingsDialog.addEventListener('close', () => {
    if (settingsDialog.returnValue === 'save') {
      refreshSettingsUI();
    }
    settingsDialog.returnValue = '';
  });

  toggleKeyVis.addEventListener('click', () => {
    const isHidden = apiKeyInput.type === 'password';
    apiKeyInput.type = isHidden ? 'text' : 'password';
    toggleKeyVis.setAttribute('aria-pressed', String(isHidden));
    toggleKeyVis.textContent = isHidden ? '隱藏' : '顯示';
  });

  for (const btn of document.querySelectorAll('.model-preset')) {
    btn.addEventListener('click', () => {
      modelInput.value = btn.dataset.model;
    });
  }

  settingsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = apiKeyInput.value.trim();
    const model = modelInput.value.trim() || DEFAULT_MODEL;
    const baseUrl = baseUrlInput.value.trim().replace(/\/+$/, '') || DEFAULT_BASE_URL;

    if (!key) {
      settingsError.textContent = '請填入有效的 OpenAI API Key。';
      apiKeyInput.setAttribute('aria-invalid', 'true');
      apiKeyInput.focus();
      return;
    }
    try {
      const u = new URL(baseUrl);
      if (u.protocol !== 'https:' && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
        throw new Error('bad protocol');
      }
    } catch (_) {
      settingsError.textContent = 'API Base URL 格式不正確（需為 https:// 或本機 localhost）。';
      baseUrlInput.focus();
      return;
    }

    localStorage.setItem(STORAGE_KEY_API, key);
    localStorage.setItem(STORAGE_KEY_MODEL, model);
    localStorage.setItem(STORAGE_KEY_BASE_URL, baseUrl);
    settingsError.textContent = '';
    apiKeyInput.setAttribute('aria-invalid', 'false');
    settingsDialog.close('save');
  });

  // ===== 初始化 =====
  async function checkLocalProxy() {
    if (location.protocol === 'file:') {
      proxyBadge.textContent = '直接開檔 (無本機代理)';
      proxyBadge.className = 'pill pill-warn';
      return;
    }
    try {
      const r = await fetch('/api/health', { cache: 'no-store' });
      if (r.ok) {
        const data = await r.json();
        if (data && data.proxy) {
          proxyAvailable = true;
          proxyBadge.textContent = '本機 API 代理就緒';
          proxyBadge.className = 'pill pill-ok';
          return;
        }
      }
    } catch (_) {}
    proxyBadge.textContent = '直連 OpenAI API';
    proxyBadge.className = 'pill pill-warn';
  }

  refreshSettingsUI();
  checkLocalProxy();
  appendChatMessage(
    'ai',
    '目前預設模型為 gpt-6.2-sol。\n1. 先點右上角「設定 API Key」填入你的 OpenAI 金鑰。\n2. 還沒接板子也可直接輸入「讓紅燈亮五次」，左側模擬板會跟著動作。\n3. 接上 ESP32 後點「一鍵燒錄 AI 韌體」就能透過瀏覽器寫入並連線。\n4. 要做小恐龍或反應測試這類互動小遊戲，點上方帶 PY 標記的範例或直接提出要求即可。'
  );
})();
