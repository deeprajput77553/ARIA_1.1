import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface BatteryIconProps extends AnimatedIconProps {}

export function BatteryIcon(props: BatteryIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="battery"
            markup={"<rect x=\"2.5\" y=\"7\" width=\"17\" height=\"10\" rx=\"2.5\"/><path d=\"M22 10.5v3\"/><rect class=\"bt-f fa\" x=\"5\" y=\"9.5\" width=\"12\" height=\"5\" rx=\"1.2\"/>"}
        />
    );
}
