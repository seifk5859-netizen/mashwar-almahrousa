import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
test('PWA manifest and icons exist', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'مشوار المحروسة');
  for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(root, 'public', icon.src)), icon.src);
});
test('core licensed models are present and raw exports are not shipped', () => {
  for (const file of ['hero-taxi.glb','classic-taxi.glb','tuk-tuk.glb','city-bus.glb','county-minibus.glb','palm-2.glb']) {
    assert.ok(fs.statSync(path.join(root, 'public/assets/models', file)).size > 10000, file);
  }
  assert.equal(fs.existsSync(path.join(root, 'public/assets/models/raw')), false);
});
test('Rocketbox hero and animations are present', () => {
  for (const file of ['Male_Adult_17.glb','rocketbox-anims-male.glb','rocketbox-anims-female.glb']) {
    assert.ok(fs.existsSync(path.join(root, 'public/assets/models/characters', file)), file);
  }
});
test('driveable garage vehicles have model files', () => {
  for (const file of ['hero-taxi.glb','classic-taxi.glb','riverside-sedan.glb','pickup.glb','tuk-tuk.glb','county-minibus.glb','city-bus.glb']) {
    assert.ok(fs.existsSync(path.join(root, 'public/assets/models', file)), file);
  }
});
