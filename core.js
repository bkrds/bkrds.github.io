/* BK RDS Web - cekirdek: protokol, EEPROM imaji, kart modelleri.
 * BK RDS Studio V3.5 (core.go, proto.go, models.go) ile ayni kurallar.
 * Tarayicida window.BKRDS, Node'da module.exports olarak kullanilir. */
(function (root) {
'use strict';

const MODELS = [
  { id: 1, name: 'BK RDS MINI 628 V1', minFW: 3, tmpFW: 4, fwBase: 0, layout: 2, maxPS: 4, imgLen: 113, carrier: false },
  { id: 2, name: 'ERDS V1.1 628', minFW: 1, tmpFW: 2, fwBase: 1, layout: 2, maxPS: 4, imgLen: 113, carrier: false },
  { id: 3, name: 'ERDS V1.1 1847', minFW: 1, tmpFW: 1, fwBase: 1, layout: 2, maxPS: 4, imgLen: 113, carrier: false },
  { id: 4, name: 'BK RDS MINI 1847 V1', minFW: 1, tmpFW: 1, fwBase: 0, layout: 2, maxPS: 4, imgLen: 113, carrier: false },
  { id: 5, name: 'BK RDS V1', minFW: 1, tmpFW: 1, fwBase: 1, layout: 2, maxPS: 4, imgLen: 113, carrier: true },
  { id: 6, name: 'BK RDS V2', minFW: 1, tmpFW: 1, fwBase: 1, layout: 2, maxPS: 4, imgLen: 113, carrier: true },
];
function modelById(id) { return MODELS.find(m => m.id === id) || null; }
function fwLabel(m, fw) { return (m && m.fwBase === 1 && fw >= 1) ? 'FW1.' + (fw - 1) : 'FW' + fw; }

const PTY_TR = ['0 - Yok / tanımsız', '1 - Haber', '2 - Güncel olaylar', '3 - Bilgi', '4 - Spor', '5 - Eğitim',
  '6 - Drama', '7 - Kültür', '8 - Bilim', '9 - Çeşitli', '10 - Pop müzik', '11 - Rock müzik',
  '12 - Hafif müzik', '13 - Hafif klasik', '14 - Ciddi klasik', '15 - Diğer müzik', '16 - Hava durumu',
  '17 - Ekonomi', '18 - Çocuk programları', '19 - Toplumsal konular', '20 - Din', '21 - Telefonlu program',
  '22 - Seyahat', '23 - Boş zaman', '24 - Caz', '25 - Country müzik', '26 - Ulusal müzik',
  '27 - Nostalji (eski şarkılar)', '28 - Halk müziği', '29 - Belgesel', '30 - Alarm testi', '31 - Alarm'];

// ---------------- karakterler ----------------
const ASCII_FOLD = { 'Ç': 'C', 'ç': 'c', 'Ğ': 'G', 'ğ': 'g', 'İ': 'I', 'ı': 'i', 'Ö': 'O', 'ö': 'o', 'Ş': 'S', 'ş': 's',
  'Ü': 'U', 'ü': 'u', 'Â': 'A', 'â': 'a', 'Î': 'I', 'î': 'i', 'Û': 'U', 'û': 'u' };
// EN 50067 Ek E, tablo E.1
const RDS_TABLE = { 'Ç': 0x8B, 'Ş': 0x8C, 'ç': 0x9B, 'ş': 0x9C, 'ğ': 0x9D, 'ı': 0x9E, 'Ğ': 0xA4, 'İ': 0xB5,
  'ö': 0x97, 'ü': 0x99, 'Ö': 0xD7, 'Ü': 0xD9, 'â': 0x90, 'î': 0x94, 'û': 0x98, 'Â': 0xD0, 'Î': 0xD4, 'Û': 0xD8 };
const RDS_REV = {}; for (const k in RDS_TABLE) RDS_REV[RDS_TABLE[k]] = k;

function encodeText(s, useTable) {
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c >= 0x20 && c < 0x7F) out.push(c);
    else if (useTable && RDS_TABLE[ch]) out.push(RDS_TABLE[ch]);
    else if (ASCII_FOLD[ch]) out.push(ASCII_FOLD[ch].charCodeAt(0));
    else out.push(0x3F);
  }
  return out;
}
function decodeText(b) {
  let s = '';
  for (const c of b) {
    if (c >= 0x20 && c < 0x7F) s += String.fromCharCode(c);
    else if (RDS_REV[c]) s += RDS_REV[c];
    else s += '?';
  }
  return s;
}
const runeLen = s => [...s].length;

