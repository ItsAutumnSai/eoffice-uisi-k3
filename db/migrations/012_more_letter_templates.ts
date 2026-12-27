// More shared letter templates, for the letter categories common at the university. They have
// no form code: official ones have not been given. [Square brackets] mark what the author fills
// in. The layout already prints the kop, title, number, recipient, date and signer.
import type { Connection, RowDataPacket } from 'mysql2/promise';
import { htmlToLetterDoc, letterDoc } from '@eoffice/shared/letterContent.ts';

const CLOSING = 'Atas perhatian dan kerja samanya, kami ucapkan terima kasih.';

const p = (text: string) => `<p>${text}</p>`;
const list = (tag: 'ul' | 'ol', items: string[]) => `<${tag}>${items.map((i) => `<li>${p(i)}</li>`).join('')}</${tag}>`;

/** `name` is also the archive-code category suggested with the template, where it exists. */
const TEMPLATES: { name: string; body: string[] }[] = [
  {
    name: 'Surat Tugas',
    body: [
      p('Sehubungan dengan [dasar atau latar belakang penugasan], dengan ini kami menugaskan:'),
      list('ol', [
        '[Nama lengkap], [NIP/NIM], [jabatan atau program studi]',
        '[Nama lengkap], [NIP/NIM], [jabatan atau program studi]',
      ]),
      p('untuk melaksanakan tugas sebagai berikut:'),
      list('ul', [
        'Kegiatan: [nama kegiatan atau uraian tugas]',
        'Hari, tanggal: [hari, tanggal mulai s.d. tanggal selesai]',
        'Tempat: [tempat pelaksanaan]',
        'Penyelenggara: [nama penyelenggara]',
      ]),
      p('Setelah tugas selesai, yang bersangkutan menyampaikan laporan tertulis kepada [pemberi tugas] paling lambat [batas waktu laporan].'),
      p('Demikian surat tugas ini dibuat untuk dilaksanakan dengan penuh tanggung jawab.'),
    ],
  },
  {
    name: 'Surat Keterangan',
    body: [
      p('Yang bertanda tangan di bawah ini, [jabatan penanda tangan] Universitas Internasional Semen Indonesia, menerangkan bahwa:'),
      list('ul', [
        'Nama: [nama lengkap]',
        'NIP/NIM: [nomor induk]',
        'Jabatan/Program studi: [jabatan atau program studi]',
      ]),
      p('adalah benar [keterangan yang dinyatakan, misalnya mahasiswa aktif pada semester dan tahun akademik tertentu].'),
      p('Surat keterangan ini dibuat untuk keperluan [tujuan penggunaan surat].'),
      p('Demikian surat keterangan ini dibuat dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya.'),
    ],
  },
  {
    name: 'Surat Undangan',
    body: [
      p('Dengan hormat,'),
      p('Sehubungan dengan [latar belakang acara], kami mengundang Bapak/Ibu untuk hadir pada [nama acara] yang akan dilaksanakan pada:'),
      list('ul', [
        'Hari, tanggal: [hari, tanggal]',
        'Waktu: [pukul mulai s.d. selesai] WIB',
        'Tempat: [ruang atau tautan rapat daring]',
        'Agenda: [agenda acara]',
      ]),
      p('Mohon konfirmasi kehadiran kepada [nama narahubung] melalui [nomor telepon atau email] paling lambat [batas waktu konfirmasi].'),
      p(`Demikian undangan ini kami sampaikan. ${CLOSING}`),
    ],
  },
  {
    name: 'Surat Edaran',
    body: [
      p('Dengan hormat,'),
      p('Surat edaran ini ditujukan kepada [sasaran edaran, misalnya seluruh dosen, tenaga kependidikan, dan mahasiswa].'),
      p('Berdasarkan [peraturan, kebijakan, atau keputusan yang menjadi dasar], dengan ini kami sampaikan hal-hal sebagai berikut:'),
      list('ol', ['[Ketentuan pertama]', '[Ketentuan kedua]', '[Ketentuan ketiga]']),
      p('Ketentuan ini berlaku sejak [tanggal mulai berlaku] sampai dengan [tanggal berakhir atau ada pemberitahuan lebih lanjut].'),
      p('Informasi lebih lanjut dapat diperoleh melalui [nama unit atau narahubung].'),
      p('Demikian surat edaran ini disampaikan untuk diketahui dan dilaksanakan sebagaimana mestinya.'),
    ],
  },
  {
    name: 'Surat Pengantar',
    body: [
      p('Dengan hormat,'),
      p('Bersama surat ini kami sampaikan [dokumen, barang, atau nama orang yang diantar] dengan rincian sebagai berikut:'),
      list('ol', ['[Nama dokumen, barang, atau orang], [jumlah atau identitas]', '[Nama dokumen, barang, atau orang], [jumlah atau identitas]']),
      p('untuk keperluan [tujuan pengantaran, misalnya magang, izin penelitian, atau tindak lanjut].'),
      p('Apabila diperlukan informasi tambahan, silakan menghubungi [nama narahubung] melalui [nomor telepon atau email].'),
      p(`Demikian surat pengantar ini kami sampaikan. ${CLOSING}`),
    ],
  },
  {
    name: 'Berita Acara',
    body: [
      p('Pada hari ini, [hari], tanggal [tanggal, bulan, dan tahun], pukul [waktu] WIB, bertempat di [tempat], telah dilaksanakan [nama kegiatan atau peristiwa].'),
      p('Pihak yang hadir:'),
      list('ol', ['[Nama lengkap], [jabatan], sebagai [peran]', '[Nama lengkap], [jabatan], sebagai [peran]']),
      p('Hasil pelaksanaan:'),
      list('ol', ['[Uraian hasil atau kesepakatan pertama]', '[Uraian hasil atau kesepakatan kedua]']),
      p('Catatan: [kejadian khusus, atau tulis "tidak ada"].'),
      p('Demikian berita acara ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.'),
    ],
  },
];

export async function up(conn: Connection): Promise<void> {
  for (const { name, body } of TEMPLATES) {
    const content = letterDoc(name).parse(htmlToLetterDoc(body.join('')));
    // A shared template an admin already made under this name is left as it is.
    const [[existing]] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM letter_templates WHERE division_id IS NULL AND name = ? AND is_active = TRUE`, [name],
    );
    if (existing) continue;
    await conn.query(
      `INSERT INTO letter_templates (division_id, name, letter_title, category_id, content)
       VALUES (NULL, ?, ?, (SELECT id FROM document_categories WHERE name = ? AND is_active = TRUE), ?)`,
      [name, name.toUpperCase(), name, JSON.stringify(content)],
    );
  }
}
