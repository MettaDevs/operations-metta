import { Loader2Icon } from 'lucide-react';

import { useT } from '../i18n';
import { cn } from '../utils';

function Spinner({ className, ...props }: React.ComponentProps<'svg'>) {
    const t = useT();

    return (
        <Loader2Icon
            role="status"
            aria-label={t('Loading')}
            className={cn('size-4 animate-spin', className)}
            {...props}
        />
    );
}

export { Spinner };
