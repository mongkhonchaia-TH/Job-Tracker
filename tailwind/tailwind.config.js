// สร้างไฟล์ tailwind.css จากคลาสที่ใช้ใน index.html (GitHub Action ทำให้อัตโนมัติเมื่อ index.html เปลี่ยน)
// สร้างเองในเครื่อง: npx tailwindcss@3.4.19 -c tailwind/tailwind.config.js -i tailwind/input.css -o tailwind.css --minify
// สีของธีมกลางคืน-กลางวัน: "tint" = น้ำเงินหลัก #1D5FE0 (ตัวอักษรขาวบนพื้นนี้อ่านง่าย 5.6:1)
// เขียว = เสร็จแล้ว, ส้มทอง = รอรับ/กำลังรอ, แดง = ยกเลิก/ผิดพลาด
module.exports = {
  content: ['./index.html'],
  theme: {
    extend: {
      colors: {
        tint: {
          50: '#E8EFFE', 100: '#D3E0FC', 200: '#A9C2F8', 300: '#7FA2F2', 400: '#4F80EA',
          500: '#2E6EF0', 600: '#1D5FE0', 700: '#1747B5', 800: '#133A91', 900: '#0E2C6E', 950: '#0A1E4A'
        },
        emerald: { 500: '#1A9E62', 600: '#138A54', 700: '#0E6B41' },
        amber: { 500: '#C27400', 600: '#B76E00', 700: '#8A5300' },
        orange: { 500: '#E2541E', 600: '#C9461A', 700: '#B43A0E' },
        rose: { 500: '#E5484D', 600: '#D9363E', 700: '#B42318' },
        red: { 500: '#E5484D', 600: '#D9363E', 700: '#B42318' },
        yellow: { 400: '#F5B300' },
        cyan: { 500: '#1597C4', 600: '#0F84AE', 700: '#0B6A8C' },
        blue: { 500: '#2E6EF0', 600: '#1D5FE0', 700: '#1747B5' }
      }
    }
  },
  plugins: []
};
