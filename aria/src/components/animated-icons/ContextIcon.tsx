import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ContextIconProps extends AnimatedIconProps {}

export function ContextIcon(props: ContextIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="context"
            markup={"<rect class=\"x11-a\" x=\"4\" y=\"5\" width=\"16\" height=\"3.5\" rx=\"1.75\"/><rect class=\"x11-b fa\" x=\"7\" y=\"10.25\" width=\"10\" height=\"3.5\" rx=\"1.75\"/><rect class=\"x11-c\" x=\"4\" y=\"15.5\" width=\"16\" height=\"3.5\" rx=\"1.75\"/>"}
        />
    );
}
