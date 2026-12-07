import { useQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { definePage, orpc } from '@core/platform/shell/index.ts';
import { examinationNotFound, Loading } from './queue-display.tsx';

// Alamat lama NoReg/SectionCode dialihkan ke alamat rekam medis bertoken terenkripsi agar bookmark lama tetap jalan.
const route = getRouteApi(
    '/_app/healthcare/examination/queue/$registrationNumber/$sectionCode',
);

function LegacyExaminationRedirectPage(): ReactNode {
    const { registrationNumber, sectionCode } = route.useParams();
    const navigate = route.useNavigate();
    const entry = useQuery(
        orpc.healthcareExaminationFind.queryOptions({
            input: { params: { registrationNumber, sectionCode } },
            select: (response) => response.body.data,
        }),
    );
    const target = entry.data;
    useEffect(() => {
        if (target)
            void navigate({
                to: '/healthcare/examination/medical-record/$token',
                params: { token: target.url_token },
                replace: true,
            });
    }, [target, navigate]);
    return (
        <Loading
            query={entry}
            notFound={examinationNotFound}
            failed="Kunjungan belum dapat dimuat."
            loading="Membuka rekam medis…"
        />
    );
}

export const page = definePage({
    path: '/healthcare/examination/queue/$registrationNumber/$sectionCode',
    layout: 'app',
    title: 'Rekam Medis',
    component: LegacyExaminationRedirectPage,
});