// ---------------- AF ----------------
function afCode(mhz) {
  const c = Math.round((mhz - 87.5) * 10);
  if (!(c >= 1 && c <= 204)) throw new Error(mhz.toFixed(1) + ' MHz geçersiz (87.6 - 107.9 arası olmalı)');
  return c;
}
function parseAF(s) {
  const out = [];
  for (const f of s.replace(/[;,]/g, ' ').split(/\s+/).filter(Boolean)) {
    const v = Number(f);
    if (!isFinite(v)) throw new Error("'" + f + "' frekans değil (örnek: 101.7)");
    afCode(v); out.push(v);
  }
  if (out.length > 5) throw new Error('en fazla 5 alternatif frekans girilebilir');
  return out;
}
const formatAF = af => af.map(v => v.toFixed(1)).join(', ');

// ---------------- ayarlar ----------------
function defaultConfig() {
  return { psList: [{ text: 'RADYO', on: true }, { text: '', on: false }, { text: '', on: false }, { text: '', on: false }],
    psTime: 5, pi: 0x3039, pty: 10, music: true, stereo: false, rtOn: true, rt: '', eccOn: true, ecc: 0xE3,
    ctOn: true, afOn: false, af: [], tp: false, ta: false, rdsTable: false, rtab: false };
}

function validate(c, m) {
  let act = 0;
  c.psList.forEach((p, i) => {
    if (runeLen(p.text) > 8) throw new Error((i + 1) + '. istasyon adı 8 karakterden uzun');
    if (p.on) { if (!p.text.trim()) throw new Error((i + 1) + '. istasyon adı işaretli ama boş'); act++; }
  });
  if (act === 0) throw new Error('En az bir istasyon adı işaretli olmalı');
  if (act > m.maxPS) throw new Error(m.name + ' en fazla ' + m.maxPS + ' istasyon adı döndürebilir');
  if (!(c.psTime >= 2 && c.psTime <= 60)) throw new Error('Geçiş süresi 2-60 saniye arası olmalı');
  if (!c.pi) throw new Error('PI kodu 0000 olamaz');
  if (!(c.pty >= 0 && c.pty <= 31)) throw new Error('PTY 0-31 arası olmalı');
  if (runeLen(c.rt) > 64) throw new Error('RadioText en fazla 64 karakter olabilir');
  if (c.rtOn && !c.rt.trim()) throw new Error('RadioText açık ama metin boş');
  if (c.afOn) {
    if (!c.af.length) throw new Error('AF açık ama frekans girilmemiş');
    if (c.af.length > 5) throw new Error('en fazla 5 alternatif frekans');
    c.af.forEach(afCode);
  }
}

function ps8(s, table) {
  const b = encodeText(s, table).slice(0, 8);
  while (b.length < 8) b.push(0x20);
  return b;
}

