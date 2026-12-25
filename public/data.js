// FRC 10034 Gammaland 官網內容資料
// 這個檔案放網站上會變動的內容（公告、贊助商、機器人規格、照片）。改完存檔、重新整理網頁就會更新。
// 欄位說明：
//   news      公告：{ id, title, date(YYYY-MM-DD), summary, content }
//   sponsors  贊助商：{ name, logo(圖片路徑), url(官網，可省略), tier(partner|silver|platinum|chief|undecided), amount(贊助金額，數字，NT$，可省略) }；目前是空的
//             首頁排序：amount 由大到小；沒有 amount 的依 tier（chief > platinum > silver > partner），再依名稱。最大的 5 個顯示在首頁大格，其餘按「展開更多」。
//             Logo 需取得贊助商同意後才可放入；圖片放 public/img/，這裡只寫路徑。
//   gallery   照片：{ id, title, category(competition|outreach|build|team), url(圖片路徑), description }
//   robotSpecs 機器人規格（details 是規格表的每一列）
// 注意：照片請放到 public/img/，這裡只寫路徑，不要再把圖片轉成文字貼進來（會讓檔案變很大）。

window.GammalandDefaultData = {
  "teamInfo": {
    "name": "Gammaland",
    "number": "10034",
    "motto": "以冰之志，鑄鋼鐵之心。 (With the will of ice, forging hearts of steel.)",
    "foundedYear": "2024",
    "aboutText": "我們是 FRC 10034 宜蘭聯隊 Gammaland！成立於 2024 年 6 月，我們以象徵團結與適應力的企鵝為吉祥物，致力於推廣 STEAM 教育，並在 FRC 賽事中挑戰卓越的工程設計。我們是東台灣第一支 FRC 隊伍，目前與羅東高工共同組成聯隊，團隊分為行政、機構、程式、公關四組，透過跨領域的合作，學習團隊合作、解決問題與創新思維。",
    "location": "台灣 (Taiwan)",
    "socialLinks": {
      "instagram": "https://www.instagram.com/frc_10034",
      "facebook": "https://www.facebook.com/share/1EREhLA9EA/",
      "youtube": "https://youtube.com/@gammaland1003",
      "github": "https://github.com/frc10034",
      "email": "gammaland10034@gmail.com"
    }
  },
  "sponsors": [],
  "news": [
    {
      "id": "news-1",
      "title": "Gammaland 官方網站正式上線！",
      "date": "2026-06-04",
      "summary": "經過團隊成員的努力，我們的官方網站今天正式開張囉！未來所有的活動紀錄、機器人技術細節及贊助資訊都將在此更新。",
      "content": "大家好！我們是 FRC 10034 Gammaland。我們的官方網站正式上線了。在這個網站中，您可以了解到我們的隊伍歷史、目前的團員組成、我們引以為傲的機器人設計以及我們的合作夥伴。感謝所有支持我們的學校、家長與贊助商！"
    }
  ],
  "teamMembers": [],
  "robotSpecs": {
    "name": "Glacier King (冰川之王)",
    "year": "2026",
    "description": "針對今年賽季設計的全新高效率機器人。Glacier King 配備了先進的 4 輪獨立轉向 Swerve 傳動系統，能以極快的速度在場地中穿梭，並搭載了精密控制的進收料與雙角度發射機構，能精準將遊戲物件射入目標區。",
    "image": "robot_main.jpg",
    "model": "",
    "notes": ["東台灣第一支 FRC 隊伍所打造的機器人", "與羅東高工共同組成聯隊參賽"],
    "products": [
      { "id": "glacier-king", "main": true, "name": "Glacier King（冰川之王）", "year": "2026", "tagline": "把穩定、速度與精準，裝進一台 118 lbs 的鋼鐵企鵝。" }
    ],
    "cadLink": "https://cad.onshape.com/documents/example",
    "codeLink": "https://github.com/frc10034/GlacierKing",
    "details": [
      {
        "label": "傳動系統 (Drivetrain)",
        "value": "MK4i Swerve Drive (4輪獨立轉向)"
      },
      {
        "label": "馬達配置 (Motors)",
        "value": "Kraken X60 (傳動) + Falcon 500 (轉向/機構)"
      },
      {
        "label": "感測器 (Sensors)",
        "value": "Limelight 3 (視覺追蹤) + Pigeon 2.0 (陀螺儀)"
      },
      {
        "label": "重量 (Weight)",
        "value": "118 lbs (約 53.5 公斤)"
      },
      {
        "label": "尺寸 (Dimensions)",
        "value": "28\" x 28\" x 32\" (未展開狀態)"
      },
      {
        "label": "主要機制 (Mechanisms)",
        "value": "雙馬達同軸射擊器、氣動雙關節進料器、伸縮式攀爬鉤"
      }
    ]
  },
  "gallery": [
    {
      "id": "gal-1",
      "title": "機器人底盤與射擊器組裝",
      "category": "build",
      "url": "img/gallery-1.jpg",
      "description": "Swerve 底盤與射擊器組裝測試中。"
    }
  ]
};

// 取得網站資料（舊站會讀瀏覽器暫存，現在改成直接用上面的內容，避免畫面和檔案不一致）
window.getGammalandData = function () {
  return window.GammalandDefaultData;
};
