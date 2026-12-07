import type { FormatRegion } from '../i18n.tsx';

// Jumlah dan nilai dari API datang sebagai teks desimal (numeric PostgreSQL) yang sudah dibuang nol di belakang komanya.
// Pengelompokan ribuan dipasang pada bagian bulatnya lewat BigInt, supaya angka besar tidak bergeser seperti bila
// diubah ke Number lebih dulu.
export function displayNumber(
    value: string,
    region: FormatRegion = 'id-ID',
): string {
    const negative = value.startsWith('-');
    const [whole = '0', fraction = ''] = (
        negative ? value.slice(1) : value
    ).split('.');
    const decimalSeparator = region === 'id-ID' ? ',' : '.';
    return `${negative ? '-' : ''}${BigInt(whole).toLocaleString(region)}${fraction ? `${decimalSeparator}${fraction}` : ''}`;
}

const idGroupedPattern = /^(-?)([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d+))?$/;
const idPlainPattern = /^(-?)(\d+)(?:,(\d+))?$/;
const enGroupedPattern = /^(-?)([1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d+))?$/;
const enPlainPattern = /^(-?)(\d+)(?:\.(\d+))?$/;

// Kebalikan displayNumber untuk isian pengguna sesuai format wilayah (id-ID atau en-US/en-GB). Pemisah ribuan yang tidak
// diikuti tepat tiga angka ditolak (null) agar tidak tertukar dengan desimal wilayah lain.
export function parseDisplayNumber(
    text: string,
    region: FormatRegion = 'id-ID',
): string | null {
    const trimmed = text.trim();
    const isId = region === 'id-ID';
    const match = isId
        ? (idGroupedPattern.exec(trimmed) ?? idPlainPattern.exec(trimmed))
        : (enGroupedPattern.exec(trimmed) ?? enPlainPattern.exec(trimmed));
    if (!match) return null;
    const thousands = isId ? '.' : ',';
    const whole = BigInt((match[2] ?? '').replaceAll(thousands, '')).toString();
    const fraction = (match[3] ?? '').replace(/0+$/, '');
    const digits = fraction ? `${whole}.${fraction}` : whole;
    return match[1] && /[1-9]/.test(digits) ? `-${digits}` : digits;
}

// Uang dan harga satuan ditampilkan dengan presisi mata uangnya (AutoFormatType BC), tidak dengan jumlah desimal yang
// ditulis mati di layar: nilai dibulatkan setengah menjauhi nol ke `decimals` angka, lalu nol di belakang koma tetap
// ditulis, misalnya displayAmount('1234.5', 2) = '1.234,50'.
export function displayAmount(
    value: string,
    decimals: number,
    region: FormatRegion = 'id-ID',
): string {
    const negative = value.startsWith('-');
    const [whole = '0', fraction = ''] = (
        negative ? value.slice(1) : value
    ).split('.');
    const digits = BigInt(
        `${whole}${fraction.padEnd(decimals + 1, '0')}`.slice(
            0,
            whole.length + decimals + 1,
        ),
    );
    const rounded = (digits + 5n) / 10n;
    const text = rounded.toString().padStart(decimals + 1, '0');
    const integer = text.slice(0, text.length - decimals);
    const decimal = decimals ? text.slice(-decimals) : '';
    const decimalSeparator = region === 'id-ID' ? ',' : '.';
    const sign = negative && /[1-9]/.test(text) ? '-' : '';
    return `${sign}${BigInt(integer).toLocaleString(region)}${decimal ? `${decimalSeparator}${decimal}` : ''}`;
}
