// สร้างไฟล์ tailwind.css จากคลาสที่ใช้ใน index.html (GitHub Action ทำให้อัตโนมัติเมื่อ index.html เปลี่ยน)
// สร้างเองในเครื่อง: npx tailwindcss@3.4.19 -c tailwind/tailwind.config.js -i tailwind/input.css -o tailwind.css --minify
// สีแบบ iOS: "tint" = สีหลักฟ้าของ iOS (systemBlue) และปรับเขียว/ส้ม/แดง ให้เป็นสีระบบของ iOS
module.exports = {
  content: ['./index.html'],
  theme: {
    extend: {
      colors: {
        tint: {
          50: '#EBF4FF', 100: '#D6E8FF', 200: '#B0D4FF', 300: '#7DB9FF', 400: '#3D98FF',
          500: '#1A88FF', 600: '#007AFF', 700: '#0062CC', 800: '#004FA3', 900: '#003B7A', 950: '#00274F'
        },
        emerald: { 500: '#34C759', 600: '#30B350', 700: '#248A3D' },
        amber: { 500: '#FF9500', 600: '#F08A00', 700: '#C93400' },
        orange: { 500: '#FF9500', 600: '#F08A00', 700: '#C93400' },
        rose: { 500: '#FF3B30', 600: '#FF3B30', 700: '#D70015' },
        red: { 500: '#FF3B30', 600: '#FF3B30', 700: '#D70015' },
        yellow: { 400: '#FFCC00' },
        cyan: { 500: '#32ADE6', 600: '#1C9BD6', 700: '#0071A4' },
        blue: { 500: '#007AFF', 600: '#007AFF', 700: '#0040DD' }
      }
    }
  },
  plugins: []
};
