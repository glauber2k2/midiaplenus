import test from 'node:test';
import assert from 'node:assert/strict';
import { reconhecer } from '../public/aparelho.js';

const casos = [
  ['iPhone no Safari', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1', 'iPhone', 5, 'iphone', 'iPhone'],
  ['iPhone no Chrome', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 CriOS/143.0 Mobile/15E148 Safari/604.1', 'iPhone', 5, 'iphone', 'iPhone'],
  ['iPad, que se apresenta como Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15', 'MacIntel', 5, 'iphone', 'iPad'],
  ['Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15', 'MacIntel', 0, 'mac', 'Mac'],
  ['Mac no Chrome', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36', 'MacIntel', 0, 'computador', 'computador'],
  ['Android no Chrome', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36', 'Linux armv81', 5, 'android', 'Android'],
  ['Android no navegador da Samsung', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36', 'Linux armv81', 5, 'samsung', 'Android'],
  ['Windows com tela de toque', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0', 'Win32', 10, 'computador', 'computador'],
];
for (const [quando, userAgent, platform, maxTouchPoints, guia, nome] of casos) {
  test(`reconhece ${quando}`, () => assert.deepEqual(reconhecer({ userAgent, platform, maxTouchPoints }), { guia, nome }));
}
