// สร้างไฟล์ tailwind.css จากคลาสที่ใช้ใน index.html (GitHub Action ทำให้อัตโนมัติเมื่อ index.html เปลี่ยน)
// สร้างเองในเครื่อง: npx tailwindcss@3.4.19 -c tailwind/tailwind.config.js -i tailwind/input.css -o tailwind.css --minify
module.exports = {
  content: ['./index.html'],
  theme: { extend: {} },
  plugins: []
};
