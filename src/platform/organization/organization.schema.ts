import { formatRegions, supportedLanguages } from '@operations-metta/ui/i18n';
import { z } from 'zod';
import {
    failOn,
    fieldErrors,
    laravelBody,
    listParametersSchema,
    nullableText,
    validation,
    type Rule,
} from '../http/index.ts';

// Tipe operating unit dari config `coreerp.operating_unit_types` CoreERP: kode beserta labelnya di layar.
export const operatingUnitTypes = {
    business_unit: 'Business unit',
    department: 'Department',
    cost_center: 'Cost center',
    value_stream: 'Value stream',
    retail_channel: 'Retail channel',
} as const;
const unitTypeCodes = Object.keys(operatingUnitTypes);
// Tipe yang wajib punya kode unit, karena kode itulah yang dikirim ke finance sebagai nilai dimensi.
const numberedUnitTypes = ['business_unit', 'department'];
const unitNumberLength = 30;
const unitNumberFormat = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;
const companyCodeFormat = /^[A-Za-z0-9][A-Za-z0-9-]{1,15}$/;
export const timezones = [
    ...new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']),
];

export const legalEntitySchema = z.object({
    organization_id: z.string(),
    company_code: z.string(),
    country_code: z.string(),
    created_at: nullableText,
    updated_at: nullableText,
    tenant_id: nullableText,
    fiscal_calendar_id: nullableText,
    created_by_user_id: nullableText,
    updated_by_user_id: nullableText,
    timezone: z.string(),
    language: z.enum(supportedLanguages).default('id'),
    format_region: z.enum(formatRegions).default('id-ID'),
    version: z.number(),
});
export const operatingUnitSchema = z.object({
    organization_id: z.string(),
    type: z.string(),
    created_at: nullableText,
    updated_at: nullableText,
    tenant_id: nullableText,
    number: nullableText,
    created_by_user_id: nullableText,
    updated_by_user_id: nullableText,
    version: z.number(),
});
export const organizationRowSchema = z.object({
    id: z.string(),
    tenant_id: z.string(),
    name: z.string(),
    classification: z.enum(['legal_entity', 'operating_unit']),
    status: z.string(),
    created_at: nullableText,
    updated_at: nullableText,
    created_by_user_id: nullableText,
    updated_by_user_id: nullableText,
    version: z.number(),
    legal_entity: legalEntitySchema.nullable(),
    operating_unit: operatingUnitSchema.nullable(),
});
export type OrganizationRow = z.infer<typeof organizationRowSchema>;

const unitNumberRules = (prohibited: boolean, required: boolean): Rule[] => [
    {
        kind: 'prohibited',
        when: prohibited,
        message: 'Kode unit hanya untuk operating unit.',
    },
    {
        kind: 'required',
        when: required,
        message: 'Isi kode unit untuk Business unit atau Department.',
    },
    { kind: 'string' },
    { kind: 'max', length: unitNumberLength },
    {
        kind: 'regex',
        pattern: unitNumberFormat,
        message:
            'Kode unit hanya boleh huruf besar, angka, dan tanda hubung, tanpa spasi.',
    },
];
const timezoneRules = (prohibited: boolean): Rule[] => [
    {
        kind: 'prohibited',
        when: prohibited,
        message: 'Zona waktu hanya untuk legal entity.',
    },
    { kind: 'string' },
    {
        kind: 'in',
        values: timezones,
        message: 'Pilih zona waktu dari daftar.',
    },
];
const languageRules = (prohibited: boolean): Rule[] => [
    {
        kind: 'prohibited',
        when: prohibited,
        message: 'Bahasa hanya untuk legal entity.',
    },
    { kind: 'string' },
    {
        kind: 'in',
        values: [...supportedLanguages],
        message: 'Pilih bahasa dari daftar.',
    },
];
const formatRegionRules = (prohibited: boolean): Rule[] => [
    {
        kind: 'prohibited',
        when: prohibited,
        message: 'Format angka & tanggal hanya untuk legal entity.',
    },
    { kind: 'string' },
    {
        kind: 'in',
        values: [...formatRegions],
        message: 'Pilih format angka & tanggal dari daftar.',
    },
];
const companyCodeRules = (required: boolean): Rule[] => [
    { kind: 'required', when: required, message: 'Isi kode legal entity.' },
    { kind: 'string' },
    {
        kind: 'regex',
        pattern: companyCodeFormat,
        message:
            'Kode legal entity berisi 2 sampai 16 huruf, angka, atau tanda hubung, dan tidak diawali tanda hubung.',
    },
];
const countryCodeRules = (required: boolean): Rule[] => [
    { kind: 'required', when: required, message: 'Isi kode negara.' },
    { kind: 'string' },
    {
        kind: 'size',
        length: 2,
        message: 'Kode negara terdiri dari 2 huruf, misalnya ID.',
    },
];
const nameRules: Rule[] = [
    { kind: 'required', message: 'Isi nama organisasi.' },
    { kind: 'string' },
    {
        kind: 'max',
        length: 150,
        message: 'Nama organisasi paling banyak 150 karakter.',
    },
];
const unitTypeRules = (required: boolean): Rule[] => [
    {
        kind: 'required',
        when: required,
        message: 'Pilih tipe operating unit.',
    },
    {
        kind: 'in',
        values: unitTypeCodes,
        message: 'Pilih tipe operating unit dari daftar.',
    },
];

// Nomor unit dirapikan sebelum divalidasi: huruf kecil dan spasi di ujung adalah salah ketik yang wajar, bukan
// niat. Spasi di tengah tetap ditolak, karena maksudnya tidak bisa ditebak.
function withUnitNumber(input: Record<string, unknown>) {
    const number = input.operating_unit_number;
    return typeof number === 'string'
        ? { ...input, operating_unit_number: number.toUpperCase() }
        : input;
}

