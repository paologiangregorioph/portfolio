/*
  ============================================================
  GENERA PHOTOS-DATA.JS INTERROGANDO CLOUDINARY (ADMIN API)
  ============================================================
  Non legge più le cartelle locali: chiede direttamente a
  Cloudinary quali foto esistono in ciascuna cartella-categoria.

  ⚠️ QUESTO FILE CONTIENE LE CHIAVI CLOUDINARY IN CHIARO.
  Va tenuto SOLO sul tuo PC: non caricarlo su Netlify, GitHub,
  o qualsiasi altro posto condiviso/pubblico.

  Richiede Node.js, il pacchetto cloudinary in Website e Python con Pillow.
  Il colore della firma viene ricalcolato solo per URL nuovi o aggiornati.
  ============================================================
*/

// ==== COMPILA QUI SOTTO CON I TUOI DATI CLOUDINARY ====
const CLOUDINARY_CLOUD_NAME = 'mzvooisd';
const CLOUDINARY_API_KEY = '718762386478992';
const CLOUDINARY_API_SECRET = 'UaJlY3dHqi_gqSlo0b51D2HE9HM';
// ========================================================

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const SITE_DIR = path.join(__dirname, '..', 'Website');
const cloudinary = createRequire(path.join(SITE_DIR, 'package.json'))('cloudinary').v2;

const JS_DIR = path.join(SITE_DIR, 'js');
const OUTPUT_FILE = path.join(JS_DIR, 'photos-data.js');
const ROOT_FOLDER = 'Images';
const SIGNATURE_ANALYSIS_VERSION = 2;

const CATEGORIES = [
  'eventi-musicali',
  'cittadinanza',
  'matrimoni',
  'feste-private',
  'ritratti',
  'automotive',
  'studio',
  'sport',
  '2024',
  '2025',
  '2026',
  'art'
];

cloudinary.config({
  cloud_name: CLOUDINARY_CLOUD_NAME,
  api_key: CLOUDINARY_API_KEY,
  api_secret: CLOUDINARY_API_SECRET
});

function filenameToTitle(filename) {
  const nameNoExt = filename.replace(/\.[^/.]+$/, '');
  const spaced = nameNoExt.replace(/[-_]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

async function scanCategory(category) {
  const folderPath = `${ROOT_FOLDER}/${category}`;
  let resources = [];
  let nextCursor;

  do {
    let query = cloudinary.search
      .expression(`folder:"${folderPath}"`)
      .max_results(500);
    if (nextCursor) query = query.next_cursor(nextCursor);

    const result = await query.execute();
    resources = resources.concat(result.resources);
    nextCursor = result.next_cursor;
  } while (nextCursor);

  if (resources.length === 0) {
    console.warn(`⚠️ Nessuna foto trovata su Cloudinary in ${folderPath}/`);
  }

  resources.sort((a, b) => a.public_id.localeCompare(b.public_id, 'it', { numeric: category === 'feste-private' }));

  return resources.map(res => {
    const filename = (res.filename || res.public_id.split('/').pop());
    const displayName = typeof res.display_name === 'string' ? res.display_name.trim() : '';
    const title = displayName || filenameToTitle(filename);
    return {
      src: res.secure_url,
      category,
      displayName: title,
      title,
      description: "",
      alt: title
    };
  });
}

async function buildPhotosArray() {
  let all = [];
  let total = 0;

  for (const category of CATEGORIES) {
    const photos = await scanCategory(category);
    console.log(`${category}: ${photos.length} foto trovate`);
    total += photos.length;
    all = all.concat(photos);
  }

  console.log(`\nTotale: ${total} foto`);
  return all;
}

function setSignatureColors(photos) {
  const previous = new Map();
  if (fs.existsSync(OUTPUT_FILE)) {
    const catalog = fs.readFileSync(OUTPUT_FILE, 'utf8');
    const analysisVersion = catalog.match(/^  Analisi firma: (\d+)$/m)?.[1];
    if (Number(analysisVersion) === SIGNATURE_ANALYSIS_VERSION) {
      for (const [, src, color] of catalog.matchAll(/src: ("(?:[^"\\]|\\.)*")[^\r\n]*?signatureColor: "(black|white)"/g)) {
        previous.set(JSON.parse(src), color);
      }
    }
  }

  const missing = [...new Set(photos.map(photo => photo.src))].filter(src => !previous.has(src));
  if (missing.length) {
    console.log(`Analisi luminosità: ${missing.length} foto nuove o aggiornate.`);
    const output = execFileSync('python', ['-X', 'utf8',
      path.join(__dirname, 'photo-signature-color.py'),
      path.join(SITE_DIR, 'Images', 'Firma.png')
    ], { input: JSON.stringify(missing), encoding: 'utf8' });
    for (const [src, color] of Object.entries(JSON.parse(output))) previous.set(src, color);
  }

  for (const photo of photos) {
    const color = previous.get(photo.src);
    if (color !== 'white' && color !== 'black') throw new Error(`Colore firma mancante per ${photo.src}`);
    photo.signatureColor = color;
  }
}

function escapeForJs(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function writeFile(photos) {
  if (!fs.existsSync(JS_DIR)) {
    fs.mkdirSync(JS_DIR, { recursive: true });
  }

  const lines = photos.map(p =>
    `  { src: "${escapeForJs(p.src)}", category: "${p.category}", displayName: "${escapeForJs(p.displayName)}", title: "${escapeForJs(p.title)}", description: "${escapeForJs(p.description)}", alt: "${escapeForJs(p.alt)}", signatureColor: "${p.signatureColor}" },`
  );

  const content = `/*
  ============================================================
  ELENCO FOTO — GENERATO AUTOMATICAMENTE DA CLOUDINARY, NON MODIFICARE A MANO
  ============================================================
  Generato il: ${new Date().toLocaleString('it-IT')}
  Analisi firma: ${SIGNATURE_ANALYSIS_VERSION}
  ============================================================
*/

const PHOTOS = [
${lines.join('\n')}
];
`;

  const temporary = `${OUTPUT_FILE}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, content, 'utf8');
    fs.renameSync(temporary, OUTPUT_FILE);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  console.log(`\n✅ js/photos-data.js aggiornato correttamente (${photos.length} foto).`);
}

async function main() {
  if (CLOUDINARY_API_KEY.includes('INCOLLA_QUI') || CLOUDINARY_API_SECRET.includes('INCOLLA_QUI')) {
    console.error('❌ Devi compilare CLOUDINARY_API_KEY e CLOUDINARY_API_SECRET in cima al file.');
    process.exit(1);
  }

  const photos = await buildPhotosArray();
  setSignatureColors(photos);
  writeFile(photos);
}

main().catch(err => {
  console.error('❌ Errore durante la generazione:', err.message);
  process.exit(1);
});
