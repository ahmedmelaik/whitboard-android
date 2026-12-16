// بيجهّز فولدر www/ اللي بيتحط جوه الـ APK:
// web/ (واجهة الويندوز زي ما هي) + android-web/ (طبقة الأندرويد) + تعديلات بسيطة في index.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const web = path.join(root, 'web');
const extra = path.join(root, 'android-web');
const out = path.join(root, 'www');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(web, out, { recursive: true });
fs.cpSync(extra, out, { recursive: true });
// .upstream ملف بيقول الواجهة جاية من أنهي commit في ريبو الويندوز، مش محتاجينه جوه الـ APK
fs.rmSync(path.join(out, '.upstream'), { force: true });

const file = path.join(out, 'index.html');
let html = fs.readFileSync(file, 'utf8');
const inject = (anchor, text, before = false) => {
  if (!html.includes(anchor)) throw new Error(`index.html: مش لاقي "${anchor}" — اتأكد إن واجهة الويندوز ما اتغيرتش`);
  html = html.replace(anchor, before ? text + anchor : anchor + text);
};
inject('<meta charset="UTF-8">', '\n<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">');
inject('<link rel="stylesheet" href="style.css">', '\n<link rel="stylesheet" href="android.css">');
inject('<script src="lib/jspdf.umd.min.js"></script>', '<script src="android-native.js"></script>\n', true);
inject('<script src="features2.js"></script>', '\n<script src="android-late.js"></script>');
html = html.replace('<html', `<html data-android-version="${pkg.version}"`);
fs.writeFileSync(file, html);

console.log(`www/ جاهز: أندرويد ${pkg.version} + واجهة الويندوز ${pkg.webVersion}`);
