import { z } from 'zod';

type PreferenceDefinition = {
    label: string;
    help?: string;
    options: { value: string; label: string; description?: string }[];
};

const definitions = z.registry<PreferenceDefinition>();

function choice<const Value extends string>(definition: {
    label: string;
    help?: string;
    options: readonly { value: Value; label: string; description?: string }[];
    default: NoInfer<Value>;
}) {
    const schema = z
        .enum(definition.options.map((option) => option.value))
        .catch(definition.default);
    definitions.add(schema, {
        label: definition.label,
        help: definition.help,
        options: [...definition.options],
    });
    return schema;
}

const preferenceFields = z.object({
    dialog_layout: choice({
        label: 'Tampilan modal',
        options: [
            {
                value: 'compact',
                label: 'Compact',
                description:
                    'Kartu data diberi jarak di atas dan bawah, tombol data sebelumnya dan berikutnya di luar kartu.',
            },
            {
                value: 'full',
                label: 'Full',
                description:
                    'Kartu data setinggi area kerja, tombol data sebelumnya dan berikutnya di tepi kartu.',
            },
        ],
        default: 'compact',
    }),
    language: choice({
        label: 'Bahasa',
        options: [
            {
                value: 'inherit',
                label: 'Ikuti legal entity',
                description: 'Memakai bahasa bawaan legal entity aktif.',
            },
            {
                value: 'id',
                label: 'Bahasa Indonesia',
                description:
                    'Menampilkan layar, menu, dan pesan dalam bahasa Indonesia.',
            },
            {
                value: 'en',
                label: 'English',
                description:
                    'Menampilkan layar, menu, dan pesan dalam bahasa Inggris.',
            },
        ],
        default: 'inherit',
    }),
    format_region: choice({
        label: 'Format angka & tanggal',
        options: [
            {
                value: 'inherit',
                label: 'Ikuti legal entity',
                description:
                    'Memakai format angka, pemisah ribuan, dan kalender bawaan legal entity aktif.',
            },
            {
                value: 'id-ID',
                label: 'Indonesia (1.234,56)',
                description:
                    'Titik sebagai pemisah ribuan dan koma sebagai pemisah desimal.',
            },
            {
                value: 'en-US',
                label: 'English US (1,234.56)',
                description:
                    'Koma sebagai pemisah ribuan dan titik sebagai pemisah desimal.',
            },
            {
                value: 'en-GB',
                label: 'English UK (1,234.56)',
                description:
                    'Koma sebagai pemisah ribuan, titik untuk desimal, dan kalender Inggris.',
            },
        ],
        default: 'inherit',
    }),
});

export type Preferences = z.infer<typeof preferenceFields>;
export const preferenceKeySchema = preferenceFields.keyof();
export type PreferenceKey = z.infer<typeof preferenceKeySchema>;

export const preferencesSchema = z
    .record(z.string(), z.unknown())
    .catch({})
    .pipe(preferenceFields);

export function preferenceValueSchema(key: PreferenceKey) {
    return preferenceFields.shape[key].unwrap();
}

export function preferenceDefinitions() {
    return preferenceKeySchema.options.map((key) => {
        const definition = definitions.get(preferenceFields.shape[key]);
        if (!definition)
            throw new Error(`Preference ${key} has no definition.`);
        return { key, ...definition };
    });
}
