import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface IntakeIconProps extends AnimatedIconProps {}

export function IntakeIcon(props: IntakeIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="intake"
            markup={"<path class=\"x1-b\" d=\"M4.5 12a7.5 7.5 0 0 0 15 0\"/><circle class=\"x1-d fa\" cx=\"12\" cy=\"5\" r=\"2\"/><path class=\"ac\" d=\"M8.5 20.5h7\"/>"}
        />
    );
}