// duzen 2 EEPROM imaji (113 byte); isaretli adlar once
function makeImage(c, m) {
  validate(c, m);
  const img = new Array(m.imgLen).fill(0);
  img[0] = 0xA5; img[1] = m.layout;
  let fl = 0;
  [c.rtOn, c.eccOn, c.ctOn, c.ta, c.music, c.stereo, c.rtab, c.tp].forEach((b, i) => { if (b) fl |= 1 << i; });
  img[2] = fl;
  img[3] = (c.pi >> 8) & 0xFF; img[4] = c.pi & 0xFF; img[5] = c.pty; img[6] = c.ecc & 0xFF;
  let af = [0xE0, 0xCD];
  if (c.afOn && c.af.length) {
    af = [224 + c.af.length].concat(c.af.map(afCode));
    if (af.length % 2) af.push(0xCD);
  }
  img[7] = af.length / 2;
  for (let i = 0; i < 6; i++) img[8 + i] = i < af.length ? af[i] : 0xCD;
  let rt = encodeText(c.rt, c.rdsTable).slice(0, 64);
  let nseg = 16;
  if (rt.length < 64) { rt.push(0x0D); nseg = Math.floor((rt.length + 3) / 4); }
  img[14] = nseg;
  const order = c.psList.filter(p => p.on).concat(c.psList.filter(p => !p.on));
  img[15] = c.psList.filter(p => p.on).length;
  for (let i = 0; i < 4; i++) ps8(order[i].text, c.rdsTable).forEach((b, k) => { img[0x10 + 8 * i + k] = b; });
  for (let i = 0; i < 64; i++) img[0x30 + i] = i < rt.length ? rt[i] : 0x20;
  img[0x70] = c.psTime;
  return img;
}

function trimRT(b) { const i = b.indexOf(0x0D); return i < 0 ? b : b.slice(0, i); }
const trimR = s => s.replace(/ +$/, '');

function configFromImage(img) {
  if (img.length < 0x58 || img[0] !== 0xA5) throw new Error('Ayarlar geçersiz (A5 işareti yok); kart henüz ayarlanmamış olabilir');
  const c = defaultConfig();
  const fl = img[2];
  c.rtOn = !!(fl & 1); c.eccOn = !!(fl & 2); c.ctOn = !!(fl & 4); c.ta = !!(fl & 8);
  c.music = !!(fl & 16); c.stereo = !!(fl & 32); c.rtab = !!(fl & 64); c.tp = !!(fl & 128);
  c.pi = img[3] << 8 | img[4]; c.pty = img[5] & 0x1F; c.ecc = img[6];
  c.af = [];
  if (img[8] >= 225 && img[8] <= 229) {
    const n = img[8] - 224;
    for (let i = 0; i < n && 9 + i < 14; i++) c.af.push(Math.round((87.5 + img[9 + i] / 10) * 10) / 10);
    c.afOn = c.af.length > 0;
  } else c.afOn = false;
  let raw = [];
  if (img[1] === 1) {
    c.psList = [{ text: trimR(decodeText(img.slice(0x10, 0x18))), on: true }, { text: '', on: false }, { text: '', on: false }, { text: '', on: false }];
    c.psTime = 5;
    raw = raw.concat(img.slice(0x10, 0x18));
    const rt = trimRT(img.slice(0x18, 0x58)); raw = raw.concat(rt); c.rt = trimR(decodeText(rt));
  } else if (img[1] === 2) {
    if (img.length < 0x71) throw new Error('eksik veri');
    let n = Math.min(Math.max(img[0x0F], 1), 4);
    c.psList = [];
    for (let i = 0; i < 4; i++) {
      const b = img.slice(0x10 + 8 * i, 0x18 + 8 * i); raw = raw.concat(b);
      c.psList.push({ text: trimR(decodeText(b)), on: i < n });
    }
    c.psTime = img[0x70]; if (!(c.psTime >= 2 && c.psTime <= 60)) c.psTime = 5;
    const rt = trimRT(img.slice(0x30, 0x70)); raw = raw.concat(rt); c.rt = trimR(decodeText(rt));
  } else throw new Error('bilinmeyen ayar düzeni (' + img[1] + ')');
  c.rdsTable = raw.some(b => RDS_REV[b]);
  return c;
}

// ---------------- saat ----------------
function mjd(d) { return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86400000) + 40587; }
function offsetField(d) {
  let half = Math.trunc(-d.getTimezoneOffset() / 30), sign = 0;
  if (half < 0) { sign = 0x20; half = -half; }
  return sign | (half & 0x1F);
}
function timePayload(d) {
  const m = mjd(d);
  return [(m >> 16) & 0xFF, (m >> 8) & 0xFF, m & 0xFF, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), offsetField(d)];
}

