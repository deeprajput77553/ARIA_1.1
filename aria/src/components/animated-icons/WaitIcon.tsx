import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface WaitIconProps extends AnimatedIconProps {}

export function WaitIcon(props: WaitIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="wait"
            markup={"<path d=\"M7 3h10M7 21h10\"/><g class=\"rl-g\"><path d=\"M8 3v3.5l4 5.5-4 5.5V21M16 3v3.5L12 12l4 5.5V21\"/></g><circle class=\"rl-s fa\" cx=\"12\" cy=\"13.5\" r=\".9\"/>"}
        />
    );
}
