import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface DoneIconProps extends AnimatedIconProps {}

export function DoneIcon(props: DoneIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="done"
            markup={"<circle class=\"x14-c\" cx=\"12\" cy=\"12\" r=\"9\" style=\"fill:none\"/><path class=\"x14-k dr\" pathLength=\"1\" d=\"m8.2 12.2 2.6 2.7 5.2-5.4\"/>"}
        />
    );
}