// ---------------- paketler ----------------
function frame(cmd, data) {
  const c = typeof cmd === 'string' ? cmd.charCodeAt(0) : cmd;
  data = data || [];
  let s = (c + data.length) & 0xFF;
  for (const b of data) s = (s + b) & 0xFF;
  return Uint8Array.from([0x55, 0xAA, c, data.length].concat(Array.from(data), [s]));
}
// {reply:{cmd,data}|null, used, done, error}
function parseReply(buf) {
  for (let i = 0; i + 1 < buf.length; i++) {
    if (buf[i] !== 0xAA || buf[i + 1] !== 0x55) continue;
    if (buf.length < i + 4) return { done: false };
    const n = buf[i + 3];
    if (buf.length < i + 5 + n) return { done: false };
    let s = 0;
    for (let k = i + 2; k < i + 4 + n; k++) s = (s + buf[k]) & 0xFF;
    if (s !== buf[i + 4 + n]) return { done: true, used: i + 5 + n, error: 'Karttan bozuk cevap geldi (kontrol toplamı hatalı)' };
    return { done: true, used: i + 5 + n, reply: { cmd: buf[i + 2], data: Array.from(buf.slice(i + 4, i + 4 + n)) } };
  }
  return { done: false };
}
function writeFrames(img) {
  const out = [];
  for (let a = 0; a < img.length; a += 16) out.push(frame('W', [a].concat(img.slice(a, a + 16))));
  return out;
}
function tempRTFrames(text) {
  if (!text.length) return [frame('P', [0])];
  let t = text.slice(0, 64);
  if (t.length < 64) t.push(0x0D);
  const nseg = Math.floor((t.length + 3) / 4);
  while (t.length < nseg * 4) t.push(0x20);
  const fr = [];
  for (let off = 0; off < t.length; off += 16) fr.push(frame('Q', [off].concat(t.slice(off, off + 16))));
  fr.push(frame('P', [nseg]));
  return fr;
}
const sameArr = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---------------- kart ----------------
// transport: { write(Uint8Array): Promise, read(ms): Promise<Array> (en fazla ms bekler),
//              now(): ms (istege bagli), sleep(ms): Promise (istege bagli) }
class Card {
  constructor(tr) { this.tr = tr; this.buf = []; }
  now() { return this.tr.now ? this.tr.now() : Date.now(); }
  sleep(ms) { return this.tr.sleep ? this.tr.sleep(ms) : new Promise(r => setTimeout(r, ms)); }
  async request(cmd, data, timeout) {
    this.buf = [];
    await this.tr.read(5);
    await this.tr.write(frame(cmd, data));
    const end = this.now() + timeout;
    while (this.now() < end) {
      const b = await this.tr.read(50);
      this.buf.push(...b);
      const r = parseReply(this.buf);
      if (r.done) {
        if (r.error) throw new Error(r.error);
        if (r.reply.cmd === 0x45) throw new Error('Kart komutu reddetti (E)');
        return r.reply;
      }
    }
    throw new Error('Karttan cevap gelmedi');
  }
  async version(timeout) {
    const r = await this.request('V', [], timeout || 600);
    if (r.cmd !== 0x56 || r.data.length < 3) throw new Error('Karttan beklenmeyen cevap');
    const d = r.data;
    return { fw: d[0], layout: d[1], clockValid: !!(d[2] & 1), tempRT: !!(d[2] & 2), carrier: !!(d[2] & 8),
      model: d.length >= 5 ? d[3] : 0, maxPS: d.length >= 5 ? d[4] : 0 };
  }
  checkVersion(v) {
    if (!v.model) throw new Error('Kartta eski firmware var (V' + v.fw + '). Önce BK RDS Studio ile güncelleyin.');
    const m = modelById(v.model);
    if (!m) throw new Error('Kart bilinmeyen bir model bildirdi (kod ' + v.model + '). Sayfanın yeni sürümü gerekebilir.');
    if (v.fw < m.minFW || v.layout !== m.layout) throw new Error(m.name + ' kartındaki firmware (' + fwLabel(m, v.fw) + ') çok eski. Önce BK RDS Studio ile güncelleyin.');
    return m;
  }
  async setCarrier(on) {
    const r = await this.request('C', [on ? 1 : 0], 600);
    if (r.cmd !== 0x4B || r.data.length !== 1 || r.data[0] !== 0x43) throw new Error('Karttan beklenmeyen cevap');
  }
  async readImage(n) {
    let img = [];
    for (let a = 0; a < n; a += 32) {
      const k = Math.min(32, n - a);
      const r = await this.request('R', [a, k], 800);
      if (r.cmd !== 0x44 || r.data.length !== k + 1 || r.data[0] !== a) throw new Error('Okuma cevabı hatalı');
      img = img.concat(r.data.slice(1));
    }
    return img;
  }
  async writeImage(img, progress) {
    const frames = writeFrames(img);
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      let ok = false, lastErr = 'Yazma onayı gelmedi';
      for (let tr = 0; tr < 3 && !ok; tr++) {
        try {
          const r = await this.request('W', Array.from(f.slice(4, f.length - 1)), 1500);
          if (r.cmd === 0x4B && r.data.length === 1 && r.data[0] === f[4]) ok = true;
          else lastErr = 'Kart yazmayı reddetti (adres ' + f[4] + ')';
        } catch (e) { lastErr = e.message; }
      }
      if (!ok) throw new Error(lastErr);
      if (progress) progress(i + 1, frames.length);
    }
  }
  async syncTime() {
    const lead = 15;
    let t = this.now(), wall = Date.now();
    let next = Math.floor(wall / 1000) * 1000 + 1000;
    if (next - wall < lead + 20) next += 1000;
    await this.sleep(next - wall - lead);
    const r = await this.request('T', timePayload(new Date(next)), 600);
    if (r.cmd !== 0x4B) throw new Error('Saat eşitleme onaylanmadı');
  }
  async readConfig() {
    const v = await this.version(600);
    const m = this.checkVersion(v);
    const img = await this.readImage(m.imgLen);
    return { v, m, cfg: configFromImage(img) };
  }
  async sendConfig(cfg, m, progress) {
    progress = progress || (() => {});
    const old = await this.readImage(m.imgLen);
    let img = makeImage(cfg, m);
    if (old[0] === 0xA5 && old[1] === m.layout) {
      const oldAB = !!(old[2] & 0x40);
      cfg.rtab = (!sameArr(old.slice(0x30, 0x70), img.slice(0x30, 0x70)) || old[14] !== img[14]) ? !oldAB : oldAB;
      img = makeImage(cfg, m);
    }
    if (sameArr(old, img)) progress('Ayarlar kartta zaten aynı.');
    else await this.writeImage(img, (d, t) => progress('Yazılıyor... ' + d + '/' + t));
    progress('Doğrulanıyor...');
    const back = await this.readImage(m.imgLen);
    if (!sameArr(back, img)) throw new Error('Doğrulama hatası: karttan okunan ayarlar gönderilenle aynı değil.');
    let msg = 'Ayarlar karta yazıldı ve doğrulandı.';
    if (cfg.ctOn) { progress('Saat eşitleniyor...'); await this.syncTime(); msg += ' Saat eşitlendi.'; }
    return msg;
  }
  async sendTempRT(text, useTable) {
    for (const f of tempRTFrames(encodeText(text, useTable))) {
      const r = await this.request(f[2], Array.from(f.slice(4, f.length - 1)), 600);
      if (r.cmd !== 0x4B) throw new Error('Kart anlık yazıyı kabul etmedi (firmware eski olabilir)');
    }
  }
}

const API = { MODELS, modelById, fwLabel, PTY_TR, encodeText, decodeText, runeLen, afCode, parseAF, formatAF,
  defaultConfig, validate, makeImage, configFromImage, mjd, offsetField, timePayload, frame, parseReply,
  writeFrames, tempRTFrames, Card };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.BKRDS = API;
})(typeof window !== 'undefined' ? window : globalThis);
