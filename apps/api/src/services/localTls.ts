import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export interface LocalTlsCredentials {
  keyPem: string;
  certPem: string;
  caCertPem: string;
  certChainPem: string;
  caCertPath: string;
  fingerprintSha256: string;
  coveredIps: string[];
  coveredDns: string[];
}

// --- Pure RFC 5280 ASN.1 DER Helpers (Zero external dependencies) ---

function derLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derSeq(items: readonly Buffer[]): Buffer {
  return derTlv(0x30, Buffer.concat(items));
}

function derSet(items: readonly Buffer[]): Buffer {
  return derTlv(0x31, Buffer.concat(items));
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map((p) => Number.parseInt(p, 10));
  const first = parts[0] ?? 0;
  const second = parts[1] ?? 0;
  const out: number[] = [first * 40 + second];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i] ?? 0;
    if (val === 0) {
      out.push(0);
      continue;
    }
    const stack: number[] = [];
    while (val > 0) {
      stack.unshift(val & 0x7f);
      val = Math.floor(val / 128);
    }
    for (let j = 0; j < stack.length - 1; j++) {
      stack[j] = (stack[j] ?? 0) | 0x80;
    }
    out.push(...stack);
  }
  return derTlv(0x06, Buffer.from(out));
}

function derBool(v: boolean): Buffer {
  return Buffer.from([0x01, 0x01, v ? 0xff : 0x00]);
}

function derIntSmall(n: number): Buffer {
  return derTlv(0x02, Buffer.from([n & 0x7f]));
}

function derPositiveSerial(bytesLen = 16): Buffer {
  const buf = crypto.randomBytes(bytesLen);
  buf[0] = ((buf[0] ?? 1) & 0x7f) | 0x01;
  return derTlv(0x02, buf);
}

function derUtf8(str: string): Buffer {
  return derTlv(0x0c, Buffer.from(str, 'utf8'));
}

function derOctetString(buf: Buffer): Buffer {
  return derTlv(0x04, buf);
}

function derBitString(unusedBits: number, payload: Buffer): Buffer {
  return derTlv(0x03, Buffer.concat([Buffer.from([unusedBits & 0x07]), payload]));
}

