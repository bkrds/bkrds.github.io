/* BK RDS Web - baglanti katmani: Web Serial (bilgisayar), WebUSB CP210x / CH340 (Android), deneme karti. */
(function (root) {
'use strict';

// Ortak tampon: okuyucu dongusu push() ile doldurur, Card read(ms) ile alir.
class Buffered {
  constructor() { this.q = []; this.waiter = null; this.closed = false; this.onclose = null; }
  push(bytes) { for (const b of bytes) this.q.push(b); if (this.waiter) { const w = this.waiter; this.waiter = null; w(); } }
  read(ms) {
    if (this.closed) return Promise.reject(new Error('Bağlantı kapalı'));
    if (this.q.length) { const o = this.q; this.q = []; return Promise.resolve(o); }
    return new Promise(res => {
      const t = setTimeout(() => { this.waiter = null; res([]); }, ms);
      this.waiter = () => { clearTimeout(t); const o = this.q; this.q = []; res(o); };
    });
  }
  lost() { if (this.closed) return; this.closed = true; if (this.onclose) this.onclose(); }
}

// ---------------- Web Serial (Chrome / Edge, bilgisayar) ----------------
class SerialTransport extends Buffered {
  static available() { return typeof navigator !== 'undefined' && 'serial' in navigator; }
  async open() {
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none' });
    this.name = 'Seri port';
    this.writer = this.port.writable.getWriter();
    this.loop();
  }
  async loop() {
    try {
      while (!this.closed && this.port.readable) {
        this.reader = this.port.readable.getReader();
        try {
          for (;;) { const { value, done } = await this.reader.read(); if (done) break; if (value) this.push(value); }
        } finally { this.reader.releaseLock(); }
      }
    } catch (e) { /* kablo cikti */ }
    this.lost();
  }
  async write(b) { await this.writer.write(b); }
  async close() {
    this.closed = true;
    try { if (this.reader) await this.reader.cancel(); } catch (e) {}
    try { this.writer.releaseLock(); } catch (e) {}
    try { await this.port.close(); } catch (e) {}
  }
}

// ---------------- WebUSB (Chrome, Android telefon + OTG) ----------------
const USB_FILTERS = [{ vendorId: 0x10C4 }, { vendorId: 0x1A86 }, { vendorId: 0x0403 }];  // Silicon Labs CP210x, WCH CH340/CH341, FTDI
const hex4 = v => v.toString(16).toUpperCase().padStart(4, '0');
class UsbTransport extends Buffered {
  static available() { return typeof navigator !== 'undefined' && 'usb' in navigator; }
  async open(all) {
    let dev;
    try { dev = await navigator.usb.requestDevice({ filters: all ? [] : USB_FILTERS }); }
    catch (e) {
      if (e && e.name === 'NotFoundError') throw new Error(all
        ? 'Cihaz seçilmedi. Listede hiç cihaz yoksa telefon USB cihazını görmüyor: OTG adaptörünü ve telefonun OTG ayarını kontrol edin.'
        : 'Cihaz seçilmedi. Listede çevirici görünmediyse "Tüm USB cihazlarını listele" düğmesini deneyin.');
      throw e;
    }
    this.dev = dev;
    this.info = ((dev.manufacturerName || '') + ' ' + (dev.productName || '')).trim() + ' (VID ' + hex4(dev.vendorId) + ', PID ' + hex4(dev.productId) + ')';
    const kind = dev.vendorId === 0x10C4 ? 'cp' : dev.vendorId === 0x1A86 ? 'ch' : dev.vendorId === 0x0403 ? 'ftdi' : null;
    if (!kind) throw new Error('Bu USB cihazı desteklenmiyor: ' + this.info + '. Bu yazıyı gönderirseniz desteği eklenebilir.');
    await dev.open();
    if (dev.configuration === null) await dev.selectConfiguration(1);
    const iface = dev.configuration.interfaces[0];
    this.ifn = iface.interfaceNumber;
    await dev.claimInterface(this.ifn);
    const eps = iface.alternate.endpoints.filter(e => e.type === 'bulk');
    this.epIn = eps.find(e => e.direction === 'in').endpointNumber;
    this.epOut = eps.find(e => e.direction === 'out').endpointNumber;
    if (kind === 'cp') { await this.initCP210x(); this.name = 'USB (CP210x)'; }
    else if (kind === 'ch') { await this.initCH34x(); this.name = 'USB (CH340)'; }
    else { await this.initFTDI(); this.name = 'USB (FTDI)'; this.ftdi = true; }
    this.ondisc = e => { if (e.device === this.dev) this.lost(); };
    navigator.usb.addEventListener('disconnect', this.ondisc);
    this.loop();
  }
  // Silicon Labs AN571
  async initCP210x() {
    const ctl = (req, val, data) => this.dev.controlTransferOut(
      { requestType: 'vendor', recipient: 'interface', request: req, value: val, index: this.ifn }, data);
    await ctl(0x00, 0x0001);                                   // IFC_ENABLE
    await ctl(0x1E, 0x0000, new Uint8Array([0x80, 0x25, 0, 0])); // SET_BAUDRATE 9600
    await ctl(0x03, 0x0800);                                   // SET_LINE_CTL 8N1
    await ctl(0x07, 0x0303);                                   // SET_MHS DTR=1 RTS=1
  }
  // WCH CH340/CH341 (Linux ch341 ve usb-serial-for-android ile ayni sira)
  async initCH34x() {
    const o = (req, val, idx) => this.dev.controlTransferOut({ requestType: 'vendor', recipient: 'device', request: req, value: val, index: idx });
    const i = (req, val, idx) => this.dev.controlTransferIn({ requestType: 'vendor', recipient: 'device', request: req, value: val, index: idx }, 2);
    const baud = async () => { await o(0x9A, 0x1312, 0xB202); await o(0x9A, 0x0F2C, 0x000C); };  // 9600
    await i(0x5F, 0, 0);
    await o(0xA1, 0, 0);
    await baud();
    await i(0x95, 0x2518, 0);
    await o(0x9A, 0x2518, 0x00C3);   // 8N1, alma/gonderme acik
    await i(0x95, 0x0706, 0);
    await o(0xA1, 0x501F, 0xD90A);
    await baud();
    await o(0xA4, 0xFF9F, 0);        // DTR, RTS
  }
  // FTDI FT232R/FT232B: 3 MHz taban, 9600 icin bolen 312,5
  async initFTDI() {
    const o = (req, val) => this.dev.controlTransferOut({ requestType: 'vendor', recipient: 'device', request: req, value: val, index: 0 });
    await o(0x00, 0x0000);   // SIO_RESET
    await o(0x03, 0x4138);   // SIO_SET_BAUD_RATE 9600
    await o(0x04, 0x0008);   // SIO_SET_DATA 8N1
    await o(0x02, 0x0000);   // akis denetimi yok
  }
  async loop() {
    try {
      while (!this.closed) {
        const r = await this.dev.transferIn(this.epIn, 64);
        let n = r.data ? r.data.byteLength : 0, off = r.data ? r.data.byteOffset : 0;
        if (this.ftdi) { off += 2; n -= 2; }   // FTDI her paketin basina 2 durum bayti koyar
        if (n > 0) this.push(new Uint8Array(r.data.buffer, off, n));
      }
    } catch (e) { /* cihaz cikti ya da kapatildi */ }
    this.lost();
  }
  async write(b) { await this.dev.transferOut(this.epOut, b); }
  async close() {
    this.closed = true;
    try { navigator.usb.removeEventListener('disconnect', this.ondisc); } catch (e) {}
    try { await this.dev.releaseInterface(this.ifn); } catch (e) {}
    try { await this.dev.close(); } catch (e) {}
  }
}

// ---------------- Deneme karti (donanim olmadan sayfayi gormek icin) ----------------
class DemoTransport extends Buffered {
  static available() { return true; }
  async open() {
    const B = root.BKRDS;
    this.name = 'Deneme kartı (gerçek kart yok)';
    const c = B.defaultConfig(); c.rt = 'BK RDS V2'; c.ctOn = false;
    this.ee = B.makeImage(c, B.modelById(6));
    this.clock = false; this.temp = false; this.carrier = false;
  }
  async write(f) {
    const B = root.BKRDS;
    const cmd = String.fromCharCode(f[2]), d = Array.from(f.slice(4, f.length - 1));
    let rep;
    await new Promise(r => setTimeout(r, 15));
    if (cmd === 'V') rep = B.frame('V', [3, 2, (this.clock ? 1 : 0) | (this.temp ? 2 : 0) | (this.carrier ? 8 : 0), 6, 4]);
    else if (cmd === 'R') rep = B.frame('D', [d[0]].concat(this.ee.slice(d[0], d[0] + d[1])));
    else if (cmd === 'W') { d.slice(1).forEach((b, k) => { this.ee[d[0] + k] = b; }); await new Promise(r => setTimeout(r, 40)); rep = B.frame('K', [d[0]]); }
    else if (cmd === 'T') { this.clock = true; rep = B.frame('K', [0x54]); }
    else if (cmd === 'Q') rep = B.frame('K', [d[0]]);
    else if (cmd === 'P') { this.temp = d[0] !== 0; rep = B.frame('K', [0x50]); }
    else if (cmd === 'C') { this.carrier = d[0] !== 0; rep = B.frame('K', [0x43]); }
    else rep = B.frame('E', [f[2]]);
    rep[0] = 0xAA; rep[1] = 0x55;   // kart -> PC basligi
    setTimeout(() => this.push(rep), 10);
  }
  async close() { this.closed = true; }
}

root.BKRDS_TR = { SerialTransport, UsbTransport, DemoTransport };
})(typeof window !== 'undefined' ? window : globalThis);
