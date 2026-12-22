import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PinIconProps extends AnimatedIconProps {}

export function PinIcon(props: PinIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="pin"
            markup={"<g class=\"pn-b\"><path d=\"M12 21s-7-5.8-7-11a7 7 0 0 1 14 0c0 5.2-7 11-7 11z\"/><circle class=\"fa\" cx=\"12\" cy=\"10\" r=\"2.4\"/></g><ellipse class=\"pn-r ac\" cx=\"12\" cy=\"21.8\" rx=\"4\" ry=\"1.2\"/>"}
        />
    );
}