function derUtcTime(date: Date): Buffer {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return derTlv(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
}

function derGeneralizedTime(date: Date): Buffer {
  const yyyy = String(date.getUTCFullYear()).padStart(4, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return derTlv(0x18, Buffer.from(`${yyyy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
}

function derX509Time(date: Date): Buffer {
  const y = date.getUTCFullYear();
  return y >= 1950 && y <= 2049 ? derUtcTime(date) : derGeneralizedTime(date);
}

function derExplicit(contextTagNum: number, inner: Buffer): Buffer {
  return derTlv(0xa0 | (contextTagNum & 0x1f), inner);
}

function derName(commonName: string, orgName = 'AuraMix Studio'): Buffer {
  const rdnOrg = derSet([derSeq([derOid('2.5.4.10'), derUtf8(orgName)])]);
  const rdnCn = derSet([derSeq([derOid('2.5.4.3'), derUtf8(commonName)])]);
  return derSeq([rdnOrg, rdnCn]);
}

function derExtension(oid: string, critical: boolean, valueDer: Buffer): Buffer {
  return critical
    ? derSeq([derOid(oid), derBool(true), derOctetString(valueDer)])
    : derSeq([derOid(oid), derOctetString(valueDer)]);
}

function ipv4ToBuffer(ip: string): Buffer | null {
  if (net.isIP(ip) !== 4) return null;
  const nums = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return null;
  }
  return Buffer.from(nums);
}

function ipv6LoopbackBuffer(): Buffer {
  const b = Buffer.alloc(16, 0);
  b[15] = 1;
  return b;
}

function derPemCertificate(certDer: Buffer): string {
  const b64 = certDer.toString('base64');
  const lines = b64.match(/.{1,64}/g) ?? [b64];
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`;
}

// RFC 5758 Section 3.2: ecdsa-with-SHA256 MUST omit parameters field
const SIG_ALG_ECDSA_SHA256 = derSeq([derOid('1.2.840.10045.4.3.2')]);

function computeKeyId(publicKey: crypto.KeyObject): Buffer {
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  return crypto.createHash('sha1').update(spkiDer).digest();
}

function buildRootCaCert(hostnameLabel: string): {
  caKeyPem: string;
  caCertPem: string;
  caSubjectDer: Buffer;
  caKeyId: Buffer;
  caPrivateKey: crypto.KeyObject;
} {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const ski = computeKeyId(publicKey);
  const subject = derName(`AuraMix Local Root CA (${hostnameLabel})`);

  const now = Date.now();
  const notBefore = new Date(now - 24 * 3600_000);
  const notAfter = new Date(now + 3650 * 24 * 3600_000);

  const extensions = derSeq([
    // basicConstraints: critical, CA:TRUE, pathLenConstraint: 0
    derExtension('2.5.29.19', true, derSeq([derBool(true), derIntSmall(0)])),
    // keyUsage: critical, digitalSignature (0) | keyCertSign (5) | cRLSign (6) => 0x86 (1 unused bit)
    derExtension('2.5.29.15', true, derBitString(1, Buffer.from([0x86]))),
    // subjectKeyIdentifier
    derExtension('2.5.29.14', false, derOctetString(ski)),
  ]);

  const tbs = derSeq([
    derExplicit(0, derIntSmall(2)), // v3
    derPositiveSerial(16),
    SIG_ALG_ECDSA_SHA256,
    subject,
    derSeq([derX509Time(notBefore), derX509Time(notAfter)]),
    subject,
    spkiDer,
    derExplicit(3, extensions),
  ]);

  const signature = crypto.sign('sha256', tbs, privateKey);
  const certDer = derSeq([tbs, SIG_ALG_ECDSA_SHA256, derBitString(0, signature)]);
  return {
    caKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    caCertPem: derPemCertificate(certDer),
    caSubjectDer: subject,
    caKeyId: ski,
    caPrivateKey: privateKey,
  };
}

function buildLeafServerCert(params: {
  caPrivateKey: crypto.KeyObject;
  caSubjectDer: Buffer;
  caKeyId: Buffer;
  commonName: string;
  dnsNames: string[];
  ipv4List: string[];
}): { keyPem: string; certPem: string } {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const leafSki = computeKeyId(publicKey);
  const subject = derName(params.commonName);

  const now = Date.now();
  const notBefore = new Date(now - 24 * 3600_000);
  // Apple iOS/macOS Safari & Chromium enforce max 398-day TLS leaf cert lifetime
  const notAfter = new Date(now + 390 * 24 * 3600_000);

  const sanItems: Buffer[] = [];
  for (const dns of params.dnsNames) {
    if (/^[a-zA-Z0-9.-]+$/.test(dns)) {
      // [2] IMPLICIT IA5String
      sanItems.push(derTlv(0x82, Buffer.from(dns, 'ascii')));
    }
  }
  for (const ip of params.ipv4List) {
    const octets = ipv4ToBuffer(ip);
    if (octets) {
      // [7] IMPLICIT OCTET STRING (IPv4)
      sanItems.push(derTlv(0x87, octets));
    }
  }
  // Always include IPv6 ::1 loopback
  sanItems.push(derTlv(0x87, ipv6LoopbackBuffer()));

  // authorityKeyIdentifier: SEQUENCE { [0] IMPLICIT KeyIdentifier }
  const akiDer = derSeq([derTlv(0x80, params.caKeyId)]);

  const extensions = derSeq([
    // basicConstraints: critical, CA:FALSE
    derExtension('2.5.29.19', true, derSeq([])),
    // keyUsage: critical, digitalSignature (bit 0 => 0x80, 7 unused bits)
    derExtension('2.5.29.15', true, derBitString(7, Buffer.from([0x80]))),
    // extendedKeyUsage: id-kp-serverAuth (1.3.6.1.5.5.7.3.1)
    derExtension('2.5.29.37', false, derSeq([derOid('1.3.6.1.5.5.7.3.1')])),
    // subjectKeyIdentifier
    derExtension('2.5.29.14', false, derOctetString(leafSki)),
    // authorityKeyIdentifier
    derExtension('2.5.29.35', false, akiDer),
    // subjectAltName
    derExtension('2.5.29.17', false, derSeq(sanItems)),
  ]);

  const tbs = derSeq([
    derExplicit(0, derIntSmall(2)),
    derPositiveSerial(16),
    SIG_ALG_ECDSA_SHA256,
    params.caSubjectDer,
    derSeq([derX509Time(notBefore), derX509Time(notAfter)]),
    subject,
    spkiDer,
    derExplicit(3, extensions),
  ]);

  const signature = crypto.sign('sha256', tbs, params.caPrivateKey);
  const certDer = derSeq([tbs, SIG_ALG_ECDSA_SHA256, derBitString(0, signature)]);
  return {
    keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    certPem: derPemCertificate(certDer),
  };
}

function sanitizeDnsHost(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Ensures a valid per-machine Local Root CA and SAN Server TLS Certificate exist in `tlsDir`.
 * Automatically regenerates the leaf certificate in ~5ms whenever the machine gets a new LAN IP
 * (e.g., switching Wi-Fi routers) or approaches expiration, while keeping the persistent Root CA.
 */
export function ensureLocalTlsCredentials(
  tlsDir: string,
  ipAddresses: readonly string[],
  rawHostnames: readonly string[]
): LocalTlsCredentials {
  fs.mkdirSync(tlsDir, { recursive: true });

  const caKeyPath = path.join(tlsDir, 'auramix-root-ca.key.pem');
  const caCertPath = path.join(tlsDir, 'auramix-root-ca.crt');
  const leafKeyPath = path.join(tlsDir, 'auramix-server.key.pem');
  const leafCertPath = path.join(tlsDir, 'auramix-server.crt.pem');

  const cleanHost = sanitizeDnsHost(rawHostnames[0] || 'auramix-host') || 'auramix-host';

  const dnsSet = new Set<string>(['localhost']);
  dnsSet.add(cleanHost);
  if (!cleanHost.endsWith('.local')) dnsSet.add(`${cleanHost}.local`);
  for (const h of rawHostnames) {
    const cleaned = sanitizeDnsHost(h);
    if (cleaned) dnsSet.add(cleaned);
  }

  const ipSet = new Set<string>(['127.0.0.1']);
  for (const ip of ipAddresses) {
    if (net.isIP(ip) === 4) ipSet.add(ip);
  }

  const coveredDns = [...dnsSet];
  const coveredIps = [...ipSet];

  // 1. Load or create persistent per-machine Local Root CA
  let caKeyPem = '';
  let caCertPem = '';
  let caPrivateKey: crypto.KeyObject | null = null;
  let caSubjectDer: Buffer | null = null;
  let caKeyId: Buffer | null = null;

  if (fs.existsSync(caKeyPath) && fs.existsSync(caCertPath)) {
    try {
      caKeyPem = fs.readFileSync(caKeyPath, 'utf8');
      caCertPem = fs.readFileSync(caCertPath, 'utf8');
      const caX509 = new crypto.X509Certificate(caCertPem);
      const validToMs = Date.parse(caX509.validTo);
      if (caX509.ca && Number.isFinite(validToMs) && validToMs > Date.now() + 30 * 86400_000) {
        caPrivateKey = crypto.createPrivateKey(caKeyPem);
        const caPubKey = crypto.createPublicKey(caPrivateKey);
        caKeyId = computeKeyId(caPubKey);
        caSubjectDer = derName(`AuraMix Local Root CA (${cleanHost})`);
        // Verify CN matches current hostname; if machine hostname changed, re-issue CA cleanly
        if (!caX509.subject.includes(`AuraMix Local Root CA (${cleanHost})`)) {
          caPrivateKey = null;
        }
      }
    } catch {
      caPrivateKey = null;
    }
  }

  let caRegenerated = false;
  if (!caPrivateKey || !caSubjectDer || !caKeyId) {
    const createdCa = buildRootCaCert(cleanHost);
    caKeyPem = createdCa.caKeyPem;
    caCertPem = createdCa.caCertPem;
    caPrivateKey = createdCa.caPrivateKey;
    caSubjectDer = createdCa.caSubjectDer;
    caKeyId = createdCa.caKeyId;
    fs.writeFileSync(caKeyPath, caKeyPem, { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(caCertPath, caCertPem, 'utf8');
    caRegenerated = true;
  }

  // 2. Check if existing leaf certificate already covers all current machine IPs & DNS names
  let keyPem = '';
  let certPem = '';
  let needsNewLeaf = caRegenerated;

  if (!needsNewLeaf && fs.existsSync(leafKeyPath) && fs.existsSync(leafCertPath)) {
    try {
      keyPem = fs.readFileSync(leafKeyPath, 'utf8');
      certPem = fs.readFileSync(leafCertPath, 'utf8');
      const leafX509 = new crypto.X509Certificate(certPem);
      const caX509 = new crypto.X509Certificate(caCertPem);
      const validToMs = Date.parse(leafX509.validTo);
      const sanText = leafX509.subjectAltName || '';
      const verified = leafX509.verify(caX509.publicKey);
      const allIpsPresent = coveredIps.every((ip) => sanText.includes(`IP Address:${ip}`));
      const allDnsPresent = coveredDns.every((dns) => sanText.includes(`DNS:${dns}`));
      if (
        !verified ||
        !Number.isFinite(validToMs) ||
        validToMs < Date.now() + 14 * 86400_000 ||
        !allIpsPresent ||
        !allDnsPresent
      ) {
        needsNewLeaf = true;
      }
    } catch {
      needsNewLeaf = true;
    }
  } else {
    needsNewLeaf = true;
  }

  if (needsNewLeaf) {
    const primaryLabel = coveredIps.find((ip) => ip !== '127.0.0.1') ?? cleanHost;
    const leaf = buildLeafServerCert({
      caPrivateKey,
      caSubjectDer,
      caKeyId,
      commonName: primaryLabel,
      dnsNames: coveredDns,
      ipv4List: coveredIps,
    });
    keyPem = leaf.keyPem;
    certPem = leaf.certPem;
    fs.writeFileSync(leafKeyPath, keyPem, { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(leafCertPath, certPem, 'utf8');
  }

  const x509 = new crypto.X509Certificate(certPem);
  return {
    keyPem,
    certPem,
    caCertPem,
    certChainPem: `${certPem.trim()}\n${caCertPem.trim()}\n`,
    caCertPath,
    fingerprintSha256: x509.fingerprint256,
    coveredIps,
    coveredDns,
  };
}
