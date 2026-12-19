// Raw TCP printing (port 9100) with a PJL header. Only for printers that read PDF directly.
const net = require('net');
const { config } = require('./config');
const { HttpError } = require('./orders');

const PRINTER_PORTS = [9100, 631];

function isPrivateLan(ip) {
  if (!net.isIPv4(String(ip))) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function assertPrinterTarget(ip, port) {
  if (!isPrivateLan(ip)) throw new HttpError(400, 'Printer IP must be a private LAN address (10.x.x.x, 172.16–31.x.x or 192.168.x.x).');
  if (!PRINTER_PORTS.includes(Number(port))) throw new HttpError(400, 'Printer port must be 9100 or 631.');
}

const PAPER = { A4: 'A4', A3: 'A3', Letter: 'LETTER' };
const UEL = '\x1b%-12345X';

function buildPjl(pdf, orderId, s) {
  const lines = [
    `@PJL JOB NAME="${orderId}"`,
    `@PJL SET COPIES=${s.copies}`,
    `@PJL SET DUPLEX=${s.sides === 'DOUBLE' ? 'ON' : 'OFF'}`,
    ...(s.sides === 'DOUBLE' ? ['@PJL SET BINDING=LONGEDGE'] : []),
    `@PJL SET PAPER=${PAPER[s.paperSize]}`,
    ...(s.colorMode === 'BW' ? [config.pjlGrayscale] : []),
    '@PJL ENTER LANGUAGE=PDF',
  ];
  return Buffer.concat([
    Buffer.from(`${UEL}@PJL\r\n${lines.join('\r\n')}\r\n`, 'latin1'),
    pdf,
    Buffer.from(`${UEL}@PJL EOJ NAME="${orderId}"\r\n${UEL}`, 'latin1'),
  ]);
}

function connect(ip, port, timeoutMs, onConnect) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const socket = net.createConnection({ host: ip, port: Number(port) });
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error(`No answer from ${ip}:${port} within ${timeoutMs / 1000}s`)));
    socket.once('error', reject);
    socket.once('connect', () => onConnect(socket));
    socket.once('close', (hadError) => { if (!hadError) resolve(Date.now() - started); });
  });
}

const ping = (ip, port) => connect(ip, port, 3000, (s) => s.end());
const sendRaw = (ip, port, data) => connect(ip, port, 30000, (s) => s.end(data));

module.exports = { isPrivateLan, assertPrinterTarget, buildPjl, ping, sendRaw, PRINTER_PORTS };
