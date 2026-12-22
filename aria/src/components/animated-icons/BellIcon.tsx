import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface BellIconProps extends AnimatedIconProps {}

export function BellIcon(props: BellIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="bell"
            markup={"<path class=\"b-g\" d=\"M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z\"/><path class=\"b-c ac\" d=\"M10 21h4\"/><path class=\"b-w ac\" d=\"M2.5 9a9.5 9.5 0 0 1 2-5M21.5 9a9.5 9.5 0 0 0-2-5\"/>"}
        />
    );
}