const text = (value: unknown) => (typeof value === 'string' ? value : null);

// OrganizationRequest CoreERP.
export const createOrganizationSchema = laravelBody
    .transform(withUnitNumber)
    .transform((input) => {
        const legalEntity = input.classification === 'legal_entity';
        const operatingUnit = input.classification === 'operating_unit';
        failOn({
            classification: fieldErrors(
                'classification',
                input.classification,
                [
                    { kind: 'required' },
                    { kind: 'in', values: ['legal_entity', 'operating_unit'] },
                ],
            ),
            name: fieldErrors('name', input.name, nameRules),
            company_code: fieldErrors(
                'company_code',
                input.company_code,
                companyCodeRules(legalEntity),
            ),
            country_code: fieldErrors(
                'country_code',
                input.country_code,
                countryCodeRules(legalEntity),
            ),
            timezone: fieldErrors(
                'timezone',
                input.timezone,
                timezoneRules(operatingUnit),
            ),
            language: fieldErrors(
                'language',
                input.language,
                languageRules(operatingUnit),
            ),
            format_region: fieldErrors(
                'format_region',
                input.format_region,
                formatRegionRules(operatingUnit),
            ),
            operating_unit_type: fieldErrors(
                'operating_unit_type',
                input.operating_unit_type,
                unitTypeRules(operatingUnit),
            ),
            operating_unit_number: fieldErrors(
                'operating_unit_number',
                input.operating_unit_number,
                unitNumberRules(
                    legalEntity,
                    operatingUnit &&
                        numberedUnitTypes.includes(
                            String(input.operating_unit_type),
                        ),
                ),
            ),
        });
        return {
            classification: legalEntity
                ? ('legal_entity' as const)
                : ('operating_unit' as const),
            name: String(input.name),
            company_code: legalEntity
                ? (text(input.company_code)?.toUpperCase() ?? null)
                : null,
            country_code: legalEntity ? text(input.country_code) : null,
            timezone: legalEntity ? text(input.timezone) : null,
            language: legalEntity ? text(input.language) : null,
            format_region: legalEntity ? text(input.format_region) : null,
            operating_unit_type: legalEntity
                ? null
                : text(input.operating_unit_type),
            operating_unit_number: legalEntity
                ? null
                : text(input.operating_unit_number),
            // Alamat dan kontak organisasi baru, diperiksa buku alamat (PartyDetailData::details CoreERP).
            party_details: input.party_details,
        };
    });

// UpdateOrganizationRequest CoreERP. Aturannya bergantung pada klasifikasi yang tersimpan, karena klasifikasi
// organisasi tidak bisa diubah.
export function updateOrganizationSchema(organization: OrganizationRow) {
    const legalEntity = organization.classification === 'legal_entity';
    const operatingUnit = organization.classification === 'operating_unit';
    return laravelBody.transform(withUnitNumber).transform((input) => {
        // Identitas cetak (kop, footer, logo) belum pindah ke repo ini.
        if (input.print_identity != null)
            validation({
                print_identity: 'Identitas cetak belum dapat diubah dari sini.',
            });
        const hasNumber = 'operating_unit_number' in input;
        failOn({
            name: fieldErrors('name', input.name, nameRules),
            company_code: fieldErrors(
                'company_code',
                input.company_code,
                companyCodeRules(legalEntity),
            ),
            country_code: fieldErrors(
                'country_code',
                input.country_code,
                countryCodeRules(legalEntity),
            ),
            timezone: fieldErrors(
                'timezone',
                input.timezone,
                timezoneRules(!legalEntity),
            ),
            language: fieldErrors(
                'language',
                input.language,
                languageRules(!legalEntity),
            ),
            format_region: fieldErrors(
                'format_region',
                input.format_region,
                formatRegionRules(!legalEntity),
            ),
            operating_unit_type: fieldErrors(
                'operating_unit_type',
                input.operating_unit_type,
                unitTypeRules(operatingUnit),
            ),
            operating_unit_number: fieldErrors(
                'operating_unit_number',
                input.operating_unit_number,
                unitNumberRules(
                    legalEntity,
                    operatingUnit &&
                        numberedUnitTypes.includes(
                            String(input.operating_unit_type),
                        ) &&
                        (hasNumber || !organization.operating_unit?.number),
                ),
            ),
        });
        return {
            name: String(input.name),
            // Mentah untuk aturan unik, yang di CoreERP membandingkan kiriman sebelum dijadikan huruf besar.
            submitted_company_code: text(input.company_code),
            company_code: text(input.company_code)?.toUpperCase() ?? null,
            country_code: text(input.country_code)?.toUpperCase() ?? null,
            timezone: text(input.timezone),
            language: text(input.language),
            format_region: text(input.format_region),
            operating_unit_type: text(input.operating_unit_type),
            // Pemanggil yang tidak mengirim nomor unit, misalnya form yang hanya mengubah nama, tidak boleh
            // menghapus nomor yang sudah ada: nomor itu sudah tersimpan di tabel penerjemah finance.
            ...(hasNumber
                ? {
                      operating_unit_number: text(input.operating_unit_number),
                  }
                : {}),
        };
    });
}

// Query layar organisasi (`GET /api/v1/settings/...`): tanpa `incremental`, jawabannya props halaman; dengan
// `incremental=1`, satu batch daftar. Pemeriksaannya di route, dengan pesan Laravel CoreERP.
export const organizationPageQuerySchema = listParametersSchema.extend({
    incremental: z.literal('1').optional(),
    resource: z.enum(['organizations', 'hierarchies']).optional(),
    exclude_version_id: z.string().optional(),
});
