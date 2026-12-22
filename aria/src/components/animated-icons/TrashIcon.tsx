import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface TrashIconProps extends AnimatedIconProps {}

export function TrashIcon(props: TrashIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="trash"
            markup={"<path class=\"trl\" d=\"M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2\"/><path d=\"M6 7l1 12a2 2 0 0 0 2 1.5h6a2 2 0 0 0 2-1.5l1-12z\"/><path class=\"ac\" d=\"M10 11v6M14 11v6\"/>"}
        />
    );
}
