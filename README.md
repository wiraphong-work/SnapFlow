# MyProgram Workspace (Multi-App Hub)

ยินดีต้อนรับสู่ **MyProgram Workspace** — ศูนย์รวมโปรแกรมและเครื่องมือที่เราสร้างขึ้น โดยถูกจัดสรรโฟลเดอร์แยกตามแต่ละโปรแกรมอย่างเป็นระเบียบในไดเรกทอรี `apps/` เพื่อให้สามารถต่อยอดและเพิ่มโปรแกรมใหม่ ๆ ในอนาคตได้อย่างอิสระ ไม่ปะปนกัน

---

## 📁 โครงสร้างโปรเจกต์ (Workspace Structure)

```text
myprogram/
├── apps/                          <-- โฟลเดอร์รวบรวมทุกโปรแกรม
│   └── snagit-studio/             <-- โปรแกรมที่ 1: Snagit Studio (Capture & Annotate)
│       ├── assets/                # ไอคอนโปรแกรม (.ico, .png)
│       ├── src/                   # โค้ดหน้าจอ UI, Canvas engine, CSS
│       ├── dist/                  # ไฟล์ .exe พร้อมใช้ และ .zip ส่งต่อ
│       ├── main.js                # กระบวนการหลักของ Electron
│       ├── preload.js             # IPC Bridge
│       ├── package.json           # การตั้งค่าเฉพาะของ Snagit Studio
│       └── README.md              # คู่มือการใช้งาน Snagit Studio แบบละเอียด
│   └── [ชื่อโปรแกรมถัดไป]/       <-- สำหรับโปรแกรมใหม่ที่จะเพิ่มเข้ามาในอนาคต
│
├── .agents/                       # การตั้งค่า REA (Reverse Engineer Anything) & MCP
├── index.js                       # Entry point หลักของ Workspace
├── package.json                   # คำสั่งลัดสำหรับรันและบิลด์แต่ละโปรแกรม
└── README.md                      # แคตตาล็อกและคู่มือรวม (ไฟล์นี้)
```

---

## 🚀 แคตตาล็อกโปรแกรมทั้งหมด (Apps Catalog)

| โปรแกรม | โฟลเดอร์ | รายละเอียด | คำสั่งรัน | ไฟล์ .exe |
| :--- | :--- | :--- | :--- | :--- |
| **Snagit Studio** | [`apps/snagit-studio/`](file:///c:/Users/usEr/Desktop/myprogram/apps/snagit-studio) | แคปเจอร์หน้าจอด้วย `Ctrl+Q` (ลากคลุมได้ทันที), มาร์กอัป (Step 1-2-3, ลูกศร, เบลอเซ็นเซอร์, ไฮไลต์), ถาดประวัติถาวร (ลบ/เซฟได้) และอัดวิดีโอ | `npm run snagit` | [`SnagitStudio.exe`](file:///c:/Users/usEr/Desktop/myprogram/apps/snagit-studio/dist/SnagitStudio-win32-x64/SnagitStudio.exe) |
| *(โปรแกรมถัดไป)* | `apps/<app-name>/` | *พร้อมสร้างโปรแกรมใหม่เมื่อมีไอเดีย* | — | — |

---

## 🛠️ วิธีเปิดใช้งานโปรแกรมต่าง ๆ

### 1. Snagit Studio (โปรแกรมจับภาพหน้าจอ & มาร์กอัป)
- **ขั้นตอนการใช้งานแบบ Snagit:**
  1. กดคีย์ลัด **`Ctrl + Q`** บนหน้าจอใดก็ได้
  2. ลากเมาส์ครอบพื้นที่ที่ต้องการจับภาพ
  3. ปล่อยเมาส์ หน้าต่าง Editor จะเปิดขึ้นมาพร้อมภาพทันที และคัดลอกลง Clipboard ให้ทันที
  4. ประวัติภาพที่เคยแคปไว้จะถูกบันทึกเก็บไว้ด้านล่าง สามารถกด `✕` ลบ หรือกด `💾` บันทึกไฟล์ลงเครื่องได้
- **เปิดใช้งานทันทีผ่านไฟล์ .exe (ไม่ต้องติดตั้งอะไรเพิ่ม):**
  - ตัวโปรแกรม: [`apps/snagit-studio/dist/SnagitStudio-win32-x64/SnagitStudio.exe`](file:///c:/Users/usEr/Desktop/myprogram/apps/snagit-studio/dist/SnagitStudio-win32-x64/SnagitStudio.exe)
  - ไฟล์ Zip ส่งต่อให้เพื่อน: [`apps/snagit-studio/dist/SnagitStudio-Windows.zip`](file:///c:/Users/usEr/Desktop/myprogram/apps/snagit-studio/dist/SnagitStudio-Windows.zip)
- **รันผ่าน Command Line (จากโฟลเดอร์หลัก):**
  ```bash
  npm run snagit
  ```
- **บิลด์ไฟล์ .exe ใหม่ (หลังจากมีการแก้ไขโค้ด):**
  ```bash
  npm run snagit:build
  ```

---

## 💡 แนวทางการเพิ่มโปรแกรมใหม่ในอนาคต

เมื่อมีไอเดียต้องการทำโปรแกรมใหม่:
1. สร้างโฟลเดอร์ใหม่ไว้ใต้ไดเรกทอรี `apps/` เช่น:
   - `apps/image-converter/`
   - `apps/pdf-tools/`
   - `apps/ai-notes/`
2. แต่ละโปรแกรมจะมี source code, assets, package.json หรือการตั้งค่าของตัวเองแยกเป็นอิสระ
3. เพิ่มคำสั่งรันแบบ Shortcut ใน [`package.json`](file:///c:/Users/usEr/Desktop/myprogram/package.json) ของ Root เพื่อให้เรียกใช้งานได้สะดวก
4. มีระบบ **REA (Reverse Engineer Anything)** ติดตั้งพร้อมใช้งานในระดับ Workspace สำหรับช่วยถอดรหัส วิเคราะห์ หรือแกะโมเดล/โครงสร้างโปรแกรมเป้าหมายเมื่อต้องการ

บอกไอเดียโปรแกรมใหม่ที่คุณต้องการสร้างได้ตลอดเวลาเลยครับ!
