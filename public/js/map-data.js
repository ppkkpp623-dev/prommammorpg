// แผนที่จำลองจากภาพถ่ายดาวเทียมโรงเรียนพรหมานุสรณ์จังหวัดเพชรบุรี
// ชื่ออาคารเป็นชื่อชั่วคราว เปลี่ยนเป็นชื่อจริงได้เลย
(function (root) {
  const MAP = {
    width: 1400,
    height: 2000,
    playerRadius: 12,
    spawn: { x: 748, y: 1150 },
    schoolName: 'โรงเรียนพรหมานุสรณ์จังหวัดเพชรบุรี',
    zones: [
      { type: 'ground', name: 'ชุมชนรอบโรงเรียน', x: 100, y: 0, w: 200, h: 470, color: '#b8b09a' },
      { type: 'forest', name: 'เขาและป่าหลังโรงเรียน', x: 300, y: 0, w: 1100, h: 470, color: '#2e6a39' },
      { type: 'ground', name: 'โรงเรียนพรหมานุสรณ์', x: 100, y: 470, w: 1300, h: 1470, color: '#cfc7b5' },
      { type: 'road', name: 'ถนนฝั่งตะวันตก', x: 40, y: 0, w: 60, h: 2000, color: '#55585f' },
      { type: 'road', name: 'ถนนหน้าโรงเรียน', x: 0, y: 1940, w: 1400, h: 60, color: '#55585f' },
      { type: 'road', name: 'ถนนกลางโรงเรียน', x: 728, y: 880, w: 40, h: 1060, color: '#8e939a' },
      { type: 'field', name: 'สนามฟุตบอล', x: 150, y: 1560, w: 540, h: 350, color: '#6aa84f' },
      { type: 'orchard', name: 'สวนผลไม้', x: 1180, y: 1000, w: 220, h: 450, color: '#7fb35f' },
      { type: 'lawn', name: 'สวนหย่อม', x: 640, y: 1320, w: 80, h: 100, color: '#7fb35f' },
    ],
    buildings: [
      { name: 'อาคาร 1', x: 460, y: 575, w: 540, h: 105, roof: '#5b6fb5' },
      { name: 'อาคาร 2', x: 460, y: 780, w: 530, h: 90, roof: '#8d949e' },
      { name: 'อาคาร 3', x: 1015, y: 785, w: 345, h: 85, roof: '#9aa1a8' },
      { name: 'อาคาร 4', x: 770, y: 905, w: 430, h: 85, roof: '#8f8aa8' },
      { name: 'หอประชุม', x: 450, y: 1005, w: 185, h: 410, roof: '#d9814e' },
      { name: 'อาคาร 5', x: 645, y: 1005, w: 75, h: 300, roof: '#e9ecef' },
      { name: 'อาคาร 6', x: 775, y: 1145, w: 140, h: 245, roof: '#c4c8cf' },
      { name: 'อาคาร 7', x: 925, y: 1065, w: 90, h: 325, roof: '#7a828c' },
      { name: 'อาคาร 8', x: 1025, y: 1030, w: 145, h: 360, roof: '#6c737d' },
      { name: 'อาคาร 9', x: 905, y: 1425, w: 165, h: 130, roof: '#e07a4a' },
      { name: 'อาคารขาว', x: 790, y: 1610, w: 110, h: 90, roof: '#f1f3f5' },
      { name: '', x: 920, y: 1590, w: 70, h: 120, roof: '#dee2e6' },
      { name: 'ศาลา', x: 1065, y: 1665, w: 155, h: 150, roof: '#c0392b' },
      { name: 'อาคารยาว', x: 1270, y: 1470, w: 110, h: 450, roof: '#d9774a' },
      { name: 'อาคารฝั่งซ้าย', x: 145, y: 1185, w: 285, h: 125, roof: '#8a8f96' },
      { name: 'โรงฝึกงาน', x: 170, y: 1395, w: 235, h: 125, roof: '#4b3f72' },
      { name: '', x: 150, y: 1040, w: 120, h: 100, roof: '#a0522d' },
      // บ้านเรือนรอบโรงเรียน
      { name: '', x: 120, y: 30, w: 70, h: 60, roof: '#8b4a3c' },
      { name: '', x: 210, y: 60, w: 70, h: 55, roof: '#a35d4a' },
      { name: '', x: 120, y: 150, w: 80, h: 60, roof: '#7a5548' },
      { name: '', x: 220, y: 200, w: 60, h: 70, roof: '#8b4a3c' },
      { name: '', x: 120, y: 300, w: 75, h: 55, roof: '#9c6b5a' },
      { name: '', x: 215, y: 340, w: 70, h: 60, roof: '#7a5548' },
    ],
  };

  MAP.blocked = function (x, y) {
    const r = MAP.playerRadius;
    if (x < r || y < r || x > MAP.width - r || y > MAP.height - r) return true;
    return MAP.buildings.some(b => x + r > b.x && x - r < b.x + b.w && y + r > b.y && y - r < b.y + b.h);
  };

  MAP.areaAt = function (x, y) {
    for (const b of MAP.buildings) {
      if (b.name && x > b.x - 40 && x < b.x + b.w + 40 && y > b.y - 40 && y < b.y + b.h + 40) return 'ใกล้ ' + b.name;
    }
    for (let i = MAP.zones.length - 1; i >= 0; i--) {
      const z = MAP.zones[i];
      if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z.name;
    }
    return MAP.schoolName;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
  else root.MAP_DATA = MAP;
})(typeof window !== 'undefined' ? window : globalThis);
