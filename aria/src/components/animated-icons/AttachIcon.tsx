import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface AttachIconProps extends AnimatedIconProps {}

export function AttachIcon(props: AttachIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="attach"
            markup={"<path class=\"at-c\" d=\"m21.4 11-9.2 9.2a6 6 0 0 1-8.5-8.5l8.6-8.6A4 4 0 1 1 18 8.8l-8.6 8.6a2 2 0 0 1-2.8-2.8l8.5-8.5\"/>"}
        />
    );
}
