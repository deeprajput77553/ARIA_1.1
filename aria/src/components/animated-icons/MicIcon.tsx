import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface MicIconProps extends AnimatedIconProps {}

export function MicIcon(props: MicIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="mic"
            markup={"<rect class=\"mcc\" x=\"9\" y=\"3\" width=\"6\" height=\"11\" rx=\"3\"/><path d=\"M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7\"/><circle class=\"mcr ac\" style=\"stroke-width:1\" cx=\"12\" cy=\"8.5\" r=\"4\"/>"}
        />
    );
}
