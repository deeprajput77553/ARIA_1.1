import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface RocketIconProps extends AnimatedIconProps {}

export function RocketIcon(props: RocketIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="rocket"
            markup={"<g class=\"rk\"><path d=\"M12 2.5c3.2 2.2 4.6 5.8 4 10.5l-2.2 2.2h-3.6L8 13c-.6-4.7.8-8.3 4-10.5z\"/><circle cx=\"12\" cy=\"9\" r=\"1.6\"/><path d=\"M8.5 13 5 16.5V20l3.5-2M15.5 13 19 16.5V20l-3.5-2\"/><path class=\"rk-f ac\" d=\"M12 18v3.5\"/></g>"}
        />
    );
}
