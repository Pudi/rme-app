// Salin library & model pengenal wajah ke public/ (file hasil generate, tidak di-commit)
import { cpSync, mkdirSync } from 'node:fs';

const src = 'node_modules/@vladmandic/face-api';
mkdirSync('public/vendor', { recursive: true });
mkdirSync('public/models', { recursive: true });
cpSync(`${src}/dist/face-api.js`, 'public/vendor/face-api.js');
for (const m of ['tiny_face_detector_model', 'face_landmark_68_tiny_model', 'face_recognition_model']) {
  cpSync(`${src}/model/${m}-weights_manifest.json`, `public/models/${m}-weights_manifest.json`);
  cpSync(`${src}/model/${m}.bin`, `public/models/${m}.bin`);
}
