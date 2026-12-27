// Import this BEFORE anything that loads the config: it points the official PDFs of this test
// process at a temporary folder and signs them with a throwaway self-signed certificate,
// whatever .env says. Everything is deleted when the process ends.
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import forge from 'node-forge';

export const PASSPHRASE = 'only-for-tests';
export const dir = mkdtempSync(path.join(tmpdir(), 'eoffice-test-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

/** Writes a self-signed certificate valid between the two dates; returns the .p12 path. */
export function makeP12(name: string, { from = new Date(Date.now() - 86_400_000), to = new Date(Date.now() + 86_400_000) } = {}): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = forge.pki.privateKeyFromPem(privateKey.export({ type: 'pkcs1', format: 'pem' }) as string);
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.setRsaPublicKey(key.n, key.e);
  cert.serialNumber = '01';
  cert.validity.notBefore = from;
  cert.validity.notAfter = to;
  const subject = [{ name: 'commonName', value: 'E-Office UISI (uji)' }];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.sign(key, forge.md.sha256.create());
  const file = path.join(dir, `${name}.p12`);
  writeFileSync(file, forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(key, [cert], PASSPHRASE)).getBytes(), 'binary');
  return file;
}

process.env.PDF_STORAGE_DIR = path.join(dir, 'letters');
process.env.PDF_SIGN_P12_PATH = makeP12('sign');
process.env.PDF_SIGN_P12_PASSPHRASE = PASSPHRASE;
