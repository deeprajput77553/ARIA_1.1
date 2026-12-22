import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ShieldIconProps extends AnimatedIconProps {}

export function ShieldIcon(props: ShieldIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="shield"
            markup={"<path class=\"sh\" d=\"M12 3 4.5 6v5.5c0 4.6 3.2 7.7 7.5 9.5 4.3-1.8 7.5-4.9 7.5-9.5V6z\"/><path class=\"sh-k ac dr\" pathLength=\"1\" d=\"m8.8 12.2 2.2 2.2 4.2-4.4\"/>"}
        />
    );
}
