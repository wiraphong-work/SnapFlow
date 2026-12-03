/**
 * ==========================================================
 * SNAPFLOW - BILINGUAL I18N ENGINE (TH / EN)
 * ==========================================================
 */
(function () {
  const DICT = {
    th: {
      // Titlebar
      'titlebar.hotkeys': 'ตั้งค่าคีย์ลัด',
      'titlebar.hotkeysTitle': 'ตั้งค่าคีย์ลัด (Hotkey Settings)',
      'titlebar.updates': '🔄 อัปเดต',
      'titlebar.updatesTitle': 'ตรวจสอบอัปเดตหรือสลับเวอร์ชันจาก GitHub',
      'titlebar.quickBar': '📌 แถบเมนูด่วน',
      'titlebar.quickBarTitle': 'แสดงแถบเมนูด่วนขอบจอ (Quick Bar) เพื่อเรียกใช้โหมดแคปภาพและต่อภาพได้ทันที',
      'titlebar.reportIssue': '🐛 แจ้ง Issue',
      'titlebar.reportIssueTitle': 'แจ้งบั๊กหรือเสนอฟีเจอร์ใหม่บน GitHub Issues',
      'titlebar.mcp': '🤖 AI / MCP',
      'titlebar.mcpTitle': 'เชื่อมต่อ SnapFlow กับ AI (Antigravity / Claude / Cursor) ใน 1 คลิก',
      'titlebar.langTitle': 'สลับภาษา ไทย / English',

      // Navbar
      'nav.captureMain': 'Capture Screen (ลากคลุม)',
      'nav.captureMainTitle': 'คลิกเพื่อลากคลุมพื้นที่หน้าจอทันที',
      'nav.captureChevronTitle': 'ตัวเลือกการจับภาพเพิ่มเติม',
      'nav.optRegion': 'All-in-One Snip (ลากคลุม + ลูกศรเลื่อน)',
      'nav.optRegionSub': 'ลากคลุมพื้นที่ หรือคลิกลูกศรสีเหลือง ↓ → เพื่อเลื่อนแคป',
      'nav.optPano': 'Panoramic Scroll & Merge (ค่อยๆ เลื่อนเมาส์เอง)',
      'nav.optPanoSub': 'ค่อยๆ เลื่อนลงหรือซ้าย-ขวา แล้ว Merge รวมภาพอัตโนมัติ',
      'nav.optScrollDown': 'Auto-Scroll ลงล่าง (↓ แคปเลื่อนลงอัตโนมัติ)',
      'nav.optScrollDownSub': 'เลื่อนหน้าจอลงด้านล่างและต่อเป็นภาพยาวอัตโนมัติ',
      'nav.optScrollRight': 'Auto-Scroll ไปขวา (→ แคปเลื่อนขวาอัตโนมัติ)',
      'nav.optScrollRightSub': 'เลื่อนหน้าจอไปทางขวาและต่อตารางแนวนอน',
      'nav.optWindow': 'Window / Screen Picker',
      'nav.optWindowSub': 'เลือกจับภาพหน้าจอหรือโปรแกรมเฉพาะ',
      'nav.optFullscreen': 'Entire Screen (เต็มจอทันที)',
      'nav.optFullscreenSub': 'จับภาพเต็มหน้าจอทันที',
      'nav.recordVideo': 'Record Video',
      'nav.paste': 'Paste (Ctrl+V)',
      'nav.open': 'Open...',
      'nav.combine': 'รวมภาพ...',
      'nav.floatImage': 'ลอยหน้าจอ',
      'nav.pinImage': 'ปักหมุด',
      'nav.copyImage': 'Copy Image',
      'nav.save': 'Save...',
      'nav.undoTitle': 'ย้อนกลับ (Ctrl+Z)',
      'nav.redoTitle': 'ทำซ้ำ (Ctrl+Y)',

      // Tool Options Bar
      'opt.tool': 'เครื่องมือ:',
      'opt.setDefault': 'บันทึกเป็น Default',
      'opt.color': 'สี:',
      'opt.size': 'ขนาด:',
      'opt.nextStep': 'เลขถัดไป:',
      'opt.resetStep': 'เริ่มนับ #1',
      'opt.blurStyle': 'แบบเซ็นเซอร์:',
      'opt.blurPixelate': 'โมเสก (Pixelate)',
      'opt.blurSmooth': 'เบลอเนียน (Smooth Blur)',
      'opt.blurSolid': 'ปิดทึบสนิท (Solid Mask - ข้อมูลลับ)',
      'opt.blurStrength': 'ความเบลอ:',
      'opt.magnifyScale': 'กำลังขยาย:',
      'opt.magnifyShape': 'ทรงแว่น:',
      'opt.magnifyCircle': 'วงกลม',
      'opt.magnifyRect': 'กล่องมน',
      'opt.cutoutStyle': 'แบบรอยตัด:',
      'opt.cutoutTorn': 'รอยฉีกกระดาษ (Torn Edge)',
      'opt.cutoutWave': 'รอยคลื่น (Wave)',
      'opt.cutoutStraight': 'เส้นตรง (Straight)',
      'opt.fontSize': 'ขนาดอักษร:',
      'opt.fontPreset': 'ขนาดด่วน',
      'opt.fillShape': 'เทสีพื้นหลัง',
      'opt.deleteSelected': 'ลบวัตถุ',
      'opt.clearCanvas': 'ล้างหน้าจอ',

      // Tools select options & tooltips
      'tool.select': '🖐️ เลือก / ย้ายวัตถุ (Select)',
      'tool.step': '🔢 แสตมป์ลำดับ 1, 2, 3 (Step)',
      'tool.arrow': '➡️ ลูกศรชี้ระบุจุด (Arrow)',
      'tool.callout': '💬 ป้ายข้อความชี้จุด (Callout)',
      'tool.rect': '🔲 กรอบสี่เหลี่ยม (Box)',
      'tool.ellipse': '⭕ วงกลม / วงรี (Circle)',
      'tool.text': '🔤 ข้อความอิสระ (Text)',
      'tool.blur': '💧 เบลอเซ็นเซอร์ข้อมูล (Blur)',
      'tool.highlighter': '🖍️ ปากกาเน้นข้อความ (Highlighter)',
      'tool.pen': '✏️ ปากกาวาดเขียน (Pen)',
      'tool.magnify': '🔍 ซูมขยายเฉพาะจุด (Magnify)',
      'tool.cutout': '✂️ ตัดรอยต่อภาพ (Cut Out)',
      'tool.crop': '📐 ครอบตัดรูปภาพ (Crop)',

      // Empty State
      'empty.title': 'พร้อมจับภาพและตกแต่งทันที',
      'empty.desc': 'กดปุ่ม <strong>Capture Screen</strong> ด้านบน หรือกด <strong>Ctrl+V</strong> เพื่อวางภาพจากคลิปบอร์ดได้ทันที',
      'empty.capture': 'ลากคลุมจับภาพหน้าจอ',
      'empty.captureSub': 'ลากพื้นที่ที่ต้องการบนหน้าจอ',
      'empty.paste': 'วางจากคลิปบอร์ด',
      'empty.record': 'อัดวิดีโอหน้าจอ',
      'empty.recordSub': 'บันทึกเสียงและวิดีโอ',
      'empty.combine': 'รวมภาพหลายรูป',
      'empty.combineSub': 'ต่อภาพแนวตั้ง แนวนอน ตาราง',

      // Drop HUD
      'drop.header': 'ลากรูปมาปล่อยเพื่อรวมภาพ (Drop to Combine)',
      'drop.sub': 'เลือกจุดที่ต้องการนำภาพใหม่มาต่อเข้าด้วยกัน',
      'drop.freeform': 'วางเป็นเลเยอร์ (ขนาด 100% เท่ากัน)',
      'drop.freeformSub': 'คงขนาดเต็มเท่าต้นฉบับ ลากจัดวางและย่อขยายอิสระ',
      'drop.bottom': 'ต่อด้านล่าง (เว้นระยะ 24px)',
      'drop.bottomSub': 'แยกเลเยอร์อิสระ ปรับกว้างพอดีกัน ขยับได้ทุกรูป',
      'drop.right': 'ต่อด้านขวา (เว้นระยะ 24px)',
      'drop.rightSub': 'แยกเลเยอร์อิสระ ปรับสูงพอดีกัน ขยับได้ทุกรูป',
      'drop.combine': 'เปิดเครื่องมือรวมภาพ',
      'drop.combineSub': 'ปรับแต่งระยะห่าง ขอบ สีพื้นหลัง',

      // Bottom Shelf
      'shelf.title': 'CAPTURES HISTORY & LIBRARY (ประวัติภาพที่เคยแคป)',
      'shelf.allLibrary': '📂 คลังรูปทั้งหมด',
      'shelf.selectAll': 'เลือกทั้งหมด (Ctrl+A)',
      'shelf.combine': '🖼️ รวมภาพ (Combine)',
      'shelf.saveCurrent': 'Save Current',
      'shelf.clearAll': 'Clear All',
      'shelf.combineSelected': 'รวมรูปที่เลือก',
      'shelf.cancel': 'ยกเลิก',

      // Modals
      'modal.sourceTitle': 'เลือกหน้าจอหรือหน้าต่างที่ต้องการจับภาพ',
      'modal.tabScreens': '🖥️ หน้าจอทั้งหมด (Screens)',
      'modal.tabWindows': '🪟 หน้าต่างโปรแกรม (Windows)',
      'modal.videoTitle': '🎬 วิดีโอที่บันทึกเสร็จสมบูรณ์',
      'modal.videoDiscard': 'ยกเลิก / ไม่บันทึก',
      'modal.videoSave': '💾 บันทึกไฟล์วิดีโอ (.webm)...',

      'modal.combineTitle': '🖼️ เครื่องมือรวมภาพ (Combine / Stitch Images)',
      'modal.combineSub': 'เลือกและเรียงภาพเพื่อนำมาต่อกันเป็นภาพเดียว',
      'modal.combineClear': 'ล้างทั้งหมด',
      'modal.combineAdd': '+ เพิ่มภาพ',
      'modal.combineFromHistory': 'เลือกเพิ่มจากประวัติภาพที่เคยแคป:',
      'modal.combineLayout': 'รูปแบบการรวมภาพ',
      'modal.combineFreeform': '🖐️ จัดวางอิสระ (ลากขยับได้)',
      'modal.combineVertical': 'แนวตั้ง (บน-ล่าง)',
      'modal.combineHorizontal': 'แนวนอน (ซ้าย-ขวา)',
      'modal.combineGrid': 'ตาราง (2 คอลัมน์)',
      'modal.combineGap': 'ระยะห่างระหว่างภาพ (Gap):',
      'modal.combinePad': 'ระยะขอบรอบนอก (Padding):',
      'modal.combineEqualize': 'ปรับขนาดความกว้าง/ความสูงให้เท่ากันสวยงาม',
      'modal.combineBg': 'สีพื้นหลัง:',
      'modal.combinePreview': 'พรีวิวผลลัพธ์ (Live Preview)',
      'modal.combineCancel': 'ยกเลิก',
      'modal.combineOpenEditor': 'เปิดใน Editor มาร์กอัปต่อ ✨',

      'modal.settingsTitle': '⚙️ ตั้งค่าคีย์ลัด SnapFlow (Shortcut Hotkeys)',
      'modal.settingsSub': 'กำหนดคีย์ลัดสำหรับจับภาพ ย่อ/ขยายหน้าต่าง หรือเปิดเครื่องมือรวมภาพได้ตามใจชอบ',
      'modal.hkCapture': '📸 คีย์ลัดจับภาพหน้าจอ (Screen Capture)',
      'modal.hkCaptureHint': 'กดใช้งานได้ทุกที่ แม้อยู่ในโปรแกรมอื่น เช่น Chrome, Excel, หรือเกม',
      'modal.hkToggle': '🪟 ซ่อน / แสดงหน้าต่าง SnapFlow',
      'modal.hkToggleHint': 'สลับเปิดหรือซ่อนหน้าต่างโปรแกรมอย่างรวดเร็ว',
      'modal.hkCombiner': '🖼️ เปิดหน้าต่างรวมภาพทันที (Image Combiner)',
      'modal.hkCombinerHint': 'คีย์ลัดด่วนเปิดโหมดรวมภาพหลายๆ ภาพเข้าด้วยกัน',
      'modal.hkTip': '<strong>วิธีตั้งค่า:</strong> คลิกที่ช่องข้อความ แล้วกดคีย์ลัดที่ต้องการบนแป้นพิมพ์ได้ทันที (รองรับคีย์บอร์ดทั้งภาษาไทยและอังกฤษ)',
      'modal.hkReset': 'คืนค่าเริ่มต้น (Default)',
      'modal.hkCancel': 'ยกเลิก',
      'modal.hkSave': 'บันทึกการตั้งค่า (Save Shortcuts)',

      'modal.libTitle': '📂 คลังภาพทั้งหมด (Captures Library)',
      'modal.libSub': 'ดูภาพทั้งหมดที่ยังไม่ถูกลบ ค้นหาตามช่วงวันที่ และคลิกเพื่อเปิดแก้ไขใน Editor ได้ทันที',
      'modal.libAll': 'ทั้งหมด',
      'modal.libPinned': '📌 ปักหมุด',
      'modal.libToday': 'วันนี้',
      'modal.libYesterday': 'เมื่อวาน',
      'modal.lib7d': '7 วันล่าสุด',
      'modal.lib30d': '30 วันล่าสุด',
      'modal.libFrom': 'ตั้งแต่:',
      'modal.libTo': 'ถึง:',
      'modal.libClear': 'ล้าง',

      'modal.updTitle': '🔄 อัปเดต & สลับเวอร์ชันโปรแกรม (SnapFlow Updater)',
      'modal.updSub': 'เช็คอัปเดตอัตโนมัติเมื่อเปิดโปรแกรม พร้อมเลือกย้อนกลับเวอร์ชันเก่าได้ทุกเมื่อ',
      'modal.updCurrent': 'เวอร์ชันที่ใช้งานอยู่',
      'modal.updWhatsNew': '✨ มีอะไรใหม่',
      'modal.updCheckNow': '🔍 เช็คอัปเดตเดี๋ยวนี้',
      'modal.updVersionsTitle': '📜 เวอร์ชันทั้งหมด / ย้อนกลับเวอร์ชันที่ต้องการ (Version Switch & Rollback):',
      'modal.updRepo': '🔗 GitHub Repository:',
      'modal.updSave': 'บันทึก',
      'modal.updAutoApply': '⚡ อัปเดตให้อัตโนมัติทันทีที่เปิดโปรแกรมเมื่อพบเวอร์ชันใหม่ (ไม่ต้องกดยืนยัน)',

      // Built-in AI / MCP Modal
      'modal.mcpTitle': '🤖 เชื่อมต่อ AI ด้วย SnapFlow MCP (Built-in)',
      'modal.mcpSub': 'ฝังมาในตัวแอปแล้ว ไม่ต้องลง Node.js หรือโหลดไฟล์เพิ่ม เชื่อมต่อได้ทันทีใน 1 คลิก!',
      'modal.mcpClientsTitle': '⚡ ติดตั้งอัตโนมัติใน 1 คลิก (เลือกโปรแกรม AI ที่ใช้งาน):',
      'modal.mcpFeaturesTitle': '✨ 6 ความสามารถที่สั่งให้ AI ทำร่วมกับ SnapFlow ได้ทันที:',
      'modal.mcpManualTitle': '📋 Config JSON (สำหรับนำไปวางใน AI Client อื่นๆ):',
      'modal.mcpCopyBtn': '📋 คัดลอก JSON',

      // What's New Post-Update Popup
      'whatsNew.title': 'อัปเดตเวอร์ชันใหม่เรียบร้อย! 🎉',
      'whatsNew.titleDone': 'อัปเดตเวอร์ชันเสร็จเรียบร้อย! 🎉',
      'whatsNew.titleRollback': 'สลับเวอร์ชันเรียบร้อยแล้ว! ✅',
      'whatsNew.sub': 'นี่คือฟีเจอร์และการปรับปรุงใหม่ที่พร้อมให้คุณใช้งานในเวอร์ชันนี้',
      'whatsNew.subDone': 'อัปเดตจาก v{from} เป็น v{to} สำเร็จแล้ว พร้อมใช้งานทันที',
      'whatsNew.subRollback': 'สลับเวอร์ชันจาก v{from} ไปยัง v{to} เรียบร้อยแล้ว',
      'whatsNew.toastDone': '✅ อัปเดต SnapFlow v{ver} เสร็จเรียบร้อยแล้ว!',
      'whatsNew.toastRollback': '✅ สลับเป็น SnapFlow v{ver} เรียบร้อยแล้ว!',
      'whatsNew.allVersions': '📜 ประวัติเวอร์ชัน / ย้อนกลับ',
      'whatsNew.cta': '🚀 เริ่มใช้งานเลย!',

      // Dynamic strings
      'dyn.quickBarOn': '📌 เปิดแสดงแถบเมนูด่วนขอบจอ (Quick Bar) แล้ว',
      'dyn.quickBarOff': 'ซ่อนแถบเมนูด่วนขอบจอแล้ว',
      'dyn.langSwitched': '🌐 เปลี่ยนภาษาเป็น ภาษาไทย แล้ว',
      'dyn.shelfRecent': 'แสดง {shown} ล่าสุด / ทั้งหมด {total} รูป',
      'dyn.shelfTotal': '{total} รูป',
      'dyn.shelfMore': 'ดูทั้งหมด',
      'dyn.shelfMoreSub': 'อีก {more} รูป →',
      'dyn.libShowing': 'แสดง {shown} จากทั้งหมด {total} รูป',
      'dyn.libEmpty': 'ไม่พบภาพในช่วงวันที่ที่เลือก (ทั้งหมดในคลังมี {total} รูป)',
      'dyn.libOpen': '✏️ เปิด',
      'dyn.libSave': '💾 บันทึก',
      'dyn.pinToFirst': 'ปักหมุดให้อยู่อันแรก',
      'dyn.unpinItem': 'ยกเลิกปักหมุด',
      'dyn.pinnedToast': '📌 ปักหมุดภาพให้อยู่อันแรกของ History แล้ว!',
      'dyn.unpinnedToast': 'ยกเลิกปักหมุดภาพแล้ว',
      'dyn.verCurrent': 'กำลังใช้อยู่',
      'dyn.verLocal': 'สำรองในเครื่อง',
      'dyn.verUpdateBtn': '🚀 อัปเดต v{ver}',
      'dyn.verRollbackBtn': '⏪ ย้อนกลับ v{ver}'
    },
    en: {
      // Titlebar
      'titlebar.hotkeys': 'Hotkeys',
      'titlebar.hotkeysTitle': 'Configure Global Hotkeys',
      'titlebar.updates': '🔄 Updates',
      'titlebar.updatesTitle': 'Check for updates or switch versions via GitHub',
      'titlebar.quickBar': '📌 Quick Bar',
      'titlebar.quickBarTitle': 'Show floating edge Quick Bar for instant screen capture & scrolling stitch',
      'titlebar.reportIssue': '🐛 Report Issue',
      'titlebar.reportIssueTitle': 'Report a bug or request a feature on GitHub Issues',
      'titlebar.mcp': '🤖 AI / MCP',
      'titlebar.mcpTitle': 'Connect SnapFlow to AI clients (Antigravity / Claude / Cursor) in 1 click',
      'titlebar.langTitle': 'Switch language (TH / EN)',

      // Navbar
      'nav.captureMain': 'Capture Screen',
      'nav.captureMainTitle': 'Click to drag and capture any screen area instantly',
      'nav.captureChevronTitle': 'More capture modes',
      'nav.optRegion': 'All-in-One Snip (Region + Scroll Arrows)',
      'nav.optRegionSub': 'Drag to capture instantly or click yellow ↓ → scroll arrows',
      'nav.optPano': 'Panoramic Scroll & Merge (Manual)',
      'nav.optPanoSub': 'Scroll freely downward or sideways to stitch automatically',
      'nav.optScrollDown': 'Auto-Scroll Down (↓)',
      'nav.optScrollDownSub': 'Automatically scroll down and merge into a long image',
      'nav.optScrollRight': 'Auto-Scroll Right (→)',
      'nav.optScrollRightSub': 'Automatically scroll right to stitch wide tables',
      'nav.optWindow': 'Window / Screen Picker',
      'nav.optWindowSub': 'Choose a specific display or application window',
      'nav.optFullscreen': 'Entire Screen (Instant)',
      'nav.optFullscreenSub': 'Capture the full display immediately',
      'nav.recordVideo': 'Record Video',
      'nav.paste': 'Paste (Ctrl+V)',
      'nav.open': 'Open...',
      'nav.combine': 'Combine...',
      'nav.floatImage': 'Float',
      'nav.pinImage': 'Pin',
      'nav.copyImage': 'Copy Image',
      'nav.save': 'Save...',
      'nav.undoTitle': 'Undo (Ctrl+Z)',
      'nav.redoTitle': 'Redo (Ctrl+Y)',

      // Tool Options Bar
      'opt.tool': 'Tool:',
      'opt.setDefault': 'Set Default',
      'opt.color': 'Color:',
      'opt.size': 'Size:',
      'opt.nextStep': 'Next #:',
      'opt.resetStep': 'Reset #1',
      'opt.blurStyle': 'Mask Mode:',
      'opt.blurPixelate': 'Pixelate (Mosaic)',
      'opt.blurSmooth': 'Smooth Blur',
      'opt.blurSolid': 'Solid Mask (Irreversible)',
      'opt.blurStrength': 'Strength:',
      'opt.magnifyScale': 'Zoom:',
      'opt.magnifyShape': 'Shape:',
      'opt.magnifyCircle': 'Circle',
      'opt.magnifyRect': 'Rounded Box',
      'opt.cutoutStyle': 'Cut Style:',
      'opt.cutoutTorn': 'Torn Edge',
      'opt.cutoutWave': 'Wave',
      'opt.cutoutStraight': 'Straight',
      'opt.fontSize': 'Font:',
      'opt.fontPreset': 'Presets',
      'opt.fillShape': 'Fill Shape',
      'opt.deleteSelected': 'Delete',
      'opt.clearCanvas': 'Clear All',

      // Tools select options & tooltips
      'tool.select': '🖐️ Select / Move (V)',
      'tool.step': '🔢 Step Counter 1, 2, 3 (S)',
      'tool.arrow': '➡️ Arrow Pointer (A)',
      'tool.callout': '💬 Callout Arrow Box (C)',
      'tool.rect': '🔲 Rectangle Box (R)',
      'tool.ellipse': '⭕ Circle / Ellipse (O)',
      'tool.text': '🔤 Plain Text (T)',
      'tool.blur': '💧 Blur / Censor (B)',
      'tool.highlighter': '🖍️ Highlighter (H)',
      'tool.pen': '✏️ Freehand Pen (P)',
      'tool.magnify': '🔍 Magnify Loupe (M)',
      'tool.cutout': '✂️ Cut Out Seam (K)',
      'tool.crop': '📐 Crop Image (X)',

      // Empty State
      'empty.title': 'Ready to Capture & Annotate',
      'empty.desc': 'Click <strong>Capture Screen</strong> above or press <strong>Ctrl+V</strong> to paste an image from your clipboard.',
      'empty.capture': 'Drag to Capture Area',
      'empty.captureSub': 'Select any region on your screen',
      'empty.paste': 'Paste from Clipboard',
      'empty.record': 'Record Screen Video',
      'empty.recordSub': 'Capture screen & microphone audio',
      'empty.combine': 'Combine Multiple Images',
      'empty.combineSub': 'Stitch vertical, horizontal, or grid layouts',

      // Drop HUD
      'drop.header': 'Drop Image to Combine',
      'drop.sub': 'Choose how to add the dropped image onto your canvas',
      'drop.freeform': 'Place as Layer (100% Scale)',
      'drop.freeformSub': 'Keep original size — drag and resize freely',
      'drop.bottom': 'Stitch Below (24px Gap)',
      'drop.bottomSub': 'Match width as independent movable layers',
      'drop.right': 'Stitch Right (24px Gap)',
      'drop.rightSub': 'Match height as independent movable layers',
      'drop.combine': 'Open Image Combiner',
      'drop.combineSub': 'Customize gap, padding, and background color',

      // Bottom Shelf
      'shelf.title': 'CAPTURES HISTORY & LIBRARY',
      'shelf.allLibrary': '📂 Full Library',
      'shelf.selectAll': 'Select All (Ctrl+A)',
      'shelf.combine': '🖼️ Combine',
      'shelf.saveCurrent': 'Save Current',
      'shelf.clearAll': 'Clear All',
      'shelf.combineSelected': 'Combine Selected',
      'shelf.cancel': 'Cancel',

      // Modals
      'modal.sourceTitle': 'Select Screen or Window to Capture',
      'modal.tabScreens': '🖥️ Screens',
      'modal.tabWindows': '🪟 Application Windows',
      'modal.videoTitle': '🎬 Video Recording Ready',
      'modal.videoDiscard': 'Discard',
      'modal.videoSave': '💾 Save Video (.webm)...',

      'modal.combineTitle': '🖼️ Combine / Stitch Images',
      'modal.combineSub': 'Arrange multiple screenshots into one polished layout',
      'modal.combineClear': 'Clear All',
      'modal.combineAdd': '+ Add Images',
      'modal.combineFromHistory': 'Add from Recent Captures:',
      'modal.combineLayout': 'Layout Style',
      'modal.combineFreeform': '🖐️ Freeform Canvas',
      'modal.combineVertical': 'Vertical Stack',
      'modal.combineHorizontal': 'Horizontal Row',
      'modal.combineGrid': '2-Column Grid',
      'modal.combineGap': 'Image Gap:',
      'modal.combinePad': 'Outer Padding:',
      'modal.combineEqualize': 'Match widths / heights evenly',
      'modal.combineBg': 'Background:',
      'modal.combinePreview': 'Live Preview',
      'modal.combineCancel': 'Cancel',
      'modal.combineOpenEditor': 'Open in Editor ✨',

      'modal.settingsTitle': '⚙️ SnapFlow Hotkey Settings',
      'modal.settingsSub': 'Customize global shortcuts for screen capture, window toggle, and image combiner',
      'modal.hkCapture': '📸 Screen Capture Hotkey',
      'modal.hkCaptureHint': 'Works globally from any application (Chrome, Excel, games, etc.)',
      'modal.hkToggle': '🪟 Show / Hide SnapFlow Window',
      'modal.hkToggleHint': 'Quickly toggle the editor window on or off',
      'modal.hkCombiner': '🖼️ Open Image Combiner',
      'modal.hkCombinerHint': 'Instantly open the multi-image stitching dialog',
      'modal.hkTip': '<strong>Tip:</strong> Click any field and press your desired key combination (works on both EN and TH keyboard layouts).',
      'modal.hkReset': 'Reset to Defaults',
      'modal.hkCancel': 'Cancel',
      'modal.hkSave': 'Save Shortcuts',

      'modal.libTitle': '📂 Captures Library (All History)',
      'modal.libSub': 'Browse all saved captures, filter by date range, and open any item in the Editor',
      'modal.libAll': 'All',
      'modal.libPinned': '📌 Pinned',
      'modal.libToday': 'Today',
      'modal.libYesterday': 'Yesterday',
      'modal.lib7d': 'Last 7 Days',
      'modal.lib30d': 'Last 30 Days',
      'modal.libFrom': 'From:',
      'modal.libTo': 'To:',
      'modal.libClear': 'Clear',

      'modal.updTitle': '🔄 SnapFlow Updater & Version Switch',
      'modal.updSub': 'Checks GitHub automatically on startup and lets you roll back to any version anytime',
      'modal.updCurrent': 'Installed Version',
      'modal.updWhatsNew': '✨ What\'s New',
      'modal.updCheckNow': '🔍 Check Now',
      'modal.updVersionsTitle': '📜 Available Versions / Rollback:',
      'modal.updRepo': '🔗 GitHub Repository:',
      'modal.updSave': 'Save',
      'modal.updAutoApply': '⚡ Automatically install updates on startup without asking',

      // Built-in AI / MCP Modal
      'modal.mcpTitle': '🤖 Built-in SnapFlow AI / MCP Setup',
      'modal.mcpSub': 'Bundled inside SnapFlow — zero Node.js or extra downloads needed. Connect in 1 click!',
      'modal.mcpClientsTitle': '⚡ 1-Click Auto-Setup (choose your AI client):',
      'modal.mcpFeaturesTitle': '✨ 6 AI Workflows Ready Out-of-the-Box:',
      'modal.mcpManualTitle': '📋 Config JSON (for any other MCP client):',
      'modal.mcpCopyBtn': '📋 Copy JSON',

      // What's New Post-Update Popup
      'whatsNew.title': 'Updated to a New Version! 🎉',
      'whatsNew.titleDone': 'Update Complete! 🎉',
      'whatsNew.titleRollback': 'Version Switched Successfully! ✅',
      'whatsNew.sub': 'Here is everything new and improved in this SnapFlow release',
      'whatsNew.subDone': 'SnapFlow updated from v{from} to v{to} and is ready to use',
      'whatsNew.subRollback': 'Switched from v{from} to v{to} successfully',
      'whatsNew.toastDone': '✅ SnapFlow updated to v{ver}!',
      'whatsNew.toastRollback': '✅ Switched to SnapFlow v{ver}!',
      'whatsNew.allVersions': '📜 Version History / Rollback',
      'whatsNew.cta': '🚀 Start Using Now!',

      // Dynamic strings
      'dyn.quickBarOn': '📌 Floating Quick Bar enabled',
      'dyn.quickBarOff': 'Floating Quick Bar hidden',
      'dyn.langSwitched': '🌐 Language switched to English',
      'dyn.shelfRecent': 'Latest {shown} / {total} total',
      'dyn.shelfTotal': '{total} items',
      'dyn.shelfMore': 'View All',
      'dyn.shelfMoreSub': '+{more} more →',
      'dyn.libShowing': 'Showing {shown} of {total} captures',
      'dyn.libEmpty': 'No captures found for this date range ({total} total in library)',
      'dyn.libOpen': '✏️ Open',
      'dyn.libSave': '💾 Save',
      'dyn.pinToFirst': 'Pin to First',
      'dyn.unpinItem': 'Unpin',
      'dyn.pinnedToast': '📌 Pinned to the front of History!',
      'dyn.unpinnedToast': 'Unpinned from History',
      'dyn.verCurrent': 'Current',
      'dyn.verLocal': 'Local Backup',
      'dyn.verUpdateBtn': '🚀 Update v{ver}',
      'dyn.verRollbackBtn': '⏪ Rollback v{ver}'
    }
  };

  let currentLang = (localStorage.getItem('snapflow_lang') === 'en') ? 'en' : 'th';

  function t(key, vars = null) {
    const dict = DICT[currentLang] || DICT.th;
    let str = (dict[key] !== undefined) ? dict[key] : (DICT.th[key] || key);
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return str;
  }

  function apply(lang) {
    if (lang === 'th' || lang === 'en') {
      currentLang = lang;
      try { localStorage.setItem('snapflow_lang', currentLang); } catch (_) {}
    }
    document.documentElement.lang = currentLang;

    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });
    document.querySelectorAll('[data-i18n-html]').forEach(el => {
      const key = el.getAttribute('data-i18n-html');
      if (key) el.innerHTML = t(key);
    });
    document.querySelectorAll('[data-i18n-title]').forEach(el => {
      const key = el.getAttribute('data-i18n-title');
      if (key) el.title = t(key);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) el.placeholder = t(key);
    });

    const langLabel = document.getElementById('lbl-lang-toggle');
    if (langLabel) {
      langLabel.textContent = currentLang === 'th' ? 'TH' : 'EN';
    }
  }

  window.SnapFlowI18n = {
    t,
    apply,
    getLang: () => currentLang,
    setLang: (lang) => {
      apply(lang);
      return currentLang;
    }
  };
})();
