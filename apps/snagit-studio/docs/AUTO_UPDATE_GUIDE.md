# คู่มือและสถาปัตยกรรมระบบ Auto-Update สำหรับ Snagit Studio
> แนวทางสำหรับให้เพื่อนใช้งานโปรแกรมและรับอัปเดตเวอร์ชันใหม่ได้ทันที โดยไม่ต้องดาวน์โหลดหรือติดตั้งโปรแกรมใหม่ทั้งหมด

---

## 📌 สารบัญ
1. [โครงสร้างของโปรแกรม Electron (ทำไมถึงอัปเดตได้โดยไม่ต้องลงใหม่)](#1-โครงสร้างของโปรแกรม-electron)
2. [วิธีที่ 1: In-App Hot-Patch Updater (แนะนำที่สุดสำหรับส่งให้เพื่อน)](#2-วิธีที่-1-in-app-hot-patch-updater-แนะนำที่สุด)
3. [วิธีที่ 2: ใช้ electron-updater + GitHub Releases (มาตรฐาน Production)](#3-วิธีที่-2-ใช้-electron-updater--github-releases)
4. [วิธีที่ 3: Hybrid Web Engine (ไม่ต้องอัปเดตเลย รันโค้ดสดจาก Web)](#4-วิธีที่-3-hybrid-web-engine)
5. [ตารางเปรียบเทียบแต่ละวิธี](#5-ตารางเปรียบเทียบแต่ละวิธี)
6. [ขั้นตอนเริ่มต้นทำจริงแบบง่ายที่สุด (Action Plan)](#6-ขั้นตอนเริ่มต้นทำจริงแบบง่ายที่สุด)

---

## 1. โครงสร้างของโปรแกรม Electron
เมื่อเรา Build โปรแกรม Electron ออกมาเป็นโฟลเดอร์ เช่น `dist/SnagitStudio-win32-x64/` (ขนาด ~150-180 MB) ไฟล์ทั้งหมดจะแบ่งออกเป็น 2 ส่วนหลัก:

```
SnagitStudio-win32-x64/
├── SnagitStudio.exe           <-- [Native Shell] (~150MB ไม่ค่อยมีการเปลี่ยนแปลง)
├── ffmpeg.dll, chrome.dll     <-- [Chromium Runtime]
└── resources/
    └── app/                   <-- [Application Code] (ขนาดเพียง ~1-3 MB เท่านั้น!)
        ├── index.html
        ├── main.js
        ├── src/
        │   ├── app.js
        │   ├── editor.js
        │   ├── tools.js
        │   └── combiner.js
        └── package.json
```

💡 **จุดสำคัญ:** ทุกครั้งที่เราแก้ไขบั๊ก ปรับหน้าตา UI หรือเพิ่มฟีเจอร์ใหม่ **สิ่งที่มีการเปลี่ยนแปลงจริง ๆ มีเพียงไฟล์ใน `resources/app/` ซึ่งมีขนาดเพียง 1–3 MB เท่านั้น!** เราจึงไม่จำเป็นต้องให้เพื่อนโหลดไฟล์ 150 MB ใหม่อีกต่อไป

---

## 2. วิธีที่ 1: In-App Hot-Patch Updater (แนะนำที่สุด)

### 💡 หลักการทำงาน
1. เราเปิด **GitHub Repository (Public หรือ Private)** แล้วสร้างโฟลเดอร์สำหรับตรวจเช็คเวอร์ชัน
2. มีไฟล์ `version.json` โฮสต์อยู่บน GitHub (Raw URL) เช่น:
   ```json
   {
     "version": "1.1.0",
     "releaseDate": "2026-11-02",
     "downloadUrl": "https://github.com/your-username/snagit-studio/releases/download/v1.1.0/app-update.zip",
     "changelog": [
       "ปรับปรุง Callout ให้ลากชี้และปรับหางได้อิสระแบบ Snagit แท้",
       "เพิ่มฟังก์ชันกด Spacebar ค้างเพื่อเลื่อนหน้าจอ (Hand Tool)",
       "แก้ไขบั๊กสระภาษาไทยล้นกล่องข้อความ"
     ]
   }
   ```
3. เมื่อเพื่อนเปิดโปรแกรม (หรือกดปุ่ม "ตรวจหาอัปเดต"):
   - โปรแกรมจะเทียบเลขเวอร์ชันปัจจุบันใน `package.json` กับ `version.json` บนเซิร์ฟเวอร์
   - หากมีเวอร์ชันใหม่ จะแสดง Modal Popup สวยงามพร้อมแสดง Changelog รายการสิ่งที่อัปเดต
   - เมื่อเพื่อนกดปุ่ม **"อัปเดตทันที"**:
     1. โปรแกรมดาวน์โหลดไฟล์ `app-update.zip` (ขนาด ~2 MB) ลงโฟลเดอร์ Temp
     2. แตกไฟล์ทับโฟลเดอร์ `resources/app/`
     3. รันคำสั่ง `app.relaunch()` แล้ว `app.exit(0)`
     4. โปรแกรมจะเปิดขึ้นมาใหม่เป็นเวอร์ชันล่าสุดภายในเวลา 2–3 วินาที!

### 💻 ตัวอย่างโค้ด (Main Process: `main.js`)
```javascript
const { app, ipcMain } = require('electron');
const https = require('https');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const CHECK_UPDATE_URL = 'https://raw.githubusercontent.com/yourname/myprogram/main/version.json';

// ตรวจสอบเวอร์ชันใหม่
ipcMain.handle('check-for-update', async () => {
  try {
    const res = await fetch(CHECK_UPDATE_URL);
    const data = await res.json();
    const currentVersion = app.getVersion();
    
    // เปรียบเทียบเวอร์ชัน
    if (data.version !== currentVersion) {
      return { hasUpdate: true, ...data, currentVersion };
    }
    return { hasUpdate: false, currentVersion };
  } catch (err) {
    return { hasUpdate: false, error: err.message };
  }
});

// ดาวน์โหลดและแตกไฟล์อัปเดต
ipcMain.handle('apply-update', async (event, downloadUrl) => {
  const tempZipPath = path.join(app.getPath('temp'), 'update.zip');
  const appPath = path.join(process.resourcesPath, 'app');

  // ดาวน์โหลดไฟล์ zip
  await downloadFile(downloadUrl, tempZipPath);

  // แตกไฟล์ทับ resources/app
  const zip = new AdmZip(tempZipPath);
  zip.extractAllTo(appPath, true);

  // รีสตาร์ตเข้าเวอร์ชันใหม่
  app.relaunch();
  app.exit(0);
});
```

---

## 3. วิธีที่ 2: ใช้ electron-updater + GitHub Releases (มาตรฐาน Production)

### 💡 หลักการทำงาน
ใช้ไลบรารีมาตรฐานของ Electron Ecosystem (`electron-updater` ร่วมกับ `electron-builder`)
- **ข้อดี:** ปลอดภัย มีระบบตรวจ Checksum ของไฟล์, รองรับ Differential Update (ดาวน์โหลดเฉพาะไบนารีส่วนต่าง), มีระบบสร้างตัวติดตั้ง Installer อัตโนมัติ
- **การทำงาน:**
  1. ติดตั้งแพ็กเกจ: `npm install electron-updater`
  2. ตั้งค่า `package.json`:
     ```json
     "build": {
       "appId": "com.snagit.studio",
       "publish": [
         {
           "provider": "github",
           "owner": "your-github-username",
           "repo": "snagit-studio"
         }
       ]
     }
     ```
  3. ใส่โค้ดเช็คอัปเดตใน `main.js`:
     ```javascript
     const { autoUpdater } = require('electron-updater');

     app.on('ready', () => {
       autoUpdater.checkForUpdatesAndNotify();
     });

     autoUpdater.on('update-downloaded', () => {
       // แจ้งเตือนเพื่อนให้ Restart
       dialog.showMessageBox({
         type: 'info',
         title: 'มีอัปเดตใหม่',
         message: 'ดาวน์โหลดเวอร์ชันใหม่เสร็จแล้ว ต้องการรีสตาร์ตเพื่อใช้งานเลยหรือไม่?',
         buttons: ['รีสตาร์ตทันที', 'ไว้ภายหลัง']
       }).then(res => {
         if (res.response === 0) autoUpdater.quitAndInstall();
       });
     });
     ```

---

## 4. วิธีที่ 3: Hybrid Web Engine (ไม่ต้องอัปเดตเลย)

### 💡 หลักการทำงาน
- นำโฟลเดอร์หน้าเว็บ UI (`src/`, `index.html`) ขึ้นโฮสต์ไว้บน Cloud เช่น Vercel, Cloudflare Pages หรือ GitHub Pages
- ให้ไฟล์ `main.js` ของ Electron สั่งโหลด URL ตรงไปที่เว็บ:
  ```javascript
  mainWindow.loadURL('https://snagit-studio.vercel.app');
  ```
- **ข้อดี:** เวลาเราแก้โค้ดหรือมีฟีเจอร์ใหม่ แค่ `git push` โค้ดจะอัปเดตทันที เมื่อเพื่อนเปิดโปรแกรมจะได้รับเวอร์ชันใหม่ล่าสุด 100% เสมอโดยไม่ต้องกดดาวน์โหลดใดๆ ทั้งสิ้น
- **ข้อควรระวัง:** เครื่องเพื่อนต้องต่ออินเทอร์เน็ตตอนเปิดโปรแกรม

---

## 5. ตารางเปรียบเทียบแต่ละวิธี

| คุณสมบัติ | วิธีที่ 1: In-App Hot-Patch | วิธีที่ 2: electron-updater | วิธีที่ 3: Hybrid Web |
| :--- | :--- | :--- | :--- |
| **ขนาดไฟล์อัปเดต** | ⚡ เล็กมาก (1–3 MB) | ปานกลาง (20–40 MB) | 0 MB (โหลดหน้าเว็บ) |
| **ความเร็วในการอัปเดต** | 🚀 2–3 วินาที | 15–40 วินาที | ทันทีที่เปิดแอป |
| **ความซับซ้อนในการทำ** | ปานกลาง (เขียนเอง ควบคุมได้หมด) | ปานกลาง (ตามคู่มือ electron-builder) | ง่ายที่สุด |
| **การใช้งาน Offline** | ✅ ใช้งานได้สมบูรณ์ | ✅ ใช้งานได้สมบูรณ์ | ❌ ต้องต่อเน็ตตอนเปิด |
| **ความรู้สึกของเพื่อน** | ดีมาก (กดปุ่มเดียวแล้วพร้อมใช้) | ดีมาก (อัปเดตมาตรฐานแบบ Discord) | ดีมาก |

---

## 6. ขั้นตอนเริ่มต้นทำจริงแบบง่ายที่สุด (Action Plan)

1. **สร้าง Repo บน GitHub:** นำโค้ดโปรเจกต์ `myprogram` ขึ้น GitHub
2. **สร้างโฟลเดอร์ Release:** เมื่อมีเวอร์ชันใหม่ Zip เฉพาะโฟลเดอร์ `apps/snagit-studio/src` และ `package.json` ไปใส่ใน GitHub Releases
3. **เพิ่มปุ่ม "Check for Update" ใน Snagit Studio:** วางไว้ที่แถบเมนูด้านบนหรือใน Modal Setting
4. **ปล่อยอัปเดต:** แค่อัปเดตเลขเวอร์ชันใน `version.json` เพื่อนๆ ทุกคนที่เปิดแอปจะได้รับแจ้งเตือนและกดอัปเดตได้ทันที!
