import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface StopIconProps extends AnimatedIconProps {}

export function StopIcon(props: StopIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="stop"
            markup={"<circle class=\"st-r dr\" pathLength=\"1\" cx=\"12\" cy=\"12\" r=\"9\"/><rect class=\"st-q fa\" x=\"8.5\" y=\"8.5\" width=\"7\" height=\"7\" rx=\"1.8\"/>"}
        />
    );
}
