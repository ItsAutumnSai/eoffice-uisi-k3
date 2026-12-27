// FR-12: signs the PDF of an approved letter with the certificate from the server settings and
// keeps it on disk; FR-08: hands out exactly that file and records who downloaded it.
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import forge from 'node-forge';
import { P12Signer } from '@signpdf/signer-p12';
import { SignPdf } from '@signpdf/signpdf';
import { config } from '@eoffice/shared/config.ts';
import type { Db } from '@eoffice/shared/db.ts';
import { HttpError, notFound } from '@eoffice/shared/errors.ts';
import { renderLetterPdf, type PrintedLetter } from './letterPdf.ts';

export const SIGNING_FAILED = 'Pengesahan sertifikat digital gagal, sehingga status surat tidak berubah. Silakan coba lagi atau hubungi Administrator.';
export const FILE_MISSING = 'File arsip tidak ditemukan, hubungi Administrator';
export const FILE_CHANGED = 'File arsip tidak sama dengan dokumen yang disahkan, hubungi Administrator';

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const fullPath = (stored: string) => path.join(config.pdf.storageDir, stored);

/** The signer from PDF_SIGN_P12_PATH; fails when it is not set, unreadable or not valid today. */
async function loadSigner(now: Date): Promise<P12Signer> {
  const { p12Path, passphrase } = config.pdf;
  if (!p12Path) throw new Error('PDF_SIGN_P12_PATH is not set');
  const file = await readFile(p12Path);
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(file.toString('binary')), false, passphrase);
  const key = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag!]?.[0]?.key as forge.pki.rsa.PrivateKey | undefined;
  const certificates = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag!] ?? []).map((bag) => bag.cert);
  const own = certificates.find((c) => key && c && (c.publicKey as forge.pki.rsa.PublicKey).n?.equals(key.n));
  if (!own) throw new Error('The .p12 file holds no RSA key with its certificate');
  if (now < own.validity.notBefore || now > own.validity.notAfter) {
    throw new Error(`The signing certificate is only valid from ${own.validity.notBefore.toISOString()} to ${own.validity.notAfter.toISOString()}`);
  }
  return new P12Signer(file, { passphrase });
}

/**
 * Makes, signs and stores the PDF of a letter that is being approved. Runs inside the approval
 * transaction: when anything fails it throws, so the approval is rolled back with it.
 */
export async function createOfficialPdf(conn: Db, documentId: number, letter: PrintedLetter): Promise<void> {
  let stored: string | null = null;
  try {
    const now = new Date();
    const signer = await loadSigner(now);
    const signed = await new SignPdf().sign(await renderLetterPdf(letter, { signedAt: now }), signer, now);
    const name = path.join(String(now.getUTCFullYear()), `${documentId}-${randomUUID()}.pdf`);
    await mkdir(path.dirname(fullPath(name)), { recursive: true, mode: 0o700 });
    stored = name;
    await writeFile(fullPath(name), signed, { flag: 'wx', mode: 0o600, flush: true });
    await conn.query(`UPDATE documents SET pdf_path = ?, pdf_sha256 = ? WHERE id = ?`, [name, sha256(signed), documentId]);
  } catch (err) {
    if (stored) await rm(fullPath(stored), { force: true }).catch(() => {});
    // Our own messages, and database errors the transaction may retry, pass through.
    if (err instanceof HttpError || (err as { sqlState?: string }).sqlState) throw err;
    console.error(`[signing] letter ${documentId} could not be signed:`, err);
    throw new HttpError(503, SIGNING_FAILED);
  }
}

export async function officialPdfExists(stored: string | null): Promise<boolean> {
  if (!stored) return false;
  return access(fullPath(stored)).then(() => true, () => false);
}

/** The stored file, checked against the hash taken when it was signed. */
export async function readOfficialPdf(doc: { id: number; pdf_path: string | null; pdf_sha256: string | null }): Promise<Buffer> {
  if (!doc.pdf_path) throw notFound(FILE_MISSING);
  let file: Buffer;
  try {
    file = await readFile(fullPath(doc.pdf_path));
  } catch (err) {
    console.error(`[archive] PDF of letter ${doc.id} cannot be read:`, err);
    throw notFound(FILE_MISSING);
  }
  if (sha256(file) !== doc.pdf_sha256) {
    console.error(`[archive] PDF of letter ${doc.id} differs from the signed file: ${doc.pdf_path}`);
    throw new HttpError(500, FILE_CHANGED);
  }
  return file;
}
