import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface SyncIconProps extends AnimatedIconProps {}

export function SyncIcon(props: SyncIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="sync"
            markup={"<g class=\"sy-g\"><path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5\"/><path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\"/><path class=\"ac\" d=\"M8 16H3v5\"/></g>"}
        />
    );
}
