<p align="center">
  <a href="https://snapflow.work/">
    <img src="docs/og-banner.png" alt="SnapFlow — โปรแกรมแคปหน้าจอ Windows ฟรี พร้อม Built-in AI / MCP" width="100%" />
  </a>
</p>

<p align="center">
  <a href="README.md">English</a> &nbsp;|&nbsp; <strong>ภาษาไทย (Thai)</strong>
</p>

<p align="center">
  <a href="https://snapflow.work/"><img src="https://img.shields.io/badge/Website-snapflow.work-0284c7?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Official Website" /></a>
  <a href="https://github.com/wiraphong-work/SnapFlow/releases/latest"><img src="https://img.shields.io/github/v/release/wiraphong-work/SnapFlow?style=for-the-badge&color=10b981" alt="Latest Release" /></a>
  <a href="https://snapflow.work/#downloads"><img src="https://img.shields.io/github/downloads/wiraphong-work/SnapFlow/total?style=for-the-badge&color=6366f1" alt="Total Downloads" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%2064--bit-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows 64-bit" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge" alt="MIT License" /></a>
</p>

# SnapFlow

**SnapFlow** คือโปรแกรมแคปหน้าจอระดับโปรแบบฟรีและพกพาได้สำหรับ **Windows 10 / 11 (64-bit)** — ชี้เมาส์จับกรอบอัตโนมัติ, ลากแคปข้าม 2 จอ Mixed-DPI คมชัด 1:1, ต่อภาพเลื่อนยาวอัตโนมัติ (Auto-Scroll / Panoramic), แต่งภาพ & เบลอข้อมูลลับ, ปักหมุดลอยหน้าจอ (`Ctrl+P`) และ **Built-in AI / MCP Server (14 Tools)** ในตัวโดยไม่ต้องลง Node.js เพิ่ม

> **🌐 เว็บไซต์ดาวน์โหลดอย่างเป็นทางการ (เลือกโหลดได้ทุกเวอร์ชัน):** **[https://snapflow.work/](https://snapflow.work/)**

---

## 📥 ดาวน์โหลดไปใช้งาน (ไม่ต้องติดตั้ง)

1. เข้าหน้าเว็บดาวน์โหลด **[https://snapflow.work/](https://snapflow.work/)** *(หรือหน้า [GitHub Releases](https://github.com/wiraphong-work/SnapFlow/releases/latest))*
2. ดาวน์โหลดไฟล์ `SnapFlow-vX.X.X-win64.zip`
3. แตกไฟล์แล้วดับเบิลคลิก **`SnapFlow.exe`** ใช้งานได้ทันที ไม่ต้องมีสิทธิ์ Admin

---

## 🔄 การอัปเดตเวอร์ชันใหม่ใน 3 วินาที

- เปิดแอปแล้วกดปุ่ม **`🔄 อัปเดต`** ด้านบน (หรือเปิด **Auto-Update** อัตโนมัติ)
- แอปจะดาวน์โหลดเฉพาะแพ็กเกจโค้ด (~380 KB, ตรวจ SHA-256), สำรองเวอร์ชันเดิมไว้เผื่อย้อนกลับ และรีสตาร์ทพร้อมเด้งหน้า Editor + Popup แจ้งอัปเดตเสร็จอัตโนมัติ โดยรักษาประวัติรูปและภาพที่ปักหมุดใน `%APPDATA%\SnapFlow\` ครบ 100%

---

## ✨ ฟีเจอร์หลัก

- **🎯 Smart Auto-Detect & คลิกเดียวแคป (`Ctrl+Q`)** — ชี้เมาส์จับกรอบหน้าต่างหรือพาเนลย่อยอัตโนมัติ (Win32 DWM ตัดเงาขอบ) คลิก 1 ทีแคปทันที, กด `Shift` สลับเลือกทั้งหน้าต่าง หรือคลิกค้างลากครอบอิสระ
- **🖥️ 2 จอ Mixed-DPI & ลากแคปข้ามจอ (1:1 Native)** — แยก 1 Overlay ต่อ 1 จอ คมชัด 1:1 บนจอแยก `100%` + Notebook `150%` ไม่มีภาพหดหรือซ้อนกัน พร้อมลากแคปพาดข้ามจอ 1 ↔ จอ 2 ต่อภาพไร้รอยต่อ
- **📜 Auto-Scroll & Panoramic Capture** — แคปหน้าเว็บ แชท หรือเอกสารยาว ๆ ต่อเป็นภาพเดียวอัตโนมัติ พร้อม Live HUD และตัวรวมภาพหลายรูป (Combiner)
- **🎨 แต่งภาพไว เบลอข้อมูลลับ & ปักหมุดลอยหน้าจอ** — ลูกศร, เลขลำดับ `1-2-3` ต่อเนื่อง, Callout, เบลอข้อมูลลับ (`Pixelate` / `Smooth` / `Solid Mask`), ปักหมุดภาพใน History (`📌`) และลอยภาพทับหน้าจอ (`Ctrl+P`)
- **🤖 Built-in AI / MCP (14 Tools ไม่ต้องลง Node.js เพิ่ม)** — กดปุ่ม **`🤖 AI / MCP`** เชื่อมต่อ **Antigravity**, **Claude Desktop** หรือ **Cursor** ใน 1 คลิก ให้ AI แคปหน้าจอ, วาดกรอบ/ลูกศร/เลขลำดับ, เซ็นเซอร์ข้อมูลลับ, สร้างคู่มือ SOP (HTML/PDF & Markdown) และค้นภาพด้วย OCR + SQLite
- **⚡ Quick Bar ขอบจอ & อัดวิดีโอหน้าจอ** — แถบเมนูด่วนลากข้ามจอ 2/3 ได้อิสระ พร้อมแถบควบคุมอัดวิดีโอที่ซ่อนจากคลิปอัตโนมัติ 100%

---

## 🐞 แจ้งบั๊ก / เสนอฟีเจอร์ใหม่

พบปัญหาหรืออยากได้ฟีเจอร์อะไรเพิ่ม แจ้งได้ที่ [GitHub Issues](https://github.com/wiraphong-work/SnapFlow/issues/new) เลยครับ

---

## 📄 สัญญาอนุญาต (License)

เผยแพร่ภายใต้สัญญาอนุญาต [MIT License](LICENSE) © 2026 [wiraphong-work](https://github.com/wiraphong-work)
