import { useT } from '@operations-metta/ui/i18n';
import { useMatches } from '@tanstack/react-router';
import { useEffect } from 'react';

// Judul tab peramban: judul halaman (`definePage({ title })`), lalu nama ruang kerja bila sudah login. Nama produk tidak
// ditulis di kode.
export function useDocumentTitle(suffix: string | null): void {
    const t = useT();
    const title = useMatches({
        select: (matches) =>
            matches.findLast((match) => match.staticData.title)?.staticData
                .title,
    });
    const translatedTitle = title ? t(title) : title;

    useEffect(() => {
        document.title = [translatedTitle, suffix].filter(Boolean).join(' - ');
    }, [translatedTitle, suffix]);
}
