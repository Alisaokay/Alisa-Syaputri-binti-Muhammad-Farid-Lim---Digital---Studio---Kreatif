const fs = require('node:fs');
const path = require('node:path');
const { db, initDefaults } = require('./db');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
const IMG_DIR = path.join(UPLOADS_DIR, 'images');
const AUDIO_DIR = path.join(UPLOADS_DIR, 'audio');
const PDF_DIR = path.join(UPLOADS_DIR, 'pdfs');

function ensureUploadDirs() {
  fs.mkdirSync(IMG_DIR, { recursive: true });
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.mkdirSync(PDF_DIR, { recursive: true });
}

function buildArtSvg({ title, subtitle, bg1, bg2, accent1, accent2, motif }) {
  const shapes = {
    horizon: `
      <circle cx="600" cy="370" r="190" fill="url(#glow)" opacity="0.9"/>
      <path d="M0 540 Q300 440 600 510 T1200 490 L1200 800 L0 800 Z" fill="${bg2}" opacity="0.85"/>
      <path d="M0 610 Q400 540 800 620 T1200 580 L1200 800 L0 800 Z" fill="#07080d" opacity="0.9"/>
      <line x1="120" y1="530" x2="1080" y2="530" stroke="${accent1}" stroke-width="1.5" stroke-dasharray="6 10" opacity="0.5"/>`,
    prism: `
      <polygon points="600,110 920,620 280,620" fill="none" stroke="url(#glow)" stroke-width="3" opacity="0.85"/>
      <polygon points="600,180 850,590 350,590" fill="url(#glow)" opacity="0.16"/>
      <line x1="80" y1="430" x2="460" y2="355" stroke="#ffffff" stroke-width="3" opacity="0.7"/>
      <polygon points="735,345 1140,260 1140,320" fill="${accent1}" opacity="0.45"/>
      <polygon points="745,365 1140,340 1140,400" fill="${accent2}" opacity="0.45"/>
      <circle cx="600" cy="390" r="68" fill="${accent1}" opacity="0.8"/>`,
    nebula: `
      <ellipse cx="520" cy="380" rx="340" ry="180" transform="rotate(-18 520 380)" fill="url(#glow)" opacity="0.35"/>
      <ellipse cx="670" cy="420" rx="280" ry="120" transform="rotate(24 670 420)" fill="${accent2}" opacity="0.22"/>
      <circle cx="600" cy="390" r="110" fill="none" stroke="${accent1}" stroke-width="2" opacity="0.65"/>
      <circle cx="600" cy="390" r="185" fill="none" stroke="#ffffff" stroke-width="1" stroke-dasharray="4 12" opacity="0.35"/>
      <circle cx="435" cy="310" r="10" fill="#ffffff" opacity="0.9"/>
      <circle cx="790" cy="450" r="14" fill="${accent1}" opacity="0.95"/>`,
    arch: `
      <rect x="330" y="130" width="540" height="580" rx="270" fill="none" stroke="${accent1}" stroke-width="2.5" opacity="0.7"/>
      <rect x="380" y="180" width="440" height="530" rx="220" fill="url(#glow)" opacity="0.2"/>
      <rect x="440" y="250" width="320" height="460" rx="160" fill="#090b12" opacity="0.88"/>
      <circle cx="600" cy="340" r="54" fill="${accent1}" opacity="0.9"/>
      <path d="M220 660 L980 660" stroke="${accent2}" stroke-width="2" opacity="0.6"/>`,
    waves: `
      <path d="M0 320 C240 210, 460 440, 720 310 C940 200, 1080 350, 1200 280" fill="none" stroke="${accent1}" stroke-width="4" opacity="0.85"/>
      <path d="M0 380 C260 270, 480 500, 740 370 C960 260, 1080 410, 1200 340" fill="none" stroke="${accent2}" stroke-width="3" opacity="0.7"/>
      <path d="M0 440 C280 330, 500 560, 760 430 C980 320, 1080 470, 1200 400" fill="none" stroke="#ffffff" stroke-width="1.5" opacity="0.4"/>
      <circle cx="860" cy="240" r="85" fill="url(#glow)" opacity="0.65"/>`,
    botanical: `
      <circle cx="600" cy="370" r="210" fill="url(#glow)" opacity="0.25"/>
      <path d="M600 660 C600 500, 600 320, 600 170" stroke="${accent1}" stroke-width="4" stroke-linecap="round"/>
      <path d="M600 480 C470 460, 410 360, 460 290 C530 330, 580 400, 600 480 Z" fill="${accent1}" opacity="0.72"/>
      <path d="M600 420 C730 390, 780 290, 720 220 C650 260, 610 340, 600 420 Z" fill="${accent2}" opacity="0.72"/>
      <path d="M600 320 C510 280, 490 200, 540 150 C585 195, 600 260, 600 320 Z" fill="#ffffff" opacity="0.35"/>`
  };

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" width="1200" height="800">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="45%" r="55%">
      <stop offset="0%" stop-color="${accent1}"/>
      <stop offset="55%" stop-color="${accent2}" stop-opacity="0.6"/>
      <stop offset="100%" stop-color="${bg1}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#ffffff" stroke-opacity="0.04" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="1200" height="800" fill="url(#bg)"/>
  <rect width="1200" height="800" fill="url(#grid)"/>
  <circle cx="190" cy="140" r="2.5" fill="#ffffff" opacity="0.5"/>
  <circle cx="960" cy="170" r="3" fill="${accent1}" opacity="0.6"/>
  <circle cx="1030" cy="610" r="2" fill="#ffffff" opacity="0.4"/>
  <circle cx="240" cy="640" r="3" fill="${accent2}" opacity="0.5"/>
  ${shapes[motif] || shapes.horizon}
  <rect x="44" y="44" width="1112" height="712" rx="22" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1.5"/>
  <text x="82" y="704" fill="#ffffff" fill-opacity="0.92" font-family="Georgia, serif" font-size="34" letter-spacing="1">${title}</text>
  <text x="82" y="734" fill="${accent1}" fill-opacity="0.88" font-family="Arial, sans-serif" font-size="14" letter-spacing="4">${subtitle.toUpperCase()}</text>
</svg>`;
}

function generateWavTrack(filePath, { durationSec, chords, tempoBpm, waveType }) {
  const sampleRate = 22050;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2; // 16-bit mono PCM
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const beatSec = 60 / tempoBpm;
  const barSec = beatSec * 4;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / barSec) % chords.length;
    const chord = chords[chordIdx];
    const barPos = (t % barSec) / barSec;
    const beatPos = (t % beatSec) / beatSec;

    // Fade in and out smoothly over the entire track
    let masterEnv = 1;
    if (t < 0.8) masterEnv = t / 0.8;
    else if (t > durationSec - 1.2) masterEnv = Math.max(0, (durationSec - t) / 1.2);

    // Warm pad from chord frequencies
    let pad = 0;
    for (let c = 0; c < chord.length; c++) {
      const f = chord[c];
      const detune = 1 + (c % 2 === 0 ? 0.0025 : -0.002);
      if (waveType === 'synth') {
        pad += Math.sin(2 * Math.PI * f * t) * 0.55 + Math.sin(2 * Math.PI * f * 2 * t) * 0.18;
      } else if (waveType === 'bell') {
        pad += Math.sin(2 * Math.PI * f * t) * 0.5 + Math.sin(2 * Math.PI * f * 3 * t) * 0.1 * Math.exp(-barPos * 3);
      } else {
        pad += Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * detune * t);
      }
    }
    pad /= chord.length;

    // Gentle arpeggio note per eighth-beat
    const arpIdx = Math.floor((t / (beatSec / 2))) % chord.length;
    const arpFreq = chord[arpIdx] * 2;
    const arpEnv = Math.exp(-((t % (beatSec / 2)) / (beatSec / 2)) * 4.5);
    const arp = Math.sin(2 * Math.PI * arpFreq * t) * arpEnv * 0.28;

    // Soft sub-pulse on quarter beats
    const pulseEnv = Math.exp(-beatPos * 7);
    const sub = Math.sin(2 * Math.PI * (chord[0] / 2) * t) * pulseEnv * 0.25;

    const sample = Math.max(-0.92, Math.min(0.92, (pad * 0.42 + arp + sub) * masterEnv));
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }

  fs.writeFileSync(filePath, buffer);
  return buffer.length;
}

function escapePdfText(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function generateMultiPagePdf(filePath, { title, author, subtitle, pages }) {
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // placeholder 1
  const pagesId = addObj(''); // placeholder 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  const pageIds = [];

  pages.forEach((page, idx) => {
    const lines = [];
    // Dark stylish top banner bar
    lines.push('0.07 0.09 0.14 rg 0 722 595 120 re f');
    lines.push('0.96 0.62 0.04 rg 48 740 500 3 re f');

    // Header text
    lines.push('BT /F2 18 Tf 1 1 1 rg 48 790 Td (' + escapePdfText(title) + ') Tj ET');
    lines.push('BT /F1 10 Tf 0.96 0.75 0.35 rg 48 766 Td (' + escapePdfText(`${subtitle}  |  Oleh ${author}`) + ') Tj ET');

    // Chapter heading
    lines.push('BT /F2 15 Tf 0.10 0.14 0.22 rg 48 680 Td (' + escapePdfText(page.heading) + ') Tj ET');
    lines.push('0.88 0.90 0.94 RG 1 w 48 668 m 547 668 l S');

    // Body paragraphs
    let y = 638;
    for (const para of page.paragraphs) {
      const words = para.split(' ');
      let current = '';
      for (const word of words) {
        const test = current ? current + ' ' + word : word;
        if (test.length > 76) {
          lines.push(`BT /F1 11.5 Tf 0.18 0.21 0.28 rg 48 ${y} Td (${escapePdfText(current)}) Tj ET`);
          y -= 18;
          current = word;
        } else {
          current = test;
        }
      }
      if (current) {
        lines.push(`BT /F1 11.5 Tf 0.18 0.21 0.28 rg 48 ${y} Td (${escapePdfText(current)}) Tj ET`);
        y -= 18;
      }
      y -= 12;
    }

    // Callout box near bottom
    if (page.callout) {
      lines.push('0.96 0.97 0.99 rg 48 110 499 72 re f');
      lines.push('0.96 0.62 0.04 rg 48 110 5 72 re f');
      lines.push('BT /F2 10.5 Tf 0.10 0.14 0.22 rg 66 158 Td (Nota Kurator:) Tj ET');
      lines.push('BT /F1 10 Tf 0.25 0.30 0.38 rg 66 136 Td (' + escapePdfText(page.callout) + ') Tj ET');
    }

    // Footer
    lines.push('0.88 0.90 0.94 RG 0.8 w 48 58 m 547 58 l S');
    lines.push(`BT /F1 9.5 Tf 0.45 0.50 0.58 rg 48 40 Td (Alisa Studio Digital Vault) Tj ET`);
    lines.push(`BT /F1 9.5 Tf 0.45 0.50 0.58 rg 490 40 Td (Halaman ${idx + 1} / ${pages.length}) Tj ET`);

    const streamContent = lines.join('\n');
    const contentId = addObj(`<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream`);
    const pageId = addObj(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  });

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const buf = Buffer.from(pdf, 'utf8');
  fs.writeFileSync(filePath, buf);
  return { size: buf.length, pageCount: pages.length };
}

async function seedIfEmpty() {
  ensureUploadDirs();
  const adminId = await initDefaults();

  const countRow = await db.get('SELECT COUNT(*) AS cnt FROM items');
  if (Number(countRow?.cnt || 0) > 0) return;

  const aina = await db.get('SELECT id FROM users WHERE username = ?', ['aina']);
  const ainaId = aina ? aina.id : adminId;

  const insertItemSql = `
    INSERT INTO items (
      type, title, description, category, creator_name,
      file_url, cover_url, duration_sec, page_count, file_size,
      palette, featured, views, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  const insertItem = {
    run: (...args) => db.run(insertItemSql, args),
  };

  // 1. SEED GALLERY IMAGES (6 curated artworks)
  const artworks = [
    {
      file: 'senja-nusantara.svg',
      title: 'Senja di Nusantara',
      subtitle: 'Koleksi Horizon Digital',
      description: 'Karya visual minimalis yang merakam detik matahari terbenam di ufuk laut tropika dengan biasan keemasan dan siluet pergunungan senja.',
      category: 'Landskap Digital',
      bg1: '#0f172a',
      bg2: '#31102f',
      accent1: '#f59e0b',
      accent2: '#ec4899',
      motif: 'horizon',
      palette: '#0f172a,#31102f,#f59e0b,#ec4899',
      featured: 1,
      views: 428,
    },
    {
      file: 'prisma-cahaya.svg',
      title: 'Prisma Cahaya Kosmik',
      subtitle: 'Seni Geometri Abstrak',
      description: 'Pembiasan spektrum warna melalui prisma kristal di ruang gelap — simbol kreativiti tanpa sempadan dalam reka bentuk moden.',
      category: 'Abstrak & Geometri',
      bg1: '#090d16',
      bg2: '#131d33',
      accent1: '#06b6d4',
      accent2: '#a855f7',
      motif: 'prism',
      palette: '#090d16,#06b6d4,#a855f7,#ffffff',
      featured: 1,
      views: 312,
    },
    {
      file: 'nebula-sutera.svg',
      title: 'Nebula Sutera Malam',
      subtitle: 'Eksplorasi Galaksi',
      description: 'Awan kosmik yang berputar lembut mengelilingi teras cahaya zamrud dan emas, dicipta sebagai latar visual meditatif.',
      category: 'Angkasa & Sci-Fi',
      bg1: '#060812',
      bg2: '#0b2229',
      accent1: '#10b981',
      accent2: '#3b82f6',
      motif: 'nebula',
      palette: '#060812,#10b981,#3b82f6,#0b2229',
      featured: 0,
      views: 274,
    },
    {
      file: 'gerbang-warisan.svg',
      title: 'Gerbang Warisan Futuristik',
      subtitle: 'Seni Bina Kontemporari',
      description: 'Gabungan lengkungan klasik dan garisan neon moden yang membayangkan seni bina galeri masa hadapan.',
      category: 'Seni Bina',
      bg1: '#140f0a',
      bg2: '#291c12',
      accent1: '#fbbf24',
      accent2: '#f97316',
      motif: 'arch',
      palette: '#140f0a,#fbbf24,#f97316,#291c12',
      featured: 0,
      views: 195,
    },
    {
      file: 'alunan-harmoni.svg',
      title: 'Alunan Frekuensi Harmoni',
      subtitle: 'Visualisasi Bunyi',
      description: 'Terjemahan visual gelombang muzik ambient dalam bentuk garisan mengalir yang bertindak balas dengan ritma ruang.',
      category: 'Abstrak & Geometri',
      bg1: '#090915',
      bg2: '#1c1038',
      accent1: '#f43f5e',
      accent2: '#8b5cf6',
      motif: 'waves',
      palette: '#090915,#f43f5e,#8b5cf6,#1c1038',
      featured: 0,
      views: 241,
    },
    {
      file: 'flora-obsidian.svg',
      title: 'Flora Obsidian Emas',
      subtitle: 'Ilustrasi Botani Moden',
      description: 'Daunan tropika digayakan dalam tona zamrud dan emas metalik di atas kanvas gelap obsidian yang elegan.',
      category: 'Ilustrasi Botani',
      bg1: '#07110d',
      bg2: '#102920',
      accent1: '#34d399',
      accent2: '#fbbf24',
      motif: 'botanical',
      palette: '#07110d,#34d399,#fbbf24,#102920',
      featured: 1,
      views: 367,
    },
  ];

  const imageIds = [];
  for (const art of artworks) {
    const outPath = path.join(IMG_DIR, art.file);
    const svg = buildArtSvg(art);
    fs.writeFileSync(outPath, svg, 'utf8');
    const url = `/uploads/images/${art.file}`;
    const info = await insertItem.run(
      'image',
      art.title,
      art.description,
      art.category,
      'Alisa Syaputri binti Muhammad Farid Lim',
      url,
      url,
      0,
      0,
      Buffer.byteLength(svg, 'utf8'),
      art.palette,
      art.featured,
      art.views,
      adminId
    );
    imageIds.push(Number(info.lastInsertRowid));
  }

  // 2. SEED SOUNDTRACK AUDIO TRACKS (4 playable synthesized WAV tracks)
  const tracks = [
    {
      file: 'langit-senja-ambient.wav',
      title: 'Langit Senja (Ambient Pad)',
      description: 'Runut bunyi ambient yang menenangkan dengan lapisan kord hangat untuk sesi membaca buku PDF atau melayari galeri seni.',
      category: 'Ambient & Fokus',
      cover: '/uploads/images/senja-nusantara.svg',
      durationSec: 24,
      tempoBpm: 72,
      waveType: 'pad',
      chords: [
        [220.0, 261.63, 329.63, 392.0], // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [130.81, 196.0, 246.94, 329.63], // Cmaj7
        [196.0, 246.94, 293.66, 392.0], // G6
      ],
      featured: 1,
      views: 589,
    },
    {
      file: 'kristal-cyber-synth.wav',
      title: 'Kristal Neon 2088',
      description: 'Rentak synthwave berinspirasikan filem sci-fi klasik dengan arpeggio berkilau dan bassline berdenyut.',
      category: 'Synthwave & Sinematik',
      cover: '/uploads/images/prisma-cahaya.svg',
      durationSec: 20,
      tempoBpm: 96,
      waveType: 'synth',
      chords: [
        [146.83, 220.0, 261.63, 329.63], // Dm9
        [116.54, 174.61, 220.0, 293.66], // Bbmaj7
        [130.81, 196.0, 261.63, 329.63], // C
        [110.0, 164.81, 220.0, 277.18], // A
      ],
      featured: 1,
      views: 462,
    },
    {
      file: 'hujan-di-taman-lofi.wav',
      title: 'Hujan di Taman Zamrud',
      description: 'Melodi loceng lembut dan kord lo-fi santai yang sesuai dijadikan muzik latar waktu malam.',
      category: 'Lo-Fi & Santai',
      cover: '/uploads/images/flora-obsidian.svg',
      durationSec: 22,
      tempoBpm: 78,
      waveType: 'bell',
      chords: [
        [196.0, 246.94, 293.66, 369.99], // Gmaj7
        [164.81, 196.0, 246.94, 293.66], // Em7
        [220.0, 261.63, 329.63, 392.0], // Am7
        [146.83, 220.0, 261.63, 369.99], // D7
      ],
      featured: 0,
      views: 318,
    },
    {
      file: 'gema-angkasa-epos.wav',
      title: 'Gema Angkasa Raya',
      description: 'Komposisi orkestra digital yang megah untuk mengiringi projek penceritaan visual dan dokumentari kreatif.',
      category: 'Skor Epik',
      cover: '/uploads/images/nebula-sutera.svg',
      durationSec: 24,
      tempoBpm: 84,
      waveType: 'pad',
      chords: [
        [130.81, 196.0, 261.63, 311.13], // Cm
        [103.83, 155.56, 207.65, 261.63], // Ab
        [116.54, 174.61, 233.08, 293.66], // Bb
        [98.0, 146.83, 196.0, 246.94], // G
      ],
      featured: 0,
      views: 277,
    },
  ];

  const audioIds = [];
  for (const tr of tracks) {
    const outPath = path.join(AUDIO_DIR, tr.file);
    const size = generateWavTrack(outPath, tr);
    const info = await insertItem.run(
      'audio',
      tr.title,
      tr.description,
      tr.category,
      'Alisa Syaputri binti Muhammad Farid Lim',
      `/uploads/audio/${tr.file}`,
      tr.cover,
      tr.durationSec,
      0,
      size,
      '',
      tr.featured,
      tr.views,
      adminId
    );
    audioIds.push(Number(info.lastInsertRowid));
  }

  // 3. SEED PDF BOOKS (3 multi-page readable PDF books)
  const books = [
    {
      file: 'panduan-seni-visual-moden.pdf',
      title: 'Manifesto Seni Visual & Cahaya',
      subtitle: 'Edisi Kurator Digital 2026',
      description: 'Buku panduan komprehensif tentang teori warna gelap, komposisi simetri, pencahayaan digital dan penceritaan melalui ilustrasi moden.',
      category: 'Reka Bentuk & Seni',
      cover: '/uploads/images/gerbang-warisan.svg',
      featured: 1,
      views: 514,
      pages: [
        {
          heading: 'Bab 1: Falsafah Kanvas Gelap',
          paragraphs: [
            'Dalam reka bentuk digital kontemporari, ruang gelap bukan sekadar ketiadaan cahaya — ia adalah pentas yang membolehkan setiap percikan warna bernafas dan bersinar dengan penuh emosi.',
            'Apabila mata audiens menatap skrin dalam mod obsidian, fokus mereka tertumpu secara semula jadi kepada kontras hangat seperti kuning ambar, zamrud dan biasan neon yang terkawal.',
            'Setiap karya dalam koleksi Alisa Studio dibina berasaskan keseimbangan antara ketenangan ruang negatif dan ketajaman butiran geometri.'
          ],
          callout: 'Gunakan maksimum dua warna aksen utama pada kanvas gelap agar hierarki visual kekal elegan dan tidak memenatkan mata.'
        },
        {
          heading: 'Bab 2: Ritma Komposisi & Simetri',
          paragraphs: [
            'Komposisi yang kuat membimbing pandangan penonton dari titik fokal utama ke elemen sokongan secara lancar tanpa rasa tergesa-gesa.',
            'Gerbang, bulatan dan garis ufuk merupakan bentuk arketaip yang memberi rasa stabil serta kedalaman perspektif dalam karya dua dimensi.',
            'Cuba gabungkan grid halus di latar belakang untuk memberi tekstur teknikal yang menyatukan seni tradisional dengan estetika futuristik.'
          ],
          callout: 'Latihan praktikal: Lakarkan tiga garisan panduan sebelum meletakkan sebarang warna atau tekstur.'
        },
        {
          heading: 'Bab 3: Menyatukan Audio & Visual',
          paragraphs: [
            'Pengalaman menikmati karya seni menjadi berkali ganda lebih mendalam apabila digandingkan dengan soundtrack ambient yang selaras dengan mood gambar.',
            'Di platform ini, pengunjung boleh memutarkan muzik latar sambil menelaah galeri dan membaca halaman demi halaman buku digital secara serentak.'
          ],
          callout: 'Cuba mainkan runut "Langit Senja" semasa meneliti halaman terakhir buku ini!'
        }
      ]
    },
    {
      file: 'jurnal-produksi-soundtrack.pdf',
      title: 'Jurnal Produksi Soundtrack Sinematik',
      subtitle: 'Nota Studio Muzik & Sintesis',
      description: 'Catatan teknik pembinaan atmosfera bunyi menggunakan lapisan pad harmonik, arpeggio berirama dan dinamik ruang untuk filem dan permainan.',
      category: 'Muzik & Audio',
      cover: '/uploads/images/alunan-harmoni.svg',
      featured: 1,
      views: 389,
      pages: [
        {
          heading: 'Bab 1: Anatomi Runut Bunyi Beremosi',
          paragraphs: [
            'Sesebuah soundtrack yang berjaya tidak semestinya padat dengan puluhan instrumen. Sering kali, empat nota yang disusun dengan jarak harmoni yang tepat sudah mencukupi untuk membangkitkan nostalgia.',
            'Kord minor tujuh dan major tujuh memberikan warna bunyi yang luas, terapung serta sesuai untuk latar penceritaan moden.'
          ],
          callout: 'Pastikan frekuensi sub-bass dan mid-range mempunyai ruang tersendiri supaya bunyi kekal jernih.'
        },
        {
          heading: 'Bab 2: Dinamik & Ruang Bernafas',
          paragraphs: [
            'Gelombang bunyi memerlukan turun naik intensiti. Pengenalan yang perlahan (fade-in) menarik pendengar masuk ke dalam dunia audio secara semula jadi.',
            'Gunakan arpeggio pantas secara bersahaja sebagai tekstur bergerak di atas kord pad yang pegun bagi mencipta rasa kemajuan masa.'
          ],
          callout: 'Semua soundtrack di Alisa Studio sedia distrim terus dengan pemain audio berterusan di bahagian bawah skrin.'
        }
      ]
    },
    {
      file: 'antologi-cerita-fajar.pdf',
      title: 'Antologi Cerita Fajar di Nusantara',
      subtitle: 'Karya Sastera & Eksperimental',
      description: 'Himpunan tiga cerpen pendek bertemakan perjalanan malam, kota bercahaya dan harapan baharu di persisiran Nusantara.',
      category: 'Sastera & Cerita',
      cover: '/uploads/images/nebula-sutera.svg',
      featured: 0,
      views: 298,
      pages: [
        {
          heading: 'Bahagian I: Pelabuhan Bintang',
          paragraphs: [
            'Malam itu angin laut membawa bau hujan yang belum turun. Di hujung jeti kayu, lampu isyarat berkelip seperti degup jantung sebuah kota yang enggan tidur.',
            'Zarif membuka buku sketsanya dan melakar bayang kapal kargo yang berlalu perlahan di bawah langit ungu gelap. Di sisinya, radio kecil mengalunkan lagu tanpa lirik.'
          ],
          callout: 'Sebuah kisah tentang kesabaran dan seni memerhati detik-detik kecil kehidupan.'
        },
        {
          heading: 'Bahagian II: Menara Kaca',
          paragraphs: [
            'Ketika fajar menyingsing, seluruh menara kaca di tengah kota memantulkan warna keemasan seolah-olah dibina daripada cahaya tulen.',
            'Setiap kisah yang kita tinggalkan di dunia digital adalah jambatan buat generasi yang akan menemui suara kita pada masa hadapan.'
          ],
          callout: 'Terima kasih kerana membaca! Jangan lupa tinggalkan komen dan like anda di platform.'
        }
      ]
    }
  ];

  const pdfIds = [];
  for (const bk of books) {
    const outPath = path.join(PDF_DIR, bk.file);
    const { size, pageCount } = generateMultiPagePdf(outPath, {
      title: bk.title,
      author: 'Alisa Syaputri binti Muhammad Farid Lim',
      subtitle: bk.subtitle,
      pages: bk.pages,
    });
    const info = await insertItem.run(
      'pdf',
      bk.title,
      bk.description,
      bk.category,
      'Alisa Syaputri binti Muhammad Farid Lim',
      `/uploads/pdfs/${bk.file}`,
      bk.cover,
      0,
      pageCount,
      size,
      '',
      bk.featured,
      bk.views,
      adminId
    );
    pdfIds.push(Number(info.lastInsertRowid));
  }

  // 4. SEED INITIAL LIKES, SUBSCRIPTION & COMMENTS
  const likeSql = db.isPostgres
    ? 'INSERT INTO likes (user_id, item_id) VALUES (?, ?) ON CONFLICT (user_id, item_id) DO NOTHING'
    : 'INSERT OR IGNORE INTO likes (user_id, item_id) VALUES (?, ?)';
  for (const id of [imageIds[0], imageIds[1], audioIds[0], pdfIds[0]]) {
    await db.run(likeSql, [adminId, id]);
    await db.run(likeSql, [ainaId, id]);
  }
  await db.run(likeSql, [ainaId, imageIds[5]]);
  await db.run(likeSql, [ainaId, audioIds[1]]);

  const subSql = db.isPostgres
    ? 'INSERT INTO subscriptions (user_id, channel_slug, tier) VALUES (?, ?, ?) ON CONFLICT (user_id, channel_slug) DO NOTHING'
    : 'INSERT OR IGNORE INTO subscriptions (user_id, channel_slug, tier) VALUES (?, ?, ?)';
  await db.run(subSql, [ainaId, 'alisa-main', 'Ahli VIP']);

  const commentSql = 'INSERT INTO comments (item_id, user_id, content) VALUES (?, ?, ?)';
  await db.run(commentSql, [imageIds[0], ainaId, 'Warna senjanya sangat memukau! Kombinasi emas dan ungu gelap nampak begitu eksklusif.']);
  await db.run(commentSql, [imageIds[0], adminId, 'Terima kasih Aina! Karya ini dihasilkan khas untuk koleksi pembukaan 2026.']);
  await db.run(commentSql, [audioIds[0], ainaId, 'Lagu ini sangat tenang didengar sambil membaca buku PDF di platform ini.']);
  await db.run(commentSql, [pdfIds[0], ainaId, 'Bab 1 tentang falsafah kanvas gelap sangat membuka minda. Tahniah Admin!']);
}

module.exports = {
  seedIfEmpty,
  UPLOADS_DIR,
  IMG_DIR,
  AUDIO_DIR,
  PDF_DIR,
};
