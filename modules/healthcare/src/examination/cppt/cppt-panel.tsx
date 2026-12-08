import { Button } from '@operations-metta/ui/button';
import { Card, CardContent } from '@operations-metta/ui/card';
import {
    CollapsibleSection,
    CollapsibleSectionGroup,
} from '@operations-metta/ui/collapsible-section';
import { useT } from '@operations-metta/ui/i18n';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { CpptPopupDialog } from './cppt-popup-dialog.tsx';

export { CpptPopupDialog };

export function CpptPanel({
    destinationId,
    open,
    onOpenChange,
    defaultOpen = true,
}: {
    destinationId: string;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    defaultOpen?: boolean;
}): ReactNode {
    const t = useT();
    const [internalOpen, setInternalOpen] = useState(false);
    const popupOpen = open ?? internalOpen;

    const handleOpenChange = (nextOpen: boolean) => {
        if (open === undefined) {
            setInternalOpen(nextOpen);
        }
        onOpenChange?.(nextOpen);
    };

    return (
        <Card>
            <CardContent className="pt-2">
                <CollapsibleSectionGroup
                    defaultValue={defaultOpen ? ['cppt'] : []}
                >
                    <CollapsibleSection
                        value="cppt"
                        title={t(
                            'Catatan Perkembangan Pasien Terintegrasi (CPPT)',
                        )}
                    >
                        <div className="space-y-2">
                            <Button
                                type="button"
                                className="w-full justify-between"
                                onClick={() => handleOpenChange(true)}
                            >
                                <span>{t('LIHAT CPPT')}</span>
                                <ArrowRight aria-hidden="true" />
                            </Button>
                            <p className="text-xs text-muted-foreground italic">
                                {t(
                                    'Klik "Simpan" terlebih dahulu agar data terupdate',
                                )}
                            </p>
                        </div>
                    </CollapsibleSection>
                </CollapsibleSectionGroup>
            </CardContent>
            <CpptPopupDialog
                destinationId={destinationId}
                open={popupOpen}
                onOpenChange={handleOpenChange}
            />
        </Card>
    );
}
