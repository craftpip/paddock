/**
 * Paddock's own certificate, for https without a domain: a certificate authority made once, and from it a certificate
 * for this machine's addresses. A device trusts it after the authority is installed there (Paddock offers it at /paddock.crt).
 * The authority can sign only for home-network addresses and this machine's own names, so its key can't stand in for other websites.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const PRIVATE = ['10.0.0.0/255.0.0.0', '172.16.0.0/255.240.0.0', '192.168.0.0/255.255.0.0', '100.64.0.0/255.192.0.0', '127.0.0.0/255.0.0.0', '169.254.0.0/255.255.0.0'];
const name = () => os.hostname().toLowerCase().replace(/[^a-z0-9.-]/g, '').replace(/\.local$/, '') || 'paddock';

/** The addresses and names it answers to. Container bridges and the like are left out. */
function wanted() {
  const ips = new Set(['127.0.0.1']);
  for (const [nic, list] of Object.entries(os.networkInterfaces())) {
    if (/^(br-|docker|veth|virbr|cni|flannel|lxc)/.test(nic)) continue;
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) ips.add(a.address);
  }
  const n = name();
  return { ips: [...ips].sort(), dns: [...new Set(['localhost', n, `${n}.local`])] };
}

const openssl = (args, cwd) => execFileSync('openssl', args, { cwd, stdio: ['ignore', 'ignore', 'pipe'] });

/** Makes what is missing or out of date in dir, and gives { cert, key, ca }. */
function own(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const f = (x) => path.join(dir, x);
  const ec = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'];
  if (!fs.existsSync(f('ca.pem')) || !fs.existsSync(f('ca-key.pem'))) {
    const n = name();
    const limits = [...PRIVATE.map((r) => `permitted;IP:${r}`), 'permitted;DNS:localhost', `permitted;DNS:${n}`, 'permitted;DNS:local'].join(',');
    openssl(['req', '-x509', ...ec, '-days', '3650', '-subj', `/CN=Paddock on ${n}`, '-keyout', 'ca-key.pem', '-out', 'ca.pem',
      '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
      '-addext', `nameConstraints=critical,${limits}`], dir);
    fs.chmodSync(f('ca-key.pem'), 0o600);
    fs.rmSync(f('own.pem'), { force: true }); // from an authority that is gone
  }
  const w = wanted();
  const names = [...w.ips.map((ip) => `IP Address:${ip}`), ...w.dns.map((d) => `DNS:${d}`)].sort().join(', ');
  let fresh = false;
  try {
    const c = new crypto.X509Certificate(fs.readFileSync(f('own.pem')));
    fresh = c.subjectAltName.split(', ').sort().join(', ') === names && new Date(c.validTo) - Date.now() > 30 * 864e5
      && c.verify(new crypto.X509Certificate(fs.readFileSync(f('ca.pem'))).publicKey);
  } catch { /* none yet */ }
  if (!fresh) {
    const ext = [`subjectAltName=${[...w.ips.map((ip) => `IP:${ip}`), ...w.dns.map((d) => `DNS:${d}`)].join(',')}`,
      'basicConstraints=critical,CA:FALSE', 'keyUsage=critical,digitalSignature', 'extendedKeyUsage=serverAuth'].join('\n');
    fs.writeFileSync(f('own.ext'), `${ext}\n`);
    openssl(['req', ...ec, '-subj', `/CN=${name()}`, '-keyout', 'own-key.pem', '-out', 'own.csr'], dir);
    openssl(['x509', '-req', '-in', 'own.csr', '-CA', 'ca.pem', '-CAkey', 'ca-key.pem', '-set_serial', `0x${crypto.randomBytes(12).toString('hex')}`,
      '-days', '365', '-extfile', 'own.ext', '-out', 'own.pem'], dir);
    fs.chmodSync(f('own-key.pem'), 0o600);
    for (const x of ['own.csr', 'own.ext']) fs.rmSync(f(x), { force: true });
  }
  return { cert: fs.readFileSync(f('own.pem')), key: fs.readFileSync(f('own-key.pem')), ca: fs.readFileSync(f('ca.pem')), made: !fresh };
}

module.exports = { own };
