import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface BugIconProps extends AnimatedIconProps {}

export function BugIcon(props: BugIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="bug"
            markup={"<g class=\"bg-g\"><ellipse cx=\"12\" cy=\"13.5\" rx=\"4.5\" ry=\"6\"/><path d=\"M9 8a3 3 0 0 1 6 0\"/><path d=\"M12 8v11.5\"/><path class=\"bg-l ac\" d=\"M3.5 8l4 2.5M3 14h4.5M4 20l4-3M20.5 8l-4 2.5M21 14h-4.5M20 20l-4-3\"/></g>"}
        />
    );
}
