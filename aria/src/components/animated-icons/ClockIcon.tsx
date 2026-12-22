import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ClockIconProps extends AnimatedIconProps {}

export function ClockIcon(props: ClockIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="clock"
            markup={"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 3.8v1.4M20.2 12h-1.4M12 20.2v-1.4M3.8 12h1.4\"/><path class=\"ckh\" style=\"transform-box:view-box;transform-origin:50% 50%\" d=\"M12 12V8\"/><path class=\"ckm ac\" style=\"transform-box:view-box;transform-origin:50% 50%\" d=\"M12 12h3.8\"/><circle class=\"fa\" cx=\"12\" cy=\"12\" r=\"1.2\"/>"}
        />
    );
}
